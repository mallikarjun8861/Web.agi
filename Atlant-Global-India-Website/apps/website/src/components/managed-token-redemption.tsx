import { useState, type FormEvent } from "react";
import { fetchWithTimeout } from "../lib/fetch-with-timeout";

type ManagedTokenPurpose = "account_activation" | "password_reset" | "temporary_access";
type TokenInspection = {
  purpose: ManagedTokenPurpose;
  recipientRole: string;
};

function purposeLabel(purpose: ManagedTokenPurpose) {
  switch (purpose) {
    case "account_activation": return "Account activation";
    case "password_reset": return "Password reset";
    case "temporary_access": return "Temporary access";
  }
}

async function postTokenRequest<T>(url: string, body: unknown) {
  const response = await fetchWithTimeout(url, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = payload && typeof payload === "object" && "message" in payload && typeof payload.message === "string"
      ? payload.message
      : `The request failed (HTTP ${response.status}).`;
    throw new Error(message);
  }
  if (!payload || typeof payload !== "object" || !("ok" in payload) || payload.ok !== true) {
    throw new Error("The token service returned an unexpected response.");
  }
  return payload as T;
}

export function ManagedTokenRedemption({
  portalKind,
  onBack,
  onSessionCreated,
}: {
  portalKind: "business" | "hr";
  onBack: () => void;
  onSessionCreated: () => Promise<void>;
}) {
  const [token, setToken] = useState("");
  const [inspection, setInspection] = useState<TokenInspection | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const inspectToken = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const result = await postTokenRequest<{ purpose: ManagedTokenPurpose; recipientRole: string }>(
        "/api/admin/managed-tokens/inspect",
        { token: token.trim() },
      );
      const roleKey = result.recipientRole.split(":")[1];
      const isHrRole = roleKey === "hr_manager" || roleKey === "hr_executive";
      if (isHrRole !== (portalKind === "hr")) {
        throw new Error(portalKind === "hr"
          ? "This token is not for an HR account. Use the matching user portal."
          : "This token belongs to the HR workspace. Use the HR login page.");
      }
      setInspection({ purpose: result.purpose, recipientRole: result.recipientRole });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to verify this token.");
    } finally {
      setBusy(false);
    }
  };

  const redeemToken = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!inspection) return;
    if (inspection.purpose !== "temporary_access" && newPassword !== confirmPassword) {
      setError("The password entries do not match.");
      return;
    }
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const result = await postTokenRequest<{
        purpose: ManagedTokenPurpose;
        sessionCreated: boolean;
      }>("/api/admin/managed-tokens/redeem", {
        token: token.trim(),
        purpose: inspection.purpose,
        ...(inspection.purpose !== "temporary_access" ? { newPassword } : {}),
      });
      setToken("");
      setInspection(null);
      setNewPassword("");
      setConfirmPassword("");
      if (result.sessionCreated) {
        await onSessionCreated();
        return;
      }
      setSuccess("Password updated. Return to sign in using your new password.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to redeem this token.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="admin-managed-token-redemption" aria-labelledby="managed-token-heading">
      <h2 id="managed-token-heading">Use a one-time token</h2>
      <p>Enter a secure token provided by your administrator. Tokens expire and can only be used once.</p>
      {!inspection ? (
        <form className="admin-form" onSubmit={inspectToken}>
          <label htmlFor="managed-token-value">One-time token
            <input
              id="managed-token-value"
              type="password"
              autoComplete="off"
              value={token}
              onChange={(event) => { setToken(event.target.value); setError(""); }}
              required
              maxLength={256}
            />
          </label>
          <button className="admin-primary-button" type="submit" disabled={busy || !token.trim()}>
            {busy ? "Verifying…" : "Verify token"}
          </button>
        </form>
      ) : (
        <form className="admin-form" onSubmit={redeemToken}>
          <div className="admin-managed-token-details">
            <strong>{purposeLabel(inspection.purpose)}</strong>
            <span>Account role: {inspection.recipientRole.replaceAll("_", " ")}</span>
          </div>
          {inspection.purpose !== "temporary_access" && <>
            <label htmlFor="managed-token-new-password">New password
              <input
                id="managed-token-new-password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={200}
                value={newPassword}
                onChange={(event) => { setNewPassword(event.target.value); setError(""); }}
                required
              />
            </label>
            <label htmlFor="managed-token-confirm-password">Confirm new password
              <input
                id="managed-token-confirm-password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={200}
                value={confirmPassword}
                onChange={(event) => { setConfirmPassword(event.target.value); setError(""); }}
                required
              />
            </label>
            <p className="admin-muted-note">Use at least 12 characters. Continuing will consume this token.</p>
          </>}
          {inspection.purpose === "temporary_access" && <p className="admin-muted-note">This opens a short-lived session with your existing role permissions.</p>}
          <button className="admin-primary-button" type="submit" disabled={busy}>
            {busy ? "Redeeming…" : inspection.purpose === "temporary_access" ? "Start temporary session" : "Continue"}
          </button>
          <button className="admin-secondary-button" type="button" onClick={() => { setInspection(null); setError(""); }}>
            Use a different token
          </button>
        </form>
      )}
      {error && <p className="admin-login-captcha-error" role="alert">{error}</p>}
      {success && <p className="admin-managed-token-success" role="status">{success}</p>}
      <button className="admin-text-button" type="button" onClick={onBack} disabled={busy}>Back to sign in</button>
    </section>
  );
}
