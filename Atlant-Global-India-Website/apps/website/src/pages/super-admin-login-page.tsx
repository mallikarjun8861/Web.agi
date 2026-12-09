import { useEffect, useRef, useState, type FormEvent } from "react";
import { Eye, EyeOff, LoaderCircle, ShieldCheck } from "lucide-react";
import { fetchWithTimeout } from "../lib/fetch-with-timeout";
import { AdminPortalHeaderBar } from "../components/admin-portal-header-bar";
import "../components/admin-portal-login-card.css";
import "./super-admin-login.css";

type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action: "super_admin_login";
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
      "timeout-callback": () => void;
      theme: "light";
    },
  ) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let turnstileScriptPromise: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.dataset.agiTurnstile = "true";
    script.onload = () => {
      if (window.turnstile) resolve(window.turnstile);
      else reject(new Error("Security check did not initialize."));
    };
    script.onerror = () => {
      script.remove();
      turnstileScriptPromise = null;
      reject(new Error("Security check could not be loaded."));
    };
    document.head.appendChild(script);
  });
  return turnstileScriptPromise;
}

function responseMessage(payload: unknown, fallback: string) {
  if (
    payload &&
    typeof payload === "object" &&
    "message" in payload &&
    typeof payload.message === "string"
  ) return payload.message;
  return fallback;
}

export function SuperAdminLoginPage() {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaState, setCaptchaState] = useState<"loading" | "ready" | "unavailable">("loading");
  const [captchaError, setCaptchaError] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const captchaContainer = useRef<HTMLDivElement>(null);
  const captchaWidgetId = useRef<string | null>(null);
  const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim() ?? "";

  useEffect(() => {
    if (!siteKey) {
      setCaptchaState("unavailable");
      setCaptchaError("The security check is not configured. Contact the site administrator.");
      return;
    }

    let active = true;
    setCaptchaState("loading");
    setCaptchaError("");
    void loadTurnstile().then((turnstile) => {
      if (!active || !captchaContainer.current) return;
      captchaWidgetId.current = turnstile.render(captchaContainer.current, {
        sitekey: siteKey,
        action: "super_admin_login",
        theme: "light",
        callback: (token) => {
          setCaptchaToken(token);
          setCaptchaError("");
        },
        "expired-callback": () => {
          setCaptchaToken("");
          setCaptchaError("The security check expired. Complete it again to continue.");
        },
        "error-callback": () => {
          setCaptchaToken("");
          setCaptchaState("unavailable");
          setCaptchaError("The security check is unavailable. Reload the page and try again.");
        },
        "timeout-callback": () => {
          setCaptchaToken("");
          setCaptchaError("The security check timed out. Complete it again to continue.");
        },
      });
      setCaptchaState("ready");
    }).catch(() => {
      if (!active) return;
      setCaptchaState("unavailable");
      setCaptchaError("The security check could not be loaded. Reload the page and try again.");
    });

    return () => {
      active = false;
      if (captchaWidgetId.current && window.turnstile) {
        window.turnstile.remove(captchaWidgetId.current);
        captchaWidgetId.current = null;
      }
    };
  }, [siteKey]);

  const submitLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (!captchaToken) {
      setCaptchaError("Complete the security check before signing in.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetchWithTimeout("/api/admin/auth/super-admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
          captchaToken,
        }),
        cache: "no-store",
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setError(responseMessage(payload, "Unable to sign in. Please try again."));
        return;
      }
      if (!payload || typeof payload !== "object" || !("ok" in payload) || payload.ok !== true) {
        setError("The sign-in service returned an unexpected response. Please try again.");
        return;
      }
      window.location.assign("/super-admin?auth=super-admin");
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : "Unable to reach the sign-in service.");
    } finally {
      setSubmitting(false);
      setCaptchaToken("");
      if (captchaWidgetId.current && window.turnstile) {
        window.turnstile.reset(captchaWidgetId.current);
      }
    }
  };

  return (
    <main className="super-admin-login-page">
      <AdminPortalHeaderBar
        backHref="/login"
        backLabel="Back to user types"
        pageName="Super Admin sign in"
        pageType="super-admin"
      />
      <section className="super-admin-login-card admin-portal-login-card" aria-labelledby="super-admin-login-title">
        <a className="super-admin-login-home" href="/" aria-label="Atlant Global India home">
          <img
            src={`${import.meta.env.BASE_URL}images/AGI%20PNG%20Black.png`}
            alt="Atlant Global India"
          />
        </a>
        <span className="super-admin-login-badge admin-portal-login-role"><ShieldCheck size={15} /> Restricted access</span>
        <h1 id="super-admin-login-title">Super Admin sign in</h1>
        <p className="super-admin-login-intro">Sign in with your Super Admin account to continue to the administration portal.</p>

        <form className="super-admin-login-form" onSubmit={submitLogin}>
          <label>
            Email or User ID
            <input
              type="text"
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              autoComplete="username"
              maxLength={254}
              required
            />
          </label>
          <label>
            Password
            <span className="super-admin-password-field">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                maxLength={200}
                required
              />
              <button
                type="button"
                className="super-admin-password-toggle"
                onClick={() => setShowPassword((visible) => !visible)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </span>
          </label>

          <div className="super-admin-captcha-section">
            <span className="super-admin-captcha-label">Security check</span>
            <div className="super-admin-captcha" ref={captchaContainer} aria-busy={captchaState === "loading"}>
              {captchaState === "loading" && <span className="super-admin-captcha-loading"><LoaderCircle size={16} /> Loading security check…</span>}
            </div>
            {captchaError && <p className="super-admin-login-message" role="status">{captchaError}</p>}
          </div>

          {error && <p className="super-admin-login-error" role="alert">{error}</p>}
          <button
            type="submit"
            className="super-admin-login-submit"
            disabled={submitting || captchaState !== "ready" || !captchaToken}
          >
            {submitting ? <><LoaderCircle className="is-spinning" size={17} /> Verifying…</> : "Sign in securely"}
          </button>
        </form>

        <a className="super-admin-login-back" href="/">Return to Atlant Global India</a>
      </section>
    </main>
  );
}
