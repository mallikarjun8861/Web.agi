import ExcelJS from "exceljs";
import { z } from "zod";

export const enquiryReportTypes = ["shipping", "franchise", "jobs"] as const;
export type EnquiryReportType = typeof enquiryReportTypes[number];

export const enquiryReportTypeLabels: Record<EnquiryReportType, string> = {
  shipping: "Shipping Quotes",
  franchise: "Franchise Applications",
  jobs: "Job Applications",
};

const querySchema = z.object({
  types: z.string().min(1).max(64),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  status: z.string().trim().min(1).max(80).optional(),
}).strict();

export type EnquiryReportFilters = {
  types: EnquiryReportType[];
  from: Date | null;
  to: Date | null;
  fromText: string | null;
  toText: string | null;
  status: string | null;
};

export function parseEnquiryReportFilters(query: unknown):
  | { success: true; data: EnquiryReportFilters }
  | { success: false; message: string } {
  const parsed = querySchema.safeParse(query);
  if (!parsed.success) {
    return { success: false, message: "Choose a report type and provide valid YYYY-MM-DD date filters." };
  }
  const requestedTypes = parsed.data.types.split(",");
  if (requestedTypes.some((type) => !enquiryReportTypes.includes(type as EnquiryReportType))) {
    return { success: false, message: "The report includes an unsupported enquiry type." };
  }
  const types = [...new Set(requestedTypes)] as EnquiryReportType[];
  if (!types.length) return { success: false, message: "Select at least one enquiry type." };

  const from = parsed.data.from ? new Date(`${parsed.data.from}T00:00:00.000Z`) : null;
  const to = parsed.data.to ? new Date(`${parsed.data.to}T23:59:59.999Z`) : null;
  if ((from && from.toISOString().slice(0, 10) !== parsed.data.from) ||
      (to && to.toISOString().slice(0, 10) !== parsed.data.to)) {
    return { success: false, message: "The date filter contains an invalid calendar date." };
  }
  if (from && to && from.getTime() > to.getTime()) {
    return { success: false, message: "The start date must be on or before the end date." };
  }
  return {
    success: true,
    data: {
      types,
      from,
      to,
      fromText: parsed.data.from ?? null,
      toText: parsed.data.to ?? null,
      status: parsed.data.status ?? null,
    },
  };
}

export type EnquiryReportRecord = {
  id: string;
  referenceNumber: string | null;
  type: EnquiryReportType;
  submittedAt: Date | string;
  status: string;
  assignedStaff: string | null;
  department: string | null;
  office: string | null;
  followUpAt: Date | string | null;
  followUpRemarks: string | null;
  fields: Record<string, string | number | boolean | Date | null>;
};

export function matchesEnquiryReportFilters(record: EnquiryReportRecord, filters: EnquiryReportFilters) {
  const submittedAt = new Date(record.submittedAt).getTime();
  return filters.types.includes(record.type) &&
    Number.isFinite(submittedAt) &&
    (!filters.from || submittedAt >= filters.from.getTime()) &&
    (!filters.to || submittedAt <= filters.to.getTime()) &&
    (!filters.status || record.status === filters.status);
}

const commonColumns = [
  { key: "id", header: "Enquiry ID", width: 18 },
  { key: "referenceNumber", header: "Reference number", width: 22 },
  { key: "enquiryType", header: "Enquiry type", width: 24 },
  { key: "submittedAt", header: "Submitted at (UTC)", width: 23 },
  { key: "status", header: "Current status", width: 24 },
  { key: "assignedStaff", header: "Assigned staff", width: 24 },
  { key: "department", header: "Department", width: 22 },
  { key: "office", header: "Branch / office", width: 24 },
  { key: "followUpAt", header: "Follow-up date (UTC)", width: 23 },
  { key: "followUpRemarks", header: "Follow-up remarks", width: 40 },
] as const;

const detailColumns: Record<EnquiryReportType, Array<{ key: string; header: string; width: number }>> = {
  shipping: [
    { key: "customerName", header: "Customer name", width: 28 },
    { key: "company", header: "Company", width: 28 },
    { key: "gstin", header: "GSTIN", width: 20 },
    { key: "email", header: "Email", width: 32 },
    { key: "phone", header: "Phone", width: 20 },
    { key: "service", header: "Service", width: 24 },
    { key: "address", header: "Address", width: 36 },
    { key: "pickupLocation", header: "Pickup location", width: 32 },
    { key: "deliveryLocation", header: "Delivery location", width: 32 },
    { key: "shipmentWeight", header: "Shipment weight", width: 20 },
    { key: "shipmentDimensions", header: "Shipment dimensions", width: 24 },
    { key: "shipmentFrequency", header: "Shipment frequency", width: 24 },
    { key: "monthlyShipmentVolume", header: "Monthly shipment volume", width: 26 },
    { key: "requirements", header: "Message / requirements", width: 48 },
    { key: "source", header: "Submission source", width: 22 },
  ],
  franchise: [
    { key: "name", header: "Applicant name", width: 28 },
    { key: "email", header: "Email", width: 32 },
    { key: "phone", header: "Phone", width: 20 },
    { key: "postalCode", header: "Post code", width: 16 },
    { key: "experienceYears", header: "Courier / logistics experience", width: 30 },
    { key: "interestedInFranchise", header: "Interested in franchise", width: 24 },
    { key: "startTimeline", header: "Start timeline", width: 24 },
    { key: "operatingLocation", header: "Operating location", width: 32 },
    { key: "gstRegistered", header: "GST registered", width: 18 },
    { key: "message", header: "Query", width: 48 },
    { key: "otherFormFields", header: "Other stored form fields", width: 40 },
  ],
  jobs: [
    { key: "jobId", header: "Position ID", width: 38 },
    { key: "jobTitle", header: "Position applying for", width: 32 },
    { key: "fullName", header: "Applicant name", width: 28 },
    { key: "email", header: "Email", width: 32 },
    { key: "phone", header: "Phone", width: 20 },
    { key: "experience", header: "Experience", width: 24 },
    { key: "resumeOriginalName", header: "Resume filename", width: 36 },
    { key: "coverLetter", header: "Cover letter", width: 48 },
    { key: "rejectionReason", header: "Rejection reason", width: 40 },
    { key: "interviewAt", header: "Interview date (UTC)", width: 23 },
    { key: "interviewNotes", header: "Interview notes", width: 40 },
  ],
};

function safeCell(value: unknown): string | number | boolean | Date | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "number" || typeof value === "boolean") return value;
  return String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

function dateCell(value: Date | string | null) {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function applyHeaderStyle(row: ExcelJS.Row) {
  row.height = 28;
  row.font = { bold: true, color: { argb: "FFFFFFFF" } };
  row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF15324B" } };
  row.alignment = { vertical: "middle", wrapText: true };
}

export async function createEnquiryReportWorkbook(
  records: EnquiryReportRecord[],
  filters: EnquiryReportFilters,
  generatedAt = new Date(),
) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Atlant Global India";
  workbook.created = generatedAt;
  workbook.modified = generatedAt;

  const summary = workbook.addWorksheet("Summary");
  summary.columns = [
    { header: "Report detail", key: "label", width: 28 },
    { header: "Value", key: "value", width: 52 },
  ];
  summary.addRows([
    ["Enquiry report", "Atlant Global India · Super Admin"],
    ["Generated at (UTC)", generatedAt],
    ["Date range (UTC)", filters.fromText || filters.toText
      ? `${filters.fromText ?? "Beginning"} to ${filters.toText ?? "Now"}`
      : "All dates"],
    ["Status filter", filters.status ?? "All statuses"],
    ["Selected enquiry types", filters.types.map((type) => enquiryReportTypeLabels[type]).join(", ")],
    ["Total enquiries", records.length],
  ]);
  summary.getRow(1).font = { bold: true, size: 14, color: { argb: "FF15324B" } };
  summary.getRow(3).getCell(2).numFmt = "dd mmm yyyy hh:mm";
  const typeSummaryHeader = summary.addRow(["Enquiry type", "Total"]);
  applyHeaderStyle(typeSummaryHeader);
  for (const type of filters.types) {
    summary.addRow([enquiryReportTypeLabels[type], records.filter((record) => record.type === type).length]);
  }
  summary.views = [{ state: "frozen", ySplit: 1 }];

  for (const type of filters.types) {
    const sheet = workbook.addWorksheet(enquiryReportTypeLabels[type]);
    const columns = [...commonColumns, ...detailColumns[type]];
    sheet.columns = columns.map((column) => ({
      header: column.header,
      key: column.key,
      width: column.width,
    }));
    applyHeaderStyle(sheet.getRow(1));
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.autoFilter = { from: "A1", to: { row: 1, column: columns.length } };
    for (const record of records) {
      if (record.type !== type) continue;
      const rowValues: Record<string, string | number | boolean | Date | null> = {
        id: safeCell(record.id),
        referenceNumber: safeCell(record.referenceNumber),
        enquiryType: enquiryReportTypeLabels[type],
        submittedAt: dateCell(record.submittedAt),
        status: safeCell(record.status),
        assignedStaff: safeCell(record.assignedStaff),
        department: safeCell(record.department),
        office: safeCell(record.office),
        followUpAt: dateCell(record.followUpAt),
        followUpRemarks: safeCell(record.followUpRemarks),
      };
      for (const [key, value] of Object.entries(record.fields)) {
        rowValues[key] = key === "interviewAt"
          ? dateCell(typeof value === "string" || value instanceof Date ? value : null)
          : safeCell(value);
      }
      const row = sheet.addRow(rowValues);
      for (const key of ["submittedAt", "followUpAt", "interviewAt"]) {
        const columnIndex = columns.findIndex((column) => column.key === key);
        if (columnIndex >= 0) row.getCell(columnIndex + 1).numFmt = "dd mmm yyyy hh:mm";
      }
      row.alignment = { vertical: "top", wrapText: true };
    }
  }

  return workbook.xlsx.writeBuffer();
}
