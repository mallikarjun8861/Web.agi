import { createHash, createHmac, randomBytes, randomUUID, scrypt as nodeScrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import type { RequestHandler, Response } from "express";
import {
  activityLogsTable,
  adminAccessTokensTable,
  adminCareersLoginAttemptsTable,
  adminCareersSessionsTable,
  adminPasswordResetsTable,
  adminRolesTable,
  assertDatabaseReady,
  db,
  usersTable,
} from "@workspace/db";
import { logger } from "./logger";
import { isAdminLoginAllowed } from "./admin-login-policy";
import {
  availableAdminPermissions,
  defaultAdminRoles,
  defaultAdminRoleMap,
  permissionsForRole,
  roleKeyForLegacyRole,
} from "./admin-rbac";
import {
  localAdminStorageEnabled,
  readAdminState,
  writeAdminState,
  type AdminRole,
  type StoredAdminRole,
  type StoredAdminAccessToken,
  type StoredAdminCareersSession,
  type StoredAdminPasswordReset,
  type StoredAdminUser,
} from "./admin-store";

const scrypt = promisify(nodeScrypt);
const sessionCookieName = "agi_admin_session";
const careersSessionCookieName = "agi_careers_session";
const sessionLifetimeMs = 8 * 60 * 60 * 1000;
const temporarySessionLifetimeMs = 15 * 60 * 1000;
const careersLoginLockoutMs = 15 * 60 * 1000;
const careersLoginMaxAttempts = 3;

export type AdminManagedTokenPurpose =
  | "account_activation"
  | "password_reset"
  | "temporary_access";
type AdminAccessTokenPurpose = AdminManagedTokenPurpose | "api_access";

export type AdminIdentity = {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  adminRoleKey: string;
  isSuperAdmin: boolean;
  permissions: string[];
  employeeId: string | null;
  department: string | null;
  departmentId: string | null;
  officeId: string | null;
  designation: string | null;
  mobile: string | null;
  status: string;
  sessionVersion: number;
  mustChangePassword: boolean;
  careersActivatedAt: string | null;
  createdAt: string;
  lastLoginAt: string | null;
  authMethod: "session" | "api_token";
  tokenId: string | null;
};

function sessionSecret() {
  const secret = process.env.ADMIN_SESSION_SECRET ?? process.env.CAREERS_ADMIN_TOKEN;
  if (!secret) throw new Error("Admin sessions are not configured.");
  return secret;
}

function safeEqual(left: string, right: string) {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  return leftBytes.length > 0 && leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

function cookieValue(req: Parameters<RequestHandler>[0], name: string) {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  return typeof cookies?.[name] === "string" ? cookies[name] : "";
}

function createSessionToken(
  userId: string,
  sessionVersion: number,
  lifetimeMs = sessionLifetimeMs,
  accessTokenId?: string,
) {
  const payload = Buffer.from(JSON.stringify({
    userId,
    sessionVersion,
    expiresAt: Date.now() + lifetimeMs,
    ...(accessTokenId ? { accessTokenId } : {}),
  })).toString("base64url");
  const signature = createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function createAdminSessionToken(userId: string, sessionVersion = 0, lifetimeMs = sessionLifetimeMs) {
  return createSessionToken(userId, sessionVersion, lifetimeMs);
}

function verifySessionToken(token: string) {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;

  const expected = createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
  if (!safeEqual(signature, expected)) return null;

  try {
    const parsed: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object") return null;
    const session = parsed as { userId?: unknown; sessionVersion?: unknown; expiresAt?: unknown; accessTokenId?: unknown };
    if (
      typeof session.userId !== "string" ||
      typeof session.sessionVersion !== "number" ||
      !Number.isSafeInteger(session.sessionVersion) ||
      session.sessionVersion < 0 ||
      typeof session.expiresAt !== "number" ||
      !Number.isSafeInteger(session.expiresAt) ||
      session.expiresAt <= Date.now() ||
      (session.accessTokenId !== undefined &&
        (typeof session.accessTokenId !== "string" || !/^[0-9a-f-]{36}$/i.test(session.accessTokenId)))
    ) return null;
    return {
      userId: session.userId,
      sessionVersion: session.sessionVersion,
      ...(typeof session.accessTokenId === "string" ? { accessTokenId: session.accessTokenId } : {}),
    };
  } catch {
    return null;
  }
}

function setSessionCookie(response: Response, value: string, maxAgeSeconds: number) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  response.setHeader(
    "Set-Cookie",
    `${sessionCookieName}=${encodeURIComponent(value)}; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=${maxAgeSeconds}${secure}`,
  );
}

function setCareersSessionCookie(response: Response, value: string, clear = false) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  const attributes = `HttpOnly; SameSite=Strict${secure}`;
  const cookies = [
    `${careersSessionCookieName}=${clear ? "" : encodeURIComponent(value)}; ${attributes}; Path=/api/admin${clear ? "; Max-Age=0" : ""}`,
    `${careersSessionCookieName}=; ${attributes}; Path=/api/admin/careers; Max-Age=0`,
  ];
  response.setHeader("Set-Cookie", cookies);
}

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64) as Buffer;
  return `scrypt$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

async function verifyPassword(password: string, storedHash: string) {
  const [scheme, saltText, hashText, extra] = storedHash.split("$");
  if (scheme !== "scrypt" || !saltText || !hashText || extra !== undefined) return false;
  const expected = Buffer.from(hashText, "base64url");
  const supplied = await scrypt(password, Buffer.from(saltText, "base64url"), expected.length) as Buffer;
  return expected.length > 0 && expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

function userView(
  user: StoredAdminUser | typeof usersTable.$inferSelect,
  rolePermissions?: string[] | null,
): AdminIdentity {
  const adminRoleKey = user.adminRoleKey ?? roleKeyForLegacyRole(user.role as AdminRole);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role as AdminRole,
    adminRoleKey,
    isSuperAdmin: user.isSuperAdmin ?? false,
    permissions: permissionsForRole(adminRoleKey, rolePermissions),
    employeeId: user.employeeId ?? null,
    department: user.department ?? null,
    departmentId: user.departmentId ?? null,
    officeId: user.officeId ?? null,
    designation: user.designation ?? null,
    mobile: user.mobile ?? user.phone ?? null,
    status: user.status,
    sessionVersion: user.sessionVersion ?? 0,
    mustChangePassword: user.mustChangePassword ?? false,
    careersActivatedAt: user.careersActivatedAt instanceof Date
      ? user.careersActivatedAt.toISOString()
      : user.careersActivatedAt ?? null,
    createdAt: user.createdAt instanceof Date ? user.createdAt.toISOString() : user.createdAt,
    lastLoginAt: user.lastLoginAt instanceof Date ? user.lastLoginAt.toISOString() : user.lastLoginAt,
    authMethod: "session",
    tokenId: null,
  };
}

function isHrRole(identity: AdminIdentity) {
  return !identity.isSuperAdmin &&
    (identity.adminRoleKey === "hr_manager" || identity.adminRoleKey === "hr_executive");
}

async function adminUserView(user: StoredAdminUser | typeof usersTable.$inferSelect): Promise<AdminIdentity> {
  const roleKey = user.adminRoleKey ?? roleKeyForLegacyRole(user.role as AdminRole);
  if (roleKey === "hr_manager" || roleKey === "hr_executive") {
    return userView(user, defaultAdminRoleMap.get(roleKey)?.permissions);
  }
  if (localAdminStorageEnabled) {
    const role = readAdminState().roles.find((item) => item.key === roleKey);
    return userView(user, role?.permissions ?? defaultAdminRoleMap.get(roleKey)?.permissions);
  }
  const database = assertDatabaseReady();
  const [role] = await database.select({ permissions: adminRolesTable.permissions })
    .from(adminRolesTable).where(eq(adminRolesTable.key, roleKey)).limit(1);
  return userView(user, role?.permissions ?? defaultAdminRoleMap.get(roleKey)?.permissions);
}

async function recordActivity(
  userId: string | null,
  action: string,
  description: string,
) {
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    state.activity.unshift({
      id: randomBytes(12).toString("hex"),
      userId,
      action,
      entityType: "admin",
      entityId: userId,
      description,
      createdAt: new Date().toISOString(),
    });
    writeAdminState(state);
    return;
  }

  if (!db) return;
  await db.insert(activityLogsTable).values({
    userId,
    action,
    entityType: "admin",
    entityId: userId,
    description,
  });
}

export async function resolveAdminIdentity(userId: string, sessionVersion: number): Promise<AdminIdentity | null> {
  if (localAdminStorageEnabled) {
    const user = readAdminState().users.find((item) =>
      item.id === userId && item.status === "active" && item.sessionVersion === sessionVersion,
    );
    return user ? adminUserView(user) : null;
  }
  const database = assertDatabaseReady();
  const [user] = await database.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);
  if (!user || user.sessionVersion !== sessionVersion || user.status !== "active" ||
    (user.role !== "admin" && user.role !== "staff")) return null;
  return adminUserView(user);
}

async function isLiveTemporaryAdminSessionToken(tokenId: string, user: AdminIdentity) {
  const now = new Date();
  let token: StoredAdminAccessToken | typeof adminAccessTokensTable.$inferSelect | undefined;
  if (localAdminStorageEnabled) {
    token = readAdminState().accessTokens.find((item) =>
      item.id === tokenId &&
      item.userId === user.id &&
      item.sessionVersion === user.sessionVersion &&
      accessTokenPurpose(item) === "temporary_access" &&
      Boolean(item.usedAt) &&
      !item.revokedAt &&
      Date.parse(item.expiresAt) > now.getTime(),
    );
  } else {
    const [record] = await assertDatabaseReady().select().from(adminAccessTokensTable)
      .where(and(
        eq(adminAccessTokensTable.id, tokenId),
        eq(adminAccessTokensTable.userId, user.id),
        eq(adminAccessTokensTable.sessionVersion, user.sessionVersion),
        eq(adminAccessTokensTable.purpose, "temporary_access"),
        isNotNull(adminAccessTokensTable.usedAt),
        isNull(adminAccessTokensTable.revokedAt),
        gt(adminAccessTokensTable.expiresAt, now),
      )).limit(1);
    token = record;
  }
  return Boolean(token && token.recipientRole === `${user.role}:${user.adminRoleKey}`);
}

function hashAccessToken(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function newRawAccessToken() {
  const id = randomUUID();
  const token = `agi_${id}.${randomBytes(32).toString("base64url")}`;
  return { id, token, tokenHash: hashAccessToken(token) };
}

function accessTokenPurpose(token: StoredAdminAccessToken | typeof adminAccessTokensTable.$inferSelect): AdminAccessTokenPurpose {
  return token.purpose ?? "api_access";
}

function accessTokenRoleScope(user: StoredAdminUser | typeof usersTable.$inferSelect, identity: AdminIdentity) {
  return `${user.role}:${identity.adminRoleKey}`;
}

function safeAccessTokenRecord(record: StoredAdminAccessToken) {
  const { tokenHash: _tokenHash, ...safeRecord } = record;
  return {
    ...safeRecord,
    purpose: accessTokenPurpose(record),
    recipientRole: record.recipientRole ?? "unknown",
    usedAt: record.usedAt ?? null,
  };
}

async function storeAdminAccessToken(record: StoredAdminAccessToken, rawToken: string) {
  const purpose = accessTokenPurpose(record);
  const action = purpose === "api_access" ? "admin.api_token.created" : "admin.managed_token.created";
  const description = purpose === "api_access"
    ? "A scoped API token was created."
    : `A ${purpose.replaceAll("_", " ")} token was created.`;
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    state.accessTokens.push(record);
    state.activity.unshift({
      id: randomUUID(),
      userId: record.createdByUserId,
      action,
      entityType: purpose === "api_access" ? "admin_api_token" : "admin_managed_token",
      entityId: record.id,
      description,
      createdAt: record.createdAt,
      result: "success",
    });
    writeAdminState(state);
    return { token: rawToken, accessToken: safeAccessTokenRecord(record) };
  }

  const database = assertDatabaseReady();
  await database.transaction(async (transaction) => {
    await transaction.insert(adminAccessTokensTable).values({
      id: record.id,
      userId: record.userId,
      createdByUserId: record.createdByUserId,
      name: record.name,
      tokenHash: record.tokenHash,
      purpose,
      recipientRole: record.recipientRole ?? "unknown",
      sessionVersion: record.sessionVersion,
      permissions: record.permissions,
      expiresAt: new Date(record.expiresAt),
      revokedAt: record.revokedAt ? new Date(record.revokedAt) : null,
      usedAt: record.usedAt ? new Date(record.usedAt) : null,
      lastUsedAt: record.lastUsedAt ? new Date(record.lastUsedAt) : null,
      usageCount: record.usageCount,
      createdAt: new Date(record.createdAt),
    });
    await transaction.insert(activityLogsTable).values({
      userId: record.createdByUserId,
      action,
      entityType: purpose === "api_access" ? "admin_api_token" : "admin_managed_token",
      entityId: record.id,
      description,
      createdAt: new Date(record.createdAt),
    });
  });
  return { token: rawToken, accessToken: safeAccessTokenRecord(record) };
}

export async function verifyAdminPassword(userId: string, password: string) {
  let user: StoredAdminUser | typeof usersTable.$inferSelect | undefined;
  if (localAdminStorageEnabled) {
    user = readAdminState().users.find((item) => item.id === userId && item.status === "active");
  } else {
    const [record] = await assertDatabaseReady().select().from(usersTable)
      .where(and(eq(usersTable.id, userId), eq(usersTable.status, "active"))).limit(1);
    user = record;
  }
  return Boolean(user?.passwordHash && await verifyPassword(password, user.passwordHash));
}

export async function createAdminAccessToken(input: {
  userId: string;
  createdByUserId: string;
  name: string;
  permissions: string[];
  expiresAt: string;
}) {
  const expiresAt = new Date(input.expiresAt);
  if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) return null;
  let user: StoredAdminUser | typeof usersTable.$inferSelect | undefined;
  if (localAdminStorageEnabled) {
    user = readAdminState().users.find((item) => item.id === input.userId && item.status === "active");
  } else {
    const [recordUser] = await assertDatabaseReady().select().from(usersTable)
      .where(and(eq(usersTable.id, input.userId), eq(usersTable.status, "active"))).limit(1);
    user = recordUser;
  }
  if (!user || user.isSuperAdmin) return null;
  const identity = await adminUserView(user);
  if (input.permissions.some((permission) =>
    permission === "*" || !identity.permissions.includes(permission),
  )) return null;
  const generated = newRawAccessToken();
  const record: StoredAdminAccessToken = {
    id: generated.id,
    userId: user.id,
    createdByUserId: input.createdByUserId,
    name: input.name,
    tokenHash: generated.tokenHash,
    purpose: "api_access",
    recipientRole: accessTokenRoleScope(user, identity),
    sessionVersion: user.sessionVersion,
    permissions: [...new Set(input.permissions)],
    expiresAt: expiresAt.toISOString(),
    revokedAt: null,
    usedAt: null,
    lastUsedAt: null,
    usageCount: 0,
    createdAt: new Date().toISOString(),
  };
  return storeAdminAccessToken(record, generated.token);
}

const managedTokenLifetimeMs: Record<AdminManagedTokenPurpose, number> = {
  account_activation: 24 * 60 * 60 * 1000,
  password_reset: 60 * 60 * 1000,
  temporary_access: temporarySessionLifetimeMs,
};

class ManagedTokenRedemptionConflict extends Error {}

function managedTokenAllowedForUser(purpose: AdminManagedTokenPurpose, identity: AdminIdentity) {
  if (identity.isSuperAdmin || identity.status !== "active") return false;
  if (purpose === "account_activation") {
    return isHrRole(identity)
      ? !identity.careersActivatedAt
      : identity.adminRoleKey === "employee" && identity.mustChangePassword;
  }
  if (purpose === "temporary_access") {
    return !identity.mustChangePassword && (!isHrRole(identity) || Boolean(identity.careersActivatedAt));
  }
  return !identity.mustChangePassword && (!isHrRole(identity) || Boolean(identity.careersActivatedAt));
}

export async function createAdminManagedToken(input: {
  targetUserId: string;
  createdByUserId: string;
  purpose: AdminManagedTokenPurpose;
}) {
  let user: StoredAdminUser | typeof usersTable.$inferSelect | undefined;
  if (localAdminStorageEnabled) {
    user = readAdminState().users.find((item) =>
      item.id === input.targetUserId && item.status === "active",
    );
  } else {
    const [recordUser] = await assertDatabaseReady().select().from(usersTable)
      .where(and(eq(usersTable.id, input.targetUserId), eq(usersTable.status, "active"))).limit(1);
    user = recordUser;
  }
  if (!user || (user.role !== "admin" && user.role !== "staff") || user.isSuperAdmin) return null;
  const identity = await adminUserView(user);
  if (!managedTokenAllowedForUser(input.purpose, identity)) return null;

  const generated = newRawAccessToken();
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + managedTokenLifetimeMs[input.purpose]);
  const purposeName = input.purpose.replaceAll("_", " ");
  const record: StoredAdminAccessToken = {
    id: generated.id,
    userId: user.id,
    createdByUserId: input.createdByUserId,
    name: `${purposeName} · ${identity.name}`.slice(0, 100),
    tokenHash: generated.tokenHash,
    purpose: input.purpose,
    recipientRole: accessTokenRoleScope(user, identity),
    sessionVersion: user.sessionVersion,
    permissions: input.purpose === "temporary_access"
      ? identity.permissions.filter((permission) => permission !== "*")
      : [],
    expiresAt: expiresAt.toISOString(),
    revokedAt: null,
    usedAt: null,
    lastUsedAt: null,
    usageCount: 0,
    createdAt: createdAt.toISOString(),
  };
  return storeAdminAccessToken(record, generated.token);
}

export async function listAdminAccessTokens() {
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    const users = new Map(state.users.map((user) => [user.id, user]));
    return state.accessTokens.map((stored) => {
      const { tokenHash: _tokenHash, ...token } = stored;
      const recipient = users.get(stored.userId);
      return {
        ...token,
        purpose: accessTokenPurpose(stored),
        recipientRole: stored.recipientRole ??
          (recipient ? `${recipient.role}:${recipient.adminRoleKey}` : "unknown"),
        recipientName: recipient?.name ?? "Unknown account",
        recipientEmail: recipient?.email ?? "",
        usedAt: stored.usedAt ?? null,
      };
    }).sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }
  const rows = await assertDatabaseReady().select({
    id: adminAccessTokensTable.id,
    userId: adminAccessTokensTable.userId,
    createdByUserId: adminAccessTokensTable.createdByUserId,
    name: adminAccessTokensTable.name,
    purpose: adminAccessTokensTable.purpose,
    recipientRole: adminAccessTokensTable.recipientRole,
    recipientName: usersTable.name,
    recipientEmail: usersTable.email,
    permissions: adminAccessTokensTable.permissions,
    expiresAt: adminAccessTokensTable.expiresAt,
    revokedAt: adminAccessTokensTable.revokedAt,
    usedAt: adminAccessTokensTable.usedAt,
    lastUsedAt: adminAccessTokensTable.lastUsedAt,
    usageCount: adminAccessTokensTable.usageCount,
    failedAttempts: adminAccessTokensTable.failedAttempts,
    createdAt: adminAccessTokensTable.createdAt,
  }).from(adminAccessTokensTable).innerJoin(usersTable, eq(adminAccessTokensTable.userId, usersTable.id))
    .orderBy(adminAccessTokensTable.createdAt);
  return rows.map((token) => ({
    ...token,
    expiresAt: token.expiresAt.toISOString(),
    revokedAt: token.revokedAt?.toISOString() ?? null,
    usedAt: token.usedAt?.toISOString() ?? null,
    lastUsedAt: token.lastUsedAt?.toISOString() ?? null,
    createdAt: token.createdAt.toISOString(),
  })).reverse();
}

export async function revokeAdminAccessToken(id: string, revokedByUserId?: string, managedOnly = false) {
  const revokedAt = new Date().toISOString();
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    const token = state.accessTokens.find((item) => item.id === id && !item.revokedAt);
    if (!token) return false;
    const purpose = accessTokenPurpose(token);
    if (managedOnly && purpose === "api_access") return false;
    token.revokedAt = revokedAt;
    state.careersSessions.forEach((session) => {
      if (session.accessTokenId === id && !session.revokedAt) session.revokedAt = revokedAt;
    });
    state.activity.unshift({
      id: randomUUID(),
      userId: revokedByUserId ?? token.createdByUserId,
      action: purpose === "api_access" ? "admin.api_token.revoked" : "admin.managed_token.revoked",
      entityType: purpose === "api_access" ? "admin_api_token" : "admin_managed_token",
      entityId: id,
      description: purpose === "api_access" ? "An API token was revoked." : "A managed account token was revoked.",
      createdAt: revokedAt,
      result: "success",
    });
    writeAdminState(state);
    return true;
  }
  return assertDatabaseReady().transaction(async (transaction) => {
    const activeTokenWhere = managedOnly
      ? and(
        eq(adminAccessTokensTable.id, id),
        isNull(adminAccessTokensTable.revokedAt),
        ne(adminAccessTokensTable.purpose, "api_access"),
      )
      : and(eq(adminAccessTokensTable.id, id), isNull(adminAccessTokensTable.revokedAt));
    const [token] = await transaction.update(adminAccessTokensTable)
      .set({ revokedAt: new Date(revokedAt) })
      .where(activeTokenWhere)
      .returning({
        id: adminAccessTokensTable.id,
        createdByUserId: adminAccessTokensTable.createdByUserId,
        purpose: adminAccessTokensTable.purpose,
      });
    if (!token) return false;
    await transaction.update(adminCareersSessionsTable)
      .set({ revokedAt: new Date(revokedAt) })
      .where(and(eq(adminCareersSessionsTable.accessTokenId, id), isNull(adminCareersSessionsTable.revokedAt)));
    const isApiToken = token.purpose === "api_access";
    await transaction.insert(activityLogsTable).values({
      userId: revokedByUserId ?? token.createdByUserId,
      action: isApiToken ? "admin.api_token.revoked" : "admin.managed_token.revoked",
      entityType: isApiToken ? "admin_api_token" : "admin_managed_token",
      entityId: id,
      description: isApiToken ? "An API token was revoked." : "A managed account token was revoked.",
    });
    return true;
  });
}

export async function revokeAdminManagedToken(id: string, revokedByUserId: string) {
  return revokeAdminAccessToken(id, revokedByUserId, true);
}

export async function rotateAdminAccessToken(id: string, rotatedByUserId: string) {
  const now = new Date();
  const generated = newRawAccessToken();
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    const previous = state.accessTokens.find((item) =>
      item.id === id &&
      accessTokenPurpose(item) === "api_access" &&
      !item.usedAt &&
      !item.revokedAt &&
      Date.parse(item.expiresAt) > now.getTime(),
    );
    if (!previous) return null;
    const user = state.users.find((item) => item.id === previous.userId && item.status === "active");
    if (!user || user.isSuperAdmin || user.sessionVersion !== previous.sessionVersion) return null;
    const identity = await adminUserView(user);
    if (previous.permissions.some((permission) => !identity.permissions.includes(permission))) return null;
    previous.revokedAt = now.toISOString();
    state.careersSessions.forEach((session) => {
      if (session.accessTokenId === id && !session.revokedAt) session.revokedAt = now.toISOString();
    });
    const rotated: StoredAdminAccessToken = {
      ...previous,
      id: generated.id,
      createdByUserId: rotatedByUserId,
      tokenHash: generated.tokenHash,
      revokedAt: null,
      usedAt: null,
      lastUsedAt: null,
      usageCount: 0,
      failedAttempts: 0,
      createdAt: now.toISOString(),
    };
    state.accessTokens.push(rotated);
    state.activity.unshift(
      {
        id: randomUUID(), userId: rotatedByUserId, action: "admin.api_token.rotated",
        entityType: "admin_api_token", entityId: id, description: "An API token was rotated.",
        createdAt: now.toISOString(),
      },
      {
        id: randomUUID(), userId: rotatedByUserId, action: "admin.api_token.created",
        entityType: "admin_api_token", entityId: generated.id, description: "A scoped API token was created by rotation.",
        createdAt: now.toISOString(),
      },
    );
    writeAdminState(state);
    const { tokenHash: _tokenHash, ...safeRecord } = rotated;
    return { token: generated.token, accessToken: safeRecord };
  }

  const database = assertDatabaseReady();
  const [previous] = await database.select().from(adminAccessTokensTable)
    .where(and(
      eq(adminAccessTokensTable.id, id),
      eq(adminAccessTokensTable.purpose, "api_access"),
      isNull(adminAccessTokensTable.usedAt),
      isNull(adminAccessTokensTable.revokedAt),
      gt(adminAccessTokensTable.expiresAt, now),
    )).limit(1);
  if (!previous) return null;
  const [user] = await database.select().from(usersTable)
    .where(and(eq(usersTable.id, previous.userId), eq(usersTable.status, "active"))).limit(1);
  if (!user || user.isSuperAdmin || user.sessionVersion !== previous.sessionVersion) return null;
  const identity = await adminUserView(user);
  if (previous.permissions.some((permission) => !identity.permissions.includes(permission))) return null;

  return database.transaction(async (transaction) => {
    const [revoked] = await transaction.update(adminAccessTokensTable)
      .set({ revokedAt: now })
      .where(and(
        eq(adminAccessTokensTable.id, id),
        eq(adminAccessTokensTable.purpose, "api_access"),
        isNull(adminAccessTokensTable.usedAt),
        isNull(adminAccessTokensTable.revokedAt),
        gt(adminAccessTokensTable.expiresAt, now),
      )).returning({ id: adminAccessTokensTable.id });
    if (!revoked) return null;
    await transaction.update(adminCareersSessionsTable)
      .set({ revokedAt: now })
      .where(and(eq(adminCareersSessionsTable.accessTokenId, id), isNull(adminCareersSessionsTable.revokedAt)));
    const [rotated] = await transaction.insert(adminAccessTokensTable).values({
      id: generated.id,
      userId: previous.userId,
      createdByUserId: rotatedByUserId,
      name: previous.name,
      tokenHash: generated.tokenHash,
      purpose: "api_access",
      recipientRole: previous.recipientRole,
      sessionVersion: previous.sessionVersion,
      permissions: previous.permissions,
      expiresAt: previous.expiresAt,
      usedAt: null,
    }).returning({
      id: adminAccessTokensTable.id,
      userId: adminAccessTokensTable.userId,
      createdByUserId: adminAccessTokensTable.createdByUserId,
      name: adminAccessTokensTable.name,
      purpose: adminAccessTokensTable.purpose,
      recipientRole: adminAccessTokensTable.recipientRole,
      permissions: adminAccessTokensTable.permissions,
      expiresAt: adminAccessTokensTable.expiresAt,
      revokedAt: adminAccessTokensTable.revokedAt,
      usedAt: adminAccessTokensTable.usedAt,
      lastUsedAt: adminAccessTokensTable.lastUsedAt,
      usageCount: adminAccessTokensTable.usageCount,
      failedAttempts: adminAccessTokensTable.failedAttempts,
      createdAt: adminAccessTokensTable.createdAt,
    });
    await transaction.insert(activityLogsTable).values([
      {
        userId: rotatedByUserId, action: "admin.api_token.rotated",
        entityType: "admin_api_token", entityId: id, description: "An API token was rotated.",
      },
      {
        userId: rotatedByUserId, action: "admin.api_token.created",
        entityType: "admin_api_token", entityId: generated.id, description: "A scoped API token was created by rotation.",
      },
    ]);
    return {
      token: generated.token,
      accessToken: {
        ...rotated,
        expiresAt: rotated.expiresAt.toISOString(),
        revokedAt: rotated.revokedAt?.toISOString() ?? null,
        usedAt: rotated.usedAt?.toISOString() ?? null,
        lastUsedAt: rotated.lastUsedAt?.toISOString() ?? null,
        createdAt: rotated.createdAt.toISOString(),
      },
    };
  });
}

export async function resolveAdminAccessToken(rawToken: string, recordUsage = true) {
  const match = /^agi_([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/.exec(rawToken);
  if (!match) return null;
  const id = match[1];
  const tokenHash = hashAccessToken(rawToken);
  let storedToken: StoredAdminAccessToken | typeof adminAccessTokensTable.$inferSelect | undefined;
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    storedToken = state.accessTokens.find((item) =>
      item.id === id && item.tokenHash === tokenHash && !item.revokedAt &&
      !item.usedAt && accessTokenPurpose(item) === "api_access" &&
      Date.parse(item.expiresAt) > Date.now(),
    );
    if (!storedToken) return null;
    const user = await resolveAdminIdentity(storedToken.userId, storedToken.sessionVersion);
    if (!user) return null;
    if (recordUsage) {
      const usedAt = new Date().toISOString();
      storedToken.lastUsedAt = usedAt;
      storedToken.usageCount += 1;
      state.activity.unshift({
        id: randomUUID(),
        userId: storedToken.userId,
        action: "admin.api_token.used",
        entityType: "admin_api_token",
        entityId: id,
        description: "A scoped API token was authenticated for a request.",
        createdAt: usedAt,
        result: "success",
      });
      writeAdminState(state);
    }
    return {
      ...user,
      isSuperAdmin: false,
      permissions: user.permissions.filter((permission) => storedToken?.permissions.includes(permission)),
      authMethod: "api_token" as const,
      tokenId: id,
    };
  }
  const [token] = await assertDatabaseReady().select().from(adminAccessTokensTable)
    .where(and(
      eq(adminAccessTokensTable.id, id),
      eq(adminAccessTokensTable.tokenHash, tokenHash),
      eq(adminAccessTokensTable.purpose, "api_access"),
      isNull(adminAccessTokensTable.usedAt),
      isNull(adminAccessTokensTable.revokedAt),
      gt(adminAccessTokensTable.expiresAt, new Date()),
    )).limit(1);
  if (!token) return null;
  const user = await resolveAdminIdentity(token.userId, token.sessionVersion);
  if (!user) return null;
  if (recordUsage) {
    const usedAt = new Date();
    const used = await assertDatabaseReady().transaction(async (transaction) => {
      const [current] = await transaction.update(adminAccessTokensTable).set({
        lastUsedAt: usedAt,
        usageCount: sql`${adminAccessTokensTable.usageCount} + 1`,
      }).where(and(
        eq(adminAccessTokensTable.id, token.id),
        eq(adminAccessTokensTable.purpose, "api_access"),
        isNull(adminAccessTokensTable.usedAt),
        isNull(adminAccessTokensTable.revokedAt),
        gt(adminAccessTokensTable.expiresAt, usedAt),
      )).returning({ id: adminAccessTokensTable.id });
      if (!current) return false;
      await transaction.insert(activityLogsTable).values({
        userId: token.userId,
        action: "admin.api_token.used",
        entityType: "admin_api_token",
        entityId: token.id,
        description: "A scoped API token was authenticated for a request.",
        createdAt: usedAt,
      });
      return true;
    });
    if (!used) return null;
  }
  return {
    ...user,
    isSuperAdmin: false,
    permissions: user.permissions.filter((permission) => token.permissions.includes(permission)),
    authMethod: "api_token" as const,
    tokenId: token.id,
  };
}

function parsedAccessToken(rawToken: string) {
  const match = /^agi_([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/.exec(rawToken);
  return match ? { id: match[1], tokenHash: hashAccessToken(rawToken) } : null;
}

async function findLiveManagedToken(rawToken: string) {
  const parsed = parsedAccessToken(rawToken);
  if (!parsed) return null;
  const now = Date.now();
  if (localAdminStorageEnabled) {
    const token = readAdminState().accessTokens.find((item) =>
      item.id === parsed.id &&
      item.tokenHash === parsed.tokenHash &&
      accessTokenPurpose(item) !== "api_access" &&
      !item.usedAt &&
      !item.revokedAt &&
      Date.parse(item.expiresAt) > now,
    );
    return token ?? null;
  }
  const [token] = await assertDatabaseReady().select().from(adminAccessTokensTable)
    .where(and(
      eq(adminAccessTokensTable.id, parsed.id),
      eq(adminAccessTokensTable.tokenHash, parsed.tokenHash),
      ne(adminAccessTokensTable.purpose, "api_access"),
      isNull(adminAccessTokensTable.usedAt),
      isNull(adminAccessTokensTable.revokedAt),
      gt(adminAccessTokensTable.expiresAt, new Date(now)),
    )).limit(1);
  return token ?? null;
}

export async function recordAdminAccessTokenFailure(
  rawToken: string,
  scope: "managed" | "careers_activation",
) {
  const match = /^agi_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\./i.exec(rawToken);
  if (!match) return false;
  const id = match[1];
  const now = new Date();
  const maxAttempts = 3;
  const allowedPurpose = (purpose: AdminAccessTokenPurpose) =>
    scope === "managed"
      ? purpose !== "api_access"
      : purpose === "api_access" || purpose === "account_activation";

  if (localAdminStorageEnabled) {
    const state = readAdminState();
    const token = state.accessTokens.find((item) =>
      item.id === id &&
      allowedPurpose(accessTokenPurpose(item)) &&
      !item.usedAt &&
      !item.revokedAt &&
      Date.parse(item.expiresAt) > now.getTime(),
    );
    if (!token) return false;
    token.failedAttempts = (token.failedAttempts ?? 0) + 1;
    const locked = token.failedAttempts >= maxAttempts;
    if (locked) token.revokedAt = now.toISOString();
    state.activity.unshift({
      id: randomUUID(),
      userId: token.createdByUserId,
      action: locked ? "admin.access_token.locked_after_failed_attempts" : "admin.access_token.failed_attempt",
      entityType: accessTokenPurpose(token) === "api_access" ? "admin_api_token" : "admin_managed_token",
      entityId: token.id,
      description: locked
        ? "A token was revoked after three invalid activation attempts."
        : "An invalid activation token was submitted.",
      createdAt: now.toISOString(),
      result: "failure",
    });
    writeAdminState(state);
    return locked;
  }

  return assertDatabaseReady().transaction(async (transaction) => {
    const purposeCondition = scope === "managed"
      ? ne(adminAccessTokensTable.purpose, "api_access")
      : or(
        eq(adminAccessTokensTable.purpose, "api_access"),
        eq(adminAccessTokensTable.purpose, "account_activation"),
      );
    const [token] = await transaction.update(adminAccessTokensTable)
      .set({ failedAttempts: sql`${adminAccessTokensTable.failedAttempts} + 1` })
      .where(and(
        eq(adminAccessTokensTable.id, id),
        purposeCondition,
        isNull(adminAccessTokensTable.usedAt),
        isNull(adminAccessTokensTable.revokedAt),
        gt(adminAccessTokensTable.expiresAt, now),
      ))
      .returning({
        id: adminAccessTokensTable.id,
        createdByUserId: adminAccessTokensTable.createdByUserId,
        purpose: adminAccessTokensTable.purpose,
        failedAttempts: adminAccessTokensTable.failedAttempts,
      });
    if (!token) return false;
    const locked = token.failedAttempts >= maxAttempts;
    if (locked) {
      await transaction.update(adminAccessTokensTable)
        .set({ revokedAt: now })
        .where(and(
          eq(adminAccessTokensTable.id, token.id),
          isNull(adminAccessTokensTable.revokedAt),
        ));
    }
    await transaction.insert(activityLogsTable).values({
      userId: token.createdByUserId,
      action: locked ? "admin.access_token.locked_after_failed_attempts" : "admin.access_token.failed_attempt",
      entityType: token.purpose === "api_access" ? "admin_api_token" : "admin_managed_token",
      entityId: token.id,
      description: locked
        ? "A token was revoked after three invalid activation attempts."
        : "An invalid activation token was submitted.",
      createdAt: now,
      result: "failure",
    });
    return locked;
  });
}

async function managedTokenRecipient(token: StoredAdminAccessToken | typeof adminAccessTokensTable.$inferSelect) {
  let account: StoredAdminUser | typeof usersTable.$inferSelect | undefined;
  if (localAdminStorageEnabled) {
    account = readAdminState().users.find((item) =>
      item.id === token.userId &&
      item.status === "active" &&
      item.sessionVersion === token.sessionVersion,
    );
  } else {
    const [record] = await assertDatabaseReady().select().from(usersTable)
      .where(and(
        eq(usersTable.id, token.userId),
        eq(usersTable.status, "active"),
        eq(usersTable.sessionVersion, token.sessionVersion),
      )).limit(1);
    account = record;
  }
  if (!account || (account.role !== "admin" && account.role !== "staff") || account.isSuperAdmin) return null;
  const identity = await adminUserView(account);
  const expectedRole = accessTokenRoleScope(account, identity);
  if (token.recipientRole && token.recipientRole !== "unknown" && token.recipientRole !== expectedRole) return null;
  const purpose = accessTokenPurpose(token);
  if (purpose === "api_access" || !managedTokenAllowedForUser(purpose, identity)) return null;
  return { account, identity, purpose };
}

export async function inspectAdminManagedToken(rawToken: string) {
  const token = await findLiveManagedToken(rawToken);
  if (!token) return null;
  const recipient = await managedTokenRecipient(token);
  return recipient
    ? {
      purpose: recipient.purpose,
      recipientRole: accessTokenRoleScope(recipient.account, recipient.identity),
    }
    : null;
}

export async function redeemAdminManagedToken(input: {
  token: string;
  purpose: AdminManagedTokenPurpose;
  newPassword?: string;
}) {
  const token = await findLiveManagedToken(input.token);
  if (!token || accessTokenPurpose(token) !== input.purpose) return null;
  const recipient = await managedTokenRecipient(token);
  if (!recipient) return null;
  const needsPassword = input.purpose === "account_activation" || input.purpose === "password_reset";
  if (needsPassword !== Boolean(input.newPassword) || (input.newPassword && input.newPassword.length < 12)) return null;
  const passwordHash = input.newPassword ? await hashPassword(input.newPassword) : null;
  const now = new Date();
  const nowIso = now.toISOString();

  if (localAdminStorageEnabled) {
    const state = readAdminState();
    const currentToken = state.accessTokens.find((item) =>
      item.id === token.id &&
      item.tokenHash === token.tokenHash &&
      !item.usedAt &&
      !item.revokedAt &&
      Date.parse(item.expiresAt) > now.getTime(),
    );
    const account = state.users.find((item) =>
      item.id === token.userId &&
      item.status === "active" &&
      item.sessionVersion === token.sessionVersion &&
      !item.isSuperAdmin,
    );
    if (!currentToken || !account) return null;
    const identity: AdminIdentity = {
      ...recipient.identity,
      adminRoleKey: account.adminRoleKey ?? roleKeyForLegacyRole(account.role),
      status: account.status,
      mustChangePassword: account.mustChangePassword,
      careersActivatedAt: account.careersActivatedAt ?? null,
    };
    if ((account.role !== "admin" && account.role !== "staff") ||
      (currentToken.recipientRole && currentToken.recipientRole !== "unknown" &&
        currentToken.recipientRole !== accessTokenRoleScope(account, identity)) ||
      accessTokenPurpose(currentToken) !== input.purpose ||
      !managedTokenAllowedForUser(input.purpose, identity)) return null;

    currentToken.usedAt = nowIso;
    currentToken.lastUsedAt = nowIso;
    currentToken.usageCount += 1;
    let sessionVersion = account.sessionVersion;
    if (passwordHash) {
      account.passwordHash = passwordHash;
      account.mustChangePassword = false;
      if (input.purpose === "account_activation" && isHrRole(identity)) {
        account.careersActivatedAt = nowIso;
      }
      account.sessionVersion += 1;
      sessionVersion = account.sessionVersion;
      account.updatedAt = nowIso;
      if (input.purpose === "account_activation") account.lastLoginAt = nowIso;
      state.accessTokens.forEach((item) => {
        if (item.userId === account.id && item.id !== currentToken.id && !item.revokedAt) {
          item.revokedAt = nowIso;
        }
      });
      state.careersSessions.forEach((item) => {
        if (item.userId === account.id && !item.revokedAt) item.revokedAt = nowIso;
      });
      if (input.purpose === "password_reset") {
        state.passwordResets.unshift({
          id: randomUUID(),
          targetUserId: account.id,
          initiatedByUserId: currentToken.createdByUserId,
          reason: "Password reset token redeemed.",
          result: "completed",
          createdAt: nowIso,
        });
      }
    }

    let session: { kind: "admin" | "careers"; token: string; lifetimeMs: number } | null = null;
    if (input.purpose === "temporary_access") {
      if (isHrRole(identity)) {
        const careers = careersSessionRecord(account.id, sessionVersion, {
          accessTokenId: currentToken.id,
          lifetimeMs: temporarySessionLifetimeMs,
        });
        state.careersSessions.push(careers.session);
        session = { kind: "careers", token: careers.token, lifetimeMs: temporarySessionLifetimeMs };
      } else {
        session = {
          kind: "admin",
          token: createSessionToken(account.id, sessionVersion, temporarySessionLifetimeMs, currentToken.id),
          lifetimeMs: temporarySessionLifetimeMs,
        };
      }
    } else if (input.purpose === "account_activation") {
      if (isHrRole(identity)) {
        const careers = careersSessionRecord(account.id, sessionVersion);
        state.careersSessions.push(careers.session);
        session = { kind: "careers", token: careers.token, lifetimeMs: sessionLifetimeMs };
      } else {
        session = { kind: "admin", token: createSessionToken(account.id, sessionVersion), lifetimeMs: sessionLifetimeMs };
      }
    }

    const actionDescription = `A ${input.purpose.replaceAll("_", " ")} token was redeemed for ${identity.adminRoleKey}.`;
    state.activity.unshift({
      id: randomUUID(),
      userId: account.id,
      action: "admin.managed_token.used",
      entityType: "admin_managed_token",
      entityId: currentToken.id,
      description: actionDescription,
      createdAt: nowIso,
      result: "success",
    });
    if (input.purpose === "password_reset") {
      state.activity.unshift({
        id: randomUUID(),
        userId: currentToken.createdByUserId,
        action: "admin.password_reset",
        entityType: "admin",
        entityId: account.id,
        description: "Admin password reset using a one-time token.",
        createdAt: nowIso,
        result: "success",
      });
    }
    writeAdminState(state);
    return { purpose: input.purpose, recipientRole: accessTokenRoleScope(account, identity), session };
  }

  const database = assertDatabaseReady();
  try {
    return await database.transaction(async (transaction) => {
    const parsed = parsedAccessToken(input.token);
    if (!parsed) return null;
    const [currentToken] = await transaction.select().from(adminAccessTokensTable)
      .where(and(
        eq(adminAccessTokensTable.id, parsed.id),
        eq(adminAccessTokensTable.tokenHash, parsed.tokenHash),
        eq(adminAccessTokensTable.purpose, input.purpose),
        isNull(adminAccessTokensTable.usedAt),
        isNull(adminAccessTokensTable.revokedAt),
        gt(adminAccessTokensTable.expiresAt, now),
      )).limit(1);
    if (!currentToken) return null;
    const [account] = await transaction.select().from(usersTable)
      .where(and(
        eq(usersTable.id, currentToken.userId),
        eq(usersTable.status, "active"),
        eq(usersTable.sessionVersion, currentToken.sessionVersion),
        eq(usersTable.isSuperAdmin, false),
      )).limit(1);
    if (!account || (account.role !== "admin" && account.role !== "staff")) return null;
    const identity = await adminUserView(account);
    if ((currentToken.recipientRole && currentToken.recipientRole !== "unknown" &&
      currentToken.recipientRole !== accessTokenRoleScope(account, identity)) ||
      !managedTokenAllowedForUser(input.purpose, identity)) return null;

    const [consumed] = await transaction.update(adminAccessTokensTable)
      .set({
        usedAt: now,
        lastUsedAt: now,
        usageCount: sql`${adminAccessTokensTable.usageCount} + 1`,
      })
      .where(and(
        eq(adminAccessTokensTable.id, currentToken.id),
        isNull(adminAccessTokensTable.usedAt),
        isNull(adminAccessTokensTable.revokedAt),
        gt(adminAccessTokensTable.expiresAt, now),
      ))
      .returning({ id: adminAccessTokensTable.id });
    if (!consumed) return null;

    let sessionVersion = account.sessionVersion;
    if (passwordHash) {
      const [updated] = await transaction.update(usersTable).set({
        passwordHash,
        mustChangePassword: false,
        sessionVersion: sql`${usersTable.sessionVersion} + 1`,
        updatedAt: now,
        ...(input.purpose === "account_activation" && isHrRole(identity) ? { careersActivatedAt: now } : {}),
        ...(input.purpose === "account_activation" ? { lastLoginAt: now } : {}),
      })
        .where(and(
          eq(usersTable.id, account.id),
          eq(usersTable.status, "active"),
          eq(usersTable.sessionVersion, currentToken.sessionVersion),
        )).returning({ sessionVersion: usersTable.sessionVersion });
      if (!updated) throw new ManagedTokenRedemptionConflict();
      sessionVersion = updated.sessionVersion;
      await transaction.update(adminAccessTokensTable).set({ revokedAt: now })
        .where(and(
          eq(adminAccessTokensTable.userId, account.id),
          ne(adminAccessTokensTable.id, currentToken.id),
          isNull(adminAccessTokensTable.revokedAt),
        ));
      await transaction.update(adminCareersSessionsTable).set({ revokedAt: now })
        .where(and(
          eq(adminCareersSessionsTable.userId, account.id),
          isNull(adminCareersSessionsTable.revokedAt),
        ));
      if (input.purpose === "password_reset") {
        await transaction.insert(adminPasswordResetsTable).values({
          targetUserId: account.id,
          initiatedByUserId: currentToken.createdByUserId,
          reason: "Password reset token redeemed.",
          result: "completed",
          createdAt: now,
        });
        await transaction.insert(activityLogsTable).values({
          userId: currentToken.createdByUserId,
          action: "admin.password_reset",
          entityType: "admin",
          entityId: account.id,
          description: "Admin password reset using a one-time token.",
          createdAt: now,
        });
      }
    }

    let session: { kind: "admin" | "careers"; token: string; lifetimeMs: number } | null = null;
    if (input.purpose === "temporary_access" && isHrRole(identity)) {
      const careers = careersSessionRecord(account.id, sessionVersion, {
        accessTokenId: currentToken.id,
        lifetimeMs: temporarySessionLifetimeMs,
      });
      await transaction.insert(adminCareersSessionsTable).values({
        ...careers.session,
        expiresAt: new Date(careers.session.expiresAt),
        revokedAt: null,
        createdAt: now,
        lastUsedAt: now,
      });
      session = { kind: "careers", token: careers.token, lifetimeMs: temporarySessionLifetimeMs };
    } else if (input.purpose === "account_activation" && isHrRole(identity)) {
      const careers = careersSessionRecord(account.id, sessionVersion);
      await transaction.insert(adminCareersSessionsTable).values({
        ...careers.session,
        expiresAt: new Date(careers.session.expiresAt),
        revokedAt: null,
        createdAt: now,
        lastUsedAt: now,
      });
      session = { kind: "careers", token: careers.token, lifetimeMs: sessionLifetimeMs };
    } else if (input.purpose === "temporary_access") {
      session = {
        kind: "admin",
        token: createSessionToken(account.id, sessionVersion, temporarySessionLifetimeMs, currentToken.id),
        lifetimeMs: temporarySessionLifetimeMs,
      };
    } else if (input.purpose === "account_activation") {
      session = { kind: "admin", token: createSessionToken(account.id, sessionVersion), lifetimeMs: sessionLifetimeMs };
    }

    await transaction.insert(activityLogsTable).values({
      userId: account.id,
      action: "admin.managed_token.used",
      entityType: "admin_managed_token",
      entityId: currentToken.id,
      description: `A ${input.purpose.replaceAll("_", " ")} token was redeemed for ${identity.adminRoleKey}.`,
      createdAt: now,
    });
      return { purpose: input.purpose, recipientRole: accessTokenRoleScope(account, identity), session };
    });
  } catch (error) {
    if (error instanceof ManagedTokenRedemptionConflict) return null;
    throw error;
  }
}

export function hashCareersLoginClient(clientAddress: string) {
  return createHmac("sha256", sessionSecret()).update(clientAddress || "unknown").digest("hex");
}

export async function careersLoginLockoutSeconds(clientHash: string) {
  let lockedUntil: Date | string | null | undefined;
  if (localAdminStorageEnabled) {
    lockedUntil = readAdminState().careersLoginAttempts.find((item) => item.clientHash === clientHash)?.lockedUntil;
  } else {
    const [record] = await assertDatabaseReady().select({
      lockedUntil: adminCareersLoginAttemptsTable.lockedUntil,
    }).from(adminCareersLoginAttemptsTable)
      .where(eq(adminCareersLoginAttemptsTable.clientHash, clientHash)).limit(1);
    lockedUntil = record?.lockedUntil;
  }
  const resetAt = lockedUntil instanceof Date ? lockedUntil.getTime() : Date.parse(lockedUntil ?? "");
  return Number.isFinite(resetAt) && resetAt > Date.now()
    ? Math.max(1, Math.ceil((resetAt - Date.now()) / 1000))
    : 0;
}

export async function recordCareersLoginFailure(clientHash: string) {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    state.careersLoginAttempts = state.careersLoginAttempts.filter((item) =>
      Date.parse(item.updatedAt) >= staleBefore.getTime() ||
      Boolean(item.lockedUntil && Date.parse(item.lockedUntil) > now.getTime()),
    );
    let attempt = state.careersLoginAttempts.find((item) => item.clientHash === clientHash);
    if (!attempt) {
      attempt = { clientHash, failedAttempts: 1, lockedUntil: null, updatedAt: now.toISOString() };
      state.careersLoginAttempts.push(attempt);
    } else {
      const lockExpired = Boolean(attempt.lockedUntil && Date.parse(attempt.lockedUntil) <= now.getTime());
      attempt.failedAttempts = lockExpired ? 1 : attempt.failedAttempts + 1;
      attempt.lockedUntil = lockExpired ? null : attempt.lockedUntil;
      attempt.updatedAt = now.toISOString();
    }
    if (attempt.failedAttempts >= careersLoginMaxAttempts && !attempt.lockedUntil) {
      attempt.lockedUntil = new Date(now.getTime() + careersLoginLockoutMs).toISOString();
    }
    writeAdminState(state);
    return attempt.lockedUntil ? Math.max(1, Math.ceil((Date.parse(attempt.lockedUntil) - now.getTime()) / 1000)) : 0;
  }

  const database = assertDatabaseReady();
  await database.delete(adminCareersLoginAttemptsTable).where(and(
    lt(adminCareersLoginAttemptsTable.updatedAt, staleBefore),
    or(isNull(adminCareersLoginAttemptsTable.lockedUntil), lte(adminCareersLoginAttemptsTable.lockedUntil, now)),
  ));
  const [attempt] = await database.insert(adminCareersLoginAttemptsTable).values({
    clientHash,
    failedAttempts: 1,
    updatedAt: now,
  }).onConflictDoUpdate({
    target: adminCareersLoginAttemptsTable.clientHash,
    set: {
      failedAttempts: sql`CASE
        WHEN ${adminCareersLoginAttemptsTable.lockedUntil} IS NOT NULL
          AND ${adminCareersLoginAttemptsTable.lockedUntil} <= NOW() THEN 1
        ELSE ${adminCareersLoginAttemptsTable.failedAttempts} + 1
      END`,
      lockedUntil: sql`CASE
        WHEN ${adminCareersLoginAttemptsTable.lockedUntil} > NOW()
          THEN ${adminCareersLoginAttemptsTable.lockedUntil}
        WHEN ${adminCareersLoginAttemptsTable.lockedUntil} IS NOT NULL
          AND ${adminCareersLoginAttemptsTable.lockedUntil} <= NOW() THEN NULL
        WHEN ${adminCareersLoginAttemptsTable.failedAttempts} + 1 >= ${careersLoginMaxAttempts}
          THEN NOW() + INTERVAL '15 minutes'
        ELSE NULL
      END`,
      updatedAt: now,
    },
  }).returning({ lockedUntil: adminCareersLoginAttemptsTable.lockedUntil });
  const resetAt = attempt?.lockedUntil?.getTime() ?? 0;
  return resetAt > now.getTime() ? Math.max(1, Math.ceil((resetAt - now.getTime()) / 1000)) : 0;
}

export async function clearCareersLoginFailures(clientHash: string) {
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    state.careersLoginAttempts = state.careersLoginAttempts.filter((item) => item.clientHash !== clientHash);
    writeAdminState(state);
    return;
  }
  await assertDatabaseReady().delete(adminCareersLoginAttemptsTable)
    .where(eq(adminCareersLoginAttemptsTable.clientHash, clientHash));
}

function isCareersAccount(identity: AdminIdentity) {
  return isHrRole(identity) &&
    !identity.mustChangePassword &&
    identity.permissions.includes("careers.view") &&
    identity.permissions.includes("applications.view");
}

async function findAdminUserByIdentifier(identifier: string) {
  const normalizedIdentifier = identifier.trim().toLowerCase();
  if (localAdminStorageEnabled) {
    return readAdminState().users.find((item) =>
      item.email.toLowerCase() === normalizedIdentifier ||
      item.employeeId?.toLowerCase() === normalizedIdentifier,
    );
  }
  const [user] = await assertDatabaseReady().select().from(usersTable).where(or(
    sql`lower(${usersTable.email}) = ${normalizedIdentifier}`,
    sql`lower(${usersTable.employeeId}) = ${normalizedIdentifier}`,
  )).limit(1);
  return user;
}

function careersSessionRecord(
  userId: string,
  sessionVersion: number,
  options: { accessTokenId?: string | null; lifetimeMs?: number } = {},
) {
  const now = new Date();
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    session: {
      id: randomUUID(),
      userId,
      accessTokenId: options.accessTokenId ?? null,
      sessionVersion,
      sessionHash: hashAccessToken(token),
      expiresAt: new Date(now.getTime() + (options.lifetimeMs ?? sessionLifetimeMs)).toISOString(),
      revokedAt: null,
      createdAt: now.toISOString(),
      lastUsedAt: now.toISOString(),
    } satisfies StoredAdminCareersSession,
    now,
  };
}

async function persistCareersSession(session: StoredAdminCareersSession, now: Date) {
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    state.careersSessions = state.careersSessions.filter((item) =>
      !item.revokedAt && Date.parse(item.expiresAt) > now.getTime(),
    );
    state.careersSessions.push(session);
    writeAdminState(state);
    return;
  }
  const database = assertDatabaseReady();
  await database.delete(adminCareersSessionsTable).where(or(
    lte(adminCareersSessionsTable.expiresAt, now),
    isNotNull(adminCareersSessionsTable.revokedAt),
  ));
  await database.insert(adminCareersSessionsTable).values({
    ...session,
    expiresAt: new Date(session.expiresAt),
    revokedAt: null,
    createdAt: now,
    lastUsedAt: now,
  });
}

export async function inspectCareersActivationToken(rawToken: string) {
  const identity = await resolveAdminAccessToken(rawToken, false);
  return identity && isCareersAccount(identity) && !identity.careersActivatedAt ? identity : null;
}

export async function activateCareersAccount(rawToken: string, identifier: string, password: string) {
  const identity = await inspectCareersActivationToken(rawToken);
  const activationTokenId = identity?.tokenId;
  if (!identity || !activationTokenId) return null;
  const account = await findAdminUserByIdentifier(identifier);
  if (!account || account.id !== identity.id || account.status !== "active" ||
    !account.passwordHash || !await verifyPassword(password, account.passwordHash)) return null;
  const accountIdentity = await adminUserView(account);
  if (!isCareersAccount(accountIdentity) || accountIdentity.sessionVersion !== identity.sessionVersion) return null;

  const { token, session, now } = careersSessionRecord(account.id, accountIdentity.sessionVersion);
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    const storedAccount = state.users.find((item) =>
      item.id === account.id && item.status === "active" && item.sessionVersion === accountIdentity.sessionVersion,
    );
    const activationToken = state.accessTokens.find((item) =>
      item.id === activationTokenId &&
      item.userId === account.id &&
      item.tokenHash === hashAccessToken(rawToken) &&
      item.sessionVersion === accountIdentity.sessionVersion &&
      !item.revokedAt &&
      Date.parse(item.expiresAt) > now.getTime(),
    );
    if (!storedAccount || storedAccount.careersActivatedAt || !activationToken) return null;
    storedAccount.careersActivatedAt = now.toISOString();
    storedAccount.lastLoginAt = now.toISOString();
    storedAccount.updatedAt = now.toISOString();
    activationToken.revokedAt = now.toISOString();
    state.careersSessions.forEach((item) => {
      if (item.accessTokenId === activationTokenId && !item.revokedAt) item.revokedAt = now.toISOString();
    });
    state.careersSessions = state.careersSessions.filter((item) =>
      !item.revokedAt && Date.parse(item.expiresAt) > now.getTime(),
    );
    state.careersSessions.push(session);
    state.activity.unshift({
      id: randomUUID(),
      userId: account.id,
      action: "careers.account.activated",
      entityType: "admin",
      entityId: account.id,
      description: "HR Careers access was activated.",
      createdAt: now.toISOString(),
    });
    writeAdminState(state);
    return token;
  }

  const database = assertDatabaseReady();
  return database.transaction(async (transaction) => {
    const [consumedToken] = await transaction.update(adminAccessTokensTable)
      .set({ revokedAt: now })
      .where(and(
        eq(adminAccessTokensTable.id, activationTokenId),
        eq(adminAccessTokensTable.userId, account.id),
        eq(adminAccessTokensTable.tokenHash, hashAccessToken(rawToken)),
        eq(adminAccessTokensTable.sessionVersion, accountIdentity.sessionVersion),
        isNull(adminAccessTokensTable.revokedAt),
        gt(adminAccessTokensTable.expiresAt, now),
      ))
      .returning({ id: adminAccessTokensTable.id });
    if (!consumedToken) return null;
    await transaction.update(adminCareersSessionsTable)
      .set({ revokedAt: now })
      .where(and(
        eq(adminCareersSessionsTable.accessTokenId, activationTokenId),
        isNull(adminCareersSessionsTable.revokedAt),
      ));

    const [activatedAccount] = await transaction.update(usersTable)
      .set({
        careersActivatedAt: now,
        lastLoginAt: now,
        updatedAt: now,
      })
      .where(and(
        eq(usersTable.id, account.id),
        eq(usersTable.status, "active"),
        eq(usersTable.sessionVersion, accountIdentity.sessionVersion),
        isNull(usersTable.careersActivatedAt),
      ))
      .returning({ id: usersTable.id });
    if (!activatedAccount) return null;

    await transaction.delete(adminCareersSessionsTable).where(or(
      lte(adminCareersSessionsTable.expiresAt, now),
      isNotNull(adminCareersSessionsTable.revokedAt),
    ));
    await transaction.insert(adminCareersSessionsTable).values({
      ...session,
      expiresAt: new Date(session.expiresAt),
      revokedAt: null,
      createdAt: now,
      lastUsedAt: now,
    });
    await transaction.insert(activityLogsTable).values({
      userId: account.id,
      action: "careers.account.activated",
      entityType: "admin",
      entityId: account.id,
      description: "HR Careers access was activated.",
      createdAt: now,
    });
    return token;
  });
}

export async function loginCareersAccount(identifier: string, password: string) {
  const account = await findAdminUserByIdentifier(identifier);
  if (!account || account.status !== "active" || account.isSuperAdmin ||
    !account.passwordHash || !await verifyPassword(password, account.passwordHash)) return null;
  const identity = await adminUserView(account);
  if (!isCareersAccount(identity)) return null;
  if (!identity.careersActivatedAt) throw new AdminAccountActivationRequiredError();

  const now = new Date();
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    const storedAccount = state.users.find((item) =>
      item.id === account.id && item.status === "active" && item.sessionVersion === identity.sessionVersion,
    );
    if (!storedAccount || !storedAccount.careersActivatedAt) return null;
    storedAccount.lastLoginAt = now.toISOString();
    storedAccount.updatedAt = now.toISOString();
    writeAdminState(state);
  } else {
    const [updatedAccount] = await assertDatabaseReady().update(usersTable)
      .set({ lastLoginAt: now, updatedAt: now })
      .where(and(
        eq(usersTable.id, account.id),
        eq(usersTable.status, "active"),
        eq(usersTable.sessionVersion, identity.sessionVersion),
        isNotNull(usersTable.careersActivatedAt),
      ))
      .returning({ id: usersTable.id });
    if (!updatedAccount) return null;
  }

  const { token, session } = careersSessionRecord(account.id, identity.sessionVersion);
  await persistCareersSession(session, now);
  await recordActivity(account.id, "careers.login", "HR staff signed in to Careers.");
  return token;
}

export function issueCareersSessionCookie(response: Response, sessionToken: string) {
  setCareersSessionCookie(response, sessionToken);
}

export async function resolveCareersSession(sessionToken: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(sessionToken)) return null;
  const sessionHash = hashAccessToken(sessionToken);
  const now = new Date();
  let session: StoredAdminCareersSession | typeof adminCareersSessionsTable.$inferSelect | undefined;
  let accessToken: StoredAdminAccessToken | typeof adminAccessTokensTable.$inferSelect | undefined;
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    session = state.careersSessions.find((item) =>
      item.sessionHash === sessionHash && !item.revokedAt && Date.parse(item.expiresAt) > now.getTime(),
    );
    if (!session) return null;
    if (session.accessTokenId) {
      accessToken = state.accessTokens.find((item) =>
        item.id === session?.accessTokenId && item.userId === session?.userId &&
        !item.revokedAt && Date.parse(item.expiresAt) > now.getTime(),
      );
      if (!accessToken || !["api_access", "temporary_access"].includes(accessTokenPurpose(accessToken))) return null;
    }
    session.lastUsedAt = now.toISOString();
    writeAdminState(state);
  } else {
    const database = assertDatabaseReady();
    const [storedSession] = await database.select().from(adminCareersSessionsTable)
      .where(and(
        eq(adminCareersSessionsTable.sessionHash, sessionHash),
        isNull(adminCareersSessionsTable.revokedAt),
        gt(adminCareersSessionsTable.expiresAt, now),
      )).limit(1);
    if (!storedSession) return null;
    session = storedSession;
    if (storedSession.accessTokenId) {
      const [storedToken] = await database.select().from(adminAccessTokensTable)
        .where(and(
          eq(adminAccessTokensTable.id, storedSession.accessTokenId),
          eq(adminAccessTokensTable.userId, storedSession.userId),
          inArray(adminAccessTokensTable.purpose, ["api_access", "temporary_access"]),
          isNull(adminAccessTokensTable.revokedAt),
          gt(adminAccessTokensTable.expiresAt, now),
        )).limit(1);
      if (!storedToken) return null;
      accessToken = storedToken;
    }
    await database.update(adminCareersSessionsTable).set({ lastUsedAt: now })
      .where(eq(adminCareersSessionsTable.id, storedSession.id));
  }
  if (!session || (session.accessTokenId && !accessToken)) return null;
  const sessionVersion = accessToken?.sessionVersion ?? session.sessionVersion ?? 0;
  const user = await resolveAdminIdentity(session.userId, sessionVersion);
  if (!user || user.sessionVersion !== sessionVersion || user.isSuperAdmin || user.mustChangePassword) return null;
  if (!accessToken && (!user.careersActivatedAt || !isCareersAccount(user))) return null;
  const permissions = accessToken
    ? user.permissions.filter((permission) => accessToken.permissions.includes(permission))
    : user.permissions;
  if (!permissions.includes("careers.view") || !permissions.includes("applications.view")) return null;
  return {
    ...user,
    isSuperAdmin: false,
    permissions,
    authMethod: accessToken ? "api_token" as const : "session" as const,
    tokenId: accessToken?.id ?? null,
  };
}

export async function revokeCareersSession(sessionToken: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(sessionToken)) return;
  const sessionHash = hashAccessToken(sessionToken);
  const revokedAt = new Date();
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    const session = state.careersSessions.find((item) => item.sessionHash === sessionHash && !item.revokedAt);
    if (session) session.revokedAt = revokedAt.toISOString();
    writeAdminState(state);
    return;
  }
  await assertDatabaseReady().update(adminCareersSessionsTable).set({ revokedAt })
    .where(and(
      eq(adminCareersSessionsTable.sessionHash, sessionHash),
      isNull(adminCareersSessionsTable.revokedAt),
    ));
}

export function clearCareersSession(response: Response) {
  setCareersSessionCookie(response, "", true);
}

export const requireAdminSession: RequestHandler = (req, res, next) => {
  const authorization = req.get("authorization") ?? "";
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authorization);
  if (bearerMatch) {
    void resolveAdminAccessToken(bearerMatch[1]).then((user) => {
      if (!user) return res.status(401).json({ ok: false, message: "Admin authentication failed." });
      if (user.mustChangePassword) return res.status(403).json({ ok: false, code: "PASSWORD_CHANGE_REQUIRED", message: "Change your password before using this account." });
      if (isHrRole(user)) return res.status(403).json({ ok: false, message: "Please sign in through the HR workspace." });
      res.locals.adminUser = user;
      return next();
    }).catch((error: unknown) => {
      logger.error({ error }, "Admin API token verification failed");
      return res.status(503).json({ ok: false, message: "Unable to verify admin credentials." });
    });
    return;
  }
  const token = cookieValue(req, sessionCookieName);
  let session: ReturnType<typeof verifySessionToken> = null;
  try {
    session = token ? verifySessionToken(token) : null;
  } catch (error) {
    logger.error({ error }, "Admin session verification failed");
    return res.status(503).json({ ok: false, message: "Admin authentication is not configured." });
  }
  if (!session) return res.status(401).json({ ok: false, message: "Please sign in to the admin portal." });

  void resolveAdminIdentity(session.userId, session.sessionVersion).then((user) => {
    if (!user) return res.status(401).json({ ok: false, message: "Your admin session is no longer active." });
    if (session?.accessTokenId) {
      return isLiveTemporaryAdminSessionToken(session.accessTokenId, user).then((isLive) => {
        if (!isLive) return res.status(401).json({ ok: false, message: "Your temporary access session is no longer active." });
        if (isHrRole(user)) return res.status(403).json({ ok: false, message: "Please sign in through the HR workspace." });
        if (user.mustChangePassword && ![
          "/admin/auth/me",
          "/admin/auth/password",
          "/admin/auth/logout",
        ].includes(req.path)) {
          return res.status(403).json({ ok: false, code: "PASSWORD_CHANGE_REQUIRED", message: "Change your password before continuing." });
        }
        res.locals.adminUser = user;
        return next();
      });
    }
    if (isHrRole(user)) return res.status(403).json({ ok: false, message: "Please sign in through the HR workspace." });
    if (user.mustChangePassword && ![
      "/admin/auth/me",
      "/admin/auth/password",
      "/admin/auth/logout",
    ].includes(req.path)) {
      return res.status(403).json({ ok: false, code: "PASSWORD_CHANGE_REQUIRED", message: "Change your password before continuing." });
    }
    res.locals.adminUser = user;
    return next();
  }).catch((error: unknown) => {
    logger.error({ error }, "Admin session lookup failed");
    return res.status(503).json({ ok: false, message: "Unable to verify your admin session." });
  });
  return;
};

export const requireAdminRole: RequestHandler = (_req, res, next) => {
  const user = res.locals.adminUser as AdminIdentity | undefined;
  if (!user || user.role !== "admin") {
    return res.status(403).json({ ok: false, message: "Administrator access is required for this action." });
  }
  return next();
};

export const requireSuperAdminRole: RequestHandler = (_req, res, next) => {
  const user = res.locals.adminUser as AdminIdentity | undefined;
  if (!user?.isSuperAdmin || user.adminRoleKey !== "super_admin" || user.authMethod !== "session") {
    return res.status(403).json({ ok: false, message: "Super Admin access is required for this action." });
  }
  return next();
};

export function requirePermission(permission: string): RequestHandler {
  return (_req, res, next) => {
    const user = res.locals.adminUser as AdminIdentity | undefined;
    if (user?.isSuperAdmin || user?.permissions.includes("*") || user?.permissions.includes(permission)) {
      return next();
    }
    return res.status(403).json({ ok: false, message: "Your account does not have permission to perform this action." });
  };
}

export async function bootstrapAdminAccount(input: {
  token: string;
  name: string;
  email: string;
  password: string;
}) {
  const expectedToken = process.env.CAREERS_ADMIN_TOKEN;
  if (!expectedToken || !safeEqual(input.token, expectedToken)) {
    return { status: 401, body: { ok: false, message: "A valid administrator bootstrap token is required." } };
  }

  if (localAdminStorageEnabled) {
    const state = readAdminState();
    if (state.users.some((user) => user.role === "admin")) {
      return { status: 409, body: { ok: false, message: "An administrator account has already been created." } };
    }
    const now = new Date().toISOString();
    const user: StoredAdminUser = {
      id: randomUUID(),
      name: input.name,
      email: input.email,
      phone: null,
      passwordHash: await hashPassword(input.password),
      role: "admin",
      adminRoleKey: "super_admin",
      isSuperAdmin: true,
      status: "active",
      mustChangePassword: false,
      employeeId: null,
      department: null,
      designation: null,
      mobile: null,
      sessionVersion: 0,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: null,
    };
    state.users.push(user);
    writeAdminState(state);
    return { status: 201, body: { ok: true, user: userView(user) }, userId: user.id };
  }

  const database = assertDatabaseReady();
  const existingAdmins = await database.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.role, "admin")).limit(1);
  if (existingAdmins.length) {
    return { status: 409, body: { ok: false, message: "An administrator account has already been created." } };
  }
  const [user] = await database.insert(usersTable).values({
    name: input.name,
    email: input.email,
    passwordHash: await hashPassword(input.password),
    role: "admin",
    adminRoleKey: "super_admin",
    isSuperAdmin: true,
    status: "active",
  }).returning();
  return { status: 201, body: { ok: true, user: userView(user) }, userId: user.id };
}

export async function claimSuperAdmin(userId: string) {
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    if (state.users.some((user) => user.isSuperAdmin)) return null;
    const user = state.users.find((item) => item.id === userId && item.role === "admin" && item.status === "active");
    if (!user) return null;
    user.isSuperAdmin = true;
    user.adminRoleKey = "super_admin";
    user.updatedAt = new Date().toISOString();
    writeAdminState(state);
    return adminUserView(user);
  }
  const database = assertDatabaseReady();
  try {
    return await database.transaction(async (transaction) => {
      const [existing] = await transaction.select({ id: usersTable.id }).from(usersTable)
        .where(eq(usersTable.isSuperAdmin, true)).limit(1);
      if (existing) return null;
      const [user] = await transaction.update(usersTable).set({
        isSuperAdmin: true,
        adminRoleKey: "super_admin",
        updatedAt: new Date(),
      }).where(and(
        eq(usersTable.id, userId),
        eq(usersTable.role, "admin"),
        eq(usersTable.status, "active"),
      )).returning();
      return user ? userView(user) : null;
    });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") return null;
    throw error;
  }
}

export function validBootstrapToken(token: string) {
  const expectedToken = process.env.CAREERS_ADMIN_TOKEN;
  return Boolean(expectedToken && safeEqual(token, expectedToken));
}

export async function listAdminRoles(): Promise<StoredAdminRole[]> {
  if (localAdminStorageEnabled) {
    const stored = readAdminState().roles;
    return [
      ...defaultAdminRoles.map((role) => ({
        ...role,
        createdAt: "",
        updatedAt: "",
      })),
      ...stored.filter((role) => !defaultAdminRoleMap.has(role.key)),
    ];
  }
  const rows = await assertDatabaseReady().select().from(adminRolesTable);
  const roles: StoredAdminRole[] = rows.map((role) => {
    const defaultRole = role.key === "employee" || role.key === "hr_manager" || role.key === "hr_executive"
      ? defaultAdminRoleMap.get(role.key)
      : undefined;
    return {
      ...role,
      ...(defaultRole ? { name: defaultRole.name, permissions: defaultRole.permissions } : {}),
      createdAt: role.createdAt.toISOString(),
      updatedAt: role.updatedAt.toISOString(),
    };
  });
  const availableKeys = new Set(roles.map((role) => role.key));
  return [
    ...roles,
    ...defaultAdminRoles.filter((role) => !availableKeys.has(role.key)).map((role) => ({
      ...role,
      createdAt: "",
      updatedAt: "",
    })),
  ];
}

export async function adminRoleExists(key: string) {
  if (defaultAdminRoleMap.has(key)) return true;
  if (localAdminStorageEnabled) return readAdminState().roles.some((role) => role.key === key);
  const [role] = await assertDatabaseReady().select({ key: adminRolesTable.key })
    .from(adminRolesTable).where(eq(adminRolesTable.key, key)).limit(1);
  return Boolean(role);
}

export async function createAdminRole(input: { key: string; name: string; permissions: string[] }) {
  if (defaultAdminRoleMap.has(input.key) || input.permissions.some((item) => !availableAdminPermissions.includes(item))) {
    return null;
  }
  const now = new Date().toISOString();
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    if (
      state.roles.some((role) => role.key === input.key || role.name.toLowerCase() === input.name.toLowerCase()) ||
      defaultAdminRoles.some((role) => role.name.toLowerCase() === input.name.toLowerCase())
    ) return null;
    const role: StoredAdminRole = { ...input, isSystem: false, createdAt: now, updatedAt: now };
    state.roles.push(role);
    writeAdminState(state);
    return role;
  }
  try {
    const [role] = await assertDatabaseReady().insert(adminRolesTable).values({
      ...input,
      isSystem: false,
    }).returning();
    return role;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") return null;
    throw error;
  }
}

export async function updateAdminRole(key: string, changes: { name?: string; permissions?: string[] }) {
  if (defaultAdminRoleMap.has(key) || changes.permissions?.some((item) => !availableAdminPermissions.includes(item))) return null;
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    const role = state.roles.find((item) => item.key === key && !item.isSystem);
    if (!role) return null;
    if (changes.name && (
      state.roles.some((item) => item.key !== key && item.name.toLowerCase() === changes.name?.toLowerCase()) ||
      defaultAdminRoles.some((item) => item.name.toLowerCase() === changes.name?.toLowerCase())
    )) return null;
    Object.assign(role, changes, { updatedAt: new Date().toISOString() });
    writeAdminState(state);
    return role;
  }
  try {
    const [role] = await assertDatabaseReady().update(adminRolesTable)
      .set({ ...changes, updatedAt: new Date() })
      .where(and(eq(adminRolesTable.key, key), eq(adminRolesTable.isSystem, false)))
      .returning();
    return role ?? null;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") return null;
    throw error;
  }
}

export async function deleteAdminRole(key: string) {
  if (defaultAdminRoleMap.has(key)) return "system" as const;
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    const role = state.roles.find((item) => item.key === key);
    if (!role) return "missing" as const;
    if (state.users.some((user) => user.adminRoleKey === key)) return "assigned" as const;
    state.roles = state.roles.filter((item) => item.key !== key);
    writeAdminState(state);
    return "deleted" as const;
  }
  const database = assertDatabaseReady();
  const [role] = await database.select().from(adminRolesTable)
    .where(and(eq(adminRolesTable.key, key), eq(adminRolesTable.isSystem, false))).limit(1);
  if (!role) return (await adminRoleExists(key)) ? "system" as const : "missing" as const;
  const [assigned] = await database.select({ id: usersTable.id }).from(usersTable)
    .where(eq(usersTable.adminRoleKey, key)).limit(1);
  if (assigned) return "assigned" as const;
  await database.delete(adminRolesTable).where(eq(adminRolesTable.key, key));
  return "deleted" as const;
}

async function authenticateAdminAccount(identifier: string, password: string, superAdminOnly: boolean) {
  let user: StoredAdminUser | typeof usersTable.$inferSelect | undefined;
  if (localAdminStorageEnabled) {
    const normalizedIdentifier = identifier.trim().toLowerCase();
    user = readAdminState().users.find((item) =>
      item.status === "active" &&
      (item.email.toLowerCase() === normalizedIdentifier || item.employeeId?.toLowerCase() === normalizedIdentifier),
    );
  } else {
    const database = assertDatabaseReady();
    const [record] = await database.select().from(usersTable).where(or(
      sql`lower(${usersTable.email}) = lower(${identifier.trim()})`,
      sql`lower(${usersTable.employeeId}) = lower(${identifier.trim()})`,
    )).limit(1);
    user = record;
  }
  if (!user || user.status !== "active" || (user.role !== "admin" && user.role !== "staff") ||
    !user.passwordHash || !await verifyPassword(password, user.passwordHash)) {
    return null;
  }
  const roleKey = user.adminRoleKey ?? roleKeyForLegacyRole(user.role as AdminRole);
  if (!isAdminLoginAllowed(user.isSuperAdmin === true, roleKey, superAdminOnly)) return null;
  if (!superAdminOnly && roleKey === "employee" && user.mustChangePassword) {
    throw new AdminAccountActivationRequiredError();
  }

  if (localAdminStorageEnabled) {
    const state = readAdminState();
    const record = state.users.find((item) => item.id === user?.id);
    if (record) {
      record.lastLoginAt = new Date().toISOString();
      record.updatedAt = record.lastLoginAt;
      writeAdminState(state);
    }
  } else if (db) {
    await db.update(usersTable).set({ lastLoginAt: new Date(), updatedAt: new Date() }).where(eq(usersTable.id, user.id));
  }
  await recordActivity(
    user.id,
    superAdminOnly ? "admin.super_admin.login" : "admin.login",
    superAdminOnly ? "Super Admin signed in." : "Admin signed in.",
  );
  return { user: await adminUserView(user), token: createSessionToken(user.id, user.sessionVersion ?? 0) };
}

export async function loginAdminAccount(identifier: string, password: string) {
  return authenticateAdminAccount(identifier, password, false);
}

export async function loginSuperAdminAccount(identifier: string, password: string) {
  return authenticateAdminAccount(identifier, password, true);
}

export function issueAdminSession(response: Response, token: string, lifetimeMs = sessionLifetimeMs) {
  setSessionCookie(response, token, Math.ceil(lifetimeMs / 1000));
}

export function clearAdminSession(response: Response) {
  setSessionCookie(response, "", 0);
}

export async function signOutAdmin(user: AdminIdentity | undefined) {
  if (!user) {
    await recordActivity(null, "admin.logout", "Admin signed out.");
    return;
  }
  const now = new Date();
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    const record = state.users.find((item) =>
      item.id === user.id && item.status === "active" && item.sessionVersion === user.sessionVersion,
    );
    if (!record) throw new Error("The administrator session is no longer active.");
    record.sessionVersion += 1;
    state.accessTokens.forEach((token) => {
      if (token.userId === user.id && !token.revokedAt) token.revokedAt = now.toISOString();
    });
    state.activity.unshift({
      id: randomBytes(12).toString("hex"),
      userId: user.id,
      action: "admin.logout",
      entityType: "admin",
      entityId: user.id,
      description: "Admin signed out; active sessions and API tokens were invalidated.",
      result: "success",
      createdAt: now.toISOString(),
    });
    writeAdminState(state);
    return;
  }

  await assertDatabaseReady().transaction(async (transaction) => {
    const [updated] = await transaction.update(usersTable).set({
      sessionVersion: sql`${usersTable.sessionVersion} + 1`,
      updatedAt: now,
    }).where(and(
      eq(usersTable.id, user.id),
      eq(usersTable.sessionVersion, user.sessionVersion),
      eq(usersTable.status, "active"),
    )).returning({ id: usersTable.id });
    if (!updated) throw new Error("The administrator session is no longer active.");
    await transaction.update(adminAccessTokensTable).set({ revokedAt: now })
      .where(and(eq(adminAccessTokensTable.userId, user.id), isNull(adminAccessTokensTable.revokedAt)));
    await transaction.insert(activityLogsTable).values({
      userId: user.id,
      action: "admin.logout",
      entityType: "admin",
      entityId: user.id,
      description: "Admin signed out; active sessions and API tokens were invalidated.",
      result: "success",
      createdAt: now,
    });
  });
}

export async function changeAdminPassword(userId: string, currentPassword: string, newPassword: string) {
  let user: StoredAdminUser | typeof usersTable.$inferSelect | undefined;
  if (localAdminStorageEnabled) {
    user = readAdminState().users.find((item) => item.id === userId && item.status === "active");
  } else {
    const [record] = await assertDatabaseReady().select().from(usersTable)
      .where(eq(usersTable.id, userId)).limit(1);
    user = record;
  }
  if (!user?.passwordHash || !await verifyPassword(currentPassword, user.passwordHash)) return null;
  if ((user.adminRoleKey ?? roleKeyForLegacyRole(user.role as AdminRole)) === "employee" && user.mustChangePassword) {
    throw new AdminAccountActivationRequiredError();
  }
  const passwordHash = await hashPassword(newPassword);
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    const record = state.users.find((item) => item.id === userId && item.status === "active");
    if (!record) return null;
    record.passwordHash = passwordHash;
    record.sessionVersion += 1;
    record.mustChangePassword = false;
    record.updatedAt = new Date().toISOString();
    const now = record.updatedAt;
    state.accessTokens.forEach((token) => {
      if (token.userId === userId && !token.revokedAt) token.revokedAt = now;
    });
    writeAdminState(state);
    return record.sessionVersion;
  }
  const database = assertDatabaseReady();
  return database.transaction(async (transaction) => {
    const [updated] = await transaction.update(usersTable).set({
      passwordHash,
      mustChangePassword: false,
      sessionVersion: user.sessionVersion + 1,
      updatedAt: new Date(),
    }).where(and(eq(usersTable.id, userId), eq(usersTable.status, "active"))).returning({
      sessionVersion: usersTable.sessionVersion,
    });
    if (!updated) return null;
    await transaction.update(adminAccessTokensTable).set({ revokedAt: new Date() })
      .where(and(eq(adminAccessTokensTable.userId, userId), isNull(adminAccessTokensTable.revokedAt)));
    return updated.sessionVersion;
  });
}

export async function resetAdminPassword(input: {
  targetUserId: string;
  newPassword: string;
  initiatedByUserId: string;
  reason: string;
}) {
  const passwordHash = await hashPassword(input.newPassword);
  const now = new Date().toISOString();
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    const target = state.users.find((item) =>
      item.id === input.targetUserId && item.status === "active" && !item.isSuperAdmin,
    );
    if (!target) return null;
    target.passwordHash = passwordHash;
    target.mustChangePassword = target.adminRoleKey === "employee" && target.mustChangePassword;
    target.sessionVersion += 1;
    target.updatedAt = now;
    state.accessTokens.forEach((token) => {
      if (token.userId === target.id && !token.revokedAt) token.revokedAt = now;
    });
    const reset: StoredAdminPasswordReset = {
      id: randomUUID(),
      targetUserId: target.id,
      initiatedByUserId: input.initiatedByUserId,
      reason: input.reason,
      result: "completed",
      createdAt: now,
    };
    state.passwordResets.unshift(reset);
    state.activity.unshift({
      id: randomUUID(), userId: input.initiatedByUserId, action: "admin.password_reset",
      entityType: "admin", entityId: target.id,
      description: "Admin password reset; replacement password set by a Super Admin.",
      createdAt: now,
    });
    writeAdminState(state);
    return { reset };
  }
  const database = assertDatabaseReady();
  return database.transaction(async (transaction) => {
    const [current] = await transaction.select({
      adminRoleKey: usersTable.adminRoleKey,
      mustChangePassword: usersTable.mustChangePassword,
    }).from(usersTable).where(and(
      eq(usersTable.id, input.targetUserId),
      eq(usersTable.status, "active"),
      eq(usersTable.isSuperAdmin, false),
    )).for("update").limit(1);
    if (!current) return null;
    const activationRequired = current.adminRoleKey === "employee" && current.mustChangePassword;
    const [target] = await transaction.update(usersTable).set({
      passwordHash,
      mustChangePassword: activationRequired,
      sessionVersion: sql`${usersTable.sessionVersion} + 1`,
      updatedAt: new Date(now),
    }).where(and(
      eq(usersTable.id, input.targetUserId),
      eq(usersTable.status, "active"),
      eq(usersTable.isSuperAdmin, false),
    )).returning({ id: usersTable.id, sessionVersion: usersTable.sessionVersion });
    if (!target) return null;
    await transaction.update(adminAccessTokensTable).set({ revokedAt: new Date(now) })
      .where(and(eq(adminAccessTokensTable.userId, target.id), isNull(adminAccessTokensTable.revokedAt)));
    const [reset] = await transaction.insert(adminPasswordResetsTable).values({
      targetUserId: target.id,
      initiatedByUserId: input.initiatedByUserId,
      reason: input.reason,
      result: "completed",
      createdAt: new Date(now),
    }).returning();
    await transaction.insert(activityLogsTable).values({
      userId: input.initiatedByUserId, action: "admin.password_reset",
      entityType: "admin", entityId: target.id,
      description: "Admin password reset; replacement password set by a Super Admin.",
      createdAt: new Date(now),
    });
    return { reset };
  });
}

export async function listAdminPasswordResets() {
  if (localAdminStorageEnabled) return readAdminState().passwordResets.slice(0, 250);
  return assertDatabaseReady().select().from(adminPasswordResetsTable)
    .orderBy(desc(adminPasswordResetsTable.createdAt)).limit(250);
}

export async function createAdminUser(input: {
  name: string;
  email: string;
  password: string;
  role: AdminRole;
  adminRoleKey?: string;
  mobile?: string | null;
  employeeId?: string | null;
  department?: string | null;
  departmentId?: string | null;
  officeId?: string | null;
  designation?: string | null;
}) {
  const passwordHash = await hashPassword(input.password);
  const employeeId = input.employeeId?.trim() ||
    (input.adminRoleKey === "employee" ? `EMP-${randomBytes(8).toString("hex").toUpperCase()}` : null);
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    if (state.users.some((user) =>
      user.email.toLowerCase() === input.email.toLowerCase() ||
      (employeeId && user.employeeId?.toLowerCase() === employeeId.toLowerCase()),
    )) {
      return null;
    }
    const now = new Date().toISOString();
    const user: StoredAdminUser = {
      id: randomUUID(),
      name: input.name,
      email: input.email,
      phone: null,
      passwordHash,
      role: input.role,
      adminRoleKey: input.adminRoleKey ?? roleKeyForLegacyRole(input.role),
      isSuperAdmin: false,
      status: "active",
      mustChangePassword: input.adminRoleKey === "employee",
      employeeId,
      department: input.department ?? null,
      departmentId: input.departmentId ?? null,
      officeId: input.officeId ?? null,
      designation: input.designation ?? null,
      mobile: input.mobile ?? null,
      sessionVersion: 0,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: null,
    };
    state.users.push(user);
    writeAdminState(state);
    return adminUserView(user);
  }

  const database = assertDatabaseReady();
  const [duplicate] = await database.select({ id: usersTable.id }).from(usersTable)
    .where(employeeId
      ? or(
        sql`lower(${usersTable.email}) = lower(${input.email})`,
        sql`lower(${usersTable.employeeId}) = lower(${employeeId})`,
      )
      : sql`lower(${usersTable.email}) = lower(${input.email})`,
    ).limit(1);
  if (duplicate) return null;
  try {
    const [user] = await database.insert(usersTable).values({
      name: input.name,
      email: input.email,
      passwordHash,
      role: input.role,
      adminRoleKey: input.adminRoleKey ?? roleKeyForLegacyRole(input.role),
      mobile: input.mobile,
      employeeId,
      department: input.department,
      departmentId: input.departmentId,
      officeId: input.officeId,
      designation: input.designation,
      status: "active",
      mustChangePassword: input.adminRoleKey === "employee",
    }).returning();
    return adminUserView(user);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") return null;
    throw error;
  }
}

export async function listAdminUsers() {
  if (localAdminStorageEnabled) {
    const users = await Promise.all(readAdminState().users.map((user) => adminUserView(user)));
    return users.sort((left, right) =>
      Number(right.isSuperAdmin) - Number(left.isSuperAdmin) ||
      left.adminRoleKey.localeCompare(right.adminRoleKey) ||
      left.name.localeCompare(right.name),
    );
  }
  const database = assertDatabaseReady();
  const users = await database.select().from(usersTable).where(inArray(usersTable.role, ["admin", "staff"]));
  const views = await Promise.all(users.map((user) => adminUserView(user)));
  return views.sort((left, right) =>
    Number(right.isSuperAdmin) - Number(left.isSuperAdmin) ||
    left.adminRoleKey.localeCompare(right.adminRoleKey) ||
    left.name.localeCompare(right.name),
  );
}

export class LastActiveAdminError extends Error {
  constructor() {
    super("At least one active administrator account must remain enabled.");
    this.name = "LastActiveAdminError";
  }
}

export class ProtectedSuperAdminError extends Error {
  constructor() {
    super("The Super Admin account cannot be deleted, disabled, downgraded, or assigned another role.");
    this.name = "ProtectedSuperAdminError";
  }
}

export class DuplicateEmployeeIdError extends Error {
  constructor() {
    super("This User ID is already assigned to another account.");
    this.name = "DuplicateEmployeeIdError";
  }
}

export class DuplicateAdminEmailError extends Error {
  constructor() {
    super("An account already uses this email address.");
    this.name = "DuplicateAdminEmailError";
  }
}

export class AdminAccountActivationRequiredError extends Error {
  constructor() {
    super("This account must be activated with a Super Admin-issued key before sign-in.");
    this.name = "AdminAccountActivationRequiredError";
  }
}

export async function updateAdminUser(userId: string, changes: {
  role?: AdminRole;
  adminRoleKey?: string;
  status?: "active" | "disabled" | "deleted";
  name?: string;
  email?: string;
  employeeId?: string | null;
  department?: string | null;
  departmentId?: string | null;
  officeId?: string | null;
  designation?: string | null;
  mobile?: string | null;
}) {
  if (changes.employeeId !== undefined) changes = {
    ...changes,
    employeeId: changes.employeeId?.trim() || null,
  };
  if (changes.adminRoleKey && !await adminRoleExists(changes.adminRoleKey)) return null;
  if (localAdminStorageEnabled) {
    const state = readAdminState();
    const user = state.users.find((item) => item.id === userId);
    if (!user) return null;
    if (changes.email && state.users.some((item) =>
      item.id !== userId && item.email.toLowerCase() === changes.email?.toLowerCase(),
    )) throw new DuplicateAdminEmailError();
    if (changes.employeeId && state.users.some((item) =>
      item.id !== userId && item.employeeId?.toLowerCase() === changes.employeeId?.toLowerCase(),
    )) throw new DuplicateEmployeeIdError();
    if (user.isSuperAdmin && (
      changes.role === "staff" ||
      (changes.status !== undefined && changes.status !== "active") ||
      (changes.adminRoleKey !== undefined && changes.adminRoleKey !== "super_admin")
    )) throw new ProtectedSuperAdminError();
    const removesActiveAdmin = user.role === "admin" && user.status === "active" &&
      (changes.role === "staff" || (changes.status !== undefined && changes.status !== "active"));
    if (removesActiveAdmin && state.users.filter((item) => item.role === "admin" && item.status === "active").length <= 1) {
      throw new LastActiveAdminError();
    }
    const now = new Date().toISOString();
    Object.assign(user, changes, {
      sessionVersion: user.sessionVersion + 1,
      updatedAt: now,
    });
    state.accessTokens.forEach((token) => {
      if (token.userId === userId && !token.revokedAt) token.revokedAt = now;
    });
    writeAdminState(state);
    return adminUserView(user);
  }
  const database = assertDatabaseReady();
  if (changes.employeeId) {
    const [duplicate] = await database.select({ id: usersTable.id }).from(usersTable)
      .where(and(
        sql`lower(${usersTable.employeeId}) = lower(${changes.employeeId})`,
        sql`${usersTable.id} <> ${userId}::uuid`,
      )).limit(1);
    if (duplicate) throw new DuplicateEmployeeIdError();
  }
  const [existing] = await database.select({
    role: usersTable.role,
    status: usersTable.status,
    isSuperAdmin: usersTable.isSuperAdmin,
    adminRoleKey: usersTable.adminRoleKey,
    sessionVersion: usersTable.sessionVersion,
  }).from(usersTable).where(eq(usersTable.id, userId)).limit(1);
  if (!existing) return null;
  if (existing.isSuperAdmin && (
    changes.role === "staff" ||
    (changes.status !== undefined && changes.status !== "active") ||
    (changes.adminRoleKey !== undefined && changes.adminRoleKey !== "super_admin")
  )) throw new ProtectedSuperAdminError();
  const removesActiveAdmin = existing.role === "admin" && existing.status === "active" &&
    (changes.role === "staff" || (changes.status !== undefined && changes.status !== "active"));
  if (removesActiveAdmin) {
    const activeAdmins = await database.select({ id: usersTable.id }).from(usersTable)
      .where(and(eq(usersTable.role, "admin"), eq(usersTable.status, "active"))).limit(2);
    if (activeAdmins.length <= 1) throw new LastActiveAdminError();
  }
  const [user] = await database.update(usersTable)
    .set({ ...changes, sessionVersion: existing.sessionVersion + 1, updatedAt: new Date() })
    .where(eq(usersTable.id, userId))
    .returning();
  if (user) {
    await database.update(adminAccessTokensTable).set({ revokedAt: new Date() })
      .where(and(eq(adminAccessTokensTable.userId, userId), isNull(adminAccessTokensTable.revokedAt)));
  }
  return user ? adminUserView(user) : null;
}
