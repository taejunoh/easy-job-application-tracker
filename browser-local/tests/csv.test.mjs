import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, test } from "node:test";
import { IDBFactory } from "fake-indexeddb";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
const { parseCsv, suggestMapping, previewCsv, exportCsv, normalizeCsvDate, normalizeCsvStatus } = await vite.ssrLoadModule("../src/browser-local/csv.ts");
const { createLocalTrackerStorage } = await vite.ssrLoadModule("../src/browser-local/storage/index.ts");
after(() => vite.close());

test("imports the published CSV template with automatic column mapping", async () => {
  const file = new URL("../../docs/templates/applications.csv", import.meta.url);
  const rows = parseCsv(await readFile(file, "utf8"));
  const preview = previewCsv(rows, suggestMapping(rows[0]), []);
  assert.deepEqual(preview.rejected, []);
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: new IDBFactory() });
  const storage = createLocalTrackerStorage();
  assert.equal(await storage.importApplications(preview.entries), 1);
  const [job] = await storage.listApplications();
  assert.equal(job.company, "Example Studio");
  assert.equal(job.jobTitle, "Product Designer");
  assert.equal(job.status, "Applied");
  assert.equal(job.appliedDate, "2026-03-12T00:00:00.000Z");
  assert.equal(job.url, "https://example.com/jobs/designer");
});

test("previews a mapped spreadsheet, preserving quoted text and reporting skipped records", () => {
  const rows = parseCsv('\uFEFFRole,Employer,Link,Notes\r\nEngineer,Acme,https://example.com/1,"Hello, ""there""\nAgain"\r\nEngineer,Acme,https://example.com/1/\r\n,Acme,\r\nDesigner,Studio,https://user:pass@example.test/');
  const preview = previewCsv(rows, suggestMapping(rows[0]), []);
  assert.equal(preview.entries.length, 1);
  assert.equal(preview.entries[0].notes, 'Hello, "there"\nAgain');
  assert.equal(preview.entries[0].status, "Saved");
  assert.deepEqual(preview.rejected.map(({ row }) => row), [3, 4, 5]);
  assert.throws(() => parseCsv('Company,Title\n"unfinished'), /unclosed/);
});

test("adds records atomically and rechecks duplicate identities in the storage transaction", async () => {
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: new IDBFactory() });
  const storage = createLocalTrackerStorage();
  const job = { company: "Acme", jobTitle: "Tester", url: "https://example.com/job", status: "Saved", appliedDate: null };
  const future = { company: "Future", jobTitle: "Designer", url: "", status: "Saved", appliedDate: null };
  const rows = parseCsv(exportCsv([job, future]));
  const preview = previewCsv(rows, suggestMapping(rows[0]), []);
  assert.equal(preview.entries.length, 2);
  assert.deepEqual(await storage.listApplications(), []);
  await storage.createApplication(job);
  assert.equal(await storage.importApplications(preview.entries), 1);
  assert.deepEqual((await storage.listApplications()).map(({ company }) => company).sort(), ["Acme", "Future"]);
  await assert.rejects(storage.importApplications([{ ...future, company: "Another" }, { ...job, company: "" }]));
  assert.equal((await storage.listApplications()).length, 2);
});

test("quotes and neutralizes formula cells when exporting", () => {
  const rows = parseCsv(exportCsv([{ company: '=SUM(1,2)', jobTitle: 'Research "Lead"', url: "" }]));
  assert.equal(rows[1][0], "'=SUM(1,2)");
  assert.equal(rows[1][1], 'Research "Lead"');
});

test("matches the company and title when either record lacks a URL", () => {
  const rows = parseCsv("Company,Job title,Posting URL\nACME,Engineer,https://example.com/new");
  const existing = [{ company: "Acme", jobTitle: "Engineer", url: "" }];
  assert.deepEqual(previewCsv(rows, suggestMapping(rows[0]), existing).rejected, [{ row: 2, reason: "Duplicate record." }]);
});

test("maps common spreadsheet headers from other trackers", () => {
  const mapping = suggestMapping(["Job Title", "Organization", "Applied On", "Where", "Stage", "Follow-up Date", "Comments", "Work Type", "Compensation", "Job Posting"]);
  assert.deepEqual(mapping, { jobTitle: 0, company: 1, appliedDate: 2, location: 3, status: 4, nextStepDate: 5, notes: 6, jobType: 7, salary: 8, url: 9 });
  assert.equal(suggestMapping(["Company", "Date applied", "Applied"]).appliedDate, 1);
});

test("normalizes dates from common spreadsheet formats", () => {
  for (const value of ["2026-11-28", "2026/11/28", "2026.11.28", "2026-11-28T09:00:00Z", "2026-11-28T09:00:00+09:00",
    "Nov 28, 2026", "November 28 2026", "28 Nov 2026", "28-Nov-2026", "nov 28 2026", "NOV. 28, 2026"]) {
    assert.equal(normalizeCsvDate(value, "mdy"), "2026-11-28", value);
  }
  assert.equal(normalizeCsvDate("11/28/2026", "mdy"), "2026-11-28");
  assert.equal(normalizeCsvDate("11.28.2026", "mdy"), "2026-11-28");
  assert.equal(normalizeCsvDate("11-28-2026", "mdy"), "2026-11-28");
  assert.equal(normalizeCsvDate("1/2/2026", "mdy"), "2026-01-02");
  assert.equal(normalizeCsvDate("1/2/2026", "dmy"), "2026-02-01");
  assert.equal(normalizeCsvDate("28/11/2026", "dmy"), "2026-11-28");
  assert.equal(normalizeCsvDate("28/11/2026", "mdy"), "2026-11-28");
  assert.equal(normalizeCsvDate("11/28/2026", "dmy"), "2026-11-28");
});

test("rejects ambiguous, two-digit-year, and invalid dates", () => {
  for (const value of ["11/28/26", "13/45/2026", "30/30/2026", "02/30/2026", "2026-02-30", "Foo 28, 2026", "Nov 31, 2026", "yesterday", "2026-13-01"]) {
    assert.equal(normalizeCsvDate(value, "mdy"), null, value);
  }
});

test("maps status synonyms and leaves unknown labels unrecognized", () => {
  assert.equal(normalizeCsvStatus("Offered"), "Offer");
  assert.equal(normalizeCsvStatus("  PHONE   screen "), "Interview");
  assert.equal(normalizeCsvStatus("Wishlist"), "Saved");
  assert.equal(normalizeCsvStatus("Under review"), "Applied");
  assert.equal(normalizeCsvStatus("Not selected"), "Rejected");
  assert.equal(normalizeCsvStatus("rejected"), "Rejected");
  for (const value of ["Ghosted", "Withdrawn", "No response"]) assert.equal(normalizeCsvStatus(value), undefined);
});

test("imports forgiving rows and explains rejections with the offending value", () => {
  const rows = parseCsv([
    "Company,Title,Stage,Applied On,Work Type,Follow-up Date",
    "Acme,Engineer,Offered,28 Nov 2026,wfh,12/01/2026",
    "Beta,Designer,Ghosted,,,",
    "Gamma,Writer,Applied,13/45/2026,,",
    "Delta,Analyst,Applied,2026-11-02,Freelance,",
    "Echo,Manager,Interview,,On-site,",
    "Foxtrot,Lead,,,,",
  ].join("\n"));
  const preview = previewCsv(rows, suggestMapping(rows[0]), [], { today: "2026-12-08" });
  assert.deepEqual(preview.entries.map(({ company, status, appliedDate, jobType, nextStepDate }) => [company, status, appliedDate, jobType, nextStepDate]), [
    ["Acme", "Offer", "2026-11-28", "Remote", "2026-12-01"],
    ["Echo", "Interview", "2026-12-08", "Onsite", null],
    ["Foxtrot", "Saved", null, null, null],
  ]);
  assert.deepEqual(preview.rejected, [
    { row: 3, reason: 'Unknown status "Ghosted".' },
    { row: 4, reason: 'Unrecognized date "13/45/2026".' },
    { row: 5, reason: 'Unknown job type "Freelance".' },
  ]);
  assert.equal(preview.filledAppliedDates, 1);
});

test("honors day-first date order and counts filled applied dates", () => {
  const rows = parseCsv("Company,Title,Date applied,Status\nAcme,Engineer,03/04/2026,\nBeta,Designer,,Applied\nGamma,Writer,,Saved");
  const mdy = previewCsv(rows, suggestMapping(rows[0]), [], { today: "2026-12-08" });
  const dmy = previewCsv(rows, suggestMapping(rows[0]), [], { dateOrder: "dmy", today: "2026-12-08" });
  assert.equal(mdy.entries[0].appliedDate, "2026-03-04");
  assert.equal(dmy.entries[0].appliedDate, "2026-04-03");
  assert.equal(dmy.entries[1].appliedDate, "2026-12-08");
  assert.equal(dmy.filledAppliedDates, 1);
  assert.equal(dmy.entries[2].appliedDate, null);
  assert.equal(previewCsv(rows, suggestMapping(rows[0]), []).rejected.length, 0);
});

test("truncates long offending values in rejection reasons", () => {
  const rows = parseCsv(`Company,Title,Status\nAcme,Engineer,${"x".repeat(60)}`);
  const [{ reason }] = previewCsv(rows, suggestMapping(rows[0]), []).rejected;
  assert.equal(reason, `Unknown status "${"x".repeat(40)}…".`);
});
