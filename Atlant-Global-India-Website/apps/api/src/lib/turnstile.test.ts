import assert from "node:assert/strict";
import test from "node:test";
import { verifySuperAdminCaptcha } from "./turnstile.ts";

const originalFetch = globalThis.fetch;
const originalSecret = process.env.TURNSTILE_SECRET_KEY;
const originalHostname = process.env.TURNSTILE_EXPECTED_HOSTNAME;
const originalTestMode = process.env.TURNSTILE_TEST_MODE;
const originalNodeEnv = process.env.NODE_ENV;

function restoreEnvironment() {
  globalThis.fetch = originalFetch;
  if (originalSecret === undefined) delete process.env.TURNSTILE_SECRET_KEY;
  else process.env.TURNSTILE_SECRET_KEY = originalSecret;
  if (originalHostname === undefined) delete process.env.TURNSTILE_EXPECTED_HOSTNAME;
  else process.env.TURNSTILE_EXPECTED_HOSTNAME = originalHostname;
  if (originalTestMode === undefined) delete process.env.TURNSTILE_TEST_MODE;
  else process.env.TURNSTILE_TEST_MODE = originalTestMode;
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
}

test("fails closed when the Turnstile secret is not configured", async () => {
  delete process.env.TURNSTILE_SECRET_KEY;
  globalThis.fetch = async () => {
    throw new Error("Fetch must not run without a configured secret.");
  };

  try {
    assert.equal(await verifySuperAdminCaptcha("challenge-token"), "unavailable");
  } finally {
    restoreEnvironment();
  }
});

test("accepts only a valid token for the Super Admin login action and expected hostname", async () => {
  process.env.TURNSTILE_SECRET_KEY = "test-secret";
  process.env.TURNSTILE_EXPECTED_HOSTNAME = "admin.example.com";
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), "https://challenges.cloudflare.com/turnstile/v0/siteverify");
    const body = new URLSearchParams(String(init?.body));
    assert.equal(body.get("secret"), "test-secret");
    assert.equal(body.get("response"), "challenge-token");
    assert.equal(body.get("remoteip"), "203.0.113.10");
    return new Response(JSON.stringify({
      success: true,
      action: "super_admin_login",
      hostname: "admin.example.com",
    }), { status: 200 });
  };

  try {
    assert.equal(
      await verifySuperAdminCaptcha("challenge-token", "203.0.113.10"),
      "valid",
    );
  } finally {
    restoreEnvironment();
  }
});

test("accepts Cloudflare dummy responses only when development test mode is enabled", async () => {
  process.env.TURNSTILE_SECRET_KEY = "test-secret";
  process.env.TURNSTILE_TEST_MODE = "true";
  delete process.env.TURNSTILE_EXPECTED_HOSTNAME;
  delete process.env.NODE_ENV;
  globalThis.fetch = async () => new Response(JSON.stringify({
    success: true,
    hostname: "example.com",
  }), { status: 200 });

  try {
    assert.equal(await verifySuperAdminCaptcha("dummy-test-token"), "valid");
    process.env.NODE_ENV = "production";
    assert.equal(await verifySuperAdminCaptcha("dummy-test-token"), "invalid");
  } finally {
    restoreEnvironment();
  }
});

test("rejects expired, reused, wrong-action, and wrong-hostname challenge tokens", async () => {
  process.env.TURNSTILE_SECRET_KEY = "test-secret";
  process.env.TURNSTILE_EXPECTED_HOSTNAME = "admin.example.com";
  const responses = [
    { success: false, "error-codes": ["timeout-or-duplicate"] },
    { success: true, action: "other_action", hostname: "admin.example.com" },
    { success: true, action: "super_admin_login", hostname: "other.example.com" },
  ];
  globalThis.fetch = async () => new Response(JSON.stringify(responses.shift()), { status: 200 });

  try {
    assert.equal(await verifySuperAdminCaptcha("expired-token"), "invalid");
    assert.equal(await verifySuperAdminCaptcha("wrong-action-token"), "invalid");
    assert.equal(await verifySuperAdminCaptcha("wrong-host-token"), "invalid");
  } finally {
    restoreEnvironment();
  }
});

test("reports the CAPTCHA provider as unavailable on network or provider errors", async () => {
  process.env.TURNSTILE_SECRET_KEY = "test-secret";
  globalThis.fetch = async () => new Response("unavailable", { status: 503 });

  try {
    assert.equal(await verifySuperAdminCaptcha("challenge-token"), "unavailable");
    globalThis.fetch = async () => {
      throw new Error("Network unavailable.");
    };
    assert.equal(await verifySuperAdminCaptcha("challenge-token"), "unavailable");
  } finally {
    restoreEnvironment();
  }
});
