import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { and, count, desc, eq, sql } from "drizzle-orm";
import { Router, type Request, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";
import {
  assertDatabaseReady,
  adminNotificationsTable,
  careerApplicationStatusHistoryTable,
  careerApplicationsTable,
  careersJobsTable,
} from "@workspace/db";
import { logger } from "../lib/logger";
import { verifyLoginCaptcha } from "../lib/login-captcha";
import { readAdminState, writeAdminState } from "../lib/admin-store";
import {
  assignIncomingRequest,
  assignLocalRequest,
  recordIncomingRequestAssignment,
} from "../lib/request-routing";
import {
  AdminAccountActivationRequiredError,
  careersLoginLockoutSeconds,
  activateCareersAccount,
  clearCareersLoginFailures,
  clearCareersSession,
  hashCareersLoginClient,
  inspectCareersActivationToken,
  issueCareersSessionCookie,
  loginCareersAccount,
  recordCareersLoginFailure,
  recordAdminAccessTokenFailure,
  requireAdminSession,
  resolveCareersSession,
  revokeCareersSession,
  type AdminIdentity,
} from "../lib/admin-auth";

const router = Router();
const maxResumeBytes = 5 * 1024 * 1024;
const allowedResumeMimeTypes: Record<string, string> = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};
const localCareersStore = process.env.CAREERS_STORAGE === "local";
const localCareersStorePath = path.resolve(process.cwd(), "artifacts", "careers-store.json");

type LocalCareerJob = {
  id: string;
  title: string;
  department: string;
  location: string;
  employmentType: "Full-Time" | "Part-Time" | "Internship";
  experienceRequired: string;
  summary: string;
  description: string;
  requiredSkills: string[];
  published: boolean;
  filled: boolean;
  createdAt: string;
  updatedAt: string;
};

type LocalCareerApplication = {
  id: string;
  jobId: string;
  jobTitle: string;
  fullName: string;
  email: string;
  phone: string;
  experience: string;
  coverLetter: string | null;
  resumeOriginalName: string;
  resumeMimeType: string;
  resumeDataBase64: string;
  status: "new" | "reviewing" | "shortlisted" | "rejected" | "hired";
  departmentId?: string | null;
  assignedOfficeId?: string | null;
  assignedUserId?: string | null;
  idempotencyKey?: string;
  rejectionReason?: string | null;
  statusHistory?: Array<{ status: string; rejectionReason: string | null; changedAt: string }>;
  referenceNumber: string;
  createdAt: string;
  updatedAt: string;
};

function readLocalCareersStore() {
  try {
    const parsed = JSON.parse(fs.readFileSync(localCareersStorePath, "utf8")) as {
      jobs?: LocalCareerJob[];
      applications?: LocalCareerApplication[];
    };
    return {
      jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
      applications: Array.isArray(parsed.applications) ? parsed.applications : [],
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      logger.error({ error }, "Local careers store could not be read");
    }
    return { jobs: [] as LocalCareerJob[], applications: [] as LocalCareerApplication[] };
  }
}

function writeLocalCareersStore(store: {
  jobs: LocalCareerJob[];
  applications: LocalCareerApplication[];
}) {
  fs.mkdirSync(path.dirname(localCareersStorePath), { recursive: true });
  fs.writeFileSync(localCareersStorePath, `${JSON.stringify(store, null, 2)}\n`, "utf8");
}
const uploadResume = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxResumeBytes, files: 1 },
  fileFilter(_req, file, callback) {
    const extension = path.extname(file.originalname).toLowerCase();
    callback(null, Object.hasOwn(allowedResumeMimeTypes, extension));
  },
});

const jobSchema = z.object({
  title: z.string().trim().min(2).max(120),
  department: z.string().trim().min(2).max(100),
  location: z.string().trim().min(2).max(120),
  employmentType: z.enum(["Full-Time", "Part-Time", "Internship"]),
  experienceRequired: z.string().trim().min(1).max(80),
  summary: z.string().trim().min(10).max(500),
  description: z.string().trim().min(10).max(6000),
  requiredSkills: z.array(z.string().trim().min(1).max(80)).max(25),
  published: z.boolean(),
  filled: z.boolean(),
}).strict();

const createJobSchema = jobSchema.omit({ published: true, filled: true }).extend({
  published: z.boolean().default(false),
  filled: z.boolean().default(false),
});
const updateJobSchema = jobSchema.partial().refine((value) => Object.keys(value).length > 0, {
  message: "At least one job field is required.",
});

const applicationSchema = z.object({
  jobId: z.string().uuid(),
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  phone: z.string().trim().min(7).max(25),
  experience: z.string().trim().min(1).max(100),
  coverLetter: z.string().trim().max(5000).optional().default(""),
});

const applicationStatusSchema = z.object({
  status: z.enum(["new", "reviewing", "shortlisted", "rejected", "hired"]),
  rejectionReason: z.string().trim().min(10).max(1000).optional(),
}).strict().superRefine((value, context) => {
  if (value.status === "rejected" && !value.rejectionReason) {
    context.addIssue({ code: "custom", path: ["rejectionReason"], message: "A rejection reason is required." });
  }
  if (value.status !== "rejected" && value.rejectionReason) {
    context.addIssue({ code: "custom", path: ["rejectionReason"], message: "A rejection reason is only valid for rejected applications." });
  }
});

const requireCareersSessionOrToken: RequestHandler = (req, res, next) => {
  const authorization = req.get("authorization") ?? "";
  if (/^Bearer\s+agi_/i.test(authorization)) {
    return requireAdminSession(req, res, next);
  }
  const careersSession = req.cookies?.agi_careers_session;
  if (typeof careersSession === "string" && careersSession) {
    void resolveCareersSession(careersSession).then((user) => {
      if (user) {
        res.locals.adminUser = user;
        return next();
      }
      return res.status(401).json({ ok: false, message: "Your Careers session has expired. Sign in again." });
    }).catch((error: unknown) => {
      logger.error({ error }, "Careers session verification failed");
      return res.status(503).json({ ok: false, message: "Unable to verify your Careers session." });
    });
    return;
  }
  return res.status(401).json({
    ok: false,
    message: "Sign in with an authorized HR Careers token.",
  });
};

const requireSecureCareersOrigin: RequestHandler = (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (process.env.NODE_ENV === "production" && !req.secure) {
    return res.status(426).json({ ok: false, message: "Careers administration requires HTTPS." });
  }
  const isMutation = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method);
  if (!isMutation) return next();
  const isCareersLogin = req.method === "POST" &&
    ["/admin/careers/verify", "/admin/careers/login"].some((route) => req.originalUrl.split("?")[0].endsWith(route));
  const usesCookieSession = Boolean(req.cookies?.agi_careers_session);
  if (!isCareersLogin && !usesCookieSession) return next();

  const origin = req.get("origin");
  const expectedOrigin = `${req.protocol}://${req.get("host")}`;
  const allowedOrigins = (process.env.CORS_ORIGIN ?? "http://localhost:19167,http://localhost:5173")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (!origin || (origin !== expectedOrigin && !allowedOrigins.includes(origin)) ||
    req.get("sec-fetch-site") === "cross-site") {
    return res.status(403).json({ ok: false, message: "The Careers request origin could not be verified." });
  }
  return next();
};

const careersLoginQueues = new Map<string, Promise<void>>();

async function serializeCareersLogin<T>(clientHash: string, operation: () => Promise<T>): Promise<T> {
  const previous = careersLoginQueues.get(clientHash) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => { release = resolve; });
  careersLoginQueues.set(clientHash, current);
  await previous;
  try {
    return await operation();
  } finally {
    release();
    if (careersLoginQueues.get(clientHash) === current) careersLoginQueues.delete(clientHash);
  }
}

router.use("/admin/careers", requireSecureCareersOrigin);

function careersUserCan(res: import("express").Response, permission: string) {
  const user = res.locals.adminUser as AdminIdentity | undefined;
  return Boolean(
    user &&
    (user.isSuperAdmin || user.permissions.includes("*") || user.permissions.includes(permission)),
  );
}

const handleResumeUpload: RequestHandler = (req, res, next) => {
  uploadResume.single("resume")(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      return res.status(status).json({
        ok: false,
        message: status === 413 ? "Resume must be 5 MB or smaller." : "Please upload one PDF, DOC, or DOCX resume.",
      });
    }
    next(error);
  });
};

function databaseUnavailable(res: import("express").Response, error: unknown) {
  if (!process.env.DATABASE_URL && !process.env.POSTGRES_URL) {
    return res.status(503).json({ ok: false, message: "Careers data is unavailable until the database is configured." });
  }
  logger.error({ error }, "Careers database request failed");
  return res.status(500).json({ ok: false, message: "Unable to complete the careers request right now." });
}

function validResumeSignature(extension: string, buffer: Buffer) {
  if (extension === ".pdf") return buffer.subarray(0, 5).toString("ascii") === "%PDF-";
  if (extension === ".doc") return buffer.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
  return extension === ".docx" &&
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04;
}

router.post("/admin/careers/verify", async (req, res) => {
  const clientHash = hashCareersLoginClient(req.ip ?? req.socket.remoteAddress ?? "unknown");
  return serializeCareersLogin(clientHash, async () => {
    try {
      const retryAfter = await careersLoginLockoutSeconds(clientHash);
      if (retryAfter > 0) {
        res.setHeader("Retry-After", String(retryAfter));
        return res.status(429).json({ ok: false, message: "Too many attempts. Try again after the 15-minute lockout; contact the Super Admin if your activation key is invalid or expired." });
      }

      const parsed = z.object({
        token: z.string().min(1).max(256),
        identifier: z.string().trim().min(1).max(160).optional(),
        password: z.string().min(1).max(200).optional(),
      }).strict().safeParse(req.body ?? {});
      const hasCredentials = parsed.success && parsed.data.identifier !== undefined && parsed.data.password !== undefined;
      const validToken = parsed.success && parsed.data.identifier === undefined && parsed.data.password === undefined
        ? await inspectCareersActivationToken(parsed.data.token)
        : null;
      const sessionToken = parsed.success && parsed.data.identifier !== undefined && parsed.data.password !== undefined
        ? await activateCareersAccount(parsed.data.token, parsed.data.identifier, parsed.data.password)
        : null;
      if (validToken) {
        return res.status(200).json({ ok: true, next: "credentials" });
      }
      if (!sessionToken) {
        const validActivationKey = parsed.success
          ? await inspectCareersActivationToken(parsed.data.token)
          : null;
        const keyLocked = parsed.success && !validActivationKey
          ? await recordAdminAccessTokenFailure(parsed.data.token, "careers_activation")
          : false;
        const lockout = await recordCareersLoginFailure(clientHash);
        if (keyLocked) {
          return res.status(401).json({
            ok: false,
            message: "This activation key was disabled after 3 invalid attempts. Contact the Super Admin for a new key.",
          });
        }
        if (lockout > 0) {
          res.setHeader("Retry-After", String(lockout));
          return res.status(429).json({
            ok: false,
            message: validActivationKey
              ? "Too many incorrect sign-in attempts. Try again after the 15-minute lockout."
              : "Too many incorrect activation-key attempts. Contact the Super Admin for a replacement key.",
          });
        }
        return res.status(401).json({
          ok: false,
          message: hasCredentials
            ? "The access code or sign-in details are incorrect. Check them and contact the Super Admin if your key has expired."
            : "That activation key is invalid or expired. Contact the Super Admin for a replacement.",
        });
      }

      await clearCareersLoginFailures(clientHash);
      issueCareersSessionCookie(res, sessionToken);
      return res.status(200).json({ ok: true, message: "Your HR account is ready." });
    } catch (error) {
      logger.error({ error }, "HR account activation could not be completed");
      return res.status(503).json({ ok: false, message: "Unable to activate your HR account right now." });
    }
  });
});

router.post("/admin/careers/login", async (req, res) => {
  const clientHash = hashCareersLoginClient(req.ip ?? req.socket.remoteAddress ?? "unknown");
  return serializeCareersLogin(clientHash, async () => {
    try {
      const retryAfter = await careersLoginLockoutSeconds(clientHash);
      if (retryAfter > 0) {
        res.setHeader("Retry-After", String(retryAfter));
        return res.status(429).json({ ok: false, message: "Too many incorrect attempts. Try again after the 15-minute lockout." });
      }
      const parsed = z.object({
        identifier: z.string().trim().min(1).max(160),
        password: z.string().min(1).max(200),
        captchaId: z.string().min(1).max(64),
        captchaAnswer: z.string().trim().min(1).max(2),
      }).strict().safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ ok: false, message: "Enter your User ID, password, and CAPTCHA answer." });
      }
      if (!verifyLoginCaptcha(parsed.data.captchaId, parsed.data.captchaAnswer, "hr")) {
        return res.status(400).json({ ok: false, message: "The CAPTCHA answer is incorrect or expired. Complete a new challenge." });
      }
      const sessionToken = await loginCareersAccount(parsed.data.identifier, parsed.data.password);
      if (!sessionToken) {
        const lockout = await recordCareersLoginFailure(clientHash);
        if (lockout > 0) {
          res.setHeader("Retry-After", String(lockout));
          return res.status(429).json({ ok: false, message: "Too many incorrect attempts. HR sign-in is blocked for 15 minutes." });
        }
        return res.status(401).json({ ok: false, message: "Those sign-in details are incorrect. Check them and try again." });
      }
      await clearCareersLoginFailures(clientHash);
      issueCareersSessionCookie(res, sessionToken);
      return res.status(200).json({ ok: true, message: "You are signed in." });
    } catch (error) {
      if (error instanceof AdminAccountActivationRequiredError) {
        return res.status(403).json({
          ok: false,
          code: "ACCOUNT_ACTIVATION_REQUIRED",
          message: "Your HR account is not activated. Contact the Super Admin for an activation key before signing in.",
        });
      }
      logger.error({ error }, "HR sign-in could not be completed");
      return res.status(503).json({ ok: false, message: "Unable to sign in right now." });
    }
  });
});

router.delete("/admin/careers/verify", async (req, res) => {
  try {
    const sessionToken = typeof req.cookies?.agi_careers_session === "string"
      ? req.cookies.agi_careers_session
      : "";
    await revokeCareersSession(sessionToken);
    clearCareersSession(res);
    return res.status(200).json({ ok: true });
  } catch (error) {
    logger.error({ error }, "Careers session could not be revoked");
    clearCareersSession(res);
    return res.status(503).json({ ok: false, message: "Careers sign-out could not be completed on the server." });
  }
});

router.get("/admin/careers/profile", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const sessionToken = typeof req.cookies?.agi_careers_session === "string"
    ? req.cookies.agi_careers_session
    : "";
  if (!sessionToken) return res.status(401).json({ ok: false, message: "An active HR session is required." });
  try {
    const user = await resolveCareersSession(sessionToken);
    if (!user) return res.status(401).json({ ok: false, message: "The HR session has expired. Sign in again." });
    return res.status(200).json({
      ok: true,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        adminRoleKey: user.adminRoleKey,
        employeeId: user.employeeId,
        department: user.department,
        designation: user.designation,
        mobile: user.mobile,
        createdAt: user.createdAt,
      },
    });
  } catch (error) {
    logger.error({ error }, "HR profile could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load HR account details." });
  }
});

router.get("/admin/careers/dashboard", requireCareersSessionOrToken, async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!careersUserCan(res, "careers.view") || !careersUserCan(res, "applications.view")) {
    return res.status(403).json({ ok: false, message: "You do not have permission to view the HR dashboard." });
  }
  try {
    if (localCareersStore) {
      const store = readLocalCareersStore();
      const applications = store.applications
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
      const countByStatus = (status: LocalCareerApplication["status"]) =>
        applications.filter((application) => application.status === status).length;
      return res.status(200).json({
        ok: true,
        stats: {
          totalJobApplications: applications.length,
          newApplications: countByStatus("new"),
          reviewingApplications: countByStatus("reviewing"),
          shortlistedApplications: countByStatus("shortlisted"),
          activeJobOpenings: store.jobs.filter((job) => job.published && !job.filled).length,
        },
        recentApplications: applications.slice(0, 6).map(({ resumeDataBase64: _resumeData, ...application }) => application),
      });
    }

    const database = assertDatabaseReady();
    const [activeJobs] = await database.select({ total: count() }).from(careersJobsTable)
      .where(and(eq(careersJobsTable.published, true), eq(careersJobsTable.filled, false)));
    const statusCounts = await database.select({
      status: careerApplicationsTable.status,
      total: count(),
    }).from(careerApplicationsTable).groupBy(careerApplicationsTable.status);
    const statusTotal = (status: string) => statusCounts.find((item) => item.status === status)?.total ?? 0;
    const [totalApplications] = await database.select({ total: count() }).from(careerApplicationsTable);
    const recentApplications = await database.select({
      id: careerApplicationsTable.id,
      referenceNumber: careerApplicationsTable.referenceNumber,
      jobId: careerApplicationsTable.jobId,
      jobTitle: careerApplicationsTable.jobTitle,
      fullName: careerApplicationsTable.fullName,
      email: careerApplicationsTable.email,
      phone: careerApplicationsTable.phone,
      experience: careerApplicationsTable.experience,
      coverLetter: careerApplicationsTable.coverLetter,
      resumeOriginalName: careerApplicationsTable.resumeOriginalName,
      status: careerApplicationsTable.status,
      rejectionReason: careerApplicationsTable.rejectionReason,
      createdAt: careerApplicationsTable.createdAt,
    }).from(careerApplicationsTable).orderBy(desc(careerApplicationsTable.createdAt)).limit(6);
    return res.status(200).json({
      ok: true,
      stats: {
        totalJobApplications: totalApplications?.total ?? 0,
        newApplications: statusTotal("new"),
        reviewingApplications: statusTotal("reviewing"),
        shortlistedApplications: statusTotal("shortlisted"),
        activeJobOpenings: activeJobs?.total ?? 0,
      },
      recentApplications,
    });
  } catch (error) {
    return databaseUnavailable(res, error);
  }
});

router.get("/careers/jobs", async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (localCareersStore) {
    const store = readLocalCareersStore();
    return res.status(200).json({
      ok: true,
      jobs: store.jobs
        .filter((job) => job.published && !job.filled)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
    });
  }
  try {
    const database = assertDatabaseReady();
    const jobs = await database
      .select({
        id: careersJobsTable.id,
        title: careersJobsTable.title,
        department: careersJobsTable.department,
        location: careersJobsTable.location,
        employmentType: careersJobsTable.employmentType,
        experienceRequired: careersJobsTable.experienceRequired,
        summary: careersJobsTable.summary,
        description: careersJobsTable.description,
        requiredSkills: careersJobsTable.requiredSkills,
        published: careersJobsTable.published,
        filled: careersJobsTable.filled,
        createdAt: careersJobsTable.createdAt,
        updatedAt: careersJobsTable.updatedAt,
      })
      .from(careersJobsTable)
      .where(and(eq(careersJobsTable.published, true), eq(careersJobsTable.filled, false)))
      .orderBy(desc(careersJobsTable.createdAt));
    return res.status(200).json({ ok: true, jobs });
  } catch (error) {
    return databaseUnavailable(res, error);
  }
});

router.post("/careers/applications", handleResumeUpload, async (req, res) => {
  const suppliedIdempotencyKey = req.get("Idempotency-Key");
  if (suppliedIdempotencyKey && !z.string().uuid().safeParse(suppliedIdempotencyKey).success) {
    return res.status(400).json({ ok: false, message: "The submission key is invalid. Please retry the request." });
  }
  const idempotencyKey = suppliedIdempotencyKey ?? randomUUID();
  const parsed = applicationSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ ok: false, message: "Please provide valid application details.", errors: parsed.error.flatten() });
  }

  const resume = req.file;
  if (!resume) {
    return res.status(400).json({ ok: false, message: "A PDF, DOC, or DOCX resume is required." });
  }

  const extension = path.extname(resume.originalname).toLowerCase();
  if (!validResumeSignature(extension, resume.buffer)) {
    return res.status(400).json({ ok: false, message: "The uploaded file does not match its resume file type." });
  }

  const safeFilename = path.basename(resume.originalname).replace(/[^\w.-]/g, "_").slice(0, 120) || `resume${extension}`;
  if (localCareersStore) {
    const store = readLocalCareersStore();
    const existing = store.applications.find((application) => application.idempotencyKey === idempotencyKey);
    if (existing) {
      return res.status(200).json({
        ok: true,
        message: "Your application has already been received.",
        referenceNumber: existing.referenceNumber,
      });
    }
    const job = store.jobs.find((item) => item.id === parsed.data.jobId && item.published && !item.filled);
    if (!job) {
      return res.status(409).json({ ok: false, message: "This position is no longer accepting applications." });
    }
    const now = new Date().toISOString();
    const id = randomUUID();
    const referenceNumber = `AGI-TA-${new Date().getFullYear()}-${String(store.applications.length + 1).padStart(6, "0")}`;
    const adminState = readAdminState();
    const assignment = assignLocalRequest(adminState, "job_application", id);
    adminState.notifications.unshift({
      id: randomUUID(),
      userId: null,
      type: "new_career_application",
      title: "New job application",
      body: null,
      entityType: "career_application",
      entityId: id,
      readAt: null,
      createdAt: now,
    });
    if (assignment.assignedUserId) {
      adminState.notifications.unshift({
        id: randomUUID(),
        userId: assignment.assignedUserId,
        type: "assigned_request",
        title: "A new job application was assigned to you",
        body: parsed.data.fullName,
        entityType: "career_application",
        entityId: id,
        readAt: null,
        createdAt: now,
      });
    }
    writeAdminState(adminState);
    store.applications.push({
      id,
      referenceNumber,
      jobId: job.id,
      jobTitle: job.title,
      fullName: parsed.data.fullName,
      email: parsed.data.email,
      phone: parsed.data.phone,
      experience: parsed.data.experience,
      coverLetter: parsed.data.coverLetter || null,
      resumeOriginalName: safeFilename,
      resumeMimeType: allowedResumeMimeTypes[extension],
      resumeDataBase64: resume.buffer.toString("base64"),
      status: "new",
      departmentId: assignment.departmentId,
      assignedOfficeId: assignment.officeId,
      assignedUserId: assignment.assignedUserId,
      idempotencyKey,
      rejectionReason: null,
      statusHistory: [{ status: "new", rejectionReason: null, changedAt: now }],
      createdAt: now,
      updatedAt: now,
    });
    writeLocalCareersStore(store);
    return res.status(201).json({
      ok: true,
      message: "Your application has been received.",
      referenceNumber,
    });
  }
  try {
    const database = assertDatabaseReady();
    const [existing] = await database
      .select({ referenceNumber: careerApplicationsTable.referenceNumber })
      .from(careerApplicationsTable)
      .where(eq(careerApplicationsTable.idempotencyKey, idempotencyKey))
      .limit(1);
    if (existing) {
      return res.status(200).json({
        ok: true,
        message: "Your application has already been received.",
        referenceNumber: existing.referenceNumber,
      });
    }

    const [job] = await database
      .select({ id: careersJobsTable.id, title: careersJobsTable.title })
      .from(careersJobsTable)
      .where(and(
        eq(careersJobsTable.id, parsed.data.jobId),
        eq(careersJobsTable.published, true),
        eq(careersJobsTable.filled, false),
      ))
      .limit(1);
    if (!job) {
      return res.status(409).json({ ok: false, message: "This position is no longer accepting applications." });
    }

    const saveApplication = () => database.transaction(async (transaction) => {
      const assignment = await assignIncomingRequest(transaction, "job_application");
      const sequenceResult = await transaction.execute(sql`SELECT nextval('career_application_reference_seq') AS value`);
      const sequenceValue = Number(sequenceResult.rows[0]?.value);
      if (!Number.isSafeInteger(sequenceValue) || sequenceValue < 1) {
        throw new Error("Unable to allocate a career application reference number.");
      }
      const referenceNumber = `AGI-TA-${new Date().getFullYear()}-${String(sequenceValue).padStart(6, "0")}`;
      const [application] = await transaction
        .insert(careerApplicationsTable)
        .values({
          id: randomUUID(),
          jobId: job.id,
          jobTitle: job.title,
          fullName: parsed.data.fullName,
          email: parsed.data.email,
          phone: parsed.data.phone,
          experience: parsed.data.experience,
          coverLetter: parsed.data.coverLetter || null,
          resumeOriginalName: safeFilename,
          resumeMimeType: allowedResumeMimeTypes[extension],
          resumeData: resume.buffer,
          referenceNumber,
          idempotencyKey,
          departmentId: assignment.departmentId,
          assignedOfficeId: assignment.officeId,
          assignedUserId: assignment.assignedUserId,
        })
        .returning({ id: careerApplicationsTable.id, referenceNumber: careerApplicationsTable.referenceNumber });
      await recordIncomingRequestAssignment(transaction, "job_application", application.id, assignment);
      await transaction.insert(careerApplicationStatusHistoryTable).values({
        applicationId: application.id,
        previousStatus: null,
        newStatus: "new",
      });
      await transaction.insert(adminNotificationsTable).values({
        type: "new_career_application",
        title: "New job application",
        entityType: "career_application",
        entityId: application.id,
      });
      if (assignment.assignedUserId) {
        await transaction.insert(adminNotificationsTable).values({
          userId: assignment.assignedUserId,
          type: "assigned_request",
          title: "A new job application was assigned to you",
          body: parsed.data.fullName,
          entityType: "career_application",
          entityId: application.id,
        });
      }
      return application;
    });

    try {
      const application = await saveApplication();
      return res.status(201).json({
        ok: true,
        message: "Your application has been received.",
        referenceNumber: application.referenceNumber,
      });
    } catch (error) {
      const [duplicate] = await database
        .select({ referenceNumber: careerApplicationsTable.referenceNumber })
        .from(careerApplicationsTable)
        .where(eq(careerApplicationsTable.idempotencyKey, idempotencyKey))
        .limit(1);
      if (duplicate) {
        return res.status(200).json({
          ok: true,
          message: "Your application has already been received.",
          referenceNumber: duplicate.referenceNumber,
        });
      }
      throw error;
    }
  } catch (error) {
    return databaseUnavailable(res, error);
  }
});

router.get("/admin/careers/jobs", requireCareersSessionOrToken, async (_req, res) => {
  if (res.locals.adminUser && !careersUserCan(res, "careers.view")) {
    return res.status(403).json({ ok: false, message: "You do not have permission to view careers administration." });
  }
  res.setHeader("Cache-Control", "no-store");
  if (localCareersStore) {
    const store = readLocalCareersStore();
    return res.status(200).json({
      ok: true,
      jobs: store.jobs.sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
    });
  }
  try {
    const database = assertDatabaseReady();
    const jobs = await database.select().from(careersJobsTable).orderBy(desc(careersJobsTable.createdAt));
    return res.status(200).json({ ok: true, jobs });
  } catch (error) {
    return databaseUnavailable(res, error);
  }
});

router.post("/admin/careers/jobs", requireCareersSessionOrToken, async (req, res) => {
  if (res.locals.adminUser && !careersUserCan(res, "careers.create")) {
    return res.status(403).json({ ok: false, message: "You do not have permission to create job openings." });
  }
  const parsed = createJobSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ ok: false, message: "Please provide valid job details.", errors: parsed.error.flatten() });
  }

  if (localCareersStore) {
    const store = readLocalCareersStore();
    const now = new Date().toISOString();
    const job: LocalCareerJob = { ...parsed.data, id: randomUUID(), createdAt: now, updatedAt: now };
    store.jobs.push(job);
    writeLocalCareersStore(store);
    return res.status(201).json({ ok: true, job });
  }
  try {
    const database = assertDatabaseReady();
    const [job] = await database
      .insert(careersJobsTable)
      .values({ ...parsed.data, id: randomUUID() })
      .returning();
    return res.status(201).json({ ok: true, job });
  } catch (error) {
    return databaseUnavailable(res, error);
  }
});

router.patch("/admin/careers/jobs/:id", requireCareersSessionOrToken, async (req, res) => {
  if (res.locals.adminUser && !careersUserCan(res, "careers.edit") && !careersUserCan(res, "careers.publish")) {
    return res.status(403).json({ ok: false, message: "You do not have permission to edit job openings." });
  }
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = updateJobSchema.safeParse(req.body ?? {});
  if (!id.success || !parsed.success) {
    return res.status(400).json({ ok: false, message: "Please provide a valid job ID and at least one valid job field." });
  }

  if (localCareersStore) {
    const store = readLocalCareersStore();
    const index = store.jobs.findIndex((job) => job.id === id.data);
    if (index < 0) return res.status(404).json({ ok: false, message: "Job opening not found." });
    const job = { ...store.jobs[index], ...parsed.data, updatedAt: new Date().toISOString() };
    store.jobs[index] = job;
    writeLocalCareersStore(store);
    return res.status(200).json({ ok: true, job });
  }
  try {
    const database = assertDatabaseReady();
    const [job] = await database
      .update(careersJobsTable)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(careersJobsTable.id, id.data))
      .returning();
    if (!job) return res.status(404).json({ ok: false, message: "Job opening not found." });
    return res.status(200).json({ ok: true, job });
  } catch (error) {
    return databaseUnavailable(res, error);
  }
});

router.delete("/admin/careers/jobs/:id", requireCareersSessionOrToken, async (req, res) => {
  if (res.locals.adminUser && !careersUserCan(res, "careers.close")) {
    return res.status(403).json({ ok: false, message: "You do not have permission to close or delete job openings." });
  }
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ ok: false, message: "Please provide a valid job ID." });

  if (localCareersStore) {
    const store = readLocalCareersStore();
    const index = store.jobs.findIndex((job) => job.id === id.data);
    if (index < 0) return res.status(404).json({ ok: false, message: "Job opening not found." });
    store.jobs.splice(index, 1);
    writeLocalCareersStore(store);
    return res.status(200).json({ ok: true, message: "Job opening deleted." });
  }
  try {
    const database = assertDatabaseReady();
    const [job] = await database
      .delete(careersJobsTable)
      .where(eq(careersJobsTable.id, id.data))
      .returning({ id: careersJobsTable.id });
    if (!job) return res.status(404).json({ ok: false, message: "Job opening not found." });
    return res.status(200).json({ ok: true, message: "Job opening deleted." });
  } catch (error) {
    return databaseUnavailable(res, error);
  }
});

router.get("/admin/careers/applications", requireCareersSessionOrToken, async (req, res) => {
  if (res.locals.adminUser && !careersUserCan(res, "applications.view")) {
    return res.status(403).json({ ok: false, message: "You do not have permission to view applications." });
  }
  res.setHeader("Cache-Control", "no-store");
  const parsed = z.object({
    offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
    status: z.enum(["all", "new", "reviewing", "shortlisted", "rejected", "hired"]).default("all"),
    jobId: z.string().uuid().optional(),
  }).safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ ok: false, message: "Invalid application filters." });
  const { offset, status, jobId } = parsed.data;

  if (localCareersStore) {
    const store = readLocalCareersStore();
    const filteredApplications = store.applications
      .filter((application) =>
        (status === "all" || application.status === status) &&
        (!jobId || application.jobId === jobId),
      )
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    const applications = filteredApplications
      .slice(offset, offset + 100)
      .map(({ resumeDataBase64: _resumeData, ...application }) => application);
    return res.status(200).json({
      ok: true,
      applications,
      total: filteredApplications.length,
      hasMore: offset + applications.length < filteredApplications.length,
    });
  }
  try {
    const database = assertDatabaseReady();
    const pageSize = 100;
    const conditions = [
      ...(status === "all" ? [] : [eq(careerApplicationsTable.status, status)]),
      ...(jobId ? [eq(careerApplicationsTable.jobId, jobId)] : []),
    ];
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const [applicationsWithExtra, [totalCount]] = await Promise.all([
      database
      .select({
        id: careerApplicationsTable.id,
        referenceNumber: careerApplicationsTable.referenceNumber,
        jobId: careerApplicationsTable.jobId,
        jobTitle: careerApplicationsTable.jobTitle,
        fullName: careerApplicationsTable.fullName,
        email: careerApplicationsTable.email,
        phone: careerApplicationsTable.phone,
        experience: careerApplicationsTable.experience,
        coverLetter: careerApplicationsTable.coverLetter,
        resumeOriginalName: careerApplicationsTable.resumeOriginalName,
        status: careerApplicationsTable.status,
        rejectionReason: careerApplicationsTable.rejectionReason,
        createdAt: careerApplicationsTable.createdAt,
      })
      .from(careerApplicationsTable)
      .where(whereClause)
      .orderBy(desc(careerApplicationsTable.createdAt))
      .limit(pageSize + 1)
      .offset(offset),
      database.select({ total: count() }).from(careerApplicationsTable).where(whereClause),
    ]);
    const hasMore = applicationsWithExtra.length > pageSize;
    return res.status(200).json({
      ok: true,
      applications: applicationsWithExtra.slice(0, pageSize),
      total: totalCount?.total ?? 0,
      hasMore,
    });
  } catch (error) {
    return databaseUnavailable(res, error);
  }
});

router.patch("/admin/careers/applications/:id", requireCareersSessionOrToken, async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = applicationStatusSchema.safeParse(req.body ?? {});
  if (!id.success || !parsed.success) {
    return res.status(400).json({ ok: false, message: "Please provide a valid application ID and status." });
  }
  if (res.locals.adminUser) {
    const requiredPermission = parsed.data.status === "rejected"
      ? "applications.reject"
      : parsed.data.status === "shortlisted"
        ? "applications.shortlist"
        : "applications.edit";
    if (!careersUserCan(res, requiredPermission)) {
      return res.status(403).json({ ok: false, message: "You do not have permission to change this application status." });
    }
  }

  if (localCareersStore) {
    const store = readLocalCareersStore();
    const index = store.applications.findIndex((application) => application.id === id.data);
    if (index < 0) return res.status(404).json({ ok: false, message: "Application not found." });
    store.applications[index] = {
      ...store.applications[index],
      status: parsed.data.status,
      rejectionReason: parsed.data.rejectionReason ?? null,
      statusHistory: [
        ...(store.applications[index].statusHistory ?? []),
        {
          status: parsed.data.status,
          rejectionReason: parsed.data.rejectionReason ?? null,
          changedAt: new Date().toISOString(),
        },
      ],
      updatedAt: new Date().toISOString(),
    };
    writeLocalCareersStore(store);
    return res.status(200).json({
      ok: true,
      application: { id: id.data, status: parsed.data.status },
    });
  }
  try {
    const database = assertDatabaseReady();
    const application = await database.transaction(async (transaction) => {
      const [previous] = await transaction
        .select({
          id: careerApplicationsTable.id,
          status: careerApplicationsTable.status,
          rejectionReason: careerApplicationsTable.rejectionReason,
        })
        .from(careerApplicationsTable)
        .where(eq(careerApplicationsTable.id, id.data))
        .limit(1);
      if (!previous) return null;
      const [updated] = await transaction
        .update(careerApplicationsTable)
        .set({
          status: parsed.data.status,
          rejectionReason: parsed.data.rejectionReason ?? null,
          updatedAt: new Date(),
        })
        .where(eq(careerApplicationsTable.id, id.data))
        .returning({ id: careerApplicationsTable.id, status: careerApplicationsTable.status });
      if (previous.status !== updated.status || previous.rejectionReason !== (parsed.data.rejectionReason ?? null)) {
        await transaction.insert(careerApplicationStatusHistoryTable).values({
          applicationId: updated.id,
          previousStatus: previous.status,
          newStatus: updated.status,
          rejectionReason: parsed.data.rejectionReason ?? null,
        });
      }
      return updated;
    });
    if (!application) return res.status(404).json({ ok: false, message: "Application not found." });
    return res.status(200).json({ ok: true, application });
  } catch (error) {
    return databaseUnavailable(res, error);
  }
});

router.get("/admin/careers/applications/:id/history", requireCareersSessionOrToken, async (req, res) => {
  if (res.locals.adminUser && !careersUserCan(res, "applications.view")) {
    return res.status(403).json({ ok: false, message: "You do not have permission to view applications." });
  }
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ ok: false, message: "Please provide a valid application ID." });

  if (localCareersStore) {
    const application = readLocalCareersStore().applications.find((item) => item.id === id.data);
    if (!application) return res.status(404).json({ ok: false, message: "Application not found." });
    return res.status(200).json({ ok: true, history: application.statusHistory ?? [] });
  }
  try {
    const history = await assertDatabaseReady()
      .select({
        previousStatus: careerApplicationStatusHistoryTable.previousStatus,
        status: careerApplicationStatusHistoryTable.newStatus,
        rejectionReason: careerApplicationStatusHistoryTable.rejectionReason,
        changedAt: careerApplicationStatusHistoryTable.createdAt,
      })
      .from(careerApplicationStatusHistoryTable)
      .where(eq(careerApplicationStatusHistoryTable.applicationId, id.data))
      .orderBy(desc(careerApplicationStatusHistoryTable.createdAt));
    return res.status(200).json({ ok: true, history });
  } catch (error) {
    return databaseUnavailable(res, error);
  }
});

router.get("/admin/careers/applications/:id/resume", requireCareersSessionOrToken, async (req, res) => {
  if (res.locals.adminUser && !careersUserCan(res, "applications.view")) {
    return res.status(403).json({ ok: false, message: "You do not have permission to view applications." });
  }
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ ok: false, message: "Please provide a valid application ID." });

  if (localCareersStore) {
    const application = readLocalCareersStore().applications.find((item) => item.id === id.data);
    if (!application) return res.status(404).json({ ok: false, message: "Application or resume not found." });
    res.setHeader("Content-Type", application.resumeMimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${application.resumeOriginalName}"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.status(200).send(Buffer.from(application.resumeDataBase64, "base64"));
  }
  try {
    const database = assertDatabaseReady();
    const [application] = await database
      .select({
        resumeData: careerApplicationsTable.resumeData,
        resumeMimeType: careerApplicationsTable.resumeMimeType,
        resumeOriginalName: careerApplicationsTable.resumeOriginalName,
      })
      .from(careerApplicationsTable)
      .where(eq(careerApplicationsTable.id, id.data))
      .limit(1);
    if (!application) return res.status(404).json({ ok: false, message: "Application or resume not found." });
    res.setHeader("Content-Type", application.resumeMimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${application.resumeOriginalName}"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.status(200).send(application.resumeData);
  } catch (error) {
    return databaseUnavailable(res, error);
  }
});

export default router;
