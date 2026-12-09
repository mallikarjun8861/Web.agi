import fs from "node:fs";
import path from "node:path";
import { logger } from "./logger";

export type AdminRole = "admin" | "staff";

export type StoredAdminUser = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  passwordHash: string;
  role: AdminRole;
  adminRoleKey: string;
  isSuperAdmin: boolean;
  status: "active" | "disabled";
  employeeId: string | null;
  department: string | null;
  departmentId?: string | null;
  officeId?: string | null;
  designation: string | null;
  mobile: string | null;
  sessionVersion: number;
  mustChangePassword: boolean;
  careersActivatedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
};

export type StoredAdminRole = {
  key: string;
  name: string;
  permissions: string[];
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
};

export type StoredLead = {
  id: string;
  type: "shipping" | "franchise";
  name: string;
  company: string | null;
  email: string;
  phone: string;
  source: string;
  submittedAt: string;
  originalStatus: string;
  status: string;
  score: number;
  priority: "Hot" | "Warm" | "Cold";
  scoreBreakdown: Record<string, number>;
  assignedUserId: string | null;
  departmentId?: string | null;
  assignedOfficeId?: string | null;
  lastContactedAt: string | null;
  estimatedBusinessValue: number | null;
  details: Record<string, unknown>;
  updatedAt: string;
};

export type StoredFollowUp = {
  id: string;
  leadType: "shipping" | "franchise";
  leadId: string;
  assignedUserId: string | null;
  dueAt: string;
  remarks: string | null;
  completedAt: string | null;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type StoredOffice = {
  id: string;
  branchCode: string | null;
  name: string;
  franchisee: string | null;
  address: string;
  state: string;
  city: string;
  area: string;
  pincode: string;
  phone: string | null;
  landline: string | null;
  email: string | null;
  mapLink: string | null;
  businessHours: string | null;
  latitude: string | null;
  longitude: string | null;
  published: boolean;
  createdAt: string;
  updatedAt: string;
};

export type StoredDepartment = {
  id: string;
  name: string;
  description: string | null;
  status: "active" | "inactive";
  createdAt: string;
  updatedAt: string;
};

export type StoredRequestRoutingRule = {
  requestType: "quote" | "franchise" | "job_application";
  departmentId: string;
  officeId: string | null;
  assignmentMode: "manual" | "automatic";
  assignmentStrategy: "round_robin" | "least_workload" | "designated_employee";
  eligibleUserIds: string[];
  designatedUserId: string | null;
  lastAssignedUserId: string | null;
  active: boolean;
  updatedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type StoredRequestAssignmentHistory = {
  id: string;
  requestType: "quote" | "franchise" | "job_application";
  requestId: string;
  previousDepartmentId: string | null;
  departmentId: string | null;
  previousOfficeId: string | null;
  officeId: string | null;
  previousAssignedUserId: string | null;
  assignedUserId: string | null;
  changedByUserId: string | null;
  source: "manual" | "automatic" | "reassignment";
  createdAt: string;
};

export type StoredNotification = {
  id: string;
  userId: string | null;
  type: string;
  title: string;
  body: string | null;
  entityType: string | null;
  entityId: string | null;
  readAt: string | null;
  createdAt: string;
};

export type StoredAdminAccessToken = {
  id: string;
  userId: string;
  createdByUserId: string;
  name: string;
  tokenHash: string;
  purpose?: "api_access" | "account_activation" | "password_reset" | "temporary_access";
  recipientRole?: string;
  sessionVersion: number;
  permissions: string[];
  expiresAt: string;
  revokedAt: string | null;
  usedAt?: string | null;
  lastUsedAt: string | null;
  usageCount: number;
  failedAttempts?: number;
  createdAt: string;
};

export type StoredAdminCareersSession = {
  id: string;
  userId: string;
  accessTokenId: string | null;
  sessionVersion?: number;
  sessionHash: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  lastUsedAt: string | null;
};

export type StoredAdminCareersLoginAttempt = {
  clientHash: string;
  failedAttempts: number;
  lockedUntil: string | null;
  updatedAt: string;
};

export type StoredAdminPasswordReset = {
  id: string;
  targetUserId: string;
  initiatedByUserId: string;
  reason: string;
  result: string;
  createdAt: string;
};

export type StoredWebsiteError = {
  id: string;
  category: "frontend" | "backend" | "infrastructure";
  statusCode: number | null;
  message: string;
  route: string;
  severity: "low" | "medium" | "high" | "critical";
  requestId: string | null;
  resolvedAt: string | null;
  resolvedByUserId: string | null;
  resolution: string | null;
  createdAt: string;
};

export type StoredMaintenanceSettings = {
  enabled: boolean;
  message: string;
  durationMinutes: number | null;
  contactInfo: string | null;
  updatedAt: string | null;
  updatedByUserId: string | null;
};

export type StoredPageMetadata = {
  title: string;
  description: string;
};

export type StoredAdminState = {
  users: StoredAdminUser[];
  roles: StoredAdminRole[];
  leads: StoredLead[];
  followUps: StoredFollowUp[];
  offices: StoredOffice[];
  departments: StoredDepartment[];
  requestRoutingRules: StoredRequestRoutingRule[];
  requestAssignmentHistory: StoredRequestAssignmentHistory[];
  notifications: StoredNotification[];
  accessTokens: StoredAdminAccessToken[];
  careersSessions: StoredAdminCareersSession[];
  careersLoginAttempts: StoredAdminCareersLoginAttempt[];
  passwordResets: StoredAdminPasswordReset[];
  errorLogs: StoredWebsiteError[];
  maintenance: StoredMaintenanceSettings;
  websiteSeo: Record<string, StoredPageMetadata>;
  activity: Array<{
    id: string;
    userId: string | null;
    action: string;
    entityType: string;
    entityId: string | null;
    description: string | null;
    result?: string;
    createdAt: string;
  }>;
  scoreHistory: Array<{
    id: string;
    leadType: "shipping" | "franchise";
    leadId: string;
    score: number;
    priority: "Hot" | "Warm" | "Cold";
    breakdown: Record<string, number>;
    overrideReason: string | null;
    createdByUserId: string | null;
    createdAt: string;
  }>;
  scoreWeights: Record<string, Record<string, number>>;
};

export const localAdminStorageEnabled =
  process.env.ADMIN_STORAGE === "local" || process.env.CAREERS_STORAGE === "local";

const storagePath = path.resolve(
  process.env.ADMIN_STORE_PATH ?? path.join(process.cwd(), "artifacts", "admin-portal.json"),
);

function emptyState(): StoredAdminState {
  const now = new Date().toISOString();
  const departments: StoredDepartment[] = [
    { id: "00000000-0000-4000-8000-000000000001", name: "Sales", description: null, status: "active", createdAt: now, updatedAt: now },
    { id: "00000000-0000-4000-8000-000000000002", name: "Franchise Development", description: null, status: "active", createdAt: now, updatedAt: now },
    { id: "00000000-0000-4000-8000-000000000003", name: "Human Resources", description: null, status: "active", createdAt: now, updatedAt: now },
  ];
  return {
    users: [],
    roles: [],
    leads: [],
    followUps: [],
    offices: [],
    departments,
    requestRoutingRules: [
      { requestType: "quote", departmentId: departments[0].id, officeId: null, assignmentMode: "manual", assignmentStrategy: "least_workload", eligibleUserIds: [], designatedUserId: null, lastAssignedUserId: null, active: true, updatedByUserId: null, createdAt: now, updatedAt: now },
      { requestType: "franchise", departmentId: departments[1].id, officeId: null, assignmentMode: "manual", assignmentStrategy: "least_workload", eligibleUserIds: [], designatedUserId: null, lastAssignedUserId: null, active: true, updatedByUserId: null, createdAt: now, updatedAt: now },
      { requestType: "job_application", departmentId: departments[2].id, officeId: null, assignmentMode: "manual", assignmentStrategy: "least_workload", eligibleUserIds: [], designatedUserId: null, lastAssignedUserId: null, active: true, updatedByUserId: null, createdAt: now, updatedAt: now },
    ],
    requestAssignmentHistory: [],
    notifications: [],
    accessTokens: [],
    careersSessions: [],
    careersLoginAttempts: [],
    passwordResets: [],
    errorLogs: [],
    maintenance: {
      enabled: false,
      message: "",
      durationMinutes: null,
      contactInfo: null,
      updatedAt: null,
      updatedByUserId: null,
    },
    websiteSeo: {},
    activity: [],
    scoreHistory: [],
    scoreWeights: {},
  };
}

export function readAdminState(): StoredAdminState {
  try {
    const raw = fs.readFileSync(storagePath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      throw new Error("Local admin store must contain a JSON object.");
    }
    const value = parsed as Partial<StoredAdminState>;
    const scoreWeights = { ...(value.scoreWeights ?? {}) };
    if (!scoreWeights.franchise && scoreWeights.partnership) {
      scoreWeights.franchise = scoreWeights.partnership;
    }
    delete scoreWeights.partnership;
    const websiteSeo = value.websiteSeo && typeof value.websiteSeo === "object" && !Array.isArray(value.websiteSeo)
      ? { ...value.websiteSeo }
      : {};
    if (websiteSeo["/business"]) {
      websiteSeo["/business"] = {
        title: "Start a Courier Franchise | Atlant Global India",
        description: "Apply to start a courier and logistics franchise with Atlant Global India. Share your experience, location and availability.",
      };
    }
    if (websiteSeo["/opportunities"]) {
      websiteSeo["/opportunities"] = {
        title: "Careers & Franchise Opportunities | Atlant Global India",
        description: "Explore careers or apply to start a courier and logistics franchise with Atlant Global India.",
      };
    }
    const arrays = [
      value.users, value.roles, value.leads, value.followUps, value.offices,
      value.departments, value.requestRoutingRules, value.requestAssignmentHistory,
      value.notifications, value.accessTokens, value.passwordResets, value.activity,
      value.errorLogs, value.careersSessions, value.careersLoginAttempts,
    ];
    if (arrays.some((entry) => entry !== undefined && !Array.isArray(entry))) {
      throw new Error("Local admin store contains an invalid collection.");
    }
    return {
      users: (value.users ?? []).map((user) => {
        const legacyUser = user as StoredAdminUser & Partial<StoredAdminUser>;
        return {
          ...legacyUser,
          adminRoleKey: legacyUser.adminRoleKey ?? (legacyUser.role === "admin" ? "administrator" : "sales_manager"),
          isSuperAdmin: legacyUser.isSuperAdmin ?? false,
          employeeId: legacyUser.employeeId ?? null,
          department: legacyUser.department ?? null,
          departmentId: legacyUser.departmentId ?? (value.departments ?? []).find((department) =>
            department.name.toLowerCase() === legacyUser.department?.trim().toLowerCase(),
          )?.id ?? null,
          officeId: legacyUser.officeId ?? null,
          designation: legacyUser.designation ?? null,
          mobile: legacyUser.mobile ?? legacyUser.phone ?? null,
          sessionVersion: legacyUser.sessionVersion ?? 0,
          mustChangePassword: legacyUser.mustChangePassword ?? false,
          careersActivatedAt: legacyUser.careersActivatedAt ?? null,
        };
      }),
      roles: (value.roles ?? []).map((role) => ({
        ...role,
        permissions: role.permissions.filter((permission) => !permission.startsWith("partnership.")),
      })),
      leads: (value.leads ?? []).map((lead) => {
        const legacyLead = lead as { type: string };
        if (legacyLead.type !== "partnership") return lead;
        const details = { ...lead.details };
        delete details.interest;
        details.subject = "Franchise Application";
        details.serviceInterest = "Franchise Application";
        details.interestedInFranchise = "Yes";
        return {
          ...lead,
          type: "franchise" as const,
          source: "franchise-application",
          details,
        };
      }),
      followUps: (value.followUps ?? []).map((followUp) => ({
        ...followUp,
        leadType: (followUp as { leadType: string }).leadType === "partnership" ? "franchise" : followUp.leadType,
      })),
      offices: value.offices ?? [],
      departments: value.departments ?? emptyState().departments,
      requestRoutingRules: value.requestRoutingRules ?? emptyState().requestRoutingRules,
      requestAssignmentHistory: value.requestAssignmentHistory ?? [],
      notifications: (value.notifications ?? []).map((notification) => ({
        ...notification,
        type: notification.type === "new_partnership_lead" ? "new_franchise_lead" : notification.type,
        title: notification.title === "New partnership enquiry" ? "New franchise application" : notification.title,
        entityType: notification.entityType === "partnership" ? "franchise" : notification.entityType,
      })),
      accessTokens: value.accessTokens ?? [],
      careersSessions: value.careersSessions ?? [],
      careersLoginAttempts: value.careersLoginAttempts ?? [],
      passwordResets: value.passwordResets ?? [],
      errorLogs: value.errorLogs ?? [],
      maintenance: {
        ...emptyState().maintenance,
        ...(value.maintenance ?? {}),
      },
      websiteSeo,
      activity: (value.activity ?? []).map((item) => ({
        ...item,
        entityType: item.entityType === "partnership" ? "franchise" : item.entityType,
        description: item.description?.replace(/partnership enquiry/gi, "franchise application") ?? null,
      })),
      scoreHistory: (value.scoreHistory ?? []).map((item) => ({
        ...item,
        leadType: (item as { leadType: string }).leadType === "partnership" ? "franchise" : item.leadType,
      })),
      scoreWeights,
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyState();
    logger.error({ error }, "Local admin store could not be read");
    throw new Error("The local admin data file is invalid or unreadable.");
  }
}

export function writeAdminState(state: StoredAdminState) {
  fs.mkdirSync(path.dirname(storagePath), { recursive: true });
  const temporaryPath = `${storagePath}.tmp`;
  try {
    fs.writeFileSync(temporaryPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
    fs.renameSync(temporaryPath, storagePath);
  } catch (error) {
    logger.error({ error }, "Local admin store could not be saved");
    throw new Error("Unable to save local admin data.");
  }
}
