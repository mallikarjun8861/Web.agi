import { randomUUID } from "node:crypto";
import { and, count, eq, inArray, notInArray } from "drizzle-orm";
import {
  assertDatabaseReady,
  careerApplicationsTable,
  contactLeadsTable,
  quoteRequestsTable,
  requestAssignmentHistoryTable,
  requestRoutingRulesTable,
  usersTable,
} from "@workspace/db";
import {
  type StoredRequestAssignmentHistory,
  type StoredRequestRoutingRule,
  type StoredAdminUser,
  readAdminState,
} from "./admin-store";

type RequestType = StoredRequestRoutingRule["requestType"];
type Database = ReturnType<typeof assertDatabaseReady>;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type AdminState = ReturnType<typeof readAdminState>;

export type RequestAssignment = {
  departmentId: string | null;
  officeId: string | null;
  assignedUserId: string | null;
  source: StoredRequestAssignmentHistory["source"];
};

function chooseUser(
  candidates: StoredAdminUser[],
  rule: StoredRequestRoutingRule,
  state: AdminState,
) {
  if (rule.assignmentMode !== "automatic") return null;
  const eligible = candidates
    .filter((user) =>
      user.status === "active" &&
      user.role === "staff" &&
      !user.isSuperAdmin &&
      user.departmentId === rule.departmentId &&
      rule.eligibleUserIds.includes(user.id),
    )
    .sort((left, right) => left.id.localeCompare(right.id));
  if (rule.assignmentStrategy === "designated_employee") {
    return eligible.find((user) => user.id === rule.designatedUserId)?.id ?? null;
  }
  if (!eligible.length) return null;
  if (rule.assignmentStrategy === "round_robin") {
    const lastIndex = eligible.findIndex((user) => user.id === rule.lastAssignedUserId);
    return eligible[(lastIndex + 1) % eligible.length].id;
  }
  const workloads = new Map(eligible.map((user) => [user.id, 0]));
  for (const lead of state.leads) {
    if (lead.assignedUserId && workloads.has(lead.assignedUserId) &&
      !["Converted", "Lost", "Approved", "Rejected"].includes(lead.status)) {
      workloads.set(lead.assignedUserId, (workloads.get(lead.assignedUserId) ?? 0) + 1);
    }
  }
  return eligible.sort((left, right) =>
    (workloads.get(left.id) ?? 0) - (workloads.get(right.id) ?? 0) ||
    left.id.localeCompare(right.id),
  )[0]?.id ?? null;
}

export function assignLocalRequest(
  state: AdminState,
  requestType: RequestType,
  requestId: string,
): RequestAssignment {
  const rule = state.requestRoutingRules.find((item) => item.requestType === requestType && item.active);
  if (!rule) return { departmentId: null, officeId: null, assignedUserId: null, source: "manual" };
  const assignedUserId = chooseUser(state.users, rule, state);
  if (assignedUserId && rule.assignmentMode === "automatic") rule.lastAssignedUserId = assignedUserId;
  const assignment: RequestAssignment = {
    departmentId: rule.departmentId,
    officeId: rule.officeId,
    assignedUserId,
    source: rule.assignmentMode === "automatic" ? "automatic" : "manual",
  };
  const history: StoredRequestAssignmentHistory = {
    id: randomUUID(),
    requestType,
    requestId,
    previousDepartmentId: null,
    departmentId: assignment.departmentId,
    previousOfficeId: null,
    officeId: assignment.officeId,
    previousAssignedUserId: null,
    assignedUserId: assignment.assignedUserId,
    changedByUserId: null,
    source: assignment.source,
    createdAt: new Date().toISOString(),
  };
  state.requestAssignmentHistory.unshift(history);
  return assignment;
}

export async function assignIncomingRequest(
  transaction: Transaction,
  requestType: RequestType,
): Promise<RequestAssignment> {
  const [rule] = await transaction.select().from(requestRoutingRulesTable)
    .where(eq(requestRoutingRulesTable.requestType, requestType))
    .for("update")
    .limit(1);
  if (!rule || !rule.active) {
    return { departmentId: null, officeId: null, assignedUserId: null, source: "manual" };
  }
  const base = {
    departmentId: rule.departmentId,
    officeId: rule.officeId,
    assignedUserId: null as string | null,
    source: rule.assignmentMode === "automatic" ? "automatic" as const : "manual" as const,
  };
  if (rule.assignmentMode !== "automatic" || rule.eligibleUserIds.length === 0) return base;

  const eligible = await transaction.select({
    id: usersTable.id,
  }).from(usersTable).where(and(
    inArray(usersTable.id, rule.eligibleUserIds),
    eq(usersTable.role, "staff"),
    eq(usersTable.status, "active"),
    eq(usersTable.departmentId, rule.departmentId),
    eq(usersTable.isSuperAdmin, false),
  ));
  const eligibleIds = [...new Set(eligible.map((user) => user.id))].sort();
  if (!eligibleIds.length) return base;

  let assignedUserId: string | null = null;
  if (rule.assignmentStrategy === "designated_employee") {
    assignedUserId = rule.designatedUserId && eligibleIds.includes(rule.designatedUserId)
      ? rule.designatedUserId
      : null;
  } else if (rule.assignmentStrategy === "round_robin") {
    const lastIndex = eligibleIds.findIndex((id) => id === rule.lastAssignedUserId);
    assignedUserId = eligibleIds[(lastIndex + 1) % eligibleIds.length];
  } else {
    const workloads = new Map(eligibleIds.map((id) => [id, 0]));
    const quoteLoads = await transaction.select({
      userId: quoteRequestsTable.assignedUserId,
      total: count(),
    }).from(quoteRequestsTable).where(and(
      inArray(quoteRequestsTable.assignedUserId, eligibleIds),
      notInArray(quoteRequestsTable.crmStatus, ["Converted", "Lost"]),
    )).groupBy(quoteRequestsTable.assignedUserId);
    const franchiseLoads = await transaction.select({
      userId: contactLeadsTable.assignedUserId,
      total: count(),
    }).from(contactLeadsTable).where(and(
      inArray(contactLeadsTable.assignedUserId, eligibleIds),
      notInArray(contactLeadsTable.crmStatus, ["Approved", "Rejected"]),
    )).groupBy(contactLeadsTable.assignedUserId);
    const applicationLoads = await transaction.select({
      userId: careerApplicationsTable.assignedUserId,
      total: count(),
    }).from(careerApplicationsTable).where(and(
      inArray(careerApplicationsTable.assignedUserId, eligibleIds),
      notInArray(careerApplicationsTable.status, ["rejected", "hired"]),
    )).groupBy(careerApplicationsTable.assignedUserId);
    for (const row of [...quoteLoads, ...franchiseLoads, ...applicationLoads]) {
      if (row.userId) workloads.set(row.userId, (workloads.get(row.userId) ?? 0) + row.total);
    }
    assignedUserId = [...eligibleIds].sort((left, right) =>
      (workloads.get(left) ?? 0) - (workloads.get(right) ?? 0) ||
      left.localeCompare(right),
    )[0] ?? null;
  }
  if (assignedUserId && rule.assignmentStrategy !== "designated_employee") {
    await transaction.update(requestRoutingRulesTable)
      .set({ lastAssignedUserId: assignedUserId, updatedAt: new Date() })
      .where(eq(requestRoutingRulesTable.requestType, requestType));
  }
  return { ...base, assignedUserId };
}

export async function recordIncomingRequestAssignment(
  transaction: Transaction,
  requestType: RequestType,
  requestId: string,
  assignment: RequestAssignment,
) {
  await transaction.insert(requestAssignmentHistoryTable).values({
    requestType,
    requestId,
    departmentId: assignment.departmentId,
    officeId: assignment.officeId,
    assignedUserId: assignment.assignedUserId,
    source: assignment.source,
  });
}
