import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { and, asc, count, desc, eq, gte, inArray, isNull, lte, or, type SQL } from "drizzle-orm";
import { Router, type Request, type RequestHandler } from "express";
import { z } from "zod";
import {
  activityLogsTable,
  assertDatabaseReady,
  careerApplicationStatusHistoryTable,
  careerApplicationsTable,
  careersJobsTable,
  contactLeadsTable,
  db,
  departmentsTable,
  adminNotificationsTable,
  adminSettingsTable,
  leadFollowUpsTable,
  leadInteractionsTable,
  leadScoreHistoryTable,
  officesTable,
  quoteRequestsTable,
  requestAssignmentHistoryTable,
  requestRoutingRulesTable,
  usersTable,
} from "@workspace/db";
import { logger } from "../lib/logger";
import {
  bootstrapAdminAccount,
  AdminAccountActivationRequiredError,
  careersLoginLockoutSeconds,
  clearCareersLoginFailures,
  clearAdminSession,
  claimSuperAdmin,
  changeAdminPassword,
  createAdminAccessToken,
  createAdminManagedToken,
  createAdminUser,
  createAdminRole,
  createAdminSessionToken,
  DuplicateAdminEmailError,
  deleteAdminRole,
  DuplicateEmployeeIdError,
  listAdminAccessTokens,
  listAdminPasswordResets,
  LastActiveAdminError,
  listAdminRoles,
  issueAdminSession,
  issueCareersSessionCookie,
  inspectAdminManagedToken,
  hashCareersLoginClient,
  recordAdminAccessTokenFailure,
  recordCareersLoginFailure,
  listAdminUsers,
  loginAdminAccount,
  loginSuperAdminAccount,
  ProtectedSuperAdminError,
  resetAdminPassword,
  redeemAdminManagedToken,
  rotateAdminAccessToken,
  requireAdminSession,
  requirePermission,
  requireSuperAdminRole,
  resolveCareersSession,
  updateAdminRole,
  revokeAdminManagedToken,
  revokeAdminAccessToken,
  signOutAdmin,
  updateAdminUser,
  validBootstrapToken,
  adminRoleExists,
  verifyAdminPassword,
  type AdminIdentity,
} from "../lib/admin-auth";
import { verifySuperAdminCaptcha } from "../lib/turnstile";
import { createLoginCaptcha, verifyLoginCaptcha } from "../lib/login-captcha";
import {
  localAdminStorageEnabled,
  readAdminState,
  writeAdminState,
  type StoredFollowUp,
  type StoredLead,
  type StoredDepartment,
  type StoredRequestRoutingRule,
} from "../lib/admin-store";
import {
  countOpenWebsiteErrors,
  countWebsiteErrorsSince,
  getMaintenanceHistory,
  getMaintenanceSettings,
  getWebsiteSeoPages,
  listWebsiteErrors,
  publicWebsiteSeoPaths,
  resolveWebsiteError,
  setMaintenanceSettings,
  setWebsiteSeoPages,
} from "../lib/website-system";
import { defaultLeadScoreWeights, validLeadScoreWeights } from "../lib/lead-scoring";
import { availableAdminPermissions } from "../lib/admin-rbac";
import {
  createEnquiryReportWorkbook,
  enquiryReportTypeLabels,
  matchesEnquiryReportFilters,
  parseEnquiryReportFilters,
  type EnquiryReportRecord,
  type EnquiryReportType,
} from "../lib/enquiry-reports";

const router = Router();
const shippingStatuses = [
  "New", "Contacted", "Follow-up Required", "Quotation in Progress",
  "Quotation Sent", "Negotiation", "Converted", "Lost",
] as const;
const franchiseStatuses = [
  "New", "Under Review", "Contacted", "Follow-up Required",
  "Site Assessment", "Approved", "Rejected", "On Hold",
] as const;
const websiteSeoSchema = z.object({
  pages: z.record(z.string(), z.object({
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().min(10).max(320),
  }).strict()),
}).strict().superRefine(({ pages }, context) => {
  const paths = Object.keys(pages);
  if (paths.length !== publicWebsiteSeoPaths.length || publicWebsiteSeoPaths.some((path) => !Object.hasOwn(pages, path))) {
    context.addIssue({ code: "custom", message: "SEO metadata must include exactly the supported public pages." });
  }
  if (paths.some((path) => !publicWebsiteSeoPaths.some((supportedPath) => supportedPath === path))) {
    context.addIssue({ code: "custom", message: "SEO metadata includes an unsupported page path." });
  }
});
const adminBootstrapSchema = z.object({
  token: z.string().min(1).max(1024),
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(200),
}).strict();
const adminLoginSchema = z.object({
  email: z.string().trim().min(2).max(254).optional(),
  identifier: z.string().trim().min(2).max(254).optional(),
  password: z.string().min(1).max(200),
  captchaId: z.string().min(1).max(64),
  captchaAnswer: z.string().trim().min(1).max(2),
}).strict().refine((value) => Boolean(value.email) !== Boolean(value.identifier));
const managedTokenPurposeSchema = z.enum(["account_activation", "password_reset", "temporary_access"]);
const superAdminLoginSchema = z.object({
  identifier: z.string().trim().min(2).max(254),
  password: z.string().min(1).max(200),
  captchaToken: z.string().min(1).max(2048),
}).strict();
const newUserSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(200),
  role: z.enum(["admin", "staff"]),
  adminRoleKey: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/).optional(),
  employeeId: z.string().trim().min(2).max(80).optional().nullable(),
  department: z.string().trim().max(120).optional().nullable(),
  departmentId: z.string().uuid().optional().nullable(),
  officeId: z.string().uuid().optional().nullable(),
  designation: z.string().trim().max(120).optional().nullable(),
  mobile: z.string().trim().max(25).optional().nullable(),
}).strict();
const updateUserSchema = z.object({
  role: z.enum(["admin", "staff"]).optional(),
  status: z.enum(["active", "disabled", "deleted"]).optional(),
  adminRoleKey: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/).optional(),
  name: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().email().max(254).optional(),
  employeeId: z.string().trim().min(2).max(80).optional().nullable(),
  department: z.string().trim().max(120).optional().nullable(),
  departmentId: z.string().uuid().optional().nullable(),
  officeId: z.string().uuid().optional().nullable(),
  designation: z.string().trim().max(120).optional().nullable(),
  mobile: z.string().trim().max(25).optional().nullable(),
}).strict().refine((value) => Object.keys(value).length > 0);
const departmentSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).optional().nullable(),
}).strict();
const departmentUpdateSchema = departmentSchema.partial().extend({
  status: z.enum(["active", "inactive"]).optional(),
}).strict().refine((value) => Object.keys(value).length > 0);
const requestRoutingRuleSchema = z.object({
  departmentId: z.string().uuid(),
  officeId: z.string().uuid().nullable(),
  assignmentMode: z.enum(["manual", "automatic"]),
  assignmentStrategy: z.enum(["round_robin", "least_workload", "designated_employee"]),
  eligibleUserIds: z.array(z.string().uuid()).max(250),
  designatedUserId: z.string().uuid().nullable(),
  active: z.boolean(),
}).strict();
const adminRoleSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
  name: z.string().trim().min(2).max(80),
  permissions: z.array(z.string().min(3).max(80)).max(100),
}).strict();
const updateAdminRoleSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  permissions: z.array(z.string().min(3).max(80)).max(100).optional(),
}).strict().refine((value) => Object.keys(value).length > 0);
const hrApplicationStatusSchema = z.object({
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
const officeSchema = z.object({
  branchCode: z.string().trim().max(20).optional().nullable(),
  name: z.string().trim().min(2).max(160),
  franchisee: z.string().trim().max(160).optional().nullable(),
  address: z.string().trim().min(5).max(1000),
  state: z.string().trim().min(2).max(100),
  city: z.string().trim().min(2).max(100),
  area: z.string().trim().min(2).max(160),
  pincode: z.string().trim().min(3).max(12),
  phone: z.string().trim().max(25).optional().nullable(),
  landline: z.string().trim().max(25).optional().nullable(),
  email: z.string().trim().email().max(254).optional().nullable().or(z.literal("")),
  mapLink: z.string().trim().url().max(1000).optional().nullable().or(z.literal("")),
  businessHours: z.string().trim().max(200).optional().nullable(),
  latitude: z.string().trim().max(40).optional().nullable(),
  longitude: z.string().trim().max(40).optional().nullable(),
  published: z.boolean().default(false),
}).strict();
const legacyOfficeSchema = z.object({
  code: z.string().trim().min(1).max(20),
  area: z.string().trim().min(2).max(160),
  franchisee: z.string().trim().max(160),
  landline: z.string().trim().max(25).optional().nullable(),
  mobile: z.string().trim().max(25).optional().nullable(),
  address: z.string().trim().min(5).max(1000),
  map_link: z.string().trim().url().max(1000).optional().nullable(),
}).strict();
const maintenanceSchema = z.object({
  enabled: z.boolean(),
  message: z.string().trim().max(500).optional().default(""),
  durationMinutes: z.number().int().min(5).max(10080).nullable().optional().default(null),
  contactInfo: z.string().trim().max(200).nullable().optional().default(null),
  currentPassword: z.string().min(1).max(200),
}).strict().refine((value) => !value.enabled || value.message.length >= 10);

function currentAdmin(res: import("express").Response) {
  return res.locals.adminUser as AdminIdentity;
}

const requireSameOriginTokenRedemption: RequestHandler = (req, res, next) => {
  const origin = req.get("origin");
  const expectedOrigin = `${req.protocol}://${req.get("host")}`;
  const allowedOrigins = (process.env.CORS_ORIGIN ?? "http://localhost:19167,http://localhost:5173")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (!origin || (origin !== expectedOrigin && !allowedOrigins.includes(origin)) ||
    req.get("sec-fetch-site") === "cross-site") {
    return res.status(403).json({ ok: false, message: "The token request origin could not be verified." });
  }
  return next();
};

function canAccess(user: AdminIdentity, permission: string) {
  return user.isSuperAdmin || user.permissions.includes("*") || user.permissions.includes(permission);
}

function assignedRequestsOnly(user: AdminIdentity) {
  return canAccess(user, "requests.assigned.view") &&
    !canAccess(user, "shipping.view") &&
    !canAccess(user, "franchise.view");
}

function canViewCareerApplication(user: AdminIdentity, assignedUserId: string | null | undefined) {
  return canAccess(user, "applications.view") ||
    (canAccess(user, "applications.assigned.view") && assignedUserId === user.id);
}

async function countOpenAssignedRequests(userId: string) {
  const leads = (await loadStoredLeads()).filter((lead) =>
    lead.assignedUserId === userId &&
    (lead.type === "shipping"
      ? !["Converted", "Lost"].includes(lead.status)
      : !["Approved", "Rejected"].includes(lead.status)),
  );
  let applications: Array<{ status: string }> = [];
  if (localAdminStorageEnabled) {
    const careersPath = path.resolve(process.cwd(), "artifacts", "careers-store.json");
    try {
      const value = JSON.parse(await fs.readFile(careersPath, "utf8")) as {
        applications?: Array<{ assignedUserId?: string | null; status: string }>;
      };
      applications = (value.applications ?? []).filter((item) =>
        item.assignedUserId === userId && !["hired", "rejected"].includes(item.status),
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  } else {
    applications = (await assertDatabaseReady().select({ status: careerApplicationsTable.status })
      .from(careerApplicationsTable)
      .where(eq(careerApplicationsTable.assignedUserId, userId)))
      .filter((item) => !["hired", "rejected"].includes(item.status));
  }
  return leads.length + applications.length;
}

const requireAdminOrCareersSession: RequestHandler = (req, res, next) => {
  if (req.get("X-HR-Portal") !== "1") {
    requireAdminSession(req, res, next);
    return;
  }
  const sessionToken = typeof req.cookies?.agi_careers_session === "string"
    ? req.cookies.agi_careers_session
    : "";
  if (!sessionToken) {
    res.status(401).json({ ok: false, message: "An active HR session is required." });
    return;
  }
  void resolveCareersSession(sessionToken).then((user) => {
    if (!user) {
      res.status(401).json({ ok: false, message: "The HR session has expired. Sign in again." });
      return;
    }
    res.locals.adminUser = user;
    next();
  }).catch((error: unknown) => {
    logger.error({ error }, "HR portal session could not be validated");
    res.status(503).json({ ok: false, message: "Unable to validate the HR session." });
  });
};

async function recordAdminAudit(
  userId: string,
  action: string,
  entityType: string,
  entityId: string | null,
  description: string,
) {
  const createdAt = new Date().toISOString();
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    state.activity.unshift({
      id: randomUUID(), userId, action, entityType, entityId, description, createdAt,
      result: "success",
    });
    writeAdminState(state);
    return;
  }
  await assertDatabaseReady().insert(activityLogsTable).values({
    userId, action, entityType, entityId, description, result: "success",
  });
}

async function listAdminActivity(limit: number) {
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    const userNames = new Map(state.users.map((user) => [user.id, user.name]));
    return state.activity.slice(0, limit).map((item) => ({
      ...item,
      userName: item.userId ? userNames.get(item.userId) ?? "Former administrator" : "System",
      result: item.result ?? "success",
    }));
  }
  const rows = await assertDatabaseReady().select({
    id: activityLogsTable.id,
    userId: activityLogsTable.userId,
    userName: usersTable.name,
    action: activityLogsTable.action,
    entityType: activityLogsTable.entityType,
    entityId: activityLogsTable.entityId,
    description: activityLogsTable.description,
    result: activityLogsTable.result,
    createdAt: activityLogsTable.createdAt,
  }).from(activityLogsTable)
    .leftJoin(usersTable, eq(activityLogsTable.userId, usersTable.id))
    .orderBy(desc(activityLogsTable.createdAt)).limit(limit);
  return rows.map((row) => ({
    ...row,
    userName: row.userName ?? "System",
    createdAt: row.createdAt.toISOString(),
  }));
}

function statusForType(type: "shipping" | "franchise", status: string) {
  return (type === "shipping" ? shippingStatuses : franchiseStatuses).includes(status as never);
}

function leadTypeFrom(value: unknown): "shipping" | "franchise" | null {
  return value === "shipping" || value === "franchise" ? value : null;
}

function managedTokenClientHash(req: Request) {
  return hashCareersLoginClient(`managed-token:${req.ip ?? req.socket.remoteAddress ?? "unknown"}`);
}

router.post("/admin/auth/bootstrap", async (req, res) => {
  const parsed = adminBootstrapSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ ok: false, message: "Provide a name, valid email, password of at least 12 characters, and the bootstrap token." });
  }
  try {
    const result = await bootstrapAdminAccount(parsed.data);
    if (result.userId) issueAdminSession(res, createAdminSessionToken(result.userId));
    return res.status(result.status).json(result.body);
  } catch (error) {
    logger.error({ error }, "Admin bootstrap failed");
    return res.status(503).json({ ok: false, message: "Admin account setup is unavailable. Check storage configuration." });
  }
});

router.get("/admin/auth/bootstrap-status", async (_req, res) => {
  try {
    const hasAdmin = localAdminStorageEnabled
      ? readAdminState().users.some((user) => user.role === "admin")
      : (await assertDatabaseReady().select({ id: usersTable.id }).from(usersTable)
          .where(eq(usersTable.role, "admin")).limit(1)).length > 0;
    return res.status(200).json({ ok: true, needsBootstrap: !hasAdmin });
  } catch (error) {
    logger.error({ error }, "Admin bootstrap status could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to check admin setup status." });
  }
});

router.get("/admin/auth/captcha", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const scope = z.enum(["business", "hr"]).safeParse(req.query.scope);
  if (!scope.success) return res.status(400).json({ ok: false, message: "A valid login CAPTCHA scope is required." });
  return res.status(200).json({ ok: true, ...createLoginCaptcha(scope.data) });
});

router.post("/admin/auth/login", async (req, res) => {
  const parsed = adminLoginSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ ok: false, message: "Enter a valid email address or User ID, password, and CAPTCHA answer." });
  }
  if (!verifyLoginCaptcha(parsed.data.captchaId, parsed.data.captchaAnswer, "business")) {
    return res.status(400).json({ ok: false, message: "The CAPTCHA answer is incorrect or expired. Complete a new challenge." });
  }
  try {
    const result = await loginAdminAccount(parsed.data.identifier ?? parsed.data.email!, parsed.data.password);
    if (!result) return res.status(401).json({ ok: false, message: "User ID/email or password is incorrect." });
    issueAdminSession(res, result.token);
    return res.status(200).json({ ok: true, user: result.user });
  } catch (error) {
    if (error instanceof AdminAccountActivationRequiredError) {
      return res.status(403).json({
        ok: false,
        code: "ACCOUNT_ACTIVATION_REQUIRED",
        message: "Your account is not activated. Contact the Super Admin for an activation key before signing in.",
      });
    }
    logger.error({ error }, "Admin login failed");
    return res.status(503).json({ ok: false, message: "Admin authentication is unavailable. Check storage configuration." });
  }
});

router.post("/admin/auth/super-admin/login", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (process.env.NODE_ENV === "production" && !req.secure) {
    return res.status(426).json({ ok: false, message: "Super Admin sign-in requires HTTPS." });
  }

  const parsed = superAdminLoginSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ ok: false, message: "Enter your email or User ID, password, and complete the security check." });
  }

  try {
    const captcha = await verifySuperAdminCaptcha(parsed.data.captchaToken, req.ip);
    if (captcha === "unavailable") {
      return res.status(503).json({ ok: false, message: "The security check is temporarily unavailable. Please try again later." });
    }
    if (captcha !== "valid") {
      return res.status(400).json({ ok: false, message: "The security check could not be verified. Complete a new challenge and try again." });
    }

    const result = await loginSuperAdminAccount(parsed.data.identifier, parsed.data.password);
    if (!result) {
      return res.status(401).json({ ok: false, message: "Sign-in failed. Check your credentials and complete a new security check." });
    }
    issueAdminSession(res, result.token);
    return res.status(200).json({ ok: true });
  } catch (error) {
    logger.error({ error }, "Super Admin login failed");
    return res.status(503).json({ ok: false, message: "Super Admin authentication is temporarily unavailable." });
  }
});

router.post("/admin/auth/logout", requireAdminSession, async (_req, res) => {
  try {
    await signOutAdmin(currentAdmin(res));
    clearAdminSession(res);
    return res.status(200).json({ ok: true });
  } catch (error) {
    logger.error({ error }, "Admin logout failed");
    return res.status(500).json({ ok: false, message: "Unable to complete sign out." });
  }
});

router.get("/admin/auth/me", requireAdminSession, (_req, res) => {
  return res.status(200).json({ ok: true, user: currentAdmin(res) });
});

router.patch("/admin/auth/profile", requireAdminSession, async (req, res) => {
  if (["hr_manager", "hr_executive"].includes(currentAdmin(res).adminRoleKey)) {
    return res.status(403).json({ ok: false, message: "HR accounts cannot update profile or administrative data." });
  }
  const parsed = z.object({
    name: z.string().trim().min(2).max(120).optional(),
    employeeId: z.string().trim().min(2).max(80).optional().nullable(),
    department: z.string().trim().max(120).optional().nullable(),
    designation: z.string().trim().max(120).optional().nullable(),
    mobile: z.string().trim().max(25).optional().nullable(),
  }).strict().refine((value) => Object.keys(value).length > 0).safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ ok: false, message: "Provide at least one valid profile field." });
  try {
    const user = await updateAdminUser(currentAdmin(res).id, parsed.data);
    if (!user) return res.status(404).json({ ok: false, message: "Admin account not found." });
    issueAdminSession(res, createAdminSessionToken(user.id, user.sessionVersion));
    return res.status(200).json({ ok: true, user });
  } catch (error) {
    if (error instanceof DuplicateEmployeeIdError) {
      return res.status(409).json({ ok: false, message: error.message });
    }
    logger.error({ error }, "Admin profile could not be updated");
    return res.status(503).json({ ok: false, message: "Unable to update your profile." });
  }
});

router.post("/admin/auth/password", requireAdminSession, async (req, res) => {
  const parsed = z.object({
    currentPassword: z.string().min(1).max(200),
    newPassword: z.string().min(12).max(200),
  }).strict().safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ ok: false, message: "Enter the current password and a new password of at least 12 characters." });
  try {
    const sessionVersion = await changeAdminPassword(currentAdmin(res).id, parsed.data.currentPassword, parsed.data.newPassword);
    if (sessionVersion === null) return res.status(401).json({ ok: false, message: "Current password is incorrect." });
    const user = currentAdmin(res);
    issueAdminSession(res, createAdminSessionToken(user.id, sessionVersion));
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      state.activity.unshift({
        id: randomUUID(), userId: user.id, action: "admin.password.changed",
        entityType: "admin", entityId: user.id, description: "Admin password changed.", createdAt: new Date().toISOString(),
      });

      writeAdminState(state);
    } else {
      await assertDatabaseReady().insert(activityLogsTable).values({
        userId: user.id, action: "admin.password.changed", entityType: "admin",
        entityId: user.id, description: "Admin password changed.",
      });
    }
    return res.status(200).json({ ok: true });
  } catch (error) {
    if (error instanceof AdminAccountActivationRequiredError) {
      return res.status(403).json({
        ok: false,
        code: "ACCOUNT_ACTIVATION_REQUIRED",
        message: "Your account is not activated. Contact the Super Admin for an activation key before signing in.",
      });
    }
    logger.error({ error }, "Admin password could not be changed");
    return res.status(503).json({ ok: false, message: "Unable to change your password." });
  }
});

router.get("/admin/password-resets", requireAdminSession, requireSuperAdminRole, async (_req, res) => {
  try {
    return res.status(200).json({ ok: true, resets: await listAdminPasswordResets() });
  } catch (error) {
    logger.error({ error }, "Admin password reset history could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load password reset history." });
  }
});

router.post("/admin/password-resets", requireAdminSession, requireSuperAdminRole, async (req, res) => {
  const parsed = z.object({
    targetUserId: z.string().uuid(),
    newPassword: z.string().min(12).max(200),
    confirmPassword: z.string().min(12).max(200),
    reason: z.string().trim().min(3).max(500),
  }).strict().safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ ok: false, message: "Provide a target user, matching passwords of at least 12 characters, and a reset reason." });
  if (parsed.data.newPassword !== parsed.data.confirmPassword) {
    return res.status(400).json({ ok: false, message: "New passwords do not match." });
  }
  const actor = currentAdmin(res);
  try {
    const result = await resetAdminPassword({
      targetUserId: parsed.data.targetUserId,
      newPassword: parsed.data.newPassword,
      initiatedByUserId: actor.id,
      reason: parsed.data.reason,
    });
    if (!result) return res.status(404).json({ ok: false, message: "Admin user not found." });
    return res.status(201).json({ ok: true, reset: result.reset });
  } catch (error) {
    logger.error({ error }, "Admin password reset failed");
    return res.status(503).json({ ok: false, message: "Unable to reset this admin password." });
  }
});

router.get("/admin/access-tokens", requireAdminSession, requireSuperAdminRole, async (_req, res) => {
  try {
    return res.status(200).json({ ok: true, tokens: await listAdminAccessTokens() });
  } catch (error) {
    logger.error({ error }, "Admin API tokens could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load API tokens." });
  }
});

router.post("/admin/access-tokens", requireAdminSession, requireSuperAdminRole, async (req, res) => {
  const parsed = z.object({
    userId: z.string().uuid(),
    currentPassword: z.string().min(1).max(200),
    name: z.string().trim().min(2).max(100),
    permissions: z.array(z.string().min(3).max(80)).min(1).max(50),
    expiresAt: z.string().datetime(),
  }).strict().safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ ok: false, message: "Provide a user, token name, permissions, expiration, and your current password." });
  const actor = currentAdmin(res);
  try {
    if (!await verifyAdminPassword(actor.id, parsed.data.currentPassword)) {
      await recordAdminAudit(actor.id, "admin.api_token.reauth_failed", "admin_api_token", parsed.data.userId, "API token creation denied after failed re-authentication.");
      return res.status(401).json({ ok: false, message: "Current password is incorrect." });
    }
    const result = await createAdminAccessToken({
      userId: parsed.data.userId,
      createdByUserId: actor.id,
      name: parsed.data.name,
      permissions: parsed.data.permissions,
      expiresAt: parsed.data.expiresAt,
    });
    if (!result) {
      return res.status(400).json({
        ok: false,
        message: "The account must be active and non-Super Admin, all selected permissions must match its role, and the expiry must be in the future.",
      });
    }
    return res.status(201).json({ ok: true, ...result });
  } catch (error) {
    logger.error({ error }, "Admin API token could not be created");
    return res.status(503).json({ ok: false, message: "Unable to create the API token." });
  }
});

router.post("/admin/access-tokens/:id/rotate", requireAdminSession, requireSuperAdminRole, async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = z.object({ currentPassword: z.string().min(1).max(200) }).strict().safeParse(req.body ?? {});
  if (!id.success || !parsed.success) return res.status(400).json({ ok: false, message: "Provide a valid token ID and your current password." });
  const actor = currentAdmin(res);
  try {
    if (!await verifyAdminPassword(actor.id, parsed.data.currentPassword)) {
      await recordAdminAudit(actor.id, "admin.api_token.rotate_reauth_failed", "admin_api_token", id.data, "Token rotation denied after failed re-authentication.");
      return res.status(401).json({ ok: false, message: "Current password is incorrect." });
    }
    const result = await rotateAdminAccessToken(id.data, actor.id);
    if (!result) return res.status(409).json({ ok: false, message: "Token is expired, revoked, or its account permissions have changed." });
    return res.status(201).json({ ok: true, ...result });
  } catch (error) {
    logger.error({ error }, "Admin API token could not be rotated");
    return res.status(503).json({ ok: false, message: "Unable to rotate the API token." });
  }
});

router.delete("/admin/access-tokens/:id", requireAdminSession, requireSuperAdminRole, async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = z.object({ currentPassword: z.string().min(1).max(200) }).strict().safeParse(req.body ?? {});
  if (!id.success || !parsed.success) return res.status(400).json({ ok: false, message: "Provide a valid token ID and your current password." });
  const actor = currentAdmin(res);
  try {
    if (!await verifyAdminPassword(actor.id, parsed.data.currentPassword)) {
      await recordAdminAudit(actor.id, "admin.api_token.revoke_reauth_failed", "admin_api_token", id.data, "Token revocation denied after failed re-authentication.");
      return res.status(401).json({ ok: false, message: "Current password is incorrect." });
    }
    if (!await revokeAdminAccessToken(id.data, actor.id)) return res.status(404).json({ ok: false, message: "Active API token not found." });
    return res.status(200).json({ ok: true });
  } catch (error) {
    logger.error({ error }, "Admin API token could not be revoked");
    return res.status(503).json({ ok: false, message: "Unable to revoke the API token." });
  }
});

router.post("/admin/managed-tokens", requireAdminSession, requireSuperAdminRole, async (req, res) => {
  const parsed = z.object({
    targetUserId: z.string().uuid(),
    purpose: managedTokenPurposeSchema,
    currentPassword: z.string().min(1).max(200),
  }).strict().safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ ok: false, message: "Select an account and token purpose, then re-enter your current password." });
  }
  const actor = currentAdmin(res);
  try {
    if (!await verifyAdminPassword(actor.id, parsed.data.currentPassword)) {
      await recordAdminAudit(actor.id, "admin.managed_token.create_reauth_failed", "admin_managed_token", parsed.data.targetUserId, "Managed token creation denied after failed re-authentication.");
      return res.status(401).json({ ok: false, message: "Current password is incorrect." });
    }
    const result = await createAdminManagedToken({
      targetUserId: parsed.data.targetUserId,
      createdByUserId: actor.id,
      purpose: parsed.data.purpose,
    });
    if (!result) {
      await recordAdminAudit(actor.id, "admin.managed_token.create_denied", "admin_managed_token", parsed.data.targetUserId, "Managed token creation denied because the account is inactive, ineligible, or has changed role.");
      return res.status(400).json({
        ok: false,
        message: "This account is not eligible for the selected token purpose. Activation is for unactivated HR or employee accounts; password reset and temporary access require an activated account.",
      });
    }
    return res.status(201).json({ ok: true, ...result });
  } catch (error) {
    logger.error({ error }, "Managed account token could not be created");
    return res.status(503).json({ ok: false, message: "Unable to create the account token." });
  }
});

router.delete("/admin/managed-tokens/:id", requireAdminSession, requireSuperAdminRole, async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = z.object({ currentPassword: z.string().min(1).max(200) }).strict().safeParse(req.body ?? {});
  if (!id.success || !parsed.success) {
    return res.status(400).json({ ok: false, message: "Provide a valid token ID and your current password." });
  }
  const actor = currentAdmin(res);
  try {
    if (!await verifyAdminPassword(actor.id, parsed.data.currentPassword)) {
      await recordAdminAudit(actor.id, "admin.managed_token.revoke_reauth_failed", "admin_managed_token", id.data, "Managed token revocation denied after failed re-authentication.");
      return res.status(401).json({ ok: false, message: "Current password is incorrect." });
    }
    if (!await revokeAdminManagedToken(id.data, actor.id)) {
      return res.status(404).json({ ok: false, message: "Active token not found. It may already be expired, used, or revoked." });
    }
    return res.status(200).json({ ok: true });
  } catch (error) {
    logger.error({ error }, "Managed account token could not be revoked");
    return res.status(503).json({ ok: false, message: "Unable to revoke the account token." });
  }
});

router.post("/admin/managed-tokens/inspect", requireSameOriginTokenRedemption, async (req, res) => {
  const parsed = z.object({ token: z.string().min(1).max(256) }).strict().safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ ok: false, message: "Enter a valid one-time token." });
  const clientHash = managedTokenClientHash(req);
  try {
    const retryAfter = await careersLoginLockoutSeconds(clientHash);
    if (retryAfter > 0) {
      res.setHeader("Retry-After", String(retryAfter));
      return res.status(429).json({ ok: false, message: "Too many invalid token attempts. Contact the Super Admin for a replacement key." });
    }
    const token = await inspectAdminManagedToken(parsed.data.token);
    if (!token) {
      const locked = await recordAdminAccessTokenFailure(parsed.data.token, "managed");
      const clientLockout = await recordCareersLoginFailure(clientHash);
      return res.status(400).json({
        ok: false,
        message: locked
          ? "This token was disabled after 3 invalid attempts. Contact the Super Admin for a new key."
          : clientLockout > 0
            ? "Too many invalid token attempts. Contact the Super Admin for a replacement key."
          : "This token is invalid or expired. Contact the Super Admin for a replacement activation key.",
      });
    }
    await clearCareersLoginFailures(clientHash);
    return res.status(200).json({ ok: true, ...token });
  } catch (error) {
    logger.error({ error }, "Managed account token could not be inspected");
    return res.status(503).json({ ok: false, message: "Unable to verify this token right now." });
  }
});

router.post("/admin/managed-tokens/redeem", requireSameOriginTokenRedemption, async (req, res) => {
  const parsed = z.object({
    token: z.string().min(1).max(256),
    purpose: managedTokenPurposeSchema,
    newPassword: z.string().min(12).max(200).optional(),
  }).strict().safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ ok: false, message: "Provide the token purpose and a new password of at least 12 characters when required." });
  }
  const needsPassword = parsed.data.purpose !== "temporary_access";
  if (needsPassword !== Boolean(parsed.data.newPassword)) {
    return res.status(400).json({
      ok: false,
      message: needsPassword
        ? "A new password of at least 12 characters is required for activation or password reset."
        : "Temporary access tokens must be redeemed without a password.",
    });
  }
  const clientHash = managedTokenClientHash(req);
  try {
    const retryAfter = await careersLoginLockoutSeconds(clientHash);
    if (retryAfter > 0) {
      res.setHeader("Retry-After", String(retryAfter));
      return res.status(429).json({ ok: false, message: "Too many invalid token attempts. Contact the Super Admin for a replacement key." });
    }
    const result = await redeemAdminManagedToken({
      token: parsed.data.token,
      purpose: parsed.data.purpose,
      newPassword: parsed.data.newPassword,
    });
    if (!result) {
      const locked = await recordAdminAccessTokenFailure(parsed.data.token, "managed");
      const clientLockout = await recordCareersLoginFailure(clientHash);
      return res.status(400).json({
        ok: false,
        message: locked
          ? "This token was disabled after 3 invalid attempts. Contact the Super Admin for a new key."
          : clientLockout > 0
            ? "Too many invalid token attempts. Contact the Super Admin for a replacement key."
          : "This token is invalid or expired. Contact the Super Admin for a replacement activation key.",
      });
    }
    await clearCareersLoginFailures(clientHash);
    if (result.session?.kind === "admin") {
      issueAdminSession(res, result.session.token, result.session.lifetimeMs);
    } else if (result.session?.kind === "careers") {
      issueCareersSessionCookie(res, result.session.token);
    }
    return res.status(200).json({
      ok: true,
      purpose: result.purpose,
      recipientRole: result.recipientRole,
      sessionCreated: Boolean(result.session),
    });
  } catch (error) {
    logger.error({ error }, "Managed account token could not be redeemed");
    return res.status(503).json({ ok: false, message: "Unable to redeem this token right now." });
  }
});

router.post("/admin/auth/claim-super-admin", requireAdminSession, async (req, res) => {
  const parsed = z.object({ token: z.string().min(1).max(1024) }).strict().safeParse(req.body ?? {});
  if (!parsed.success || !validBootstrapToken(parsed.data.token)) {
    return res.status(401).json({ ok: false, message: "A valid bootstrap token is required." });
  }
  try {
    const user = await claimSuperAdmin(currentAdmin(res).id);
    if (!user) return res.status(409).json({ ok: false, message: "Super Admin has already been claimed or this account is not eligible." });
    issueAdminSession(res, createAdminSessionToken(user.id, user.sessionVersion));
    const now = new Date().toISOString();
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      state.activity.unshift({
        id: randomUUID(), userId: user.id, action: "admin.super_admin.claimed",
        entityType: "admin", entityId: user.id, description: "Initial Super Admin role claimed.", createdAt: now,
      });
      writeAdminState(state);
    } else {
      await assertDatabaseReady().insert(activityLogsTable).values({
        userId: user.id, action: "admin.super_admin.claimed", entityType: "admin",
        entityId: user.id, description: "Initial Super Admin role claimed.",
      });
    }
    return res.status(200).json({ ok: true, user });
  } catch (error) {
    logger.error({ error }, "Super Admin claim failed");
    return res.status(503).json({ ok: false, message: "Unable to claim Super Admin access." });
  }
});

router.get("/admin/roles", requireAdminSession, requireSuperAdminRole, async (_req, res) => {
  try {
    return res.status(200).json({ ok: true, roles: await listAdminRoles(), availablePermissions: availableAdminPermissions });
  } catch (error) {
    logger.error({ error }, "Admin roles could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load admin roles." });
  }
});

router.post("/admin/roles", requireAdminSession, requireSuperAdminRole, async (req, res) => {
  const parsed = adminRoleSchema.safeParse(req.body ?? {});
  if (!parsed.success || parsed.data.permissions.includes("*")) {
    return res.status(400).json({ ok: false, message: "Provide a role name and supported permissions. Wildcard permissions are reserved." });
  }
  try {
    const role = await createAdminRole(parsed.data);
    if (!role) return res.status(409).json({ ok: false, message: "Role key or name is already in use, or a permission is not supported." });
    return res.status(201).json({ ok: true, role });
  } catch (error) {
    logger.error({ error }, "Admin role could not be created");
    return res.status(503).json({ ok: false, message: "Unable to create the admin role." });
  }
});

router.patch("/admin/roles/:key", requireAdminSession, requireSuperAdminRole, async (req, res) => {
  const key = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/).safeParse(req.params.key);
  const parsed = updateAdminRoleSchema.safeParse(req.body ?? {});
  if (!key.success || !parsed.success || parsed.data.permissions?.includes("*")) {
    return res.status(400).json({ ok: false, message: "Provide a valid custom role and supported changes." });
  }
  try {
    const role = await updateAdminRole(key.data, parsed.data);
    if (!role) return res.status(404).json({ ok: false, message: "Custom role not found or permission is not supported." });
    return res.status(200).json({ ok: true, role });
  } catch (error) {
    logger.error({ error }, "Admin role could not be updated");
    return res.status(503).json({ ok: false, message: "Unable to update this admin role." });
  }
});

router.delete("/admin/roles/:key", requireAdminSession, requireSuperAdminRole, async (req, res) => {
  const key = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/).safeParse(req.params.key);
  if (!key.success) return res.status(400).json({ ok: false, message: "Invalid role key." });
  try {
    const result = await deleteAdminRole(key.data);
    if (result === "system") return res.status(409).json({ ok: false, message: "System roles cannot be deleted." });
    if (result === "assigned") return res.status(409).json({ ok: false, message: "Reassign users before deleting this role." });
    if (result === "missing") return res.status(404).json({ ok: false, message: "Role not found." });
    return res.status(200).json({ ok: true });
  } catch (error) {
    logger.error({ error }, "Admin role could not be deleted");
    return res.status(503).json({ ok: false, message: "Unable to delete this admin role." });
  }
});

router.get("/admin/departments", requireAdminSession, requireSuperAdminRole, async (_req, res) => {
  try {
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      const departments = state.departments
        .map((department) => ({
          ...department,
          userCount: state.users.filter((user) => user.departmentId === department.id).length,
        }))
        .sort((left, right) => left.name.localeCompare(right.name));
      return res.status(200).json({ ok: true, departments });
    }
    const database = assertDatabaseReady();
    const [departments, users] = await Promise.all([
      database.select().from(departmentsTable).orderBy(asc(departmentsTable.name)),
      database.select({ departmentId: usersTable.departmentId, total: count() })
        .from(usersTable).groupBy(usersTable.departmentId),
    ]);
    const userCounts = new Map(users.map((row) => [row.departmentId, row.total]));
    return res.status(200).json({
      ok: true,
      departments: departments.map((department) => ({
        ...department,
        userCount: userCounts.get(department.id) ?? 0,
      })),
    });
  } catch (error) {
    logger.error({ error }, "Departments could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load departments." });
  }
});

router.post("/admin/departments", requireAdminSession, requireSuperAdminRole, async (req, res) => {
  const parsed = departmentSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ ok: false, message: "Provide a department name and optional description." });
  try {
    const now = new Date().toISOString();
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      if (state.departments.some((department) => department.name.toLowerCase() === parsed.data.name.toLowerCase())) {
        return res.status(409).json({ ok: false, message: "A department with this name already exists." });
      }
      const department: StoredDepartment = {
        id: randomUUID(),
        name: parsed.data.name,
        description: parsed.data.description || null,
        status: "active",
        createdAt: now,
        updatedAt: now,
      };
      state.departments.push(department);
      writeAdminState(state);
      return res.status(201).json({ ok: true, department });
    }
    const [department] = await assertDatabaseReady().insert(departmentsTable).values({
      name: parsed.data.name,
      description: parsed.data.description || null,
    }).returning();
    return res.status(201).json({ ok: true, department });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") {
      return res.status(409).json({ ok: false, message: "A department with this name already exists." });
    }
    logger.error({ error }, "Department could not be created");
    return res.status(503).json({ ok: false, message: "Unable to create the department." });
  }
});

router.patch("/admin/departments/:id", requireAdminSession, requireSuperAdminRole, async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = departmentUpdateSchema.safeParse(req.body ?? {});
  if (!id.success || !parsed.success) return res.status(400).json({ ok: false, message: "Provide a valid department and supported changes." });
  try {
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      const department = state.departments.find((item) => item.id === id.data);
      if (!department) return res.status(404).json({ ok: false, message: "Department not found." });
      if (parsed.data.name && state.departments.some((item) =>
        item.id !== department.id && item.name.toLowerCase() === parsed.data.name?.toLowerCase(),
      )) return res.status(409).json({ ok: false, message: "A department with this name already exists." });
      Object.assign(department, parsed.data, {
        description: parsed.data.description === undefined ? department.description : parsed.data.description || null,
        updatedAt: new Date().toISOString(),
      });
      writeAdminState(state);
      return res.status(200).json({ ok: true, department });
    }
    const [department] = await assertDatabaseReady().update(departmentsTable)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(departmentsTable.id, id.data)).returning();
    return department
      ? res.status(200).json({ ok: true, department })
      : res.status(404).json({ ok: false, message: "Department not found." });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") {
      return res.status(409).json({ ok: false, message: "A department with this name already exists." });
    }
    logger.error({ error }, "Department could not be updated");
    return res.status(503).json({ ok: false, message: "Unable to update the department." });
  }
});

router.delete("/admin/departments/:id", requireAdminSession, requireSuperAdminRole, async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ ok: false, message: "Provide a valid department ID." });
  try {
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      const index = state.departments.findIndex((department) => department.id === id.data);
      if (index < 0) return res.status(404).json({ ok: false, message: "Department not found." });
      const referenced = state.users.some((user) => user.departmentId === id.data) ||
        state.leads.some((lead) => lead.departmentId === id.data) ||
        state.requestRoutingRules.some((rule) => rule.departmentId === id.data);
      if (referenced) return res.status(409).json({ ok: false, message: "Reassign users, requests, and routing rules before deleting this department." });
      state.departments.splice(index, 1);
      writeAdminState(state);
      return res.status(200).json({ ok: true });
    }
    const database = assertDatabaseReady();
    const [users, quotes, franchises, applications, rules] = await Promise.all([
      database.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.departmentId, id.data)).limit(1),
      database.select({ id: quoteRequestsTable.id }).from(quoteRequestsTable).where(eq(quoteRequestsTable.departmentId, id.data)).limit(1),
      database.select({ id: contactLeadsTable.id }).from(contactLeadsTable).where(eq(contactLeadsTable.departmentId, id.data)).limit(1),
      database.select({ id: careerApplicationsTable.id }).from(careerApplicationsTable).where(eq(careerApplicationsTable.departmentId, id.data)).limit(1),
      database.select({ requestType: requestRoutingRulesTable.requestType }).from(requestRoutingRulesTable).where(eq(requestRoutingRulesTable.departmentId, id.data)).limit(1),
    ]);
    if ([users, quotes, franchises, applications, rules].some((references) => references.length > 0)) {
      return res.status(409).json({ ok: false, message: "Reassign users, requests, and routing rules before deleting this department." });
    }
    const [deleted] = await database.delete(departmentsTable)
      .where(eq(departmentsTable.id, id.data)).returning({ id: departmentsTable.id });
    return deleted
      ? res.status(200).json({ ok: true })
      : res.status(404).json({ ok: false, message: "Department not found." });
  } catch (error) {
    logger.error({ error }, "Department could not be deleted");
    return res.status(503).json({ ok: false, message: "Unable to delete the department." });
  }
});

router.get("/admin/request-routing", requireAdminSession, requireSuperAdminRole, async (_req, res) => {
  try {
    if (localAdminStorageEnabled) {
      return res.status(200).json({ ok: true, rules: readAdminState().requestRoutingRules });
    }
    const rules = await assertDatabaseReady().select().from(requestRoutingRulesTable)
      .orderBy(asc(requestRoutingRulesTable.requestType));
    return res.status(200).json({ ok: true, rules });
  } catch (error) {
    logger.error({ error }, "Request routing rules could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load request routing rules." });
  }
});

router.put("/admin/request-routing/:type", requireAdminSession, requireSuperAdminRole, async (req, res) => {
  const type = z.enum(["quote", "franchise", "job_application"]).safeParse(req.params.type);
  const parsed = requestRoutingRuleSchema.safeParse(req.body ?? {});
  if (!type.success || !parsed.success) return res.status(400).json({ ok: false, message: "Provide a valid request type and routing rule." });
  try {
    const actor = currentAdmin(res);
    const eligibleUserIds = [...new Set(parsed.data.eligibleUserIds)];
    let department: { id: string; name: string; status: string } | undefined;
    let officeExists = !parsed.data.officeId;
    let users: AdminIdentity[];
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      department = state.departments.find((item) => item.id === parsed.data.departmentId);
      officeExists ||= state.offices.some((office) => office.id === parsed.data.officeId);
      users = await listAdminUsers();
    } else {
      const database = assertDatabaseReady();
      const [foundDepartment] = await database.select({
        id: departmentsTable.id, name: departmentsTable.name, status: departmentsTable.status,
      }).from(departmentsTable).where(eq(departmentsTable.id, parsed.data.departmentId)).limit(1);
      department = foundDepartment;
      if (parsed.data.officeId) {
        const [office] = await database.select({ id: officesTable.id }).from(officesTable)
          .where(eq(officesTable.id, parsed.data.officeId)).limit(1);
        officeExists = Boolean(office);
      }
      users = await listAdminUsers();
    }
    if (!department || department.status !== "active") {
      return res.status(400).json({ ok: false, message: "Choose an active department." });
    }
    if (!officeExists) return res.status(400).json({ ok: false, message: "Choose a valid branch." });
    const eligibleUsers = users.filter((user) =>
      eligibleUserIds.includes(user.id) &&
      user.role === "staff" &&
      user.status === "active" &&
      !user.isSuperAdmin &&
      user.departmentId === parsed.data.departmentId,
    );
    if (eligibleUsers.length !== eligibleUserIds.length) {
      return res.status(400).json({ ok: false, message: "Eligible employees must be active staff assigned to this department." });
    }
    if (parsed.data.assignmentMode === "automatic" &&
      parsed.data.assignmentStrategy === "designated_employee" &&
      (!parsed.data.designatedUserId || !eligibleUserIds.includes(parsed.data.designatedUserId))) {
      return res.status(400).json({ ok: false, message: "Select an eligible employee for designated assignment." });
    }
    const now = new Date().toISOString();
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      const existing = state.requestRoutingRules.find((rule) => rule.requestType === type.data);
      const rule: StoredRequestRoutingRule = {
        requestType: type.data,
        departmentId: parsed.data.departmentId,
        officeId: parsed.data.officeId,
        assignmentMode: parsed.data.assignmentMode,
        assignmentStrategy: parsed.data.assignmentStrategy,
        eligibleUserIds,
        designatedUserId: parsed.data.designatedUserId,
        lastAssignedUserId: existing?.lastAssignedUserId ?? null,
        active: parsed.data.active,
        updatedByUserId: actor.id,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      if (existing) Object.assign(existing, rule);
      else state.requestRoutingRules.push(rule);
      writeAdminState(state);
      return res.status(200).json({ ok: true, rule });
    }
    const [rule] = await assertDatabaseReady().insert(requestRoutingRulesTable).values({
      requestType: type.data,
      departmentId: parsed.data.departmentId,
      officeId: parsed.data.officeId,
      assignmentMode: parsed.data.assignmentMode,
      assignmentStrategy: parsed.data.assignmentStrategy,
      eligibleUserIds,
      designatedUserId: parsed.data.designatedUserId,
      active: parsed.data.active,
      updatedByUserId: actor.id,
      updatedAt: new Date(now),
    }).onConflictDoUpdate({
      target: requestRoutingRulesTable.requestType,
      set: {
        departmentId: parsed.data.departmentId,
        officeId: parsed.data.officeId,
        assignmentMode: parsed.data.assignmentMode,
        assignmentStrategy: parsed.data.assignmentStrategy,
        eligibleUserIds,
        designatedUserId: parsed.data.designatedUserId,
        active: parsed.data.active,
        updatedByUserId: actor.id,
        updatedAt: new Date(now),
      },
    }).returning();
    return res.status(200).json({ ok: true, rule });
  } catch (error) {
    logger.error({ error }, "Request routing rule could not be saved");
    return res.status(503).json({ ok: false, message: "Unable to save the request routing rule." });
  }
});

router.get("/admin/users", requireAdminSession, requireSuperAdminRole, async (_req, res) => {
  try {
    return res.status(200).json({ ok: true, users: await listAdminUsers() });
  } catch (error) {
    logger.error({ error }, "Admin users could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load admin users." });
  }
});

router.post("/admin/users", requireAdminSession, requireSuperAdminRole, async (req, res) => {
  const parsed = newUserSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ ok: false, message: "Provide a valid name, email, role, and password of at least 12 characters." });
  }
  try {
    const roleKey = parsed.data.adminRoleKey ?? (parsed.data.role === "admin" ? "administrator" : "sales_manager");
    if (roleKey === "super_admin" || !await adminRoleExists(roleKey)) {
      return res.status(400).json({ ok: false, message: "Choose an existing non-Super Admin role." });
    }
    if (roleKey === "employee" && (parsed.data.role !== "staff" || !parsed.data.departmentId)) {
      return res.status(400).json({ ok: false, message: "Employee accounts must be staff and belong to an active department." });
    }
    let department = parsed.data.department ?? null;
    if (parsed.data.departmentId) {
      const found = localAdminStorageEnabled
        ? readAdminState().departments.find((item) => item.id === parsed.data.departmentId && item.status === "active")
        : (await assertDatabaseReady().select({ name: departmentsTable.name })
          .from(departmentsTable).where(and(
            eq(departmentsTable.id, parsed.data.departmentId),
            eq(departmentsTable.status, "active"),
          )).limit(1))[0];
      if (!found) return res.status(400).json({ ok: false, message: "Choose an active department." });
      department = found.name;
    }
    if (parsed.data.officeId) {
      const officeExists = localAdminStorageEnabled
        ? readAdminState().offices.some((item) => item.id === parsed.data.officeId)
        : Boolean((await assertDatabaseReady().select({ id: officesTable.id }).from(officesTable)
          .where(eq(officesTable.id, parsed.data.officeId)).limit(1))[0]);
      if (!officeExists) return res.status(400).json({ ok: false, message: "Choose a valid branch." });
    }
    const user = await createAdminUser({
      ...parsed.data,
      department,
      departmentId: parsed.data.departmentId ?? null,
      officeId: parsed.data.officeId ?? null,
      adminRoleKey: roleKey,
    });
    if (!user) return res.status(409).json({ ok: false, message: "An account already uses this email address or User ID." });
    await recordAdminAudit(currentAdmin(res).id, "admin.user.created", "admin", user.id, `Created admin account ${user.email}.`);
    return res.status(201).json({ ok: true, user });
  } catch (error) {
    logger.error({ error }, "Admin user could not be created");
    return res.status(503).json({ ok: false, message: "Unable to create the admin user." });
  }
});

router.patch("/admin/users/:id", requireAdminSession, requireSuperAdminRole, async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = updateUserSchema.safeParse(req.body ?? {});
  if (!id.success || !parsed.success) return res.status(400).json({ ok: false, message: "Provide a valid user ID and at least one valid change." });
  if (id.data === currentAdmin(res).id &&
    ((parsed.data.status !== undefined && parsed.data.status !== "active") || parsed.data.adminRoleKey !== undefined || parsed.data.role === "staff")) {
    return res.status(400).json({ ok: false, message: "You cannot disable or downgrade your own admin account." });
  }
  if (parsed.data.adminRoleKey === "super_admin" && id.data !== currentAdmin(res).id) {
    return res.status(400).json({ ok: false, message: "Super Admin access can only be claimed using the one-time bootstrap flow." });
  }
  try {
    const existing = (await listAdminUsers()).find((item) => item.id === id.data);
    if (!existing) return res.status(404).json({ ok: false, message: "Admin user not found." });
    const nextRole = parsed.data.role ?? existing.role;
    const nextRoleKey = parsed.data.adminRoleKey ?? existing.adminRoleKey;
    const losesEmployeeAccess = existing.adminRoleKey === "employee" && nextRoleKey !== "employee";
    const becomesInactive = parsed.data.status !== undefined && parsed.data.status !== "active";
    if (losesEmployeeAccess || becomesInactive) {
      const openAssignments = await countOpenAssignedRequests(id.data);
      if (openAssignments > 0) {
        return res.status(409).json({
          ok: false,
          message: `Reassign the ${openAssignments} open request${openAssignments === 1 ? "" : "s"} before changing this account.`,
        });
      }
    }
    const nextDepartmentId = parsed.data.departmentId === undefined
      ? existing.departmentId
      : parsed.data.departmentId;
    if (nextRoleKey === "employee" && (nextRole !== "staff" || !nextDepartmentId)) {
      return res.status(400).json({ ok: false, message: "Employee accounts must be staff and belong to an active department." });
    }
    const changes: typeof parsed.data = { ...parsed.data };
    if (parsed.data.departmentId !== undefined) {
      if (parsed.data.departmentId === null) {
        changes.department = null;
      } else {
        const found = localAdminStorageEnabled
          ? readAdminState().departments.find((item) => item.id === parsed.data.departmentId && item.status === "active")
          : (await assertDatabaseReady().select({ name: departmentsTable.name })
            .from(departmentsTable).where(and(
              eq(departmentsTable.id, parsed.data.departmentId),
              eq(departmentsTable.status, "active"),
            )).limit(1))[0];
        if (!found) return res.status(400).json({ ok: false, message: "Choose an active department." });
        changes.department = found.name;
      }
    }
    if (parsed.data.officeId) {
      const officeExists = localAdminStorageEnabled
        ? readAdminState().offices.some((item) => item.id === parsed.data.officeId)
        : Boolean((await assertDatabaseReady().select({ id: officesTable.id }).from(officesTable)
          .where(eq(officesTable.id, parsed.data.officeId)).limit(1))[0]);
      if (!officeExists) return res.status(400).json({ ok: false, message: "Choose a valid branch." });
    }
    const user = await updateAdminUser(id.data, changes);
    if (!user) return res.status(404).json({ ok: false, message: "Admin user not found." });
    await recordAdminAudit(currentAdmin(res).id, "admin.user.updated", "admin", user.id, `Updated admin account ${user.email}.`);
    return res.status(200).json({ ok: true, user });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") {
      return res.status(409).json({ ok: false, message: "An account already uses this email address or User ID." });
    }
    if (error instanceof DuplicateAdminEmailError) {
      return res.status(409).json({ ok: false, message: error.message });
    }
    if (error instanceof DuplicateEmployeeIdError) {
      return res.status(409).json({ ok: false, message: error.message });
    }
    if (error instanceof LastActiveAdminError) {
      return res.status(409).json({ ok: false, message: error.message });
    }
    if (error instanceof ProtectedSuperAdminError) {
      return res.status(409).json({ ok: false, message: error.message });
    }
    logger.error({ error }, "Admin user could not be updated");
    return res.status(503).json({ ok: false, message: "Unable to update the admin user." });
  }
});

router.delete("/admin/users/:id", requireAdminSession, requireSuperAdminRole, async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ ok: false, message: "Provide a valid user ID." });
  if (id.data === currentAdmin(res).id) {
    return res.status(400).json({ ok: false, message: "You cannot delete your own account." });
  }
  try {
    const existing = (await listAdminUsers()).find((item) => item.id === id.data);
    if (!existing) return res.status(404).json({ ok: false, message: "Admin user not found." });
    const openAssignments = await countOpenAssignedRequests(id.data);
    if (openAssignments > 0) {
      return res.status(409).json({
        ok: false,
        message: `Reassign the ${openAssignments} open request${openAssignments === 1 ? "" : "s"} before deleting this account.`,
      });
    }
    const user = await updateAdminUser(id.data, { status: "deleted" });
    if (!user) return res.status(404).json({ ok: false, message: "Admin user not found." });
    await recordAdminAudit(currentAdmin(res).id, "admin.user.deleted", "admin", user.id, `Soft-deleted admin account ${user.email}.`);
    return res.status(200).json({ ok: true, user });
  } catch (error) {
    if (error instanceof LastActiveAdminError || error instanceof ProtectedSuperAdminError) {
      return res.status(409).json({ ok: false, message: error.message });
    }
    logger.error({ error }, "Admin user could not be deleted");
    return res.status(503).json({ ok: false, message: "Unable to delete this admin user." });
  }
});

router.get("/admin/system/maintenance", requireAdminSession, requireSuperAdminRole, async (_req, res) => {
  try {
    const [maintenance, history] = await Promise.all([getMaintenanceSettings(), getMaintenanceHistory()]);
    return res.status(200).json({ ok: true, maintenance, history });
  } catch (error) {
    logger.error({ error }, "Website maintenance settings could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load website maintenance settings." });
  }
});

router.put("/admin/system/maintenance", requireAdminSession, requireSuperAdminRole, async (req, res) => {
  const parsed = maintenanceSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ ok: false, message: "Provide a maintenance message, duration, and current password." });
  }
  const user = currentAdmin(res);
  try {
    if (!await verifyAdminPassword(user.id, parsed.data.currentPassword)) {
      return res.status(401).json({ ok: false, message: "Your current password is incorrect." });
    }
    const maintenance = await setMaintenanceSettings({
      enabled: parsed.data.enabled,
      message: parsed.data.message,
      durationMinutes: parsed.data.durationMinutes,
      contactInfo: parsed.data.contactInfo || null,
      userId: user.id,
    });
    const history = await getMaintenanceHistory();
    return res.status(200).json({ ok: true, maintenance, history });
  } catch (error) {
    logger.error({ error }, "Website maintenance settings could not be updated");
    return res.status(503).json({ ok: false, message: "Unable to update website maintenance settings." });
  }
});

router.get("/admin/website/seo", requireAdminSession, requireSuperAdminRole, async (_req, res) => {
  try {
    const pages = await getWebsiteSeoPages();
    return res.status(200).json({ ok: true, pages });
  } catch (error) {
    logger.error({ error }, "Website SEO metadata could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load website SEO metadata." });
  }
});

router.put("/admin/website/seo", requireAdminSession, requireSuperAdminRole, async (req, res) => {
  const parsed = websiteSeoSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ ok: false, message: "Provide a title and description for each supported public page." });
  }
  try {
    const pages = await setWebsiteSeoPages({
      pages: parsed.data.pages,
      userId: currentAdmin(res).id,
    });
    return res.status(200).json({ ok: true, pages });
  } catch (error) {
    logger.error({ error }, "Website SEO metadata could not be updated");
    return res.status(503).json({ ok: false, message: "Unable to update website SEO metadata." });
  }
});

router.get("/admin/system/health", requireAdminSession, requireSuperAdminRole, async (_req, res) => {
  const startedAt = performance.now();
  let database: { status: "connected" | "unavailable" | "not_configured" | "unknown"; latencyMs: number | null; message: string };
  if (localAdminStorageEnabled || !db) {
    database = {
      status: "not_configured",
      latencyMs: null,
      message: localAdminStorageEnabled ? "Admin data is using local JSON storage; PostgreSQL is not active." : "Database is not configured.",
    };
  } else {
    const checkStartedAt = performance.now();
    try {
      await db.execute("SELECT 1");
      database = { status: "connected", latencyMs: Math.round(performance.now() - checkStartedAt), message: "Database connection is healthy." };
    } catch (error) {
      logger.error({ error }, "System dashboard database check failed");
      database = { status: "unavailable", latencyMs: Math.round(performance.now() - checkStartedAt), message: "Database connection check failed." };
    }
  }

  let maintenance: { status: "enabled" | "disabled" | "unknown"; settings?: Awaited<ReturnType<typeof getMaintenanceSettings>> };
  try {
    const settings = await getMaintenanceSettings();
    maintenance = { status: settings.enabled ? "enabled" : "disabled", settings };
  } catch (error) {
    logger.error({ error }, "System dashboard maintenance status check failed");
    maintenance = { status: "unknown" };
  }

  let recentErrors24Hours: number | null = null;
  let openWebsiteErrors: number | null = null;
  try {
    recentErrors24Hours = await countWebsiteErrorsSince(new Date(Date.now() - 24 * 60 * 60 * 1000));
    openWebsiteErrors = await countOpenWebsiteErrors();
  } catch (error) {
    logger.error({ error }, "System dashboard error count could not be loaded");
  }
  return res.status(200).json({
    ok: true,
    api: { status: "online", responseTimeMs: Math.round(performance.now() - startedAt), uptimeSeconds: Math.floor(process.uptime()) },
    adminPortal: { status: "online" },
    database,
    maintenance,
    recentErrors24Hours,
    openWebsiteErrors,
    backups: { status: "not_configured", message: "No backup provider or schedule is configured." },
    externalMonitoring: { status: "not_configured", message: "No external uptime monitor is configured." },
    checkedAt: new Date().toISOString(),
  });
});

router.get("/admin/system/errors", requireAdminSession, requireSuperAdminRole, async (req, res) => {
  const query = z.object({
    search: z.string().trim().max(80).optional(),
    severity: z.enum(["low", "medium", "high", "critical"]).optional(),
    status: z.enum(["all", "open", "resolved"]).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }).safeParse(req.query);
  if (!query.success) return res.status(400).json({ ok: false, message: "Invalid error log filters." });
  const from = query.data.from ? new Date(`${query.data.from}T00:00:00.000Z`) : undefined;
  const to = query.data.to ? new Date(`${query.data.to}T23:59:59.999Z`) : undefined;
  if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime())) ||
    (from && from.toISOString().slice(0, 10) !== query.data.from) ||
    (to && to.toISOString().slice(0, 10) !== query.data.to) ||
    (from && to && from > to)) {
    return res.status(400).json({ ok: false, message: "Choose a valid date range." });
  }
  try {
    const errors = await listWebsiteErrors({
      search: query.data.search,
      severity: query.data.severity,
      status: query.data.status ?? "open",
      from,
      to,
    });
    return res.status(200).json({ ok: true, errors });
  } catch (error) {
    logger.error({ error }, "Website error logs could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load website error logs." });
  }
});

router.post("/admin/system/errors/:id/resolve", requireAdminSession, requireSuperAdminRole, async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = z.object({ resolution: z.string().trim().min(3).max(500) }).strict().safeParse(req.body ?? {});
  if (!id.success || !parsed.success) return res.status(400).json({ ok: false, message: "Provide a valid error ID and resolution note." });
  try {
    const resolved = await resolveWebsiteError(id.data, currentAdmin(res).id, parsed.data.resolution);
    if (!resolved) return res.status(404).json({ ok: false, message: "Open error log entry not found." });
    return res.status(200).json({ ok: true });
  } catch (error) {
    logger.error({ error }, "Website error log could not be resolved");
    return res.status(503).json({ ok: false, message: "Unable to resolve this website error." });
  }
});

router.get("/admin/assignees", requireAdminSession, async (_req, res) => {
  const user = currentAdmin(res);
  const canAssign = ["shipping.assign", "franchise.assign", "followups.assign", "applications.assign"]
    .some((permission) => canAccess(user, permission));
  if (!canAssign) return res.status(403).json({ ok: false, message: "Your account cannot assign work." });
  try {
    const users = await listAdminUsers();
    return res.status(200).json({
      ok: true,
      assignees: users.filter((item) => item.status === "active").map(({ id, name, employeeId, department, role }) => ({
        id, name, employeeId, department, role, status: "active" as const,
      })),
    });
  } catch (error) {
    logger.error({ error }, "Admin assignees could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load available assignees." });
  }
});

function storedLeadFromQuote(row: typeof quoteRequestsTable.$inferSelect): StoredLead {
  return {
    id: String(row.id),
    type: "shipping",
    name: row.customerName,
    company: row.company,
    email: row.email,
    phone: row.phone,
    source: row.source,
    submittedAt: row.createdAt.toISOString(),
    originalStatus: row.status,
    status: row.crmStatus,
    score: row.leadScore,
    priority: row.leadPriority as StoredLead["priority"],
    scoreBreakdown: {},
    assignedUserId: row.assignedUserId,
    departmentId: row.departmentId,
    assignedOfficeId: row.assignedOfficeId,
    lastContactedAt: row.lastContactedAt?.toISOString() ?? null,
    estimatedBusinessValue: row.estimatedBusinessValue,
    details: {
      gstin: row.gstin,
      address: row.location,
      message: row.requirements,
      service: row.service,
      pickupLocation: row.pickupLocation ?? row.location,
      deliveryLocation: row.deliveryLocation,
      weight: row.shipmentWeight,
      dimensions: row.shipmentDimensions,
      frequency: row.shipmentFrequency,
      monthlyVolume: row.monthlyShipmentVolume,
      requirements: row.requirements,
    },
    updatedAt: row.updatedAt.toISOString(),
  };
}

function storedLeadFromFranchise(row: typeof contactLeadsTable.$inferSelect): StoredLead {
  return {
    id: String(row.id),
    type: "franchise",
    name: row.name,
    company: row.company,
    email: row.email,
    phone: row.phone,
    source: row.source,
    submittedAt: row.createdAt.toISOString(),
    originalStatus: row.status,
    status: row.crmStatus,
    score: row.leadScore,
    priority: row.leadPriority as StoredLead["priority"],
    scoreBreakdown: {},
    assignedUserId: row.assignedUserId,
    departmentId: row.departmentId,
    assignedOfficeId: row.assignedOfficeId,
    lastContactedAt: row.lastContactedAt?.toISOString() ?? null,
    estimatedBusinessValue: row.estimatedBusinessValue,
    details: {
      serviceInterest: row.serviceInterest,
      subject: row.subject,
      message: row.message,
      ...((row.businessDetails && typeof row.businessDetails === "object")
        ? row.businessDetails as Record<string, unknown>
        : {}),
    },
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function loadStoredLeads() {
  if (localAdminStorageEnabled) return readAdminState().leads;
  const database = assertDatabaseReady();
  const [quotes, contacts] = await Promise.all([
    database.select().from(quoteRequestsTable).orderBy(desc(quoteRequestsTable.createdAt)),
    database.select().from(contactLeadsTable).where(eq(contactLeadsTable.source, "franchise-application")).orderBy(desc(contactLeadsTable.createdAt)),
  ]);
  return [...quotes.map(storedLeadFromQuote), ...contacts.map(storedLeadFromFranchise)]
    .sort((left, right) => right.submittedAt.localeCompare(left.submittedAt));
}

const maxEnquiryReportRows = 50_000;

function reportFieldValue(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Date) return value.toISOString();
  return JSON.stringify(value);
}

function otherStoredFormFields(details: Record<string, unknown>, knownFields: string[]) {
  const extraFields = Object.fromEntries(
    Object.entries(details).filter(([key]) => !knownFields.includes(key)),
  );
  return Object.keys(extraFields).length ? JSON.stringify(extraFields) : null;
}

function latestFollowUps<T extends { leadId: string; createdAt: Date | string }>(items: T[]) {
  const sorted = [...items].sort((left, right) =>
    new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
  );
  const latest = new Map<string, T>();
  for (const item of sorted) if (!latest.has(item.leadId)) latest.set(item.leadId, item);
  return latest;
}

router.get("/admin/reports/enquiries.xlsx", requireAdminSession, requireSuperAdminRole, async (req, res) => {
  const parsedFilters = parseEnquiryReportFilters(req.query);
  if (!parsedFilters.success) {
    return res.status(400).json({ ok: false, message: parsedFilters.message });
  }
  const filters = parsedFilters.data;

  try {
    const records: EnquiryReportRecord[] = [];
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      const userNames = new Map(state.users.map((user) => [user.id, user.name]));
      const departmentNames = new Map(state.departments.map((department) => [department.id, department.name]));
      const officeNames = new Map(state.offices.map((office) => [office.id, office.name]));
      const leadRows = state.leads
        .filter((lead) => lead.type === "shipping" || lead.type === "franchise")
        .map((lead): EnquiryReportRecord => ({
          id: lead.id,
          referenceNumber: null,
          type: lead.type,
          submittedAt: lead.submittedAt,
          status: lead.status,
          assignedStaff: lead.assignedUserId ? userNames.get(lead.assignedUserId) ?? null : null,
          department: lead.departmentId ? departmentNames.get(lead.departmentId) ?? null : null,
          office: lead.assignedOfficeId ? officeNames.get(lead.assignedOfficeId) ?? null : null,
          followUpAt: null,
          followUpRemarks: null,
          fields: lead.type === "shipping" ? {
            customerName: lead.name,
            company: lead.company,
            gstin: reportFieldValue(lead.details.gstin),
            email: lead.email,
            phone: lead.phone,
            service: reportFieldValue(lead.details.service),
            address: reportFieldValue(lead.details.address),
            pickupLocation: reportFieldValue(lead.details.pickupLocation),
            deliveryLocation: reportFieldValue(lead.details.deliveryLocation),
            shipmentWeight: reportFieldValue(lead.details.weight),
            shipmentDimensions: reportFieldValue(lead.details.dimensions),
            shipmentFrequency: reportFieldValue(lead.details.frequency),
            monthlyShipmentVolume: reportFieldValue(lead.details.monthlyVolume),
            requirements: reportFieldValue(lead.details.requirements ?? lead.details.message),
            source: lead.source,
          } : {
            name: lead.name,
            email: lead.email,
            phone: lead.phone,
            postalCode: reportFieldValue(lead.details.postalCode),
            experienceYears: reportFieldValue(lead.details.experienceYears),
            interestedInFranchise: reportFieldValue(lead.details.interestedInFranchise),
            startTimeline: reportFieldValue(lead.details.startTimeline),
            operatingLocation: reportFieldValue(lead.details.operatingLocation),
            gstRegistered: reportFieldValue(lead.details.gstRegistered),
            message: reportFieldValue(lead.details.message),
            otherFormFields: otherStoredFormFields(lead.details, [
              "postalCode", "experienceYears", "interestedInFranchise", "startTimeline",
              "operatingLocation", "gstRegistered", "message", "serviceInterest", "subject",
            ]),
          },
        }));
      const selectedLeads = leadRows.filter((record) => matchesEnquiryReportFilters(record, filters));
      records.push(...selectedLeads.slice(0, maxEnquiryReportRows + 1));

      if (filters.types.includes("jobs") && process.env.CAREERS_STORAGE === "local" &&
          records.length <= maxEnquiryReportRows) {
        const careersPath = path.resolve(process.cwd(), "artifacts", "careers-store.json");
        let applications: Array<Record<string, unknown>> = [];
        try {
          const parsed = JSON.parse(await fs.readFile(careersPath, "utf8")) as {
            applications?: Array<Record<string, unknown>>;
          };
          applications = Array.isArray(parsed.applications) ? parsed.applications : [];
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        }
        records.push(...applications.map((application): EnquiryReportRecord => {
          const assignedUserId = typeof application.assignedUserId === "string" ? application.assignedUserId : null;
          const departmentId = typeof application.departmentId === "string" ? application.departmentId : null;
          const officeId = typeof application.assignedOfficeId === "string" ? application.assignedOfficeId : null;
          return {
            id: String(application.id ?? ""),
            referenceNumber: typeof application.referenceNumber === "string" ? application.referenceNumber : null,
            type: "jobs",
            submittedAt: String(application.createdAt ?? ""),
            status: String(application.status ?? ""),
            assignedStaff: assignedUserId ? userNames.get(assignedUserId) ?? null : null,
            department: departmentId ? departmentNames.get(departmentId) ?? null : null,
            office: officeId ? officeNames.get(officeId) ?? null : null,
            followUpAt: null,
            followUpRemarks: null,
            fields: {
              jobId: reportFieldValue(application.jobId),
              jobTitle: reportFieldValue(application.jobTitle),
              fullName: reportFieldValue(application.fullName),
              email: reportFieldValue(application.email),
              phone: reportFieldValue(application.phone),
              experience: reportFieldValue(application.experience),
              resumeOriginalName: reportFieldValue(application.resumeOriginalName),
              coverLetter: reportFieldValue(application.coverLetter),
              rejectionReason: reportFieldValue(application.rejectionReason),
              interviewAt: reportFieldValue(application.interviewAt),
              interviewNotes: reportFieldValue(application.interviewNotes),
            },
          };
        }).filter((record) => matchesEnquiryReportFilters(record, filters)).slice(
          0,
          Math.max(0, maxEnquiryReportRows + 1 - records.length),
        ));
      } else if (filters.types.includes("jobs") && process.env.CAREERS_STORAGE !== "local" &&
          records.length <= maxEnquiryReportRows) {
        const database = assertDatabaseReady();
        const remaining = maxEnquiryReportRows - records.length;
        const conditions = [
          ...(filters.from ? [gte(careerApplicationsTable.createdAt, filters.from)] : []),
          ...(filters.to ? [lte(careerApplicationsTable.createdAt, filters.to)] : []),
          ...(filters.status ? [eq(careerApplicationsTable.status, filters.status)] : []),
        ];
        const applications = await database.select({
          id: careerApplicationsTable.id,
          jobId: careerApplicationsTable.jobId,
          jobTitle: careerApplicationsTable.jobTitle,
          fullName: careerApplicationsTable.fullName,
          email: careerApplicationsTable.email,
          phone: careerApplicationsTable.phone,
          experience: careerApplicationsTable.experience,
          coverLetter: careerApplicationsTable.coverLetter,
          resumeOriginalName: careerApplicationsTable.resumeOriginalName,
          status: careerApplicationsTable.status,
          referenceNumber: careerApplicationsTable.referenceNumber,
          assignedUserId: careerApplicationsTable.assignedUserId,
          departmentId: careerApplicationsTable.departmentId,
          assignedOfficeId: careerApplicationsTable.assignedOfficeId,
          rejectionReason: careerApplicationsTable.rejectionReason,
          interviewAt: careerApplicationsTable.interviewAt,
          interviewNotes: careerApplicationsTable.interviewNotes,
          createdAt: careerApplicationsTable.createdAt,
          assignedStaff: usersTable.name,
          department: departmentsTable.name,
          office: officesTable.name,
        }).from(careerApplicationsTable)
          .leftJoin(usersTable, eq(careerApplicationsTable.assignedUserId, usersTable.id))
          .leftJoin(departmentsTable, eq(careerApplicationsTable.departmentId, departmentsTable.id))
          .leftJoin(officesTable, eq(careerApplicationsTable.assignedOfficeId, officesTable.id))
          .where(conditions.length ? and(...conditions) : undefined)
          .orderBy(desc(careerApplicationsTable.createdAt))
          .limit(remaining + 1);
        records.push(...applications.map((application): EnquiryReportRecord => ({
          id: application.id,
          referenceNumber: application.referenceNumber,
          type: "jobs",
          submittedAt: application.createdAt,
          status: application.status,
          assignedStaff: application.assignedStaff,
          department: application.department,
          office: application.office,
          followUpAt: null,
          followUpRemarks: null,
          fields: {
            jobId: application.jobId,
            jobTitle: application.jobTitle,
            fullName: application.fullName,
            email: application.email,
            phone: application.phone,
            experience: application.experience,
            resumeOriginalName: application.resumeOriginalName,
            coverLetter: application.coverLetter,
            rejectionReason: application.rejectionReason,
            interviewAt: application.interviewAt,
            interviewNotes: application.interviewNotes,
          },
        })));
      }

      const followUpMap = latestFollowUps(state.followUps.filter((followUp) =>
        records.some((record) => record.type === followUp.leadType && record.id === followUp.leadId),
      ));
      for (const record of records) {
        if (record.type === "jobs") continue;
        const followUp = followUpMap.get(record.id);
        if (followUp) {
          record.followUpAt = followUp.dueAt;
          record.followUpRemarks = followUp.remarks;
        }
      }
    } else {
      const database = assertDatabaseReady();
      for (const type of filters.types) {
        const remaining = maxEnquiryReportRows - records.length;
        if (remaining < 0) break;
        if (type === "shipping") {
          const conditions: SQL[] = [];
          if (filters.from) conditions.push(gte(quoteRequestsTable.createdAt, filters.from));
          if (filters.to) conditions.push(lte(quoteRequestsTable.createdAt, filters.to));
          if (filters.status) conditions.push(eq(quoteRequestsTable.crmStatus, filters.status));
          const rows = await database.select({
            id: quoteRequestsTable.id,
            customerName: quoteRequestsTable.customerName,
            company: quoteRequestsTable.company,
            gstin: quoteRequestsTable.gstin,
            email: quoteRequestsTable.email,
            phone: quoteRequestsTable.phone,
            service: quoteRequestsTable.service,
            requirements: quoteRequestsTable.requirements,
            location: quoteRequestsTable.location,
            source: quoteRequestsTable.source,
            pickupLocation: quoteRequestsTable.pickupLocation,
            deliveryLocation: quoteRequestsTable.deliveryLocation,
            shipmentWeight: quoteRequestsTable.shipmentWeight,
            shipmentDimensions: quoteRequestsTable.shipmentDimensions,
            shipmentFrequency: quoteRequestsTable.shipmentFrequency,
            monthlyShipmentVolume: quoteRequestsTable.monthlyShipmentVolume,
            referenceNumber: quoteRequestsTable.referenceNumber,
            status: quoteRequestsTable.crmStatus,
            assignedUserId: quoteRequestsTable.assignedUserId,
            departmentId: quoteRequestsTable.departmentId,
            assignedOfficeId: quoteRequestsTable.assignedOfficeId,
            createdAt: quoteRequestsTable.createdAt,
            assignedStaff: usersTable.name,
            department: departmentsTable.name,
            office: officesTable.name,
          }).from(quoteRequestsTable)
            .leftJoin(usersTable, eq(quoteRequestsTable.assignedUserId, usersTable.id))
            .leftJoin(departmentsTable, eq(quoteRequestsTable.departmentId, departmentsTable.id))
            .leftJoin(officesTable, eq(quoteRequestsTable.assignedOfficeId, officesTable.id))
            .where(conditions.length ? and(...conditions) : undefined)
            .orderBy(desc(quoteRequestsTable.createdAt))
            .limit(remaining + 1);
          records.push(...rows.map((row): EnquiryReportRecord => ({
            id: String(row.id),
            referenceNumber: row.referenceNumber,
            type: "shipping",
            submittedAt: row.createdAt,
            status: row.status,
            assignedStaff: row.assignedStaff,
            department: row.department,
            office: row.office,
            followUpAt: null,
            followUpRemarks: null,
            fields: {
              customerName: row.customerName,
              company: row.company,
              gstin: row.gstin,
              email: row.email,
              phone: row.phone,
              service: row.service,
              address: row.location,
              pickupLocation: row.pickupLocation,
              deliveryLocation: row.deliveryLocation,
              shipmentWeight: row.shipmentWeight,
              shipmentDimensions: row.shipmentDimensions,
              shipmentFrequency: row.shipmentFrequency,
              monthlyShipmentVolume: row.monthlyShipmentVolume,
              requirements: row.requirements,
              source: row.source,
            },
          })));
        } else if (type === "franchise") {
          const conditions: SQL[] = [];
          if (filters.from) conditions.push(gte(contactLeadsTable.createdAt, filters.from));
          if (filters.to) conditions.push(lte(contactLeadsTable.createdAt, filters.to));
          conditions.push(eq(contactLeadsTable.source, "franchise-application"));
          if (filters.status) conditions.push(eq(contactLeadsTable.crmStatus, filters.status));
          const rows = await database.select({
            id: contactLeadsTable.id,
            name: contactLeadsTable.name,
            email: contactLeadsTable.email,
            phone: contactLeadsTable.phone,
            source: contactLeadsTable.source,
            businessDetails: contactLeadsTable.businessDetails,
            crmStatus: contactLeadsTable.crmStatus,
            assignedUserId: contactLeadsTable.assignedUserId,
            departmentId: contactLeadsTable.departmentId,
            assignedOfficeId: contactLeadsTable.assignedOfficeId,
            createdAt: contactLeadsTable.createdAt,
            assignedStaff: usersTable.name,
            department: departmentsTable.name,
            office: officesTable.name,
          }).from(contactLeadsTable)
            .leftJoin(usersTable, eq(contactLeadsTable.assignedUserId, usersTable.id))
            .leftJoin(departmentsTable, eq(contactLeadsTable.departmentId, departmentsTable.id))
            .leftJoin(officesTable, eq(contactLeadsTable.assignedOfficeId, officesTable.id))
            .where(and(...conditions))
            .orderBy(desc(contactLeadsTable.createdAt))
            .limit(remaining + 1);
          records.push(...rows.map((row): EnquiryReportRecord => {
            const details = row.businessDetails && typeof row.businessDetails === "object"
              ? row.businessDetails as Record<string, unknown>
              : {};
            const knownFields = [
              "postalCode", "experienceYears", "interestedInFranchise", "startTimeline",
              "operatingLocation", "gstRegistered", "message",
            ];
            return {
              id: String(row.id),
              referenceNumber: null,
              type: "franchise",
              submittedAt: row.createdAt,
              status: row.crmStatus,
              assignedStaff: row.assignedStaff,
              department: row.department,
              office: row.office,
              followUpAt: null,
              followUpRemarks: null,
              fields: {
                name: row.name,
                email: row.email,
                phone: row.phone,
                ...Object.fromEntries(knownFields.map((key) => [key, reportFieldValue(details[key])])),
                otherFormFields: otherStoredFormFields(details, knownFields),
              },
            };
          }));
        } else {
          const conditions: SQL[] = [];
          if (filters.from) conditions.push(gte(careerApplicationsTable.createdAt, filters.from));
          if (filters.to) conditions.push(lte(careerApplicationsTable.createdAt, filters.to));
          if (filters.status) conditions.push(eq(careerApplicationsTable.status, filters.status));
          const rows = await database.select({
            id: careerApplicationsTable.id,
            jobId: careerApplicationsTable.jobId,
            jobTitle: careerApplicationsTable.jobTitle,
            fullName: careerApplicationsTable.fullName,
            email: careerApplicationsTable.email,
            phone: careerApplicationsTable.phone,
            experience: careerApplicationsTable.experience,
            coverLetter: careerApplicationsTable.coverLetter,
            resumeOriginalName: careerApplicationsTable.resumeOriginalName,
            status: careerApplicationsTable.status,
            referenceNumber: careerApplicationsTable.referenceNumber,
            rejectionReason: careerApplicationsTable.rejectionReason,
            interviewAt: careerApplicationsTable.interviewAt,
            interviewNotes: careerApplicationsTable.interviewNotes,
            createdAt: careerApplicationsTable.createdAt,
            assignedStaff: usersTable.name,
            department: departmentsTable.name,
            office: officesTable.name,
          }).from(careerApplicationsTable)
            .leftJoin(usersTable, eq(careerApplicationsTable.assignedUserId, usersTable.id))
            .leftJoin(departmentsTable, eq(careerApplicationsTable.departmentId, departmentsTable.id))
            .leftJoin(officesTable, eq(careerApplicationsTable.assignedOfficeId, officesTable.id))
            .where(conditions.length ? and(...conditions) : undefined)
            .orderBy(desc(careerApplicationsTable.createdAt))
            .limit(remaining + 1);
          records.push(...rows.map((row): EnquiryReportRecord => ({
            id: row.id,
            referenceNumber: row.referenceNumber,
            type: "jobs",
            submittedAt: row.createdAt,
            status: row.status,
            assignedStaff: row.assignedStaff,
            department: row.department,
            office: row.office,
            followUpAt: null,
            followUpRemarks: null,
            fields: {
              jobId: row.jobId,
              jobTitle: row.jobTitle,
              fullName: row.fullName,
              email: row.email,
              phone: row.phone,
              experience: row.experience,
              resumeOriginalName: row.resumeOriginalName,
              coverLetter: row.coverLetter,
              rejectionReason: row.rejectionReason,
              interviewAt: row.interviewAt,
              interviewNotes: row.interviewNotes,
            },
          })));
        }
      }
      if (records.length <= maxEnquiryReportRows) {
        const ids = records.filter((record) => record.type !== "jobs").map((record) => record.id);
        if (ids.length) {
          const followUps = await database.select().from(leadFollowUpsTable)
            .where(and(
              inArray(leadFollowUpsTable.leadType, ["shipping", "franchise"]),
              inArray(leadFollowUpsTable.leadId, ids),
            ))
            .orderBy(desc(leadFollowUpsTable.createdAt));
          const followUpMap = latestFollowUps(followUps);
          for (const record of records) {
            if (record.type === "jobs") continue;
            const followUp = followUpMap.get(record.id);
            if (followUp) {
              record.followUpAt = followUp.dueAt;
              record.followUpRemarks = followUp.remarks;
            }
          }
        }
      }
    }

    if (records.length > maxEnquiryReportRows) {
      return res.status(413).json({
        ok: false,
        message: `This report exceeds ${maxEnquiryReportRows.toLocaleString()} enquiries. Narrow the date range or select fewer enquiry types and try again.`,
      });
    }
    const workbook = await createEnquiryReportWorkbook(records, filters);
    const filename = `agi-enquiries-${filters.fromText ?? "all"}-to-${filters.toText ?? "all"}.xlsx`;
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Cache-Control", "private, no-store");
    return res.status(200).send(Buffer.from(workbook));
  } catch (error) {
    logger.error({ error }, "Super Admin enquiry report could not be generated");
    return res.status(503).json({ ok: false, message: "Unable to generate the enquiry report. Try a narrower date range or contact support." });
  }
});

router.get("/admin/dashboard", requireAdminSession, async (_req, res) => {
  const user = currentAdmin(res);
  const assignedOnly = !canAccess(user, "dashboard.view") || assignedRequestsOnly(user);
  if (!canAccess(user, "dashboard.view") && !canAccess(user, "reports.assigned.view")) {
    return res.status(403).json({ ok: false, message: "Your account cannot view dashboard or report data." });
  }
  try {
    if (assignedOnly) {
      const leads = (await loadStoredLeads()).filter((lead) => lead.assignedUserId === user.id);
      const followUps = localAdminStorageEnabled
        ? readAdminState().followUps.filter((item) => item.assignedUserId === user.id && !item.completedAt)
        : await assertDatabaseReady().select().from(leadFollowUpsTable).where(and(
          eq(leadFollowUpsTable.assignedUserId, user.id),
          isNull(leadFollowUpsTable.completedAt),
        ));
      const now = Date.now();
      const upcomingFollowUps = followUps.filter((item) => Date.parse(String(item.dueAt)) >= now);
      const [applications] = localAdminStorageEnabled
        ? [null]
        : await assertDatabaseReady().select({ total: count() }).from(careerApplicationsTable)
          .where(eq(careerApplicationsTable.assignedUserId, user.id));
      return res.status(200).json({
        ok: true,
        stats: {
          shippingLeads: leads.filter((lead) => lead.type === "shipping").length,
          franchiseLeads: leads.filter((lead) => lead.type === "franchise").length,
          totalLeads: leads.length,
          newLeads: leads.filter((lead) => lead.status === "New").length,
          hotLeads: leads.filter((lead) => lead.priority === "Hot").length,
          warmLeads: leads.filter((lead) => lead.priority === "Warm").length,
          coldLeads: leads.filter((lead) => lead.priority === "Cold").length,
          convertedLeads: leads.filter((lead) => lead.status === "Converted" || lead.status === "Approved").length,
          lostLeads: leads.filter((lead) => lead.status === "Lost" || lead.status === "Rejected").length,
          pendingFollowUps: followUps.length,
          totalJobApplications: applications?.total ?? 0,
          activeJobOpenings: 0,
        },
        recentLeads: leads.slice(0, 8),
        recentActivity: [],
        upcomingFollowUps: upcomingFollowUps.slice(0, 8),
      });
    }
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      const leads = state.leads;
      const now = Date.now();
      const pendingFollowUps = state.followUps.filter((followUp) => !followUp.completedAt);
      const upcomingFollowUps = pendingFollowUps.filter((followUp) => Date.parse(followUp.dueAt) >= now);
      const recentActivity = await listAdminActivity(10);
      let activeJobCount = 0;
      let applicationCount = 0;
      try {
        const careersPath = path.resolve(process.cwd(), "artifacts", "careers-store.json");
        const careersStore = JSON.parse(await fs.readFile(careersPath, "utf8")) as {
          jobs?: Array<{ published: boolean; filled: boolean }>;
          applications?: unknown[];
        };
        activeJobCount = careersStore.jobs?.filter((job) => job.published && !job.filled).length ?? 0;
        applicationCount = careersStore.applications?.length ?? 0;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      return res.status(200).json({
        ok: true,
        stats: {
          shippingLeads: leads.filter((lead) => lead.type === "shipping").length,
          franchiseLeads: leads.filter((lead) => lead.type === "franchise").length,
          totalLeads: leads.length,
          newLeads: leads.filter((lead) => lead.status === "New").length,
          hotLeads: leads.filter((lead) => lead.priority === "Hot").length,
          warmLeads: leads.filter((lead) => lead.priority === "Warm").length,
          coldLeads: leads.filter((lead) => lead.priority === "Cold").length,
          convertedLeads: leads.filter((lead) => lead.status === "Converted" || lead.status === "Approved").length,
          lostLeads: leads.filter((lead) => lead.status === "Lost" || lead.status === "Rejected").length,
          pendingFollowUps: pendingFollowUps.length,
          totalJobApplications: applicationCount,
          activeJobOpenings: activeJobCount,
        },
        recentLeads: leads.slice(0, 8),
        recentActivity,
        upcomingFollowUps: upcomingFollowUps.slice(0, 8),
      });
    }

    const database = assertDatabaseReady();
    const [shipping, franchise, jobs, applications, follows, recentActivity, recentQuotes, recentContacts] = await Promise.all([
      database.select({
        status: quoteRequestsTable.crmStatus,
        priority: quoteRequestsTable.leadPriority,
        total: count(),
      }).from(quoteRequestsTable).groupBy(quoteRequestsTable.crmStatus, quoteRequestsTable.leadPriority),
      database.select({
        status: contactLeadsTable.crmStatus,
        priority: contactLeadsTable.leadPriority,
        total: count(),
      }).from(contactLeadsTable)
        .where(eq(contactLeadsTable.source, "franchise-application"))
        .groupBy(contactLeadsTable.crmStatus, contactLeadsTable.leadPriority),
      database.select({ total: count() }).from(careersJobsTable)
        .where(and(eq(careersJobsTable.published, true), eq(careersJobsTable.filled, false))),
      database.select({ total: count() }).from(careerApplicationsTable),
      database.select({ total: count() }).from(leadFollowUpsTable).where(isNull(leadFollowUpsTable.completedAt)),
      listAdminActivity(10),
      database.select().from(quoteRequestsTable)
        .orderBy(desc(quoteRequestsTable.createdAt)).limit(8),
      database.select().from(contactLeadsTable)
        .where(eq(contactLeadsTable.source, "franchise-application"))
        .orderBy(desc(contactLeadsTable.createdAt)).limit(8),
    ]);
    const leadGroups = [...shipping, ...franchise];
    const leadTotals = leadGroups.reduce((totals, group) => {
      const total = Number(group.total);
      totals.totalLeads += total;
      if (group.status === "New") totals.newLeads += total;
      if (group.priority === "Hot") totals.hotLeads += total;
      if (group.priority === "Warm") totals.warmLeads += total;
      if (group.priority === "Cold") totals.coldLeads += total;
      if (group.status === "Converted" || group.status === "Approved") totals.convertedLeads += total;
      if (group.status === "Lost" || group.status === "Rejected") totals.lostLeads += total;
      return totals;
    }, {
      totalLeads: 0,
      newLeads: 0,
      hotLeads: 0,
      warmLeads: 0,
      coldLeads: 0,
      convertedLeads: 0,
      lostLeads: 0,
    });
    const leads = [...recentQuotes.map(storedLeadFromQuote), ...recentContacts.map(storedLeadFromFranchise)]
      .sort((left, right) => right.submittedAt.localeCompare(left.submittedAt))
      .slice(0, 8);
    return res.status(200).json({
      ok: true,
      stats: {
        shippingLeads: shipping.reduce((total, group) => total + Number(group.total), 0),
        franchiseLeads: franchise.reduce((total, group) => total + Number(group.total), 0),
        ...leadTotals,
        pendingFollowUps: follows[0]?.total ?? 0,
        totalJobApplications: applications[0]?.total ?? 0,
        activeJobOpenings: jobs[0]?.total ?? 0,
      },
      recentLeads: leads,
      recentActivity,
      upcomingFollowUps: [],
    });
  } catch (error) {
    logger.error({ error }, "Admin dashboard could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load dashboard data." });
  }
});

router.get("/admin/leads", requireAdminSession, async (req, res) => {
  const parsed = z.object({
    type: z.enum(["all", "shipping", "franchise"]).default("all"),
    q: z.string().trim().max(200).default(""),
    location: z.string().trim().max(120).default(""),
    frequency: z.string().trim().max(80).default(""),
    dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    status: z.string().trim().max(60).optional(),
    priority: z.enum(["Hot", "Warm", "Cold"]).optional(),
    departmentId: z.string().uuid().optional(),
    officeId: z.string().uuid().optional(),
    unassigned: z.enum(["true", "false"]).optional(),
    offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  }).safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ ok: false, message: "Invalid lead filters." });

  try {
    const { type, q, location, frequency, dateFrom, dateTo, status, priority, departmentId, officeId, unassigned, offset, limit } = parsed.data;
    const user = currentAdmin(res);
    const assignedOnly = assignedRequestsOnly(user);
    if (type !== "all" && !assignedOnly && !canAccess(user, `${type === "shipping" ? "shipping" : "franchise"}.view`)) {
      return res.status(403).json({ ok: false, message: "Your account cannot view this lead type." });
    }
    const query = q.toLowerCase();
    const leads = (await loadStoredLeads()).filter((lead) =>
      (assignedOnly ? lead.assignedUserId === user.id :
        type !== "all" || canAccess(user, `${lead.type === "shipping" ? "shipping" : "franchise"}.view`)) &&
      (type === "all" || lead.type === type) &&
      (!status || lead.status === status) &&
      (!priority || lead.priority === priority) &&
      (!departmentId || lead.departmentId === departmentId) &&
      (!officeId || lead.assignedOfficeId === officeId) &&
      (unassigned !== "true" || !lead.assignedUserId) &&
      (unassigned !== "false" || Boolean(lead.assignedUserId)) &&
      (!query || `${lead.name} ${lead.company ?? ""} ${lead.email} ${lead.phone}`.toLowerCase().includes(query)) &&
      (!location || Object.entries(lead.details)
        .filter(([key]) => /location|state|city|area|pickup|delivery/i.test(key))
        .some(([, value]) => String(value ?? "").toLowerCase().includes(location.toLowerCase()))) &&
      (!frequency || String(lead.details.frequency ?? "").toLowerCase().includes(frequency.toLowerCase())) &&
      (!dateFrom || lead.submittedAt.slice(0, 10) >= dateFrom) &&
      (!dateTo || lead.submittedAt.slice(0, 10) <= dateTo),
    );
    return res.status(200).json({
      ok: true,
      leads: leads.slice(offset, offset + limit),
      total: leads.length,
      hasMore: offset + limit < leads.length,
    });
  } catch (error) {
    logger.error({ error }, "Admin leads could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load leads." });
  }
});

router.patch("/admin/leads/:type/:id", requireAdminSession, async (req, res) => {
  const type = leadTypeFrom(req.params.type);
  const parsedId = z.string().min(1).max(80).safeParse(req.params.id);
  const id = parsedId.success ? parsedId.data : "";
  const parsed = z.object({
    status: z.string().trim().max(60).optional(),
    assignedUserId: z.string().uuid().nullable().optional(),
    departmentId: z.string().uuid().nullable().optional(),
    assignedOfficeId: z.string().uuid().nullable().optional(),
    lastContactedAt: z.string().datetime().nullable().optional(),
    estimatedBusinessValue: z.number().int().min(0).max(2_000_000_000).nullable().optional(),
  }).strict().safeParse(req.body ?? {});
  const validId = localAdminStorageEnabled
    ? /^[A-Za-z0-9_-]{1,80}$/.test(id)
    : /^\d+$/.test(id);
  if (!type || !parsedId.success || !validId ||
    !parsed.success || Object.keys(parsed.data).length === 0) {
    return res.status(400).json({ ok: false, message: "Provide a valid lead and at least one supported change." });
  }
  const user = currentAdmin(res);
  const assignedOnly = assignedRequestsOnly(user);
  if (!canAccess(user, `${type}.edit`) &&
    !(assignedOnly && canAccess(user, "requests.assigned.edit"))) {
    return res.status(403).json({ ok: false, message: "Your account cannot edit this lead type." });
  }
  if (assignedOnly && Object.keys(parsed.data).some((key) => !["status", "lastContactedAt"].includes(key))) {
    return res.status(403).json({ ok: false, message: "Employees can update progress only on their assigned requests." });
  }
  const hasAssignmentChange = parsed.data.assignedUserId !== undefined ||
    parsed.data.departmentId !== undefined ||
    parsed.data.assignedOfficeId !== undefined;
  if (hasAssignmentChange && !canAccess(user, `${type}.assign`)) {
    return res.status(403).json({ ok: false, message: "Your account cannot assign leads of this type." });
  }
  if (parsed.data.status && !statusForType(type, parsed.data.status)) {
    return res.status(400).json({ ok: false, message: "That status is not valid for this lead type." });
  }
  const admin = currentAdmin(res);
  try {
    const existingLead = (await loadStoredLeads()).find((lead) => lead.type === type && lead.id === id);
    if (!existingLead) return res.status(404).json({ ok: false, message: "Lead not found." });
    if (assignedOnly && existingLead.assignedUserId !== user.id) {
      return res.status(404).json({ ok: false, message: "Lead not found." });
    }
    if (parsed.data.assignedUserId) {
      const assignee = (await listAdminUsers()).find((user) =>
        user.id === parsed.data.assignedUserId && user.status === "active",
      );
      if (!assignee) return res.status(400).json({ ok: false, message: "Choose an active admin or staff account for assignment." });
      const departmentId = parsed.data.departmentId === undefined
        ? existingLead.departmentId
        : parsed.data.departmentId;
      if (departmentId && assignee.departmentId !== departmentId) {
        return res.status(400).json({ ok: false, message: "Assign the request to an employee in its selected department." });
      }
    }
    if (parsed.data.departmentId) {
      const activeDepartment = localAdminStorageEnabled
        ? readAdminState().departments.some((department) =>
          department.id === parsed.data.departmentId && department.status === "active",
        )
        : Boolean((await assertDatabaseReady().select({ id: departmentsTable.id }).from(departmentsTable)
          .where(and(
            eq(departmentsTable.id, parsed.data.departmentId),
            eq(departmentsTable.status, "active"),
          )).limit(1))[0]);
      if (!activeDepartment) return res.status(400).json({ ok: false, message: "Choose an active department." });
    }
    if (parsed.data.assignedOfficeId) {
      const officeExists = localAdminStorageEnabled
        ? readAdminState().offices.some((office) => office.id === parsed.data.assignedOfficeId)
        : Boolean((await assertDatabaseReady().select({ id: officesTable.id }).from(officesTable)
          .where(eq(officesTable.id, parsed.data.assignedOfficeId)).limit(1))[0]);
      if (!officeExists) return res.status(400).json({ ok: false, message: "Choose a valid branch." });
    }
    let updatedLead: StoredLead | undefined;
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      const lead = state.leads.find((item) => item.type === type && item.id === id);
      if (!lead) return res.status(404).json({ ok: false, message: "Lead not found." });
      if (parsed.data.status) lead.status = parsed.data.status;
      if (parsed.data.assignedUserId !== undefined) lead.assignedUserId = parsed.data.assignedUserId;
      if (parsed.data.departmentId !== undefined) lead.departmentId = parsed.data.departmentId;
      if (parsed.data.assignedOfficeId !== undefined) lead.assignedOfficeId = parsed.data.assignedOfficeId;
      if (parsed.data.lastContactedAt !== undefined) lead.lastContactedAt = parsed.data.lastContactedAt;
      if (parsed.data.estimatedBusinessValue !== undefined) lead.estimatedBusinessValue = parsed.data.estimatedBusinessValue;
      lead.updatedAt = new Date().toISOString();
      const assignmentChanged = existingLead.assignedUserId !== lead.assignedUserId ||
        existingLead.departmentId !== lead.departmentId ||
        existingLead.assignedOfficeId !== lead.assignedOfficeId;
      if (assignmentChanged) {
        state.requestAssignmentHistory.unshift({
          id: randomUUID(),
          requestType: type === "shipping" ? "quote" : "franchise",
          requestId: id,
          previousDepartmentId: existingLead.departmentId ?? null,
          departmentId: lead.departmentId ?? null,
          previousOfficeId: existingLead.assignedOfficeId ?? null,
          officeId: lead.assignedOfficeId ?? null,
          previousAssignedUserId: existingLead.assignedUserId,
          assignedUserId: lead.assignedUserId,
          changedByUserId: admin.id,
          source: "reassignment",
          createdAt: lead.updatedAt,
        });
      }
      state.activity.unshift({
        id: randomUUID(), userId: admin.id, action: "lead.updated", entityType: type, entityId: id,
        description: "Lead details updated.", createdAt: new Date().toISOString(),
      });
      writeAdminState(state);
      updatedLead = lead;
    } else {
      const database = assertDatabaseReady();
      const changes = {
        ...(parsed.data.status ? { crmStatus: parsed.data.status } : {}),
        ...(parsed.data.assignedUserId !== undefined ? { assignedUserId: parsed.data.assignedUserId } : {}),
        ...(parsed.data.departmentId !== undefined ? { departmentId: parsed.data.departmentId } : {}),
        ...(parsed.data.assignedOfficeId !== undefined ? { assignedOfficeId: parsed.data.assignedOfficeId } : {}),
        ...(parsed.data.lastContactedAt !== undefined ? { lastContactedAt: parsed.data.lastContactedAt ? new Date(parsed.data.lastContactedAt) : null } : {}),
        ...(parsed.data.estimatedBusinessValue !== undefined ? { estimatedBusinessValue: parsed.data.estimatedBusinessValue } : {}),
        updatedAt: new Date(),
      };
      updatedLead = await database.transaction(async (transaction) => {
        let updated: StoredLead | undefined;
        if (type === "shipping") {
          const [record] = await transaction.update(quoteRequestsTable).set(changes)
            .where(eq(quoteRequestsTable.id, Number(id))).returning();
          if (record) updated = storedLeadFromQuote(record);
        } else {
          const [record] = await transaction.update(contactLeadsTable).set(changes)
            .where(eq(contactLeadsTable.id, Number(id))).returning();
          if (record) updated = storedLeadFromFranchise(record);
        }
        if (!updated) return undefined;
        const nextAssignedUserId = parsed.data.assignedUserId === undefined
          ? existingLead.assignedUserId
          : parsed.data.assignedUserId;
        const nextDepartmentId = parsed.data.departmentId === undefined
          ? existingLead.departmentId ?? null
          : parsed.data.departmentId;
        const nextOfficeId = parsed.data.assignedOfficeId === undefined
          ? existingLead.assignedOfficeId ?? null
          : parsed.data.assignedOfficeId;
        const assignmentChanged = nextAssignedUserId !== existingLead.assignedUserId ||
          nextDepartmentId !== (existingLead.departmentId ?? null) ||
          nextOfficeId !== (existingLead.assignedOfficeId ?? null);
        if (assignmentChanged) {
          await transaction.insert(requestAssignmentHistoryTable).values({
            requestType: type === "shipping" ? "quote" : "franchise",
            requestId: id,
            previousDepartmentId: existingLead.departmentId ?? null,
            departmentId: nextDepartmentId,
            previousOfficeId: existingLead.assignedOfficeId ?? null,
            officeId: nextOfficeId,
            previousAssignedUserId: existingLead.assignedUserId,
            assignedUserId: nextAssignedUserId,
            changedByUserId: admin.id,
            source: "reassignment",
          });
        }
        await transaction.insert(activityLogsTable).values({
          userId: admin.id, action: "lead.updated", entityType: type, entityId: id, description: "Lead details updated.",
        });
        return updated;
      });
    }
    if (!updatedLead) return res.status(404).json({ ok: false, message: "Lead not found." });
    return res.status(200).json({ ok: true, lead: updatedLead });
  } catch (error) {
    logger.error({ error }, "Admin lead could not be updated");
    return res.status(503).json({ ok: false, message: "Unable to update this lead." });
  }
});

router.get("/admin/leads/:type/:id/history", requireAdminSession, async (req, res) => {
  const type = leadTypeFrom(req.params.type);
  const id = z.string().min(1).max(80).safeParse(req.params.id);
  if (!type || !id.success) return res.status(400).json({ ok: false, message: "Invalid lead reference." });
  const user = currentAdmin(res);
  const assignedOnly = assignedRequestsOnly(user);
  if (!canAccess(user, `${type}.view`) &&
    !(assignedOnly && canAccess(user, "requests.assigned.view"))) {
    return res.status(403).json({ ok: false, message: "Your account cannot view this lead history." });
  }
  try {
    const lead = (await loadStoredLeads()).find((item) => item.type === type && item.id === id.data);
    if (!lead || (assignedOnly && lead.assignedUserId !== user.id)) {
      return res.status(404).json({ ok: false, message: "Lead not found." });
    }
    const requestType = type === "shipping" ? "quote" : "franchise";
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      const usersById = new Map(state.users.map((item) => [item.id, item.name]));
      return res.status(200).json({
        ok: true,
        interactions: state.activity.filter((item) => item.entityType === type && item.entityId === id.data).slice(0, 100),
        scores: state.scoreHistory.filter((item) => item.leadType === type && item.leadId === id.data).slice(0, 100),
        assignments: state.requestAssignmentHistory
          .filter((item) => item.requestType === requestType && item.requestId === id.data)
          .slice(0, 100)
          .map((item) => ({
            ...item,
            previousAssigneeName: item.previousAssignedUserId ? usersById.get(item.previousAssignedUserId) ?? null : null,
            assigneeName: item.assignedUserId ? usersById.get(item.assignedUserId) ?? null : null,
          })),
      });
    }
    const database = assertDatabaseReady();
    const [interactions, scores, assignments] = await Promise.all([
      database.select().from(leadInteractionsTable).where(and(
        eq(leadInteractionsTable.leadType, type),
        eq(leadInteractionsTable.leadId, id.data),
      )).orderBy(desc(leadInteractionsTable.createdAt)).limit(100),
      database.select().from(leadScoreHistoryTable).where(and(
        eq(leadScoreHistoryTable.leadType, type),
        eq(leadScoreHistoryTable.leadId, id.data),
      )).orderBy(desc(leadScoreHistoryTable.createdAt)).limit(100),
      database.select().from(requestAssignmentHistoryTable).where(and(
        eq(requestAssignmentHistoryTable.requestType, requestType),
        eq(requestAssignmentHistoryTable.requestId, id.data),
      )).orderBy(desc(requestAssignmentHistoryTable.createdAt)).limit(100),
    ]);
    const usersById = new Map((await listAdminUsers()).map((item) => [item.id, item.name]));
    return res.status(200).json({
      ok: true,
      interactions,
      scores,
      assignments: assignments.map((item) => ({
        ...item,
        previousAssigneeName: item.previousAssignedUserId ? usersById.get(item.previousAssignedUserId) ?? null : null,
        assigneeName: item.assignedUserId ? usersById.get(item.assignedUserId) ?? null : null,
      })),
    });
  } catch (error) {
    logger.error({ error }, "Lead history could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load lead history." });
  }
});

router.post("/admin/leads/:type/:id/notes", requireAdminSession, async (req, res) => {
  const type = leadTypeFrom(req.params.type);
  const id = z.string().min(1).max(80).safeParse(req.params.id);
  const parsed = z.object({ note: z.string().trim().min(2).max(2000) }).strict().safeParse(req.body ?? {});
  if (!type || !id.success || !parsed.success) return res.status(400).json({ ok: false, message: "Enter a note for a valid lead." });
  const user = currentAdmin(res);
  const assignedOnly = assignedRequestsOnly(user);
  if (!canAccess(user, `${type}.edit`) &&
    !(assignedOnly && canAccess(user, "requests.assigned.edit"))) {
    return res.status(403).json({ ok: false, message: "Your account cannot add notes to this lead type." });
  }
  try {
    const lead = (await loadStoredLeads()).find((item) => item.type === type && item.id === id.data);
    if (!lead || (assignedOnly && lead.assignedUserId !== user.id)) {
      return res.status(404).json({ ok: false, message: "Lead not found." });
    }
    const createdAt = new Date().toISOString();
    const note = {
      id: randomUUID(), userId: user.id, action: "lead.note.added", entityType: type,
      entityId: id.data, description: parsed.data.note, createdAt,
    };
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      state.activity.unshift(note);
      writeAdminState(state);
    } else {
      await assertDatabaseReady().insert(leadInteractionsTable).values({
        leadType: type,
        leadId: id.data,
        userId: user.id,
        action: "note",
        details: { note: parsed.data.note },
      });
      await assertDatabaseReady().insert(activityLogsTable).values({
        userId: user.id, action: "lead.note.added", entityType: type,
        entityId: id.data, description: "Internal lead note added.",
      });
    }
    return res.status(201).json({ ok: true, note: { id: note.id, description: note.description, createdAt } });
  } catch (error) {
    logger.error({ error }, "Lead note could not be saved");
    return res.status(503).json({ ok: false, message: "Unable to save this internal note." });
  }
});

router.post("/admin/leads/:type/:id/score-override", requireAdminSession, requirePermission("lead_scoring.manage"), async (req, res) => {
  const type = leadTypeFrom(req.params.type);
  const id = z.string().min(1).max(80).safeParse(req.params.id);
  const parsed = z.object({
    score: z.number().int().min(0).max(100),
    reason: z.string().trim().min(10).max(1000),
  }).strict().safeParse(req.body ?? {});
  if (!type || !id.success || !parsed.success) {
    return res.status(400).json({ ok: false, message: "Provide a score from 0 to 100 and an override reason of at least 10 characters." });
  }
  if (!canAccess(currentAdmin(res), `${type}.edit`)) {
    return res.status(403).json({ ok: false, message: "Your account cannot change scores for this lead type." });
  }
  try {
    const priority = parsed.data.score >= 75 ? "Hot" : parsed.data.score >= 45 ? "Warm" : "Cold";
    const user = currentAdmin(res);
    const now = new Date().toISOString();
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      const lead = state.leads.find((item) => item.type === type && item.id === id.data);
      if (!lead) return res.status(404).json({ ok: false, message: "Lead not found." });
      lead.score = parsed.data.score;
      lead.priority = priority;
      lead.updatedAt = now;
      state.scoreHistory.unshift({
        id: randomUUID(), leadType: type, leadId: id.data, score: parsed.data.score, priority,
        breakdown: lead.scoreBreakdown, overrideReason: parsed.data.reason, createdByUserId: user.id, createdAt: now,
      });
      state.activity.unshift({
        id: randomUUID(), userId: user.id, action: "lead.score.overridden", entityType: type,
        entityId: id.data, description: "Lead score override recorded.", createdAt: now,
      });
      writeAdminState(state);
      return res.status(200).json({ ok: true, lead });
    }
    const database = assertDatabaseReady();
    if (type === "shipping") {
      const [lead] = await database.update(quoteRequestsTable).set({
        leadScore: parsed.data.score, leadPriority: priority, updatedAt: new Date(now),
      }).where(eq(quoteRequestsTable.id, Number(id.data))).returning();
      if (!lead) return res.status(404).json({ ok: false, message: "Lead not found." });
    } else {
      const [lead] = await database.update(contactLeadsTable).set({
        leadScore: parsed.data.score, leadPriority: priority, updatedAt: new Date(now),
      }).where(eq(contactLeadsTable.id, Number(id.data))).returning();
      if (!lead) return res.status(404).json({ ok: false, message: "Lead not found." });
    }
    await database.insert(leadScoreHistoryTable).values({
      leadType: type, leadId: id.data, score: parsed.data.score, priority,
      breakdown: { manualOverride: parsed.data.score },
      overrideReason: parsed.data.reason, createdByUserId: user.id,
    });
    await database.insert(activityLogsTable).values({
      userId: user.id, action: "lead.score.overridden", entityType: type,
      entityId: id.data, description: "Lead score override recorded.",
    });
    return res.status(200).json({ ok: true, score: parsed.data.score, priority });
  } catch (error) {
    logger.error({ error }, "Lead score override failed");
    return res.status(503).json({ ok: false, message: "Unable to override the lead score." });
  }
});

router.get("/admin/settings/scoring", requireAdminSession, requirePermission("lead_scoring.view"), async (_req, res) => {
  try {
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      const shippingWeights = { ...defaultLeadScoreWeights.shipping, ...state.scoreWeights.shipping };
      const franchiseWeights = { ...defaultLeadScoreWeights.franchise, ...state.scoreWeights.franchise };
      return res.status(200).json({
        ok: true,
        weights: {
          shipping: validLeadScoreWeights({ shipping: shippingWeights, franchise: defaultLeadScoreWeights.franchise })
            ? shippingWeights
            : defaultLeadScoreWeights.shipping,
          franchise: validLeadScoreWeights({ shipping: defaultLeadScoreWeights.shipping, franchise: franchiseWeights })
            ? franchiseWeights
            : defaultLeadScoreWeights.franchise,
        },
      });
    }
    const [setting] = await assertDatabaseReady().select().from(adminSettingsTable)
      .where(eq(adminSettingsTable.key, "lead_score_weights")).limit(1);
    const value = setting?.value;
    return res.status(200).json({
      ok: true,
      weights: validLeadScoreWeights(value) ? value : defaultLeadScoreWeights,
    });
  } catch (error) {
    logger.error({ error }, "Lead scoring settings could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load scoring settings." });
  }
});

router.put("/admin/settings/scoring", requireAdminSession, requirePermission("lead_scoring.manage"), async (req, res) => {
  if (!validLeadScoreWeights(req.body?.weights)) {
    return res.status(400).json({ ok: false, message: "Each scoring group must use the existing criteria and total exactly 100 points." });
  }
  try {
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      state.scoreWeights = req.body.weights;
      writeAdminState(state);
    } else {
      const user = currentAdmin(res);
      await assertDatabaseReady().insert(adminSettingsTable).values({
        key: "lead_score_weights",
        value: req.body.weights,
        updatedByUserId: user.id,
        updatedAt: new Date(),
      }).onConflictDoUpdate({
        target: adminSettingsTable.key,
        set: { value: req.body.weights, updatedByUserId: user.id, updatedAt: new Date() },
      });
    }
    return res.status(200).json({ ok: true, weights: req.body.weights });
  } catch (error) {
    logger.error({ error }, "Lead scoring settings could not be saved");
    return res.status(503).json({ ok: false, message: "Unable to save scoring settings." });
  }
});

router.get("/admin/follow-ups", requireAdminSession, requirePermission("followups.view"), async (req, res) => {
  const parsed = z.object({
    status: z.enum(["all", "pending", "completed", "overdue"]).default("all"),
    offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  }).safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ ok: false, message: "Invalid follow-up filters." });
  try {
    const now = Date.now();
    const user = currentAdmin(res);
    const rawItems: Array<StoredFollowUp | typeof leadFollowUpsTable.$inferSelect> = localAdminStorageEnabled
      ? readAdminState().followUps
      : await assertDatabaseReady().select().from(leadFollowUpsTable).orderBy(leadFollowUpsTable.dueAt);
    const leads = await loadStoredLeads();
    const items = rawItems.filter((item) =>
      (assignedRequestsOnly(user)
        ? item.assignedUserId === user.id && leads.some((lead) =>
          lead.type === item.leadType && lead.id === item.leadId && lead.assignedUserId === user.id,
        )
        : canAccess(user, `${item.leadType}.view`)) && (
        parsed.data.status === "all" ||
        (parsed.data.status === "completed" && Boolean(item.completedAt)) ||
        (parsed.data.status === "pending" && !item.completedAt) ||
        (parsed.data.status === "overdue" && !item.completedAt && Date.parse(String(item.dueAt)) < now)
      ),
    );
    const expanded = items.map((item) => ({
      ...item,
      lead: leads.find((lead) => lead.type === item.leadType && lead.id === item.leadId) ?? null,
    }));
    return res.status(200).json({
      ok: true,
      followUps: expanded.slice(parsed.data.offset, parsed.data.offset + parsed.data.limit),
      total: expanded.length,
      hasMore: parsed.data.offset + parsed.data.limit < expanded.length,
    });
  } catch (error) {
    logger.error({ error }, "Admin follow-ups could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load follow-ups." });
  }
});

router.post("/admin/follow-ups", requireAdminSession, requirePermission("followups.create"), async (req, res) => {
  const parsed = z.object({
    leadType: z.enum(["shipping", "franchise"]),
    leadId: z.string().min(1).max(80),
    assignedUserId: z.string().uuid().nullable().optional(),
    dueAt: z.string().datetime(),
    remarks: z.string().trim().max(2000).optional().default(""),
  }).strict().safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ ok: false, message: "Provide a valid lead, follow-up date, and optional remarks." });
  if (parsed.data.assignedUserId !== undefined && !canAccess(currentAdmin(res), "followups.assign")) {
    return res.status(403).json({ ok: false, message: "Your account cannot assign follow-ups." });
  }
  try {
    const lead = (await loadStoredLeads()).find((item) => item.type === parsed.data.leadType && item.id === parsed.data.leadId);
    if (!lead) return res.status(404).json({ ok: false, message: "Lead not found." });
    const admin = currentAdmin(res);
    if (assignedRequestsOnly(admin) && lead.assignedUserId !== admin.id) {
      return res.status(404).json({ ok: false, message: "Lead not found." });
    }
    if (parsed.data.assignedUserId) {
      const assignee = (await listAdminUsers()).find((item) =>
        item.id === parsed.data.assignedUserId && item.status === "active",
      );
      if (!assignee) return res.status(400).json({ ok: false, message: "Choose an active admin or staff account for assignment." });
    }
    const now = new Date().toISOString();
    const followUp = {
      id: randomUUID(),
      leadType: parsed.data.leadType,
      leadId: parsed.data.leadId,
      assignedUserId: parsed.data.assignedUserId ?? admin.id,
      dueAt: parsed.data.dueAt,
      remarks: parsed.data.remarks || null,
      completedAt: null,
      createdByUserId: admin.id,
      createdAt: now,
      updatedAt: now,
    };
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      state.followUps.unshift(followUp);
      state.activity.unshift({
        id: randomUUID(), userId: admin.id, action: "follow_up.created", entityType: parsed.data.leadType,
        entityId: parsed.data.leadId, description: "Follow-up reminder created.", createdAt: now,
      });
      writeAdminState(state);
    } else {
      await assertDatabaseReady().insert(leadFollowUpsTable).values({
        ...followUp,
        dueAt: new Date(followUp.dueAt),
        createdAt: new Date(followUp.createdAt),
        updatedAt: new Date(followUp.updatedAt),
      });
    }
    return res.status(201).json({ ok: true, followUp });
  } catch (error) {
    logger.error({ error }, "Admin follow-up could not be created");
    return res.status(503).json({ ok: false, message: "Unable to schedule the follow-up." });
  }
});

router.patch("/admin/follow-ups/:id/complete", requireAdminSession, requirePermission("followups.edit"), async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ ok: false, message: "Invalid follow-up ID." });
  const user = currentAdmin(res);
  try {
    const completedAt = new Date().toISOString();
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      const item = state.followUps.find((followUp) => followUp.id === id.data);
      if (!item) return res.status(404).json({ ok: false, message: "Follow-up not found." });
      if (assignedRequestsOnly(user) &&
        (item.assignedUserId !== user.id ||
          !state.leads.some((lead) => lead.type === item.leadType && lead.id === item.leadId && lead.assignedUserId === user.id))) {
        return res.status(404).json({ ok: false, message: "Follow-up not found." });
      }
      item.completedAt = completedAt;
      item.updatedAt = completedAt;
      writeAdminState(state);
      return res.status(200).json({ ok: true, followUp: item });
    }
    const database = assertDatabaseReady();
    const [existing] = await database.select().from(leadFollowUpsTable)
      .where(eq(leadFollowUpsTable.id, id.data)).limit(1);
    if (!existing) return res.status(404).json({ ok: false, message: "Follow-up not found." });
    if (assignedRequestsOnly(user)) {
      const lead = (await loadStoredLeads()).find((entry) =>
        entry.type === existing.leadType && entry.id === existing.leadId && entry.assignedUserId === user.id,
      );
      if (existing.assignedUserId !== user.id || !lead) {
        return res.status(404).json({ ok: false, message: "Follow-up not found." });
      }
    }
    const [item] = await database.update(leadFollowUpsTable)
      .set({ completedAt: new Date(completedAt), updatedAt: new Date(completedAt) })
      .where(eq(leadFollowUpsTable.id, id.data)).returning();
    if (!item) return res.status(404).json({ ok: false, message: "Follow-up not found." });
    return res.status(200).json({ ok: true, followUp: item });
  } catch (error) {
    logger.error({ error }, "Admin follow-up could not be completed");
    return res.status(503).json({ ok: false, message: "Unable to complete the follow-up." });
  }
});

router.get("/admin/careers/summary", requireAdminSession, requirePermission("careers.view"), async (_req, res) => {
  try {
    if (localAdminStorageEnabled) {
      const careersPath = path.resolve(process.cwd(), "artifacts", "careers-store.json");
      try {
        const value = JSON.parse(await fs.readFile(careersPath, "utf8")) as {
          jobs?: Array<{ published: boolean; filled: boolean }>;
          applications?: unknown[];
        };
        return res.status(200).json({
          ok: true,
          activeJobOpenings: value.jobs?.filter((job) => job.published && !job.filled).length ?? 0,
          totalJobApplications: value.applications?.length ?? 0,
        });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          return res.status(200).json({ ok: true, activeJobOpenings: 0, totalJobApplications: 0 });
        }
        throw error;
      }
    }
    const database = assertDatabaseReady();
    const [jobs, applications] = await Promise.all([
      database.select({ total: count() }).from(careersJobsTable)
        .where(and(eq(careersJobsTable.published, true), eq(careersJobsTable.filled, false))),
      database.select({ total: count() }).from(careerApplicationsTable),
    ]);
    return res.status(200).json({
      ok: true,
      activeJobOpenings: jobs[0]?.total ?? 0,
      totalJobApplications: applications[0]?.total ?? 0,
    });
  } catch (error) {
    logger.error({ error }, "Careers admin summary could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load recruitment statistics." });
  }
});

router.get("/admin/hr/careers", requireAdminSession, async (req, res) => {
  const user = currentAdmin(res);
  const assignedOnly = canAccess(user, "applications.assigned.view") && !canAccess(user, "applications.view");
  if (!assignedOnly && (!canAccess(user, "careers.view") || !canAccess(user, "applications.view"))) {
    return res.status(403).json({ ok: false, message: "Your account cannot view recruitment data." });
  }
  const offset = z.coerce.number().int().min(0).max(1_000_000).safeParse(req.query.offset ?? 0);
  if (!offset.success) return res.status(400).json({ ok: false, message: "Invalid application page offset." });
  if (localAdminStorageEnabled) {
    const careersPath = path.resolve(process.cwd(), "artifacts", "careers-store.json");
    try {
      const value = JSON.parse(await fs.readFile(careersPath, "utf8")) as {
        jobs?: Array<{ id: string; title: string; department: string; location: string; employmentType: string; published: boolean; filled: boolean }>;
        applications?: Array<{ id: string; referenceNumber?: string; jobTitle: string; fullName: string; email: string; phone: string; experience: string; status: string; rejectionReason?: string | null; createdAt: string; assignedUserId?: string | null }>;
      };
      const visibleApplications = (value.applications ?? [])
        .filter((application) => !assignedOnly || application.assignedUserId === user.id);
      const applications = visibleApplications
        .slice()
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
        .slice(offset.data, offset.data + 50)
        .map((application) => ({
          ...application,
          assignedUserId: application.assignedUserId ?? null,
          referenceNumber: application.referenceNumber ?? `AGI-TA-${new Date(application.createdAt).getFullYear()}-${application.id.slice(0, 6).toUpperCase()}`,
        }));
      const statusCounts: Record<string, number> = {};
      for (const application of visibleApplications) {
        const status = application.status || "new";
        statusCounts[status] = (statusCounts[status] ?? 0) + 1;
      }
      return res.status(200).json({
        ok: true,
        jobs: assignedOnly ? [] : value.jobs ?? [],
        applications,
        total: visibleApplications.length,
        hasMore: offset.data + applications.length < visibleApplications.length,
        statusCounts,
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return res.status(200).json({ ok: true, jobs: [], applications: [], total: 0, hasMore: false, statusCounts: {} });
      }
      throw error;
    }
  }
  try {
    const database = assertDatabaseReady();
    const pageSize = 50;
    const [jobs, applications, total, statusCounts] = await Promise.all([
      assignedOnly ? Promise.resolve([]) : database.select({
        id: careersJobsTable.id,
        title: careersJobsTable.title,
        department: careersJobsTable.department,
        location: careersJobsTable.location,
        employmentType: careersJobsTable.employmentType,
        published: careersJobsTable.published,
        filled: careersJobsTable.filled,
      }).from(careersJobsTable).orderBy(desc(careersJobsTable.createdAt)),
      database.select({
        id: careerApplicationsTable.id,
        referenceNumber: careerApplicationsTable.referenceNumber,
        jobTitle: careerApplicationsTable.jobTitle,
        fullName: careerApplicationsTable.fullName,
        email: careerApplicationsTable.email,
        phone: careerApplicationsTable.phone,
        experience: careerApplicationsTable.experience,
        status: careerApplicationsTable.status,
        rejectionReason: careerApplicationsTable.rejectionReason,
        assignedUserId: careerApplicationsTable.assignedUserId,
        createdAt: careerApplicationsTable.createdAt,
      }).from(careerApplicationsTable)
        .where(assignedOnly ? eq(careerApplicationsTable.assignedUserId, user.id) : undefined)
        .orderBy(desc(careerApplicationsTable.createdAt))
        .limit(pageSize)
        .offset(offset.data),
      database.select({ total: count() }).from(careerApplicationsTable)
        .where(assignedOnly ? eq(careerApplicationsTable.assignedUserId, user.id) : undefined),
      database.select({ status: careerApplicationsTable.status, total: count() })
        .from(careerApplicationsTable)
        .where(assignedOnly ? eq(careerApplicationsTable.assignedUserId, user.id) : undefined)
        .groupBy(careerApplicationsTable.status),
    ]);
    return res.status(200).json({
      ok: true,
      jobs,
      applications,
      total: total[0]?.total ?? 0,
      hasMore: applications.length === pageSize,
      statusCounts: Object.fromEntries(statusCounts.map((item) => [item.status, item.total])),
    });
  } catch (error) {
    logger.error({ error }, "HR careers data could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load recruitment data." });
  }
});

router.patch("/admin/hr/careers/applications/:id/assignment", requireAdminSession, requirePermission("applications.assign"), async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = z.object({ assignedUserId: z.string().uuid().nullable() }).strict().safeParse(req.body ?? {});
  if (!id.success || !parsed.success) return res.status(400).json({ ok: false, message: "Choose a valid employee for this application." });
  const actor = currentAdmin(res);
  try {
    const assignee = parsed.data.assignedUserId
      ? (await listAdminUsers()).find((item) =>
        item.id === parsed.data.assignedUserId && item.status === "active" && item.role === "staff" && !item.isSuperAdmin,
      )
      : null;
    if (parsed.data.assignedUserId && !assignee) {
      return res.status(400).json({ ok: false, message: "Choose an active staff account." });
    }

    if (localAdminStorageEnabled) {
      const careersPath = path.resolve(process.cwd(), "artifacts", "careers-store.json");
      const value = JSON.parse(await fs.readFile(careersPath, "utf8")) as {
        applications?: Array<Record<string, unknown> & {
          id: string;
          assignedUserId?: string | null;
          departmentId?: string | null;
          assignedOfficeId?: string | null;
        }>;
      };
      const application = value.applications?.find((item) => item.id === id.data);
      if (!application) return res.status(404).json({ ok: false, message: "Application not found." });
      if (application.assignedUserId === parsed.data.assignedUserId) {
        return res.status(200).json({ ok: true, assignedUserId: application.assignedUserId ?? null });
      }
      const previousAssignedUserId = application.assignedUserId ?? null;
      application.assignedUserId = parsed.data.assignedUserId;
      application.updatedAt = new Date().toISOString();
      await fs.writeFile(careersPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
      const state = readAdminState();
      state.requestAssignmentHistory.unshift({
        id: randomUUID(),
        requestType: "job_application",
        requestId: id.data,
        previousDepartmentId: application.departmentId ?? null,
        departmentId: application.departmentId ?? null,
        previousOfficeId: application.assignedOfficeId ?? null,
        officeId: application.assignedOfficeId ?? null,
        previousAssignedUserId,
        assignedUserId: parsed.data.assignedUserId,
        changedByUserId: actor.id,
        source: "reassignment",
        createdAt: new Date().toISOString(),
      });
      if (parsed.data.assignedUserId) {
        state.notifications.unshift({
          id: randomUUID(),
          userId: parsed.data.assignedUserId,
          type: "assigned_request",
          title: "A job application was assigned to you",
          body: typeof application.fullName === "string" ? application.fullName : null,
          entityType: "career_application",
          entityId: id.data,
          readAt: null,
          createdAt: new Date().toISOString(),
        });
      }
      writeAdminState(state);
      await recordAdminAudit(actor.id, "career_application.assigned", "career_application", id.data, "Job application assignment updated.");
      return res.status(200).json({ ok: true, assignedUserId: parsed.data.assignedUserId });
    }

    const database = assertDatabaseReady();
    const result = await database.transaction(async (transaction) => {
      const [application] = await transaction.select({
        id: careerApplicationsTable.id,
        departmentId: careerApplicationsTable.departmentId,
        assignedOfficeId: careerApplicationsTable.assignedOfficeId,
        assignedUserId: careerApplicationsTable.assignedUserId,
      }).from(careerApplicationsTable)
        .where(eq(careerApplicationsTable.id, id.data))
        .for("update")
        .limit(1);
      if (!application) return null;
      if (application.assignedUserId === parsed.data.assignedUserId) {
        return { assignedUserId: application.assignedUserId };
      }
      const [updated] = await transaction.update(careerApplicationsTable)
        .set({ assignedUserId: parsed.data.assignedUserId, updatedAt: new Date() })
        .where(eq(careerApplicationsTable.id, id.data))
        .returning({ assignedUserId: careerApplicationsTable.assignedUserId });
      await transaction.insert(requestAssignmentHistoryTable).values({
        requestType: "job_application",
        requestId: id.data,
        previousDepartmentId: application.departmentId,
        departmentId: application.departmentId,
        previousOfficeId: application.assignedOfficeId,
        officeId: application.assignedOfficeId,
        previousAssignedUserId: application.assignedUserId,
        assignedUserId: parsed.data.assignedUserId,
        changedByUserId: actor.id,
        source: "reassignment",
      });
      if (parsed.data.assignedUserId) {
        await transaction.insert(adminNotificationsTable).values({
          userId: parsed.data.assignedUserId,
          type: "assigned_request",
          title: "A job application was assigned to you",
          entityType: "career_application",
          entityId: id.data,
        });
      }
      return updated;
    });
    if (!result) return res.status(404).json({ ok: false, message: "Application not found." });
    await recordAdminAudit(actor.id, "career_application.assigned", "career_application", id.data, "Job application assignment updated.");
    return res.status(200).json({ ok: true, assignedUserId: result.assignedUserId });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return res.status(404).json({ ok: false, message: "Application not found." });
    logger.error({ error }, "HR application assignment could not be updated");
    return res.status(503).json({ ok: false, message: "Unable to update the application assignment." });
  }
});

router.get("/admin/hr/careers/applications/:id/history", requireAdminSession, async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ ok: false, message: "Please provide a valid application ID." });
  const user = currentAdmin(res);
  if (!canAccess(user, "applications.view") && !canAccess(user, "applications.assigned.view")) {
    return res.status(403).json({ ok: false, message: "Your account cannot view application history." });
  }
  if (localAdminStorageEnabled) {
    const careersPath = path.resolve(process.cwd(), "artifacts", "careers-store.json");
    try {
      const value = JSON.parse(await fs.readFile(careersPath, "utf8")) as {
        applications?: Array<{ id: string; status: string; assignedUserId?: string | null; statusHistory?: Array<{ status: string; rejectionReason: string | null; changedAt: string }> }>;
      };
      const application = value.applications?.find((item) => item.id === id.data);
      if (!application || !canViewCareerApplication(user, application.assignedUserId)) return res.status(404).json({ ok: false, message: "Application not found." });
      const state = readAdminState();
      const usersById = new Map(state.users.map((item) => [item.id, item.name]));
      return res.status(200).json({
        ok: true,
        history: (application.statusHistory ?? []).map((item) => ({
          previousStatus: null,
          status: item.status,
          rejectionReason: item.rejectionReason,
          changedAt: item.changedAt,
          changedByUserId: null,
        })),
        assignments: state.requestAssignmentHistory
          .filter((item) => item.requestType === "job_application" && item.requestId === id.data)
          .slice(0, 100)
          .map((item) => ({
            ...item,
            previousAssigneeName: item.previousAssignedUserId ? usersById.get(item.previousAssignedUserId) ?? null : null,
            assigneeName: item.assignedUserId ? usersById.get(item.assignedUserId) ?? null : null,
          })),
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return res.status(404).json({ ok: false, message: "Application not found." });
      throw error;
    }
  }
  try {
    const database = assertDatabaseReady();
    const [application] = await database.select({ assignedUserId: careerApplicationsTable.assignedUserId })
      .from(careerApplicationsTable).where(eq(careerApplicationsTable.id, id.data)).limit(1);
    if (!application || !canViewCareerApplication(user, application.assignedUserId)) {
      return res.status(404).json({ ok: false, message: "Application not found." });
    }
    const [history, assignments] = await Promise.all([database
      .select({
        previousStatus: careerApplicationStatusHistoryTable.previousStatus,
        status: careerApplicationStatusHistoryTable.newStatus,
        rejectionReason: careerApplicationStatusHistoryTable.rejectionReason,
        changedAt: careerApplicationStatusHistoryTable.createdAt,
        changedByUserId: careerApplicationStatusHistoryTable.changedByUserId,
      })
      .from(careerApplicationStatusHistoryTable)
      .where(eq(careerApplicationStatusHistoryTable.applicationId, id.data))
      .orderBy(desc(careerApplicationStatusHistoryTable.createdAt)),
    database.select().from(requestAssignmentHistoryTable).where(and(
      eq(requestAssignmentHistoryTable.requestType, "job_application"),
      eq(requestAssignmentHistoryTable.requestId, id.data),
    )).orderBy(desc(requestAssignmentHistoryTable.createdAt)).limit(100)]);
    const usersById = new Map((await listAdminUsers()).map((item) => [item.id, item.name]));
    return res.status(200).json({
      ok: true,
      history,
      assignments: assignments.map((item) => ({
        ...item,
        previousAssigneeName: item.previousAssignedUserId ? usersById.get(item.previousAssignedUserId) ?? null : null,
        assigneeName: item.assignedUserId ? usersById.get(item.assignedUserId) ?? null : null,
      })),
    });
  } catch (error) {
    logger.error({ error }, "HR application history could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load application history." });
  }
});

router.patch("/admin/hr/careers/applications/:id", requireAdminSession, requirePermission("applications.view"), async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = hrApplicationStatusSchema.safeParse(req.body ?? {});
  if (!id.success || !parsed.success) {
    return res.status(400).json({ ok: false, message: "Provide a valid application status and any required rejection reason." });
  }
  const user = currentAdmin(res);
  const specificPermission = parsed.data.status === "rejected"
    ? "applications.reject"
    : parsed.data.status === "shortlisted"
      ? "applications.shortlist"
      : "applications.edit";
  if (!canAccess(user, specificPermission)) {
    return res.status(403).json({ ok: false, message: "You do not have permission to change this application status." });
  }

  if (localAdminStorageEnabled) {
    const careersPath = path.resolve(process.cwd(), "artifacts", "careers-store.json");
    try {
      const value = JSON.parse(await fs.readFile(careersPath, "utf8")) as {
        jobs?: unknown[];
        applications?: Array<Record<string, unknown> & { id: string; status: string; rejectionReason?: string | null; statusHistory?: Array<{ status: string; rejectionReason: string | null; changedAt: string }> }>;
      };
      const application = value.applications?.find((item) => item.id === id.data);
      if (!application) return res.status(404).json({ ok: false, message: "Application not found." });
      const previousStatus = application.status;
      const previousRejectionReason = application.rejectionReason ?? null;
      const nextRejectionReason = parsed.data.rejectionReason ?? null;
      const now = new Date().toISOString();
      application.status = parsed.data.status;
      application.rejectionReason = nextRejectionReason;
      const changed = previousStatus !== parsed.data.status ||
        previousRejectionReason !== nextRejectionReason;
      if (changed) {
        application.statusHistory = [
          ...(application.statusHistory ?? []),
          { status: parsed.data.status, rejectionReason: nextRejectionReason, changedAt: now },
        ];
      }
      await fs.mkdir(path.dirname(careersPath), { recursive: true });
      await fs.writeFile(careersPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
      if (changed) {
        await recordAdminAudit(user.id, "career_application.status_changed", "career_application", application.id,
          `Application status changed from ${previousStatus} to ${parsed.data.status}.`);
      }
      return res.status(200).json({
        ok: true,
        application: {
          id: application.id,
          referenceNumber: application.referenceNumber,
          status: application.status,
          rejectionReason: application.rejectionReason,
        },
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return res.status(404).json({ ok: false, message: "Application not found." });
      logger.error({ error }, "Local HR application status could not be updated");
      return res.status(503).json({ ok: false, message: "Unable to update the application status." });
    }
  }

  try {
    const application = await assertDatabaseReady().transaction(async (transaction) => {
      const [previous] = await transaction.select({
        id: careerApplicationsTable.id,
        status: careerApplicationsTable.status,
        rejectionReason: careerApplicationsTable.rejectionReason,
      }).from(careerApplicationsTable)
        .where(eq(careerApplicationsTable.id, id.data))
        .limit(1);
      if (!previous) return null;

      const [updated] = await transaction.update(careerApplicationsTable)
        .set({
          status: parsed.data.status,
          rejectionReason: parsed.data.rejectionReason ?? null,
          updatedAt: new Date(),
        })
        .where(eq(careerApplicationsTable.id, id.data))
        .returning({
          id: careerApplicationsTable.id,
          referenceNumber: careerApplicationsTable.referenceNumber,
          status: careerApplicationsTable.status,
          rejectionReason: careerApplicationsTable.rejectionReason,
        });

      if (previous.status !== updated.status || previous.rejectionReason !== updated.rejectionReason) {
        await transaction.insert(careerApplicationStatusHistoryTable).values({
          applicationId: updated.id,
          changedByUserId: user.id,
          previousStatus: previous.status,
          newStatus: updated.status,
          rejectionReason: updated.rejectionReason,
        });
        await transaction.insert(activityLogsTable).values({
          userId: user.id,
          action: "career_application.status_changed",
          entityType: "career_application",
          entityId: updated.id,
          description: `Application ${updated.referenceNumber} status changed from ${previous.status} to ${updated.status}.`,
          result: "success",
        });
      }
      return updated;
    });
    if (!application) return res.status(404).json({ ok: false, message: "Application not found." });
    return res.status(200).json({ ok: true, application });
  } catch (error) {
    logger.error({ error }, "HR application status could not be updated");
    return res.status(503).json({ ok: false, message: "Unable to update the application status." });
  }
});

router.get("/admin/hr/careers/applications/:id/resume", requireAdminSession, async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ ok: false, message: "Please provide a valid application ID." });
  const user = currentAdmin(res);
  if (!canAccess(user, "applications.view") && !canAccess(user, "applications.assigned.view")) {
    return res.status(403).json({ ok: false, message: "Your account cannot view application resumes." });
  }
  if (localAdminStorageEnabled) {
    const careersPath = path.resolve(process.cwd(), "artifacts", "careers-store.json");
    try {
      const value = JSON.parse(await fs.readFile(careersPath, "utf8")) as {
        applications?: Array<{ id: string; assignedUserId?: string | null; resumeOriginalName: string; resumeMimeType: string; resumeDataBase64: string }>;
      };
      const application = value.applications?.find((item) => item.id === id.data);
      if (!application || !canViewCareerApplication(user, application.assignedUserId)) return res.status(404).json({ ok: false, message: "Application or resume not found." });
      res.setHeader("Content-Type", application.resumeMimeType);
      res.setHeader("Content-Disposition", `attachment; filename="${application.resumeOriginalName}"`);
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.status(200).send(Buffer.from(application.resumeDataBase64, "base64"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return res.status(404).json({ ok: false, message: "Application or resume not found." });
      throw error;
    }
  }
  try {
    const [application] = await assertDatabaseReady().select({
      resumeData: careerApplicationsTable.resumeData,
      resumeMimeType: careerApplicationsTable.resumeMimeType,
      resumeOriginalName: careerApplicationsTable.resumeOriginalName,
      assignedUserId: careerApplicationsTable.assignedUserId,
    }).from(careerApplicationsTable)
      .where(eq(careerApplicationsTable.id, id.data))
      .limit(1);
    if (!application || !canViewCareerApplication(user, application.assignedUserId)) return res.status(404).json({ ok: false, message: "Application or resume not found." });
    res.setHeader("Content-Type", application.resumeMimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${application.resumeOriginalName}"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.status(200).send(application.resumeData);
  } catch (error) {
    logger.error({ error }, "HR application resume could not be downloaded");
    return res.status(503).json({ ok: false, message: "Unable to download the resume." });
  }
});

router.get("/admin/notifications", requireAdminOrCareersSession, requirePermission("notifications.view"), async (_req, res) => {
  const user = currentAdmin(res);
  try {
    if (localAdminStorageEnabled) {
      const notifications = readAdminState().notifications
        .filter((item) => item.userId === null || item.userId === user.id)
        .slice(0, 100);
      return res.status(200).json({
        ok: true,
        notifications,
        unreadCount: notifications.filter((item) => !item.readAt).length,
      });
    }
    const notifications = await assertDatabaseReady().select().from(adminNotificationsTable)
      .where(or(isNull(adminNotificationsTable.userId), eq(adminNotificationsTable.userId, user.id)))
      .orderBy(desc(adminNotificationsTable.createdAt)).limit(100);
    return res.status(200).json({
      ok: true,
      notifications,
      unreadCount: notifications.filter((item) => !item.readAt).length,
    });
  } catch (error) {
    logger.error({ error }, "Admin notifications could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load notifications." });
  }
});

router.patch("/admin/notifications/:id/read", requireAdminOrCareersSession, requirePermission("notifications.read"), async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ ok: false, message: "Invalid notification ID." });
  const user = currentAdmin(res);
  const readAt = new Date().toISOString();
  try {
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      const notification = state.notifications.find((item) =>
        item.id === id.data && (item.userId === null || item.userId === user.id),
      );
      if (!notification) return res.status(404).json({ ok: false, message: "Notification not found." });
      notification.readAt = readAt;
      writeAdminState(state);
      return res.status(200).json({ ok: true, readAt });
    }
    const [notification] = await assertDatabaseReady().update(adminNotificationsTable)
      .set({ readAt: new Date(readAt) })
      .where(and(
        eq(adminNotificationsTable.id, id.data),
        or(isNull(adminNotificationsTable.userId), eq(adminNotificationsTable.userId, user.id)),
      )).returning({ id: adminNotificationsTable.id });
    if (!notification) return res.status(404).json({ ok: false, message: "Notification not found." });
    return res.status(200).json({ ok: true, readAt });
  } catch (error) {
    logger.error({ error }, "Admin notification could not be marked read");
    return res.status(503).json({ ok: false, message: "Unable to update this notification." });
  }
});

router.get("/admin/activity", requireAdminSession, requirePermission("audit.view"), async (_req, res) => {
  try {
    const activity = await listAdminActivity(100);
    return res.status(200).json({ ok: true, activity });
  } catch (error) {
    logger.error({ error }, "Admin activity could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load admin activity." });
  }
});

function publicOffice(office: typeof officesTable.$inferSelect | import("../lib/admin-store").StoredOffice) {
  return {
    code: office.branchCode ?? "",
    area: office.area,
    franchisee: office.franchisee ?? "",
    landline: office.landline,
    mobile: office.phone,
    address: office.address,
    map_link: office.mapLink,
  };
}

router.get("/offices", async (_req, res) => {
  try {
    const records = localAdminStorageEnabled
      ? readAdminState().offices
      : await assertDatabaseReady().select().from(officesTable).orderBy(officesTable.area);
    return res.status(200).json({
      ok: true,
      managed: records.length > 0,
      offices: records.filter((office) => office.published).map(publicOffice),
    });
  } catch (error) {
    logger.error({ error }, "Public office directory could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load the office directory." });
  }
});

router.get("/admin/offices", requireAdminSession, requirePermission("offices.view"), async (_req, res) => {
  try {
    const offices = localAdminStorageEnabled
      ? readAdminState().offices
      : await assertDatabaseReady().select().from(officesTable).orderBy(officesTable.area);
    return res.status(200).json({ ok: true, offices });
  } catch (error) {
    logger.error({ error }, "Admin office directory could not be loaded");
    return res.status(503).json({ ok: false, message: "Unable to load office records." });
  }
});

router.post("/admin/offices", requireAdminSession, requirePermission("offices.create"), async (req, res) => {
  const parsed = officeSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ ok: false, message: "Provide valid office details." });
  const now = new Date().toISOString();
  const office = {
    id: randomUUID(),
    ...parsed.data,
    branchCode: parsed.data.branchCode || null,
    franchisee: parsed.data.franchisee || null,
    phone: parsed.data.phone || null,
    landline: parsed.data.landline || null,
    email: parsed.data.email || null,
    mapLink: parsed.data.mapLink || null,
    businessHours: parsed.data.businessHours || null,
    latitude: parsed.data.latitude || null,
    longitude: parsed.data.longitude || null,
    createdAt: now,
    updatedAt: now,
  };
  try {
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      state.offices.push(office);
      state.activity.unshift({
        id: randomUUID(), userId: currentAdmin(res).id, action: "office.created",
        entityType: "office", entityId: office.id, description: "Office record created.", createdAt: now,
      });
      writeAdminState(state);
    } else {
      const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...values } = office;
      const [created] = await assertDatabaseReady().insert(officesTable).values(values).returning();
      return res.status(201).json({ ok: true, office: created });
    }
    return res.status(201).json({ ok: true, office });
  } catch (error) {
    logger.error({ error }, "Office record could not be created");
    return res.status(500).json({ ok: false, message: "Unable to create the office record. Check for duplicate branch codes." });
  }
});

router.post("/admin/offices/import", requireAdminSession, requirePermission("offices.create"), async (req, res) => {
  const parsed = z.array(legacyOfficeSchema).min(1).max(250).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ ok: false, message: "Provide a valid office directory import." });
  const state = localAdminStorageEnabled ? readAdminState() : null;
  const now = new Date().toISOString();
  let imported = 0;
  try {
    for (const item of parsed.data) {
      const pincode = item.address.match(/\b\d{6}\b/)?.[0] ?? "";
      const name = `Branch ${item.code}`;
      const mapped = {
        branchCode: item.code,
        name,
        franchisee: item.franchisee || null,
        address: item.address,
        state: "Karnataka",
        city: "Bengaluru",
        area: item.area,
        pincode: pincode || "Unknown",
        phone: item.mobile || null,
        landline: item.landline || null,
        mapLink: item.map_link || null,
        email: null,
        businessHours: null,
        latitude: null,
        longitude: null,
        published: true,
        updatedAt: now,
      };
      if (state) {
        const existing = state.offices.find((office) => office.branchCode === item.code);
        if (existing) Object.assign(existing, mapped);
        else state.offices.push({ id: randomUUID(), ...mapped, createdAt: now });
      } else {
        const { updatedAt: _updatedAt, ...databaseValues } = mapped;
        await assertDatabaseReady().insert(officesTable).values({ ...databaseValues, updatedAt: new Date(now) })
          .onConflictDoUpdate({ target: officesTable.branchCode, set: { ...databaseValues, updatedAt: new Date(now) } });
      }
      imported += 1;
    }
    if (state) {
      state.activity.unshift({
        id: randomUUID(), userId: currentAdmin(res).id, action: "office.imported",
        entityType: "office", entityId: null, description: `Imported ${imported} existing branch records.`, createdAt: now,
      });
      writeAdminState(state);
    }
    return res.status(200).json({ ok: true, imported });
  } catch (error) {
    logger.error({ error }, "Office directory import failed");
    return res.status(500).json({ ok: false, message: "Unable to import the office directory." });
  }
});

router.patch("/admin/offices/:id", requireAdminSession, requirePermission("offices.edit"), async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = officeSchema.partial().strict().refine((value) => Object.keys(value).length > 0).safeParse(req.body ?? {});
  if (!id.success || !parsed.success) return res.status(400).json({ ok: false, message: "Provide a valid office ID and at least one office field." });
  try {
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      const office = state.offices.find((item) => item.id === id.data);
      if (!office) return res.status(404).json({ ok: false, message: "Office not found." });
      Object.assign(office, parsed.data, { updatedAt: new Date().toISOString() });
      state.activity.unshift({
        id: randomUUID(), userId: currentAdmin(res).id, action: "office.updated",
        entityType: "office", entityId: id.data, description: "Office record updated.", createdAt: new Date().toISOString(),
      });
      writeAdminState(state);
      return res.status(200).json({ ok: true, office });
    }
    const [office] = await assertDatabaseReady().update(officesTable)
      .set({ ...parsed.data, updatedAt: new Date() }).where(eq(officesTable.id, id.data)).returning();
    if (!office) return res.status(404).json({ ok: false, message: "Office not found." });
    await assertDatabaseReady().insert(activityLogsTable).values({
      userId: currentAdmin(res).id, action: "office.updated", entityType: "office",
      entityId: id.data, description: "Office record updated.",
    });
    return res.status(200).json({ ok: true, office });
  } catch (error) {
    logger.error({ error }, "Office record could not be updated");
    return res.status(500).json({ ok: false, message: "Unable to update the office record." });
  }
});

router.delete("/admin/offices/:id", requireAdminSession, requirePermission("offices.delete"), async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ ok: false, message: "Invalid office ID." });
  try {
    if (localAdminStorageEnabled) {
      const state = readAdminState();
      const index = state.offices.findIndex((office) => office.id === id.data);
      if (index < 0) return res.status(404).json({ ok: false, message: "Office not found." });
      state.offices.splice(index, 1);
      state.activity.unshift({
        id: randomUUID(), userId: currentAdmin(res).id, action: "office.deleted",
        entityType: "office", entityId: id.data, description: "Office record deleted.", createdAt: new Date().toISOString(),
      });
      writeAdminState(state);
    } else {
      const database = assertDatabaseReady();
      const [office] = await database.delete(officesTable).where(eq(officesTable.id, id.data)).returning({ id: officesTable.id });
      if (!office) return res.status(404).json({ ok: false, message: "Office not found." });
      await database.insert(activityLogsTable).values({
        userId: currentAdmin(res).id, action: "office.deleted", entityType: "office",
        entityId: id.data, description: "Office record deleted.",
      });
    }
    return res.status(200).json({ ok: true, message: "Office deleted." });
  } catch (error) {
    logger.error({ error }, "Office record could not be deleted");
    return res.status(500).json({ ok: false, message: "Unable to delete the office record." });
  }
});

export default router;
