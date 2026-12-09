import express, { type Express, type NextFunction, type Request, type Response } from "express";
import path from "node:path";
import cors from "cors";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { getMaintenanceSettings, recordWebsiteError } from "./lib/website-system";

const app: Express = express();
app.set("trust proxy", process.env.TRUST_PROXY === "true" ? 1 : false);

const simpleRateLimiter = (req: Request, res: Response, next: NextFunction) => {
  const windowMs = 60_000;
  const route = req.originalUrl.split("?")[0].replace(/\/+$/, "") || "/";
  const isAdminRoute = route === "/api/admin" || route.startsWith("/api/admin/");
  const isCareersRoute = route === "/api/careers" || route.startsWith("/api/careers/");
  const isAdminPage = route === "/admin" || route.startsWith("/admin/");
  const isCareersPage = route === "/careers";
  const isMutation = req.method === "POST" || req.method === "PUT" || req.method === "PATCH" || req.method === "DELETE";
  if (!isMutation && !isAdminRoute && !isCareersRoute && !isAdminPage && !isCareersPage) return next();

  const limit = route === "/api/tracking"
    ? 10
    : route === "/api/careers/applications"
      ? 5
      : route === "/api/admin/careers/verify"
        ? 10
        : route === "/api/admin/auth/captcha" || route === "/api/admin/careers/captcha"
          ? 20
        : route === "/api/admin/auth/login" || route === "/api/admin/auth/super-admin/login" ||
            route === "/api/admin/careers/login" ||
            route === "/api/admin/auth/bootstrap" ||
            route === "/api/admin/auth/claim-super-admin" ||
            route === "/api/admin/managed-tokens" ||
            route.startsWith("/api/admin/managed-tokens/") ||
            route === "/api/admin/password-resets" ||
            route === "/api/admin/access-tokens" ||
            route.startsWith("/api/admin/access-tokens/")
          ? 5
        : route === "/api/careers/captcha"
          ? 20
          : route === "/api/telemetry/errors"
            ? 10
          : isAdminRoute
            ? (isMutation ? 30 : 120)
            : isCareersRoute
              ? (isMutation ? 30 : 60)
              : isAdminPage
                ? 120
                : isCareersPage
                  ? 60
                  : 30;
  const key = `${req.ip ?? req.socket.remoteAddress ?? "unknown"}:${route}`;
  const now = Date.now();
  const rateState = globalThis as typeof globalThis & {
    __agiRateLimit?: Map<string, { count: number; resetAt: number }>;
    __agiRateLimitSweepCount?: number;
  };
  const current = rateState.__agiRateLimit ?? new Map<string, { count: number; resetAt: number }>();
  rateState.__agiRateLimit = current;
  rateState.__agiRateLimitSweepCount = (rateState.__agiRateLimitSweepCount ?? 0) + 1;

  if (rateState.__agiRateLimitSweepCount % 128 === 0) {
    for (const [entryKey, entry] of current) {
      if (entry.resetAt <= now) current.delete(entryKey);
    }
  }
  while (current.size >= 10_000 && !current.has(key)) {
    const oldestKey = current.keys().next().value;
    if (oldestKey === undefined) break;
    current.delete(oldestKey);
  }

  const previous = current.get(key);
  if (!previous || previous.resetAt <= now) {
    current.set(key, { count: 1, resetAt: now + windowMs });
    res.setHeader("RateLimit-Limit", String(limit));
    res.setHeader("RateLimit-Remaining", String(limit - 1));
    res.setHeader("RateLimit-Reset", String(Math.ceil(windowMs / 1000)));
    return next();
  }

  if (previous.count >= limit) {
    res.setHeader("RateLimit-Limit", String(limit));
    res.setHeader("RateLimit-Remaining", "0");
    res.setHeader("RateLimit-Reset", String(Math.max(0, Math.ceil((previous.resetAt - now) / 1000))));
    res.setHeader("Retry-After", String(Math.max(1, Math.ceil((previous.resetAt - now) / 1000))));
    return res.status(429).json({ ok: false, message: "Too many requests. Please try again shortly." });
  }

  previous.count += 1;
  res.setHeader("RateLimit-Limit", String(limit));
  res.setHeader("RateLimit-Remaining", String(limit - previous.count));
  res.setHeader("RateLimit-Reset", String(Math.max(0, Math.ceil((previous.resetAt - now) / 1000))));
  return next();
};

app.disable("x-powered-by");
app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cookieParser());

const corsOrigins = (process.env.CORS_ORIGIN ?? "http://localhost:19167,http://localhost:5173").split(",").map((origin) => origin.trim()).filter(Boolean);
app.use(
  cors({
    origin: corsOrigins.length ? corsOrigins : true,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  }),
);

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("X-XSS-Protection", "0");
  next();
});

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
app.use("/api", (req, res, next) => {
  res.on("finish", () => {
    if ((res.statusCode < 500 && res.statusCode !== 404 && res.statusCode !== 429) ||
      res.locals.skipWebsiteErrorLog) return;
    const routePath = req.route?.path;
    const route = typeof routePath === "string"
      ? `${req.baseUrl}${routePath}`.slice(0, 300)
      : "unmatched API route";
    void recordWebsiteError({
      category: res.statusCode === 429 ? "infrastructure" : "backend",
      statusCode: res.statusCode,
      message: `API request returned HTTP ${res.statusCode}.`,
      route,
      requestId: typeof req.id === "string" ? req.id : null,
    }).catch((error: unknown) => logger.error({ error }, "API error could not be recorded"));
  });
  next();
});
app.use([
  "/api/admin",
  "/api/careers",
  "/admin",
  "/careers",
  "/api/franchise-applications",
  "/api/quotes",
  "/api/newsletter",
  "/api/tracking",
  "/api/telemetry/errors",
], simpleRateLimiter);
app.use(async (req, res, next) => {
  const isApiRequest = req.path.startsWith("/api/");
  const isAdminOrHealth = req.path === "/api/admin" ||
    req.path.startsWith("/api/admin/") ||
    (!isApiRequest && (req.path === "/admin" || req.path.startsWith("/admin/"))) ||
    ["/api/health", "/api/healthz", "/api/db-health", "/api/maintenance-status"].includes(req.path);
  if ((!isApiRequest && (req.method !== "GET" && req.method !== "HEAD")) || isAdminOrHealth) return next();
  const isStaticAsset = !isApiRequest && req.path !== "/index.html" && /\.[a-z\d]{2,8}$/i.test(req.path);
  if (!isApiRequest && (isStaticAsset || !req.accepts("html"))) return next();

  let maintenance;
  try {
    maintenance = await getMaintenanceSettings();
  } catch (error) {
    logger.error({ error }, "Website maintenance state could not be loaded");
    return next();
  }
  if (!maintenance.enabled) return next();

  const estimatedRetry = maintenance.durationMinutes && maintenance.updatedAt
    ? Math.ceil((Date.parse(maintenance.updatedAt) + maintenance.durationMinutes * 60_000 - Date.now()) / 1000)
    : null;
  const retryAfter = estimatedRetry && estimatedRetry > 0 ? estimatedRetry : 300;
  res.setHeader("Retry-After", String(retryAfter));
  res.setHeader("Cache-Control", "no-store");
  res.locals.skipWebsiteErrorLog = true;
  if (isApiRequest) {
    return res.status(503).json({
      ok: false,
      status: "maintenance",
      message: maintenance.message || "The website is temporarily unavailable while we complete scheduled maintenance.",
      retryAfter,
      contactInfo: maintenance.contactInfo,
    });
  }

  const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
  })[character] ?? character);
  const message = escapeHtml(maintenance.message || "We are carrying out scheduled maintenance and will be back shortly.");
  const contact = maintenance.contactInfo ? `<p class="contact">${escapeHtml(maintenance.contactInfo)}</p>` : "";
  return res.status(503).type("html").send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Maintenance | Atlant Global India</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f7f8fb;color:#182033;font:16px/1.6 Arial,sans-serif}.card{width:min(90%,620px);box-sizing:border-box;padding:48px;border:1px solid #e5e8ef;border-radius:20px;background:#fff;box-shadow:0 20px 60px #17243b12;text-align:center}.logo{width:min(230px,75%);height:auto;margin:0 auto 34px}h1{margin:0 0 12px;font-size:clamp(28px,5vw,40px);line-height:1.15}p{color:#5d6678}.contact{margin-top:24px;color:#1c3e69;font-weight:600}.badge{display:inline-block;margin-bottom:18px;border-radius:999px;background:#fff1e8;color:#9b4211;padding:6px 12px;font-size:13px;font-weight:700}</style></head>
<body><main class="card"><img class="logo" src="/images/AGI%20PNG%20Black.png" alt="Atlant Global India"><span class="badge">Scheduled maintenance</span><h1>We’ll be back soon</h1><p>${message}</p>${contact}</main></body></html>`);
});
app.use("/api", router);
app.use("/api", (_req, res) => res.status(404).json({ ok: false, message: "API route not found." }));

const frontendDirectory = path.resolve(import.meta.dirname, "../../website/dist/public");
app.use(express.static(frontendDirectory, { index: false }));
app.get(/.*/, (_req, res, next) => {
  res.sendFile(path.join(frontendDirectory, "index.html"), (error) => {
    if (error) next(error);
  });
});

app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
  const message = err && typeof err === "object" && "message" in err && typeof (err as { message?: unknown }).message === "string"
    ? (err as { message: string }).message
    : "Something went wrong on the server.";
  const status = err && typeof err === "object" && "status" in err && typeof (err as { status?: unknown }).status === "number"
    ? (err as { status: number }).status
    : 500;

  logger.error({ err, method: req.method, url: req.originalUrl }, "Unhandled API error");
  res.status(status).json({ ok: false, message: status === 500 ? "Something went wrong on the server." : message });
});

export default app;
