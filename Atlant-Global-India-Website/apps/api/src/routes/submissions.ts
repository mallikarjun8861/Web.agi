import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import { z } from "zod";
import {
  activityLogsTable,
  assertDatabaseReady,
  contactLeadsTable,
  db,
  adminNotificationsTable,
  adminSettingsTable,
  leadScoreHistoryTable,
  newsletterSubscribersTable,
  quoteRequestsTable,
  trackingSearchesTable,
  websiteEnquiriesTable,
} from "@workspace/db";
import { logger } from "../lib/logger";
import { localAdminStorageEnabled, readAdminState, writeAdminState, type StoredLead } from "../lib/admin-store";
import {
  assignIncomingRequest,
  assignLocalRequest,
  recordIncomingRequestAssignment,
} from "../lib/request-routing";
import { scoreLead } from "../lib/lead-scoring";

const router: IRouter = Router();

const memoryStore = {
  contactLeads: [] as Array<Record<string, unknown>>,
  quotes: [] as Array<Record<string, unknown>>,
  newsletter: [] as Array<Record<string, unknown>>,
  tracking: [] as Array<Record<string, unknown>>,
};

const sanitize = (value: unknown) => typeof value === "string" ? value.trim() : "";
const idFor = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function persistRecord(collection: keyof typeof memoryStore, row: Record<string, unknown>) {
  if (localAdminStorageEnabled && (collection === "quotes" || collection === "contactLeads")) {
    const state = readAdminState();
    const isShipping = collection === "quotes";
    const leadType = isShipping ? "shipping" : "franchise";
    const details = isShipping
      ? {
          service: row.service,
          gstin: row.gstin,
          address: row.location,
          message: row.requirements,
          pickupLocation: row.pickupLocation ?? row.location,
          deliveryLocation: row.deliveryLocation,
          weight: row.shipmentWeight,
          dimensions: row.shipmentDimensions,
          frequency: row.shipmentFrequency,
          monthlyVolume: row.monthlyShipmentVolume,
          requirements: row.requirements,
        }
      : {
          ...((row.businessDetails && typeof row.businessDetails === "object")
            ? row.businessDetails as Record<string, unknown>
            : {}),
          message: row.message,
        };
    const scored = scoreLead(leadType, details, {
      company: typeof row.company === "string" ? row.company : null,
      email: String(row.email),
      phone: String(row.phone),
    }, state.scoreWeights[leadType]);
    const assignment = assignLocalRequest(state, isShipping ? "quote" : "franchise", String(row.id));
    const lead: StoredLead = {
      id: String(row.id),
      type: leadType,
      name: String(isShipping ? row.customerName : row.name),
      company: typeof row.company === "string" && row.company ? row.company : null,
      email: String(row.email),
      phone: String(row.phone),
      source: String(row.source ?? "website"),
      submittedAt: new Date().toISOString(),
      originalStatus: "new",
      status: "New",
      score: scored.score,
      priority: scored.priority,
      scoreBreakdown: scored.breakdown,
      assignedUserId: assignment.assignedUserId,
      departmentId: assignment.departmentId,
      assignedOfficeId: assignment.officeId,
      lastContactedAt: null,
      estimatedBusinessValue: null,
      details,
      updatedAt: new Date().toISOString(),
    };
    state.leads.unshift(lead);
    state.scoreHistory.unshift({
      id: randomUUID(),
      leadType,
      leadId: lead.id,
      score: scored.score,
      priority: scored.priority,
      breakdown: scored.breakdown,
      overrideReason: null,
      createdByUserId: null,
      createdAt: lead.submittedAt,
    });
    state.notifications.unshift({
      id: randomUUID(),
      userId: null,
      type: `new_${leadType}_lead`,
      title: leadType === "shipping" ? "New shipping enquiry" : "New franchise application",
      body: null,
      entityType: leadType,
      entityId: lead.id,
      readAt: null,
      createdAt: lead.submittedAt,
    });
    if (assignment.assignedUserId) {
      state.notifications.unshift({
        id: randomUUID(),
        userId: assignment.assignedUserId,
        type: "assigned_request",
        title: "A new request was assigned to you",
        body: lead.name,
        entityType: leadType,
        entityId: lead.id,
        readAt: null,
        createdAt: lead.submittedAt,
      });
    }
    writeAdminState(state);
    return lead.id;
  }

  if (db) {
    if (collection === "quotes" || collection === "contactLeads") {
      const isShipping = collection === "quotes";
      const leadType = isShipping ? "shipping" : "franchise";
      const details = isShipping
        ? {
            gstin: row.gstin,
            address: row.location,
            pickupLocation: row.pickupLocation ?? row.location,
            deliveryLocation: row.deliveryLocation,
            monthlyVolume: row.monthlyShipmentVolume,
            frequency: row.shipmentFrequency,
            requirements: row.requirements,
          }
        : {
            ...((row.businessDetails && typeof row.businessDetails === "object")
              ? row.businessDetails as Record<string, unknown>
              : {}),
            message: row.message,
          };
      const [setting] = await db.select().from(adminSettingsTable)
        .where(eq(adminSettingsTable.key, "lead_score_weights")).limit(1);
      const configured = setting?.value?.[leadType];
      const scored = scoreLead(leadType, details, {
        company: typeof row.company === "string" ? row.company : null,
        email: String(row.email),
        phone: String(row.phone),
      }, configured && typeof configured === "object" ? configured as Record<string, number> : undefined);
      row.crmStatus = "New";
      row.leadScore = scored.score;
      row.leadPriority = scored.priority;
      row.estimatedBusinessValue = null;
      row.lastContactedAt = null;
      row.scoreBreakdown = scored.breakdown;
    }

    if (collection === "contactLeads") {
      const database = assertDatabaseReady();
      const { id: _id, scoreBreakdown, ...values } = row;
      const insertedId = await database.transaction(async (transaction) => {
        const assignment = await assignIncomingRequest(transaction, "franchise");
        const [inserted] = await transaction.insert(contactLeadsTable).values({
          ...values,
          departmentId: assignment.departmentId,
          assignedOfficeId: assignment.officeId,
          assignedUserId: assignment.assignedUserId,
        } as typeof contactLeadsTable.$inferInsert).returning({ id: contactLeadsTable.id });
        await recordIncomingRequestAssignment(transaction, "franchise", String(inserted.id), assignment);
        if (scoreBreakdown && typeof scoreBreakdown === "object") {
          await transaction.insert(leadScoreHistoryTable).values({
            leadType: "franchise",
            leadId: String(inserted.id),
            score: Number(row.leadScore ?? 0),
            priority: String(row.leadPriority ?? "Cold"),
            breakdown: scoreBreakdown as Record<string, number>,
          });
        }
        await transaction.insert(adminNotificationsTable).values({
          type: "new_franchise_lead",
          title: "New franchise application",
          entityType: "franchise",
          entityId: String(inserted.id),
        });
        if (assignment.assignedUserId) {
          await transaction.insert(adminNotificationsTable).values({
            userId: assignment.assignedUserId,
            type: "assigned_request",
            title: "A new request was assigned to you",
            body: typeof row.name === "string" ? row.name : null,
            entityType: "franchise",
            entityId: String(inserted.id),
          });
        }
        await transaction.insert(activityLogsTable).values({
          action: "lead.created",
          entityType: "franchise",
          entityId: String(inserted.id),
          description: "New franchise application received.",
        });
        return String(inserted.id);
      });
      return insertedId;
    }

    if (collection === "quotes") {
      const database = assertDatabaseReady();
      const idempotencyKey = String(row.idempotencyKey);
      const saveQuote = async () => database.transaction(async (transaction) => {
        const [existing] = await transaction
          .select({ id: quoteRequestsTable.id, referenceNumber: quoteRequestsTable.referenceNumber })
          .from(quoteRequestsTable)
          .where(eq(quoteRequestsTable.idempotencyKey, idempotencyKey))
          .limit(1);
        if (existing) return existing;

        const sequenceResult = await transaction.execute(sql`SELECT nextval('quote_request_reference_seq') AS value`);
        const sequenceValue = Number(sequenceResult.rows[0]?.value);
        if (!Number.isSafeInteger(sequenceValue) || sequenceValue < 1) {
          throw new Error("Unable to allocate a quote reference number.");
        }
        const referenceNumber = `AGI-QT-${new Date().getFullYear()}-${String(sequenceValue).padStart(5, "0")}`;
        const { id: _id, scoreBreakdown, ...values } = row;
        const assignment = await assignIncomingRequest(transaction, "quote");
        const [inserted] = await transaction
          .insert(quoteRequestsTable)
          .values({
            ...values,
            referenceNumber,
            departmentId: assignment.departmentId,
            assignedOfficeId: assignment.officeId,
            assignedUserId: assignment.assignedUserId,
          } as typeof quoteRequestsTable.$inferInsert)
          .returning({ id: quoteRequestsTable.id });
        await recordIncomingRequestAssignment(transaction, "quote", String(inserted.id), assignment);

        if (scoreBreakdown && typeof scoreBreakdown === "object") {
          await transaction.insert(leadScoreHistoryTable).values({
            leadType: "shipping",
            leadId: String(inserted.id),
            score: Number(row.leadScore ?? 0),
            priority: String(row.leadPriority ?? "Cold"),
            breakdown: scoreBreakdown as Record<string, number>,
          });
        }
        await transaction.insert(adminNotificationsTable).values({
          type: "new_shipping_lead",
          title: "New shipping enquiry",
          entityType: "shipping",
          entityId: String(inserted.id),
        });
        if (assignment.assignedUserId) {
          await transaction.insert(adminNotificationsTable).values({
            userId: assignment.assignedUserId,
            type: "assigned_request",
            title: "A new request was assigned to you",
            body: typeof row.customerName === "string" ? row.customerName : null,
            entityType: "shipping",
            entityId: String(inserted.id),
          });
        }
        await transaction.insert(activityLogsTable).values({
          action: "lead.created",
          entityType: "shipping",
          entityId: String(inserted.id),
          description: "New shipping enquiry received.",
        });
        return { id: inserted.id, referenceNumber };
      });

      try {
        return await saveQuote();
      } catch (error) {
        const [existing] = await database
          .select({ id: quoteRequestsTable.id, referenceNumber: quoteRequestsTable.referenceNumber })
          .from(quoteRequestsTable)
          .where(eq(quoteRequestsTable.idempotencyKey, idempotencyKey))
          .limit(1);
        if (existing) return existing;
        throw error;
      }
    }

    if (collection === "newsletter") {
      const { id: _id, ...values } = row;
      const [inserted] = await db.insert(newsletterSubscribersTable).values(values as typeof newsletterSubscribersTable.$inferInsert).returning({ id: newsletterSubscribersTable.id });
      return String(inserted.id);
    }

    if (collection === "tracking") {
      const { id: _id, ...values } = row;
      const [inserted] = await db.insert(trackingSearchesTable).values(values as typeof trackingSearchesTable.$inferInsert).returning({ id: trackingSearchesTable.id });
      return String(inserted.id);
    }
  }

  memoryStore[collection].push({ ...row, createdAt: new Date().toISOString() });
  return String(row.id);
}

router.post("/franchise-applications", async (req, res) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(254),
    phone: z.string().trim().min(7).max(25),
    postalCode: z.string().trim().min(3).max(12),
    experienceYears: z.string().trim().min(1).max(80),
    interestedInFranchise: z.enum(["Yes", "No"]),
    startTimeline: z.string().trim().min(2).max(160),
    operatingLocation: z.string().trim().min(2).max(240),
    gstRegistered: z.enum(["Yes", "No"]),
    message: z.string().trim().max(2000).optional().default(""),
  });

  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ ok: false, message: "Please provide valid franchise application details.", errors: parsed.error.flatten() });
  }

  const businessDetails = {
    postalCode: parsed.data.postalCode,
    experienceYears: parsed.data.experienceYears,
    interestedInFranchise: parsed.data.interestedInFranchise,
    startTimeline: parsed.data.startTimeline,
    operatingLocation: parsed.data.operatingLocation,
    gstRegistered: parsed.data.gstRegistered,
    message: parsed.data.message,
  };
  const payload = {
    id: idFor("lead"),
    name: parsed.data.name,
    company: null,
    email: parsed.data.email,
    phone: parsed.data.phone,
    serviceInterest: "Franchise Application",
    subject: "Franchise Application",
    message: [
      `Post code: ${parsed.data.postalCode}`,
      `Courier/logistics experience: ${parsed.data.experienceYears}`,
      `Interested in franchise: ${parsed.data.interestedInFranchise}`,
      `Start timeline: ${parsed.data.startTimeline}`,
      `Operating location: ${parsed.data.operatingLocation}`,
      `GST registered: ${parsed.data.gstRegistered}`,
      `Query: ${parsed.data.message || "Not provided"}`,
    ].join("\n"),
    source: "franchise-application",
    businessDetails,
    status: "new",
  };
  const scored = scoreLead("franchise", businessDetails, {
    company: payload.company,
    email: payload.email,
    phone: payload.phone,
  });
  Object.assign(payload, {
    crmStatus: "New",
    leadScore: scored.score,
    leadPriority: scored.priority,
    assignedUserId: null,
    estimatedBusinessValue: null,
    lastContactedAt: null,
    scoreBreakdown: scored.breakdown,
  });

  try {
    const id = await persistRecord("contactLeads", payload);
    return res.status(201).json({ ok: true, message: "Franchise application submitted.", id });
  } catch (error) {
    logger.error({ error }, "Franchise application submission failed");
    return res.status(500).json({ ok: false, message: "Unable to submit your application right now." });
  }
});

router.post("/quotes", async (req, res) => {
  const suppliedIdempotencyKey = req.get("Idempotency-Key");
  if (suppliedIdempotencyKey && !z.string().uuid().safeParse(suppliedIdempotencyKey).success) {
    return res.status(400).json({ ok: false, message: "The submission key is invalid. Please retry the request." });
  }
  const idempotencyKey = suppliedIdempotencyKey ?? randomUUID();
  const schema = z.object({
    customerName: z.string().trim().min(2).max(120),
    company: z.string().trim().max(160).optional().or(z.literal("")),
    gstin: z.string().trim().max(20).optional().or(z.literal("")),
    email: z.string().trim().email(),
    phone: z.string().trim().min(7).max(25),
    service: z.string().trim().min(2).max(120),
    pickupLocation: z.string().trim().max(160).optional().or(z.literal("")),
    deliveryLocation: z.string().trim().max(160).optional().or(z.literal("")),
    shipmentWeight: z.string().trim().max(50).optional().or(z.literal("")),
    shipmentDimensions: z.string().trim().max(120).optional().or(z.literal("")),
    shipmentFrequency: z.string().trim().max(60).optional().or(z.literal("")),
    monthlyShipmentVolume: z.string().trim().max(100).optional().or(z.literal("")),
    requirements: z.string().trim().max(3000).optional().or(z.literal("")),
    location: z.string().trim().max(160).optional().or(z.literal("")),
    source: z.string().trim().max(80).optional().default("website"),
  });

  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ ok: false, message: "Please provide valid quote request details.", errors: parsed.error.flatten() });
  }

  const payload = {
    id: idFor("quote"),
    customerName: parsed.data.customerName,
    company: sanitize(parsed.data.company) || null,
    gstin: sanitize(parsed.data.gstin) || null,
    email: parsed.data.email,
    phone: parsed.data.phone,
    service: parsed.data.service,
    pickupLocation: sanitize(parsed.data.pickupLocation) || null,
    deliveryLocation: sanitize(parsed.data.deliveryLocation) || null,
    shipmentWeight: sanitize(parsed.data.shipmentWeight) || null,
    shipmentDimensions: sanitize(parsed.data.shipmentDimensions) || null,
    shipmentFrequency: sanitize(parsed.data.shipmentFrequency) || null,
    monthlyShipmentVolume: sanitize(parsed.data.monthlyShipmentVolume) || null,
    requirements: sanitize(parsed.data.requirements) || null,
    location: sanitize(parsed.data.pickupLocation ?? parsed.data.location) || null,
    status: "new",
    source: parsed.data.source,
    idempotencyKey,
  };
  const scored = scoreLead("shipping", {
    monthlyVolume: payload.monthlyShipmentVolume,
    frequency: payload.shipmentFrequency,
    requirements: payload.requirements,
    pickupLocation: payload.pickupLocation,
    deliveryLocation: payload.deliveryLocation,
  }, {
    company: payload.company,
    email: payload.email,
    phone: payload.phone,
  });
  Object.assign(payload, {
    crmStatus: "New",
    leadScore: scored.score,
    leadPriority: scored.priority,
    assignedUserId: null,
    estimatedBusinessValue: null,
    lastContactedAt: null,
    scoreBreakdown: scored.breakdown,
  });

  try {
    const result = await persistRecord("quotes", payload);
    if (typeof result === "object" && result !== null && "referenceNumber" in result) {
      return res.status(200).json({
        ok: true,
        message: "Quote request submitted.",
        referenceNumber: result.referenceNumber,
      });
    }
    return res.status(201).json({ ok: true, message: "Quote request submitted." });
  } catch (error) {
    logger.error({ error }, "Quote request submission failed");
    return res.status(500).json({ ok: false, message: "Unable to submit your quote request right now." });
  }
});

router.post("/newsletter", async (req, res) => {
  const schema = z.object({ email: z.string().trim().email() });
  const parsed = schema.safeParse(req.body ?? {});

  if (!parsed.success) {
    return res.status(400).json({ ok: false, message: "A valid email address is required." });
  }

  const payload = {
    id: idFor("newsletter"),
    email: parsed.data.email,
    status: "active",
  };

  try {
    await persistRecord("newsletter", payload);
    return res.status(201).json({ ok: true, message: "You have been subscribed." });
  } catch (error) {
    logger.error({ error }, "Newsletter subscription failed");
    return res.status(500).json({ ok: false, message: "Unable to subscribe right now." });
  }
});

router.post("/tracking", async (req, res) => {
  const schema = z.object({
    trackingNumber: z.string().trim().min(3).max(100),
    source: z.string().trim().max(80).optional().default("website"),
    resultStatus: z.string().trim().max(80).optional().default("In transit"),
    resultSummary: z.string().trim().max(300).optional().or(z.literal("")),
  });

  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ ok: false, message: "A valid tracking number is required." });
  }

  const payload = {
    id: idFor("tracking"),
    trackingNumber: parsed.data.trackingNumber,
    searchSource: parsed.data.source,
    resultStatus: parsed.data.resultStatus,
    resultSummary: sanitize(parsed.data.resultSummary) || null,
  };

  try {
    await persistRecord("tracking", payload);
    return res.status(200).json({ ok: true, trackingNumber: payload.trackingNumber, status: payload.resultStatus });
  } catch (error) {
    logger.error({ error }, "Tracking search audit log failed");
    return res.status(500).json({ ok: false, message: "Unable to record tracking search." });
  }
});

export default router;
