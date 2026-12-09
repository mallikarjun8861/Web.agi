import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";

const testDirectory = mkdtempSync(path.join(tmpdir(), "agi-managed-token-test-"));
process.env.ADMIN_STORAGE = "local";
process.env.ADMIN_STORE_PATH = path.join(testDirectory, "admin.json");
process.env.ADMIN_SESSION_SECRET = randomBytes(32).toString("hex");

const store = await import("./admin-store.ts");
const auth = await import("./admin-auth.ts");

function makeUser(
  id: string,
  adminRoleKey: string,
  options: { role?: "admin" | "staff"; mustChangePassword?: boolean; careersActivatedAt?: string | null } = {},
) {
  const now = new Date().toISOString();
  return {
    id,
    name: adminRoleKey,
    email: `${adminRoleKey}-${id.slice(0, 8)}@example.test`,
    phone: null,
    passwordHash: "legacy-password-hash",
    role: options.role ?? "staff",
    adminRoleKey,
    isSuperAdmin: adminRoleKey === "super_admin",
    status: "active" as const,
    employeeId: id.slice(0, 8),
    department: null,
    departmentId: null,
    officeId: null,
    designation: null,
    mobile: null,
    sessionVersion: 0,
    mustChangePassword: options.mustChangePassword ?? false,
    careersActivatedAt: options.careersActivatedAt ?? null,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: null,
  };
}

function tokenId(rawToken: string) {
  const match = /^agi_([0-9a-f-]{36})\./.exec(rawToken);
  assert.ok(match);
  return match[1];
}

after(() => {
  rmSync(testDirectory, { recursive: true, force: true });
});

test("managed tokens are scoped, single-use, expiring, and revocable for employee and HR accounts", async (t) => {
  const adminId = randomUUID();
  const activationEmployeeId = randomUUID();
  const employeeId = randomUUID();
  const roleChangedEmployeeId = randomUUID();
  const revocableEmployeeId = randomUUID();
  const activationLockoutEmployeeId = randomUUID();
  const hrId = randomUUID();
  const state = store.readAdminState();
  state.users.push(
    makeUser(adminId, "super_admin", { role: "admin" }),
    makeUser(activationEmployeeId, "employee", { mustChangePassword: true }),
    makeUser(employeeId, "employee"),
    makeUser(roleChangedEmployeeId, "employee"),
    makeUser(revocableEmployeeId, "employee"),
    makeUser(activationLockoutEmployeeId, "employee", { mustChangePassword: true }),
    makeUser(hrId, "hr_manager"),
  );
  store.writeAdminState(state);

  await t.test("blocks unactivated employee sign-in and disables an activation key after three failures", async () => {
    const initialPassword = "Employee-Unactivated-Password-123";
    await auth.resetAdminPassword({
      targetUserId: activationLockoutEmployeeId,
      newPassword: initialPassword,
      initiatedByUserId: adminId,
      reason: "Prepare activation lockout test",
    });
    const updatedState = store.readAdminState();
    const target = updatedState.users.find((item) => item.id === activationLockoutEmployeeId);
    assert.ok(target);
    assert.equal(target.mustChangePassword, true);
    await assert.rejects(
      auth.loginAdminAccount(target.email, initialPassword),
      auth.AdminAccountActivationRequiredError,
    );
    await assert.rejects(
      auth.changeAdminPassword(target.id, initialPassword, "Employee-Change-Password-123"),
      auth.AdminAccountActivationRequiredError,
    );

    const issued = await auth.createAdminManagedToken({
      targetUserId: activationLockoutEmployeeId,
      createdByUserId: adminId,
      purpose: "account_activation",
    });
    assert.ok(issued);
    const wrongKey = `${issued.token.slice(0, -1)}${issued.token.endsWith("A") ? "B" : "A"}`;
    assert.equal(await auth.recordAdminAccessTokenFailure(wrongKey, "managed"), false);
    assert.equal(await auth.recordAdminAccessTokenFailure(wrongKey, "managed"), false);
    assert.equal(await auth.recordAdminAccessTokenFailure(wrongKey, "managed"), true);
    assert.equal(await auth.inspectAdminManagedToken(issued.token), null);
    assert.equal(await auth.redeemAdminManagedToken({
      token: issued.token,
      purpose: "account_activation",
      newPassword: "Employee-Activation-Password-123",
    }), null);
    const savedToken = store.readAdminState().accessTokens.find((item) => item.id === tokenId(issued.token));
    assert.equal(savedToken?.failedAttempts, 3);
    assert.ok(savedToken?.revokedAt);

    const legacyFlowToken = await auth.createAdminManagedToken({
      targetUserId: activationLockoutEmployeeId,
      createdByUserId: adminId,
      purpose: "account_activation",
    });
    assert.ok(legacyFlowToken);
    const wrongLegacyKey = `${legacyFlowToken.token.slice(0, -1)}${legacyFlowToken.token.endsWith("A") ? "B" : "A"}`;
    assert.equal(await auth.recordAdminAccessTokenFailure(wrongLegacyKey, "careers_activation"), false);
    assert.equal(await auth.recordAdminAccessTokenFailure(wrongLegacyKey, "careers_activation"), false);
    assert.equal(await auth.recordAdminAccessTokenFailure(wrongLegacyKey, "careers_activation"), true);
  });

  await t.test("activates an employee and consumes the token exactly once", async () => {
    assert.equal(await auth.createAdminManagedToken({
      targetUserId: activationEmployeeId,
      createdByUserId: adminId,
      purpose: "password_reset",
    }), null);
    const issued = await auth.createAdminManagedToken({
      targetUserId: activationEmployeeId,
      createdByUserId: adminId,
      purpose: "account_activation",
    });
    assert.ok(issued);
    assert.equal(await auth.resolveAdminAccessToken(issued.token), null);
    assert.deepEqual(await auth.inspectAdminManagedToken(issued.token), {
      purpose: "account_activation",
      recipientRole: "staff:employee",
    });
    const redeemed = await auth.redeemAdminManagedToken({
      token: issued.token,
      purpose: "account_activation",
      newPassword: "Employee-Activation-Password-12",
    });
    assert.equal(redeemed?.session?.kind, "admin");
    assert.equal(await auth.redeemAdminManagedToken({
      token: issued.token,
      purpose: "account_activation",
      newPassword: "Employee-Activation-Password-12",
    }), null);
    assert.equal(await auth.verifyAdminPassword(activationEmployeeId, "Employee-Activation-Password-12"), true);
    const activatedEmployee = store.readAdminState().users.find((item) => item.id === activationEmployeeId);
    assert.ok(activatedEmployee);
    assert.ok(await auth.loginAdminAccount(activatedEmployee.email, "Employee-Activation-Password-12"));
  });

  await t.test("activates HR and provides the existing HR session type", async () => {
    await auth.resetAdminPassword({
      targetUserId: hrId,
      newPassword: "HR-Before-Activation-Password-123",
      initiatedByUserId: adminId,
      reason: "Prepare HR activation test",
    });
    const hrAccount = store.readAdminState().users.find((item) => item.id === hrId);
    assert.ok(hrAccount);
    await assert.rejects(
      auth.loginCareersAccount(hrAccount.email, "HR-Before-Activation-Password-123"),
      auth.AdminAccountActivationRequiredError,
    );
    const issued = await auth.createAdminManagedToken({
      targetUserId: hrId,
      createdByUserId: adminId,
      purpose: "account_activation",
    });
    assert.ok(issued);
    const redeemed = await auth.redeemAdminManagedToken({
      token: issued.token,
      purpose: "account_activation",
      newPassword: "HR-Activation-Password-123",
    });
    assert.equal(redeemed?.session?.kind, "careers");
    assert.ok(redeemed?.session);
    assert.equal((await auth.resolveCareersSession(redeemed.session.token))?.adminRoleKey, "hr_manager");
    assert.ok(await auth.loginCareersAccount(hrAccount.email, "HR-Activation-Password-123"));
  });

  await t.test("temporary employee sessions preserve role permissions and can be revoked immediately", async () => {
    const issued = await auth.createAdminManagedToken({
      targetUserId: employeeId,
      createdByUserId: adminId,
      purpose: "temporary_access",
    });
    assert.ok(issued);
    const redeemed = await auth.redeemAdminManagedToken({
      token: issued.token,
      purpose: "temporary_access",
    });
    assert.equal(redeemed?.session?.kind, "admin");
    assert.ok(redeemed?.session);

    const expressModule = await import("express");
    const cookieParserModule = await import("cookie-parser");
    const app = expressModule.default();
    app.use(cookieParserModule.default());
    app.get("/protected", auth.requireAdminSession, (_req, res) => {
      const identity = res.locals.adminUser as { isSuperAdmin: boolean; permissions: string[] };
      res.json({ isSuperAdmin: identity.isSuperAdmin, permissions: identity.permissions });
    });
    const server = await new Promise<import("node:http").Server>((resolve) => {
      const listeningServer = app.listen(0, () => resolve(listeningServer));
    });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    try {
      const cookie = `agi_admin_session=${redeemed.session.token}`;
      const url = `http://127.0.0.1:${address.port}/protected`;
      const firstResponse = await fetch(url, { headers: { Cookie: cookie } });
      assert.equal(firstResponse.status, 200);
      const identity = await firstResponse.json() as { isSuperAdmin: boolean; permissions: string[] };
      assert.equal(identity.isSuperAdmin, false);
      assert.equal(identity.permissions.includes("*"), false);

      assert.equal(await auth.revokeAdminManagedToken(tokenId(issued.token), adminId), true);
      const revokedResponse = await fetch(url, { headers: { Cookie: cookie } });
      assert.equal(revokedResponse.status, 401);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
  });

  await t.test("temporary HR sessions use existing HR authorization and revoke with the token", async () => {
    const issued = await auth.createAdminManagedToken({
      targetUserId: hrId,
      createdByUserId: adminId,
      purpose: "temporary_access",
    });
    assert.ok(issued);
    const redeemed = await auth.redeemAdminManagedToken({
      token: issued.token,
      purpose: "temporary_access",
    });
    assert.equal(redeemed?.session?.kind, "careers");
    assert.ok(redeemed?.session);
    assert.equal((await auth.resolveCareersSession(redeemed.session.token))?.adminRoleKey, "hr_manager");
    assert.equal(await auth.revokeAdminManagedToken(tokenId(issued.token), adminId), true);
    assert.equal(await auth.resolveCareersSession(redeemed.session.token), null);
  });

  await t.test("password reset updates credentials without granting a session", async () => {
    const issued = await auth.createAdminManagedToken({
      targetUserId: employeeId,
      createdByUserId: adminId,
      purpose: "password_reset",
    });
    assert.ok(issued);
    const redeemed = await auth.redeemAdminManagedToken({
      token: issued.token,
      purpose: "password_reset",
      newPassword: "Employee-Reset-Password-123",
    });
    assert.equal(redeemed?.session, null);
    assert.equal(await auth.verifyAdminPassword(employeeId, "Employee-Reset-Password-123"), true);
    assert.equal(await auth.inspectAdminManagedToken(issued.token), null);
  });

  await t.test("rejects expired, revoked, role-changed, malformed, and ineligible tokens", async () => {
    assert.equal(await auth.inspectAdminManagedToken("not-a-token"), null);
    assert.equal(await auth.createAdminManagedToken({
      targetUserId: adminId,
      createdByUserId: adminId,
      purpose: "password_reset",
    }), null);
    const expired = await auth.createAdminManagedToken({
      targetUserId: employeeId,
      createdByUserId: adminId,
      purpose: "password_reset",
    });
    assert.ok(expired);
    const currentState = store.readAdminState();
    const expiredRecord = currentState.accessTokens.find((item) => item.id === tokenId(expired.token));
    assert.ok(expiredRecord);
    expiredRecord.expiresAt = new Date(Date.now() - 1000).toISOString();
    store.writeAdminState(currentState);
    assert.equal(await auth.inspectAdminManagedToken(expired.token), null);

    const roleChanged = await auth.createAdminManagedToken({
      targetUserId: roleChangedEmployeeId,
      createdByUserId: adminId,
      purpose: "password_reset",
    });
    assert.ok(roleChanged);
    const changedState = store.readAdminState();
    const changedAccount = changedState.users.find((item) => item.id === roleChangedEmployeeId);
    assert.ok(changedAccount);
    changedAccount.adminRoleKey = "sales_manager";
    store.writeAdminState(changedState);
    assert.equal(await auth.inspectAdminManagedToken(roleChanged.token), null);

    const revoked = await auth.createAdminManagedToken({
      targetUserId: revocableEmployeeId,
      createdByUserId: adminId,
      purpose: "password_reset",
    });
    assert.ok(revoked);
    assert.equal(await auth.revokeAdminManagedToken(tokenId(revoked.token), adminId), true);
    assert.equal(await auth.inspectAdminManagedToken(revoked.token), null);
    assert.equal(await auth.revokeAdminAccessToken(tokenId(revoked.token), adminId), false);
  });
});
