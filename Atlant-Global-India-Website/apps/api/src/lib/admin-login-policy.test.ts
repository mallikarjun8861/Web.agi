import assert from "node:assert/strict";
import test from "node:test";
import { isAdminLoginAllowed } from "./admin-login-policy.ts";

test("allows ordinary admin roles only through the standard login", () => {
  assert.equal(isAdminLoginAllowed(false, "administrator", false), true);
  assert.equal(isAdminLoginAllowed(false, "administrator", true), false);
});

test("requires both Super Admin markers for the Super Admin login", () => {
  assert.equal(isAdminLoginAllowed(true, "super_admin", true), true);
  assert.equal(isAdminLoginAllowed(true, "administrator", true), false);
  assert.equal(isAdminLoginAllowed(false, "super_admin", true), false);
});

test("rejects Super Admin and HR roles from the standard login", () => {
  assert.equal(isAdminLoginAllowed(true, "super_admin", false), false);
  assert.equal(isAdminLoginAllowed(false, "super_admin", false), false);
  assert.equal(isAdminLoginAllowed(false, "hr_manager", false), false);
  assert.equal(isAdminLoginAllowed(false, "hr_executive", false), false);
});
