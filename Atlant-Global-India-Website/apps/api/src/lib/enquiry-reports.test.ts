import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import {
  createEnquiryReportWorkbook,
  matchesEnquiryReportFilters,
  parseEnquiryReportFilters,
  type EnquiryReportRecord,
} from "./enquiry-reports.ts";

const reportRecord: EnquiryReportRecord = {
  id: "quote-1",
  referenceNumber: "AGI-Q-2026-001",
  type: "shipping",
  submittedAt: "2026-01-15T12:30:00.000Z",
  status: "New",
  assignedStaff: "A. Staff",
  department: "Sales",
  office: "Chennai",
  followUpAt: "2026-01-18T10:00:00.000Z",
  followUpRemarks: "Call after quote",
  fields: {
    customerName: "Atlant Foods",
    email: "buyer@example.test",
    phone: "+91 9876543210",
    requirements: "Weekly freight",
  },
};

test("validates report types, real calendar dates, and date order", () => {
  assert.equal(parseEnquiryReportFilters({
    types: "shipping,jobs",
    from: "2026-01-01",
    to: "2026-01-31",
  }).success, true);
  assert.equal(parseEnquiryReportFilters({ types: "contact", }).success, false);
  assert.equal(parseEnquiryReportFilters({ types: "shipping", from: "2026-02-30" }).success, false);
  assert.equal(parseEnquiryReportFilters({
    types: "shipping",
    from: "2026-02-02",
    to: "2026-02-01",
  }).success, false);
});

test("applies selected types, inclusive date boundaries, and exact statuses", () => {
  const parsed = parseEnquiryReportFilters({
    types: "shipping",
    from: "2026-01-15",
    to: "2026-01-15",
    status: "New",
  });
  assert.equal(parsed.success, true);
  if (!parsed.success) return;

  assert.equal(matchesEnquiryReportFilters(reportRecord, parsed.data), true);
  assert.equal(matchesEnquiryReportFilters({ ...reportRecord, status: "Contacted" }, parsed.data), false);
  assert.equal(matchesEnquiryReportFilters({ ...reportRecord, type: "franchise" }, parsed.data), false);
  assert.equal(matchesEnquiryReportFilters({
    ...reportRecord,
    submittedAt: "2026-01-16T00:00:00.000Z",
  }, parsed.data), false);
});

test("builds a formatted workbook with a summary and one worksheet per selected category", async () => {
  const parsed = parseEnquiryReportFilters({
    types: "shipping,franchise,jobs",
    from: "2026-01-01",
    to: "2026-01-31",
  });
  assert.equal(parsed.success, true);
  if (!parsed.success) return;
  const franchiseRecord: EnquiryReportRecord = {
    ...reportRecord,
    id: "franchise-2",
    referenceNumber: null,
    type: "franchise",
    status: "Under Review",
    submittedAt: "2026-01-16T08:00:00.000Z",
    fields: {
      name: "R. Applicant",
      email: "applicant@example.test",
      phone: "+91 9876543211",
      postalCode: "600001",
      experienceYears: "3 years",
      interestedInFranchise: "Yes",
      startTimeline: "Within 1 month",
      operatingLocation: "Chennai",
      gstRegistered: "Yes",
      message: "Interested in a franchise",
      otherFormFields: null,
    },
  };
  const jobRecord: EnquiryReportRecord = {
    ...reportRecord,
    id: "job-3",
    referenceNumber: "AGI-TA-2026-000003",
    type: "jobs",
    status: "shortlisted",
    submittedAt: "2026-01-17T09:00:00.000Z",
    followUpAt: null,
    followUpRemarks: null,
    fields: {
      jobId: "job-position-id",
      jobTitle: "Operations Coordinator",
      fullName: "J. Applicant",
      email: "job@example.test",
      phone: "+91 9876543212",
      experience: "5 years",
      resumeOriginalName: "applicant-resume.pdf",
      coverLetter: "I am interested in this role.",
      rejectionReason: null,
      interviewAt: new Date("2026-01-21T11:00:00.000Z"),
      interviewNotes: "Initial interview",
    },
  };
  const data = await createEnquiryReportWorkbook(
    [reportRecord, franchiseRecord, jobRecord],
    parsed.data,
    new Date("2026-02-01T00:00:00.000Z"),
  );
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(data));

  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), [
    "Summary", "Shipping Quotes", "Franchise Applications", "Job Applications",
  ]);
  const summary = workbook.getWorksheet("Summary");
  assert.equal(summary?.getCell("B7").value, 3);
  assert.equal(summary?.getCell("B9").value, 1);
  assert.equal(summary?.getCell("B10").value, 1);
  assert.equal(summary?.getCell("B11").value, 1);

  const shipping = workbook.getWorksheet("Shipping Quotes");
  assert.equal(shipping?.getCell("A2").value, "quote-1");
  assert.equal(shipping?.getCell("B2").value, "AGI-Q-2026-001");
  assert.equal(shipping?.getCell("C2").value, "Shipping Quotes");
  assert.equal(shipping?.getCell("D2").value instanceof Date, true);
  assert.equal(shipping?.getCell("D2").numFmt, "dd mmm yyyy hh:mm");
  assert.equal(shipping?.getCell("K2").value, "Atlant Foods");
  assert.equal(shipping?.getCell("F2").value, "A. Staff");
  assert.equal(shipping?.getCell("J2").value, "Call after quote");

  const franchise = workbook.getWorksheet("Franchise Applications");
  assert.equal(franchise?.getCell("A2").value, "franchise-2");
  assert.equal(franchise?.getCell("K2").value, "R. Applicant");
  assert.equal(franchise?.getCell("N2").value, "600001");
  assert.equal(franchise?.getCell("T2").value, "Interested in a franchise");

  const jobs = workbook.getWorksheet("Job Applications");
  assert.equal(jobs?.getCell("A2").value, "job-3");
  assert.equal(jobs?.getCell("L2").value, "Operations Coordinator");
  assert.equal(jobs?.getCell("Q2").value, "applicant-resume.pdf");
  assert.equal(jobs?.getCell("T2").value instanceof Date, true);
  assert.equal(jobs?.getRow(1).values?.includes("Resume data"), false);
});

test("empty reports retain selected sheets without fabricating enquiry rows", async () => {
  const parsed = parseEnquiryReportFilters({ types: "jobs" });
  assert.equal(parsed.success, true);
  if (!parsed.success) return;
  const data = await createEnquiryReportWorkbook([], parsed.data);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(data));

  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), ["Summary", "Job Applications"]);
  assert.equal(workbook.getWorksheet("Summary")?.getCell("B7").value, 0);
  assert.equal(workbook.getWorksheet("Job Applications")?.rowCount, 1);
});
