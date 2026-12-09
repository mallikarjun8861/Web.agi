import { Router, type IRouter } from "express";
import { z } from "zod";
import { db } from "@workspace/db";
import { localAdminStorageEnabled } from "../lib/admin-store";
import { logger } from "../lib/logger";
import {
  getMaintenanceSettings,
  getWebsiteSeoPages,
  publicWebsiteSeoPaths,
  recordWebsiteError,
} from "../lib/website-system";

const router: IRouter = Router();

router.get("/website/seo", async (req, res) => {
  const query = z.object({ page: z.enum(publicWebsiteSeoPaths) }).safeParse(req.query);
  if (!query.success) return res.status(400).json({ ok: false, message: "Choose a supported public page." });
  res.setHeader("Cache-Control", "no-store");
  if (!localAdminStorageEnabled && !db) return res.status(200).json({ ok: true, page: null });
  try {
    const pages = await getWebsiteSeoPages();
    return res.status(200).json({ ok: true, page: pages[query.data.page] ?? null });
  } catch (error) {
    logger.error({ error }, "Public website SEO metadata could not be loaded");
    return res.status(503).json({ ok: false, message: "Page metadata is temporarily unavailable." });
  }
});

router.get("/maintenance-status", async (_req, res) => {
  try {
    const maintenance = await getMaintenanceSettings();
    const endsAt = maintenance.enabled && maintenance.updatedAt && maintenance.durationMinutes
      ? new Date(Date.parse(maintenance.updatedAt) + maintenance.durationMinutes * 60_000).toISOString()
      : null;
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      ok: true,
      maintenance: {
        enabled: maintenance.enabled,
        message: maintenance.message,
        contactInfo: maintenance.contactInfo,
        endsAt,
      },
    });
  } catch (error) {
    logger.error({ error }, "Public maintenance status could not be loaded");
    return res.status(503).json({ ok: false, message: "Website availability status is temporarily unavailable." });
  }
});

router.post("/telemetry/errors", async (req, res) => {
  const parsed = z.object({
    type: z.enum(["runtime_error", "unhandled_rejection", "resource_load_failure", "api_request_failure"]),
    route: z.string().regex(/^\/[a-zA-Z0-9/_-]{0,200}$/),
    statusCode: z.number().int().min(400).max(599).nullable().optional(),
  }).strict().safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ ok: false, message: "Invalid telemetry event." });

  const route = parsed.data.route
    .replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, "/:id")
    .replace(/\/[0-9]{2,}/g, "/:id")
    .slice(0, 300);
  const messages = {
    runtime_error: "Unhandled browser runtime error.",
    unhandled_rejection: "Unhandled browser promise rejection.",
    resource_load_failure: "Browser resource failed to load.",
    api_request_failure: "Admin browser request failed.",
  } as const;
  try {
    await recordWebsiteError({
      category: "frontend",
      statusCode: parsed.data.statusCode ?? null,
      message: messages[parsed.data.type],
      route,
      requestId: null,
    });
    return res.status(202).json({ ok: true });
  } catch (error) {
    logger.error({ error }, "Frontend error telemetry could not be recorded");
    return res.status(503).json({ ok: false, message: "Error telemetry is temporarily unavailable." });
  }
});

router.get("/db-health", async (_req, res) => {
  if (!db) {
    return res.status(200).json({ ok: false, status: "unavailable", database: "not-configured", message: "Database is not configured for persistent storage." });
  }

  try {
    await db.execute("SELECT 1");
    return res.status(200).json({ ok: true, status: "ok", database: "connected", message: "Database connection is healthy." });
  } catch (error) {
    logger.error({ error }, "Database health check failed");
    return res.status(503).json({ ok: false, status: "error", database: "disconnected", message: "Database health check failed." });
  }
});

export default router;
