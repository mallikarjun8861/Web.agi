import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

const resumeBytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

export const userRoleEnum = pgEnum("user_role", ["admin", "staff", "customer"]);
export const leadStatusEnum = pgEnum("lead_status", ["new", "contacted", "qualified", "converted", "closed"]);
export const newsletterStatusEnum = pgEnum("newsletter_status", ["active", "unsubscribed"]);

export const departmentsTable = pgTable("departments", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  description: text("description"),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("idx_departments_name_lower").on(sql`lower(${table.name})`),
  index("idx_departments_status").on(table.status),
  check("departments_status_check", sql`${table.status} IN ('active', 'inactive')`),
]);

export const adminRolesTable = pgTable("admin_roles", {
  key: text("key").primaryKey(),
  name: text("name").notNull().unique(),
  permissions: jsonb("permissions").$type<string[]>().notNull().default([]),
  isSystem: boolean("is_system").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const usersTable = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  phone: text("phone"),
  passwordHash: text("password_hash"),
  role: userRoleEnum("role").notNull().default("customer"),
  status: text("status").notNull().default("active"),
  adminRoleKey: text("admin_role_key").references(() => adminRolesTable.key, { onDelete: "set null" }),
  isSuperAdmin: boolean("is_super_admin").notNull().default(false),
  employeeId: text("employee_id"),
  department: text("department"),
  departmentId: uuid("department_id").references(() => departmentsTable.id, { onDelete: "set null" }),
  officeId: uuid("office_id").references(() => officesTable.id, { onDelete: "set null" }),
  designation: text("designation"),
  mobile: text("mobile"),
  sessionVersion: integer("session_version").notNull().default(0),
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  careersActivatedAt: timestamp("careers_activated_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
}, (table) => [
  index("idx_users_admin_role").on(table.adminRoleKey),
  uniqueIndex("idx_users_employee_id").on(table.employeeId).where(sql`${table.employeeId} IS NOT NULL`),
  uniqueIndex("idx_users_single_super_admin").on(table.isSuperAdmin).where(sql`${table.isSuperAdmin} = TRUE`),
]);

export const contactLeadsTable = pgTable("contact_leads", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  company: text("company"),
  email: text("email").notNull(),
  phone: text("phone").notNull(),
  serviceInterest: text("service_interest"),
  subject: text("subject"),
  message: text("message").notNull(),
  source: text("source").notNull().default("website"),
  status: leadStatusEnum("status").notNull().default("new"),
  assignedEmployee: text("assigned_employee"),
  businessDetails: jsonb("business_details").$type<Record<string, unknown> | null>(),
  departmentId: uuid("department_id").references(() => departmentsTable.id, { onDelete: "set null" }),
  assignedOfficeId: uuid("assigned_office_id").references(() => officesTable.id, { onDelete: "set null" }),
  crmStatus: text("crm_status").notNull().default("New"),
  leadScore: integer("lead_score").notNull().default(0),
  leadPriority: text("lead_priority").notNull().default("Cold"),
  assignedUserId: uuid("assigned_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  estimatedBusinessValue: integer("estimated_business_value"),
  lastContactedAt: timestamp("last_contacted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("idx_contact_leads_crm_status").on(table.crmStatus),
  index("idx_contact_leads_score").on(table.leadScore),
  index("idx_contact_leads_created_at").on(table.createdAt),
]);

export const quoteRequestsTable = pgTable("quote_requests", {
  id: serial("id").primaryKey(),
  customerName: text("customer_name").notNull(),
  company: text("company"),
  gstin: text("gstin"),
  email: text("email").notNull(),
  phone: text("phone").notNull(),
  service: text("service").notNull(),
  requirements: text("requirements"),
  location: text("location"),
  source: text("source").notNull().default("website"),
  pickupLocation: text("pickup_location"),
  deliveryLocation: text("delivery_location"),
  shipmentWeight: text("shipment_weight"),
  shipmentDimensions: text("shipment_dimensions"),
  shipmentFrequency: text("shipment_frequency"),
  monthlyShipmentVolume: text("monthly_shipment_volume"),
  referenceNumber: text("reference_number").notNull(),
  idempotencyKey: uuid("idempotency_key"),
  departmentId: uuid("department_id").references(() => departmentsTable.id, { onDelete: "set null" }),
  assignedOfficeId: uuid("assigned_office_id").references(() => officesTable.id, { onDelete: "set null" }),
  crmStatus: text("crm_status").notNull().default("New"),
  leadScore: integer("lead_score").notNull().default(0),
  leadPriority: text("lead_priority").notNull().default("Cold"),
  assignedUserId: uuid("assigned_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  estimatedBusinessValue: integer("estimated_business_value"),
  lastContactedAt: timestamp("last_contacted_at", { withTimezone: true }),
  status: leadStatusEnum("status").notNull().default("new"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("idx_quote_requests_crm_status").on(table.crmStatus),
  index("idx_quote_requests_score").on(table.leadScore),
  index("idx_quote_requests_created_at").on(table.createdAt),
  uniqueIndex("idx_quote_requests_reference_number").on(table.referenceNumber),
  uniqueIndex("idx_quote_requests_idempotency_key").on(table.idempotencyKey),
]);

export const websiteEnquiriesTable = pgTable("website_enquiries", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull(),
  subject: text("subject").notNull(),
  message: text("message").notNull(),
  pageSource: text("page_source"),
  status: leadStatusEnum("status").notNull().default("new"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const servicesTable = pgTable("services", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  description: text("description"),
  status: text("status").notNull().default("active"),
  displayOrder: integer("display_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const newsletterSubscribersTable = pgTable("newsletter_subscribers", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  status: newsletterStatusEnum("status").notNull().default("active"),
  subscribedAt: timestamp("subscribed_at", { withTimezone: true }).notNull().defaultNow(),
  unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
});

export const trackingSearchesTable = pgTable("tracking_searches", {
  id: serial("id").primaryKey(),
  trackingNumber: text("tracking_number").notNull(),
  searchTimestamp: timestamp("search_timestamp", { withTimezone: true }).notNull().defaultNow(),
  searchSource: text("search_source").notNull().default("website"),
  resultStatus: text("result_status").notNull().default("unknown"),
  resultSummary: text("result_summary"),
});

export const activityLogsTable = pgTable("activity_logs", {
  id: serial("id").primaryKey(),
  userId: uuid("user_id").references(() => usersTable.id),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id"),
  description: text("description"),
  result: text("result").notNull().default("success"),
  ipAddress: text("ip_address"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const websiteErrorLogsTable = pgTable("website_error_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  category: text("category").notNull(),
  statusCode: integer("status_code"),
  message: text("message").notNull(),
  route: text("route").notNull(),
  severity: text("severity").notNull(),
  requestId: text("request_id"),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  resolvedByUserId: uuid("resolved_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  resolution: text("resolution"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("idx_website_error_logs_created").on(table.createdAt),
  index("idx_website_error_logs_severity_resolved").on(table.severity, table.resolvedAt, table.createdAt),
]);

export const leadFollowUpsTable = pgTable("lead_follow_ups", {
  id: uuid("id").primaryKey().defaultRandom(),
  leadType: text("lead_type").notNull(),
  leadId: text("lead_id").notNull(),
  assignedUserId: uuid("assigned_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
  remarks: text("remarks"),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdByUserId: uuid("created_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("idx_lead_follow_ups_due_at").on(table.dueAt),
  index("idx_lead_follow_ups_lead").on(table.leadType, table.leadId),
  index("idx_lead_follow_ups_assignee").on(table.assignedUserId),
]);

export const leadInteractionsTable = pgTable("lead_interactions", {
  id: uuid("id").primaryKey().defaultRandom(),
  leadType: text("lead_type").notNull(),
  leadId: text("lead_id").notNull(),
  userId: uuid("user_id").references(() => usersTable.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  details: jsonb("details").$type<Record<string, unknown> | null>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("idx_lead_interactions_lead").on(table.leadType, table.leadId, table.createdAt),
]);

export const leadScoreHistoryTable = pgTable("lead_score_history", {
  id: uuid("id").primaryKey().defaultRandom(),
  leadType: text("lead_type").notNull(),
  leadId: text("lead_id").notNull(),
  score: integer("score").notNull(),
  priority: text("priority").notNull(),
  breakdown: jsonb("breakdown").$type<Record<string, number>>().notNull(),
  overrideReason: text("override_reason"),
  createdByUserId: uuid("created_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("idx_lead_score_history_lead").on(table.leadType, table.leadId, table.createdAt),
]);

export const officesTable = pgTable("offices", {
  id: uuid("id").primaryKey().defaultRandom(),
  branchCode: text("branch_code").unique(),
  name: text("name").notNull(),
  franchisee: text("franchisee"),
  address: text("address").notNull(),
  state: text("state").notNull(),
  city: text("city").notNull(),
  area: text("area").notNull(),
  pincode: text("pincode").notNull(),
  phone: text("phone"),
  landline: text("landline"),
  email: text("email"),
  mapLink: text("map_link"),
  businessHours: text("business_hours"),
  latitude: text("latitude"),
  longitude: text("longitude"),
  published: boolean("published").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("idx_offices_visibility").on(table.published),
  index("idx_offices_location").on(table.state, table.city, table.area, table.pincode),
]);

export const requestRoutingRulesTable = pgTable("request_routing_rules", {
  requestType: text("request_type").primaryKey(),
  departmentId: uuid("department_id").notNull().references(() => departmentsTable.id, { onDelete: "restrict" }),
  officeId: uuid("office_id").references(() => officesTable.id, { onDelete: "set null" }),
  assignmentMode: text("assignment_mode").notNull().default("manual"),
  assignmentStrategy: text("assignment_strategy").notNull().default("least_workload"),
  eligibleUserIds: uuid("eligible_user_ids").array().notNull().default([]),
  designatedUserId: uuid("designated_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  lastAssignedUserId: uuid("last_assigned_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  active: boolean("active").notNull().default(true),
  updatedByUserId: uuid("updated_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("request_routing_type_check", sql`${table.requestType} IN ('quote', 'franchise', 'job_application')`),
  check("request_routing_mode_check", sql`${table.assignmentMode} IN ('manual', 'automatic')`),
  check("request_routing_strategy_check", sql`${table.assignmentStrategy} IN ('round_robin', 'least_workload', 'designated_employee')`),
  index("idx_request_routing_department").on(table.departmentId, table.active),
]);

export const adminNotificationsTable = pgTable("admin_notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").references(() => usersTable.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  title: text("title").notNull(),
  body: text("body"),
  entityType: text("entity_type"),
  entityId: text("entity_id"),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("idx_admin_notifications_user").on(table.userId, table.readAt, table.createdAt),
]);

export const adminSettingsTable = pgTable("admin_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<Record<string, unknown>>().notNull(),
  updatedByUserId: uuid("updated_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const adminAccessTokensTable = pgTable("admin_access_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  createdByUserId: uuid("created_by_user_id").notNull().references(() => usersTable.id),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  purpose: text("purpose").$type<"api_access" | "account_activation" | "password_reset" | "temporary_access">().notNull().default("api_access"),
  recipientRole: text("recipient_role").notNull().default("unknown"),
  sessionVersion: integer("session_version").notNull().default(0),
  permissions: jsonb("permissions").$type<string[]>().notNull().default([]),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  usedAt: timestamp("used_at", { withTimezone: true }),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  usageCount: integer("usage_count").notNull().default(0),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("idx_admin_access_tokens_user").on(table.userId, table.revokedAt, table.expiresAt),
  index("idx_admin_access_tokens_purpose_status").on(table.purpose, table.usedAt, table.revokedAt, table.expiresAt),
  check("admin_access_tokens_purpose_check", sql`${table.purpose} IN ('api_access', 'account_activation', 'password_reset', 'temporary_access')`),
]);

export const adminCareersSessionsTable = pgTable("admin_careers_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  accessTokenId: uuid("access_token_id").references(() => adminAccessTokensTable.id, { onDelete: "cascade" }),
  sessionVersion: integer("session_version").notNull().default(0),
  sessionHash: text("session_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
}, (table) => [
  index("idx_admin_careers_sessions_user").on(table.userId, table.revokedAt, table.expiresAt),
  index("idx_admin_careers_sessions_token").on(table.accessTokenId, table.revokedAt),
]);

export const adminCareersLoginAttemptsTable = pgTable("admin_careers_login_attempts", {
  clientHash: text("client_hash").primaryKey(),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("idx_admin_careers_login_attempts_updated").on(table.updatedAt),
]);

export const adminPasswordResetsTable = pgTable("admin_password_resets", {
  id: uuid("id").primaryKey().defaultRandom(),
  targetUserId: uuid("target_user_id").notNull().references(() => usersTable.id),
  initiatedByUserId: uuid("initiated_by_user_id").notNull().references(() => usersTable.id),
  reason: text("reason").notNull(),
  result: text("result").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("idx_admin_password_resets_target").on(table.targetUserId, table.createdAt),
]);

export const careersJobsTable = pgTable("careers_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  department: text("department").notNull(),
  location: text("location").notNull(),
  employmentType: text("employment_type").notNull(),
  experienceRequired: text("experience_required").notNull(),
  summary: text("summary").notNull(),
  description: text("description").notNull(),
  requiredSkills: text("required_skills").array().notNull().default([]),
  published: boolean("published").notNull().default(false),
  filled: boolean("filled").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("idx_careers_jobs_visibility").on(table.published, table.filled),
]);

export const careerApplicationsTable = pgTable("career_applications", {
  id: uuid("id").primaryKey().defaultRandom(),
  jobId: uuid("job_id").references(() => careersJobsTable.id, { onDelete: "set null" }),
  jobTitle: text("job_title").notNull(),
  fullName: text("full_name").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull(),
  experience: text("experience").notNull(),
  coverLetter: text("cover_letter"),
  resumeOriginalName: text("resume_original_name").notNull(),
  resumeMimeType: text("resume_mime_type").notNull(),
  resumeData: resumeBytea("resume_data").notNull(),
  status: text("status").notNull().default("new"),
  referenceNumber: text("reference_number").notNull(),
  idempotencyKey: uuid("idempotency_key"),
  departmentId: uuid("department_id").references(() => departmentsTable.id, { onDelete: "set null" }),
  assignedOfficeId: uuid("assigned_office_id").references(() => officesTable.id, { onDelete: "set null" }),
  assignedUserId: uuid("assigned_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  rejectionReason: text("rejection_reason"),
  interviewAt: timestamp("interview_at", { withTimezone: true }),
  interviewNotes: text("interview_notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("idx_career_applications_created_at").on(table.createdAt),
  index("idx_career_applications_job_id").on(table.jobId),
  index("idx_career_applications_status").on(table.status),
  uniqueIndex("idx_career_applications_reference_number").on(table.referenceNumber),
  uniqueIndex("idx_career_applications_idempotency_key").on(table.idempotencyKey),
]);

export const requestAssignmentHistoryTable = pgTable("request_assignment_history", {
  id: uuid("id").primaryKey().defaultRandom(),
  requestType: text("request_type").notNull(),
  requestId: text("request_id").notNull(),
  previousDepartmentId: uuid("previous_department_id").references(() => departmentsTable.id, { onDelete: "set null" }),
  departmentId: uuid("department_id").references(() => departmentsTable.id, { onDelete: "set null" }),
  previousOfficeId: uuid("previous_office_id").references(() => officesTable.id, { onDelete: "set null" }),
  officeId: uuid("office_id").references(() => officesTable.id, { onDelete: "set null" }),
  previousAssignedUserId: uuid("previous_assigned_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  assignedUserId: uuid("assigned_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  changedByUserId: uuid("changed_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  source: text("source").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("request_assignment_type_check", sql`${table.requestType} IN ('quote', 'franchise', 'job_application')`),
  check("request_assignment_source_check", sql`${table.source} IN ('manual', 'automatic', 'reassignment')`),
  index("idx_request_assignment_history_request").on(table.requestType, table.requestId, table.createdAt),
  index("idx_request_assignment_history_assignee").on(table.assignedUserId, table.createdAt),
]);

export const careerApplicationStatusHistoryTable = pgTable("career_application_status_history", {
  id: serial("id").primaryKey(),
  applicationId: uuid("application_id").notNull().references(() => careerApplicationsTable.id, { onDelete: "cascade" }),
  changedByUserId: uuid("changed_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  previousStatus: text("previous_status"),
  newStatus: text("new_status").notNull(),
  rejectionReason: text("rejection_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("idx_career_application_status_history_application").on(table.applicationId, table.createdAt),
]);

export const insertUserSchema = createInsertSchema(usersTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  lastLoginAt: true,
});

export const insertContactLeadSchema = createInsertSchema(contactLeadsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertQuoteRequestSchema = createInsertSchema(quoteRequestsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertWebsiteEnquirySchema = createInsertSchema(websiteEnquiriesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertServiceSchema = createInsertSchema(servicesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertNewsletterSubscriberSchema = createInsertSchema(newsletterSubscribersTable).omit({
  id: true,
  subscribedAt: true,
  unsubscribedAt: true,
});

export const insertTrackingSearchSchema = createInsertSchema(trackingSearchesTable).omit({
  id: true,
  searchTimestamp: true,
});

export const insertActivityLogSchema = createInsertSchema(activityLogsTable).omit({
  id: true,
  createdAt: true,
});

export const insertOfficeSchema = createInsertSchema(officesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertCareersJobSchema = createInsertSchema(careersJobsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertCareerApplicationSchema = createInsertSchema(careerApplicationsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type User = z.infer<typeof insertUserSchema>;
export type ContactLead = z.infer<typeof insertContactLeadSchema>;
export type QuoteRequest = z.infer<typeof insertQuoteRequestSchema>;
export type WebsiteEnquiry = z.infer<typeof insertWebsiteEnquirySchema>;
export type Service = z.infer<typeof insertServiceSchema>;
export type NewsletterSubscriber = z.infer<typeof insertNewsletterSubscriberSchema>;
export type TrackingSearch = z.infer<typeof insertTrackingSearchSchema>;
export type ActivityLog = z.infer<typeof insertActivityLogSchema>;
export type CareersJob = z.infer<typeof insertCareersJobSchema>;
export type CareerApplication = z.infer<typeof insertCareerApplicationSchema>;