import { randomUUID } from "node:crypto";
import { and, count, desc, eq, gte, ilike, isNotNull, isNull, lte, or } from "drizzle-orm";
import {
  activityLogsTable,
  adminSettingsTable,
  assertDatabaseReady,
  usersTable,
  websiteErrorLogsTable,
} from "@workspace/db";
import {
  localAdminStorageEnabled,
  readAdminState,
  writeAdminState,
  type StoredMaintenanceSettings,
  type StoredPageMetadata,
  type StoredWebsiteError,
} from "./admin-store";

const maintenanceSettingKey = "website_maintenance";
const websiteSeoSettingKey = "website_seo_metadata";
export const publicWebsiteSeoPaths = [
  "/", "/services", "/quote", "/tracking", "/opportunities",
  "/business", "/about", "/resources", "/careers", "/contact",
] as const;
const defaultMaintenance: StoredMaintenanceSettings = {
  enabled: false,
  message: "",
  durationMinutes: null,
  contactInfo: null,
  updatedAt: null,
  updatedByUserId: null,
};

function maintenanceFrom(value: Record<string, unknown> | undefined): StoredMaintenanceSettings {
  return {
    enabled: value?.enabled === true,
    message: typeof value?.message === "string" ? value.message : "",
    durationMinutes: typeof value?.durationMinutes === "number" ? value.durationMinutes : null,
    contactInfo: typeof value?.contactInfo === "string" ? value.contactInfo : null,
    updatedAt: typeof value?.updatedAt === "string" ? value.updatedAt : null,
    updatedByUserId: typeof value?.updatedByUserId === "string" ? value.updatedByUserId : null,
  };
}

function pageMetadataFrom(value: unknown): Record<string, StoredPageMetadata> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const pages = "pages" in value ? value.pages : value;
  if (!pages || typeof pages !== "object" || Array.isArray(pages)) return {};
  return Object.fromEntries(
    Object.entries(pages).filter((entry): entry is [string, StoredPageMetadata] => {
      const page = entry[1];
      return Boolean(
        page &&
        typeof page === "object" &&
        "title" in page &&
        typeof page.title === "string" &&
        "description" in page &&
        typeof page.description === "string",
      );
    }),
  );
}

export async function getWebsiteSeoPages(): Promise<Record<string, StoredPageMetadata>> {
  if (localAdminStorageEnabled) return pageMetadataFrom(readAdminState().websiteSeo);
  const [setting] = await assertDatabaseReady().select({ value: adminSettingsTable.value })
    .from(adminSettingsTable).where(eq(adminSettingsTable.key, websiteSeoSettingKey)).limit(1);
  return pageMetadataFrom(setting?.value);
}

export async function setWebsiteSeoPages(input: {
  pages: Record<string, StoredPageMetadata>;
  userId: string;
}) {
  const now = new Date();
  const action = "website.seo.updated";
  const description = `Updated SEO metadata for ${Object.keys(input.pages).length} public pages.`;

  if (localAdminStorageEnabled) {
    const state = readAdminState();
    state.websiteSeo = input.pages;
    state.activity.unshift({
      id: randomUUID(),
      userId: input.userId,
      action,
      entityType: "website_seo",
      entityId: null,
      description,
      result: "success",
      createdAt: now.toISOString(),
    });
    writeAdminState(state);
    return input.pages;
  }

  const database = assertDatabaseReady();
  await database.transaction(async (transaction) => {
    await transaction.insert(adminSettingsTable).values({
      key: websiteSeoSettingKey,
      value: { pages: input.pages },
      updatedByUserId: input.userId,
      updatedAt: now,
    }).onConflictDoUpdate({
      target: adminSettingsTable.key,
      set: {
        value: { pages: input.pages },
        updatedByUserId: input.userId,
        updatedAt: now,
      },
    });
    await transaction.insert(activityLogsTable).values({
      userId: input.userId,
      action,
      entityType: "website_seo",
      description,
      result: "success",
      createdAt: now,
    });
  });
  return input.pages;
}

export async function getMaintenanceSettings(): Promise<StoredMaintenanceSettings> {
  if (localAdminStorageEnabled) {
    return { ...defaultMaintenance, ...readAdminState().maintenance };
  }
  const [setting] = await assertDatabaseReady().select({ value: adminSettingsTable.value })
    .from(adminSettingsTable).where(eq(adminSettingsTable.key, maintenanceSettingKey)).limit(1);
  return maintenanceFrom(setting?.value);
}

export async function setMaintenanceSettings(input: {
  enabled: boolean;
  message: string;
  durationMinutes: number | null;
  contactInfo: string | null;
  userId: string;
}) {
  const now = new Date().toISOString();
  const maintenance: StoredMaintenanceSettings = {
    enabled: input.enabled,
    message: input.message,
    durationMinutes: input.enabled ? input.durationMinutes : null,
    contactInfo: input.contactInfo,
    updatedAt: now,
    updatedByUserId: input.userId,
  };
  const action = input.enabled ? "website.maintenance.enabled" : "website.maintenance.disabled";
  const description = input.enabled
    ? `Website maintenance enabled.${input.durationMinutes ? ` Estimated duration: ${input.durationMinutes} minutes.` : ""}`
    : "Website maintenance disabled; public pages restored.";

  if (localAdminStorageEnabled) {
    const state = readAdminState();
    state.maintenance = maintenance;
    state.activity.unshift({
      id: randomUUID(),
      userId: input.userId,
      action,
      entityType: "website_maintenance",
      entityId: null,
      description,
      result: "success",
      createdAt: now,
    });
    writeAdminState(state);
    return maintenance;
  }

  const database = assertDatabaseReady();
  await database.transaction(async (transaction) => {
    await transaction.insert(adminSettingsTable).values({
      key: maintenanceSettingKey,
      value: maintenance,
      updatedByUserId: input.userId,
      updatedAt: new Date(now),
    }).onConflictDoUpdate({
      target: adminSettingsTable.key,
      set: {
        value: maintenance,
        updatedByUserId: input.userId,
        updatedAt: new Date(now),
      },
    });
    await transaction.insert(activityLogsTable).values({
      userId: input.userId,
      action,
      entityType: "website_maintenance",
      description,
      result: "success",
      createdAt: new Date(now),
    });
  });
  return maintenance;
}

export async function getMaintenanceHistory() {
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    const names = new Map(state.users.map((user) => [user.id, user.name]));
    return state.activity.filter((item) => item.entityType === "website_maintenance")
      .slice(0, 100).map((item) => ({
        ...item,
        userName: item.userId ? names.get(item.userId) ?? "Former administrator" : "System",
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
    .where(eq(activityLogsTable.entityType, "website_maintenance"))
    .orderBy(desc(activityLogsTable.createdAt)).limit(100);
  return rows.map((row) => ({
    ...row,
    userName: row.userName ?? "System",
    createdAt: row.createdAt.toISOString(),
  }));
}

export type WebsiteErrorInput = {
  category: StoredWebsiteError["category"];
  statusCode: number | null;
  message: string;
  route: string;
  requestId: string | null;
};

function severityFor(statusCode: number | null): StoredWebsiteError["severity"] {
  if (statusCode === null) return "medium";
  if ([500, 502, 503, 504].includes(statusCode)) return "critical";
  if (statusCode >= 500) return "high";
  if (statusCode === 429) return "medium";
  return "low";
}

export async function recordWebsiteError(input: WebsiteErrorInput) {
  const now = new Date();
  const id = randomUUID();
  const row: StoredWebsiteError = {
    id,
    category: input.category,
    statusCode: input.statusCode,
    message: input.message.slice(0, 200),
    route: input.route.slice(0, 300),
    severity: severityFor(input.statusCode),
    requestId: input.requestId?.slice(0, 100) ?? null,
    resolvedAt: null,
    resolvedByUserId: null,
    resolution: null,
    createdAt: now.toISOString(),
  };
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    state.errorLogs.unshift(row);
    state.errorLogs = state.errorLogs.slice(0, 5000);
    writeAdminState(state);
    return row;
  }
  const [stored] = await assertDatabaseReady().insert(websiteErrorLogsTable).values({
    id,
    category: row.category,
    statusCode: row.statusCode,
    message: row.message,
    route: row.route,
    severity: row.severity,
    requestId: row.requestId,
    createdAt: now,
  }).returning();
  return { ...stored, createdAt: stored.createdAt.toISOString(), resolvedAt: null };
}

export async function listWebsiteErrors(filters: {
  search?: string;
  severity?: string;
  status?: "all" | "open" | "resolved";
  from?: Date;
  to?: Date;
}) {
  if (localAdminStorageEnabled) {
    return readAdminState().errorLogs.filter((item) => {
      if (filters.severity && item.severity !== filters.severity) return false;
      if (filters.status === "open" && item.resolvedAt) return false;
      if (filters.status === "resolved" && !item.resolvedAt) return false;
      const createdAt = Date.parse(item.createdAt);
      if (filters.from && createdAt < filters.from.getTime()) return false;
      if (filters.to && createdAt > filters.to.getTime()) return false;
      const query = filters.search?.toLowerCase();
      return !query || item.route.toLowerCase().includes(query) || item.message.toLowerCase().includes(query);
    }).slice(0, 500);
  }
  const conditions = [];
  if (filters.severity) conditions.push(eq(websiteErrorLogsTable.severity, filters.severity));
  if (filters.status === "open") conditions.push(isNull(websiteErrorLogsTable.resolvedAt));
  if (filters.status === "resolved") conditions.push(isNotNull(websiteErrorLogsTable.resolvedAt));
  if (filters.from) conditions.push(gte(websiteErrorLogsTable.createdAt, filters.from));
  if (filters.to) conditions.push(lte(websiteErrorLogsTable.createdAt, filters.to));
  if (filters.search) {
    const pattern = `%${filters.search.replace(/[%_]/g, "\\$&")}%`;
    conditions.push(or(
      ilike(websiteErrorLogsTable.route, pattern),
      ilike(websiteErrorLogsTable.message, pattern),
    )!);
  }
  const rows = await assertDatabaseReady().select().from(websiteErrorLogsTable)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(websiteErrorLogsTable.createdAt)).limit(500);
  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
  }));
}

export async function countWebsiteErrorsSince(since: Date) {
  if (localAdminStorageEnabled) {
    return readAdminState().errorLogs.filter((item) => Date.parse(item.createdAt) >= since.getTime()).length;
  }
  const [result] = await assertDatabaseReady().select({ total: count() })
    .from(websiteErrorLogsTable).where(gte(websiteErrorLogsTable.createdAt, since));
  return result?.total ?? 0;
}

export async function countOpenWebsiteErrors() {
  if (localAdminStorageEnabled) {
    return readAdminState().errorLogs.filter((item) => !item.resolvedAt).length;
  }
  const [result] = await assertDatabaseReady().select({ total: count() })
    .from(websiteErrorLogsTable).where(isNull(websiteErrorLogsTable.resolvedAt));
  return result?.total ?? 0;
}

export async function resolveWebsiteError(id: string, userId: string, resolution: string) {
  const now = new Date();
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    const item = state.errorLogs.find((error) => error.id === id);
    if (!item || item.resolvedAt) return false;
    item.resolvedAt = now.toISOString();
    item.resolvedByUserId = userId;
    item.resolution = resolution;
    state.activity.unshift({
      id: randomUUID(),
      userId,
      action: "website.error.resolved",
      entityType: "website_error",
      entityId: id,
      description: "Website error marked resolved.",
      result: "success",
      createdAt: now.toISOString(),
    });
    writeAdminState(state);
    return true;
  }
  return assertDatabaseReady().transaction(async (transaction) => {
    const [item] = await transaction.update(websiteErrorLogsTable).set({
      resolvedAt: now,
      resolvedByUserId: userId,
      resolution,
    }).where(and(
      eq(websiteErrorLogsTable.id, id),
      isNull(websiteErrorLogsTable.resolvedAt),
    )).returning({ id: websiteErrorLogsTable.id });
    if (!item) return false;
    await transaction.insert(activityLogsTable).values({
      userId,
      action: "website.error.resolved",
      entityType: "website_error",
      entityId: id,
      description: "Website error marked resolved.",
      result: "success",
      createdAt: now,
    });
    return true;
  });
}
