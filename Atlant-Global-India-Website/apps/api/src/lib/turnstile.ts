const turnstileVerifyUrl = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const turnstileAction = "super_admin_login";
const verificationTimeoutMs = 5_000;

type TurnstileResponse = {
  success?: unknown;
  action?: unknown;
  hostname?: unknown;
};

export type TurnstileVerification = "valid" | "invalid" | "unavailable";

export async function verifySuperAdminCaptcha(
  token: string,
  clientIp?: string,
): Promise<TurnstileVerification> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return "unavailable";
  if (!token || token.length > 2048) return "invalid";

  const body = new URLSearchParams({ secret, response: token });
  if (clientIp) body.set("remoteip", clientIp);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), verificationTimeoutMs);
  try {
    const response = await fetch(turnstileVerifyUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: controller.signal,
    });
    if (!response.ok) return "unavailable";

    const result: unknown = await response.json();
    if (!result || typeof result !== "object") return "unavailable";
    const verification = result as TurnstileResponse;
    if (verification.success !== true) return "invalid";

    const developmentTestMode = process.env.NODE_ENV !== "production" &&
      process.env.TURNSTILE_TEST_MODE === "true";
    if (verification.action !== turnstileAction &&
      !(developmentTestMode && verification.action === undefined)) return "invalid";

    const expectedHostname = process.env.TURNSTILE_EXPECTED_HOSTNAME?.trim().toLowerCase();
    if (
      expectedHostname &&
      (typeof verification.hostname !== "string" || verification.hostname.toLowerCase() !== expectedHostname)
    ) return "invalid";

    return "valid";
  } catch {
    return "unavailable";
  } finally {
    clearTimeout(timeout);
  }
}
