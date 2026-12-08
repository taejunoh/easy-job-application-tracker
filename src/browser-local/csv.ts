import { isCivilDate, localCivilDate } from "../lib/application-calendar";
import { LOCAL_STATUSES, LOCAL_JOB_TYPES, makeApplication, normalizeJobUrl, type LocalApplicationInput, type LocalStatus } from "./storage/schema";

export const CSV_FIELDS = [
  ["company", "Company"], ["jobTitle", "Job title"], ["url", "Posting URL"],
  ["status", "Status"], ["appliedDate", "Date applied"], ["location", "Location"],
  ["jobType", "Job type"], ["salary", "Salary"], ["notes", "Notes"],
  ["description", "Job description"], ["nextStep", "Next step"], ["nextStepDate", "Next step date"],
] as const;

export const MAX_CSV_BYTES = 4 * 1024 * 1024;
type Field = typeof CSV_FIELDS[number][0];
export type CsvMapping = Partial<Record<Field, number>>;
export type CsvPreview = {
  entries: LocalApplicationInput[];
  rejected: { row: number; reason: string }[];
  filledAppliedDates: number;
};
export type CsvDateOrder = "mdy" | "dmy";

export function parseCsv(source: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let closed = false;
  const input = source.replace(/^\uFEFF/, "");
  function finishField() {
    if (row.length >= 100) throw new Error("Use a CSV with at most 100 columns.");
    row.push(field);
    field = "";
    closed = false;
  }
  function finishRow() {
    finishField();
    if (row.some((value) => value.trim())) rows.push(row);
    if (rows.length > 5001) throw new Error("Use a CSV with at most 5,000 records.");
    row = [];
  }
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (input[i + 1] === '"') { field += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (ch === ",") {
      finishField();
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      finishRow();
    } else if (closed || (ch === '"' && field)) {
      throw new Error("This CSV has an incorrectly quoted field.");
    } else if (ch === '"') {
      quoted = true;
    } else {
      field += ch;
    }
  }
  if (quoted) throw new Error("This CSV has an unclosed quoted field.");
  finishRow();
  return rows;
}

function normalizedHeader(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function suggestMapping(headers: string[]): CsvMapping {
  const aliases: Partial<Record<Field, string[]>> = {
    jobTitle: ["title", "position", "positiontitle", "role", "jobtitle", "jobname"],
    company: ["companyname", "employer", "organization", "org"],
    appliedDate: ["applieddate", "applicationdate", "dateapplied", "appliedon", "applied", "dateofapplication",
      "submitted", "submitteddate", "submittedon"],
    url: ["url", "link", "joburl", "postinglink", "jobposting", "postingurl", "joblink", "applicationlink"],
    location: ["where", "city", "joblocation"],
    status: ["stage", "applicationstatus", "pipelinestage"],
    nextStep: ["followup", "nextaction", "todo"],
    nextStepDate: ["followupdate", "followupon", "nextstepdue", "duedate", "nextactiondate"],
    notes: ["comments", "comment"],
    jobType: ["worktype", "workplace", "workplacetype", "remote", "arrangement"],
    salary: ["compensation", "pay", "salaryrange"],
  };
  return Object.fromEntries(CSV_FIELDS.flatMap(([field, label]) => {
    const names = [normalizedHeader(label), normalizedHeader(field), ...(aliases[field] ?? [])];
    const index = headers.findIndex((header) => names.includes(normalizedHeader(header)));
    return index < 0 ? [] : [[field, index]];
  }));
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10,
  nov: 11, november: 11, dec: 12, december: 12,
};

function civil(year: string | number, month: string | number, day: string | number): string | null {
  const value = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return isCivilDate(value) ? value : null;
}

/** Return a valid YYYY-MM-DD for common spreadsheet date spellings, or null when unparseable or invalid. */
export function normalizeCsvDate(value: string, order: CsvDateOrder): string | null {
  const text = value.trim();
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:T.*)?$/i.exec(text);
  if (match) return civil(match[1], match[2], match[3]);
  match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(text);
  if (match) {
    const first = Number(match[1]);
    const second = Number(match[2]);
    let month = order === "mdy" ? first : second;
    let day = order === "mdy" ? second : first;
    if (month > 12 && day <= 12) [month, day] = [day, month];
    return civil(match[3], month, day);
  }
  match = /^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i.exec(text);
  if (match) {
    const month = MONTHS[match[1].toLowerCase()];
    return month ? civil(match[3], month, match[2]) : null;
  }
  match = /^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]+)\.?,?[\s-]+(\d{4})$/i.exec(text);
  if (match) {
    const month = MONTHS[match[2].toLowerCase()];
    return month ? civil(match[3], month, match[1]) : null;
  }
  return null;
}

const STATUS_SYNONYMS: Record<string, LocalStatus> = Object.fromEntries([
  ...LOCAL_STATUSES.map((status) => [status.toLowerCase(), status] as const),
  ...([
    ["Saved", ["wishlist", "bookmarked", "saved", "interested", "to apply", "not applied", "draft"]],
    ["Applied", ["applied", "submitted", "application sent", "sent", "application submitted", "in review", "under review"]],
    ["Interview", ["interview", "interviewing", "phone screen", "screening", "screen", "onsite", "on-site",
      "technical interview", "final round", "assessment"]],
    ["Offer", ["offer", "offered", "offer received", "accepted", "offer accepted"]],
    ["Rejected", ["rejected", "declined", "not selected", "no offer", "turned down", "closed"]],
  ] as const).flatMap(([status, names]) => names.map((name) => [name, status] as const)),
]);

function foldCell(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Map a spreadsheet status label to a tracker status, or undefined when it is not recognized. */
export function normalizeCsvStatus(value: string): LocalStatus | undefined {
  return STATUS_SYNONYMS[foldCell(value)];
}

const JOB_TYPE_SYNONYMS: Record<string, (typeof LOCAL_JOB_TYPES)[number]> = {
  "on-site": "Onsite", "in office": "Onsite", office: "Onsite", wfh: "Remote", "work from home": "Remote",
};

function csvJobType(value: string) {
  const key = foldCell(value);
  return LOCAL_JOB_TYPES.find((type) => type.toLowerCase() === key) ?? JOB_TYPE_SYNONYMS[key];
}

function shown(value: string): string {
  return value.length > 40 ? `${value.slice(0, 40)}…` : value;
}

type Identity = Pick<LocalApplicationInput, "url" | "company" | "jobTitle">;
export function csvDuplicates(existing: Identity[]) {
  const urls = new Set<string>();
  const names = new Set<string>();
  const namesWithoutUrl = new Set<string>();
  function identity(entry: Identity) {
    return {
      url: entry.url ? normalizeJobUrl(entry.url) : "",
      name: JSON.stringify([entry.company.trim().toLowerCase(), entry.jobTitle.trim().toLowerCase()]),
    };
  }
  function add(entry: Identity) {
    const { url, name } = identity(entry);
    names.add(name);
    if (url) urls.add(url);
    else namesWithoutUrl.add(name);
  }
  existing.forEach(add);
  return {
    add,
    has(entry: Identity) {
      const { url, name } = identity(entry);
      return url ? urls.has(url) || namesWithoutUrl.has(name) : names.has(name);
    },
  };
}

export function previewCsv(
  rows: string[][],
  mapping: CsvMapping,
  existing: Identity[],
  options: { dateOrder?: CsvDateOrder; today?: string } = {},
): CsvPreview {
  const dateOrder = options.dateOrder ?? "mdy";
  const today = options.today ?? localCivilDate(new Date());
  const entries: LocalApplicationInput[] = [];
  const rejected: CsvPreview["rejected"] = [];
  const seen = csvDuplicates(existing);
  let filledAppliedDates = 0;
  rows.slice(1).forEach((row, index) => {
    const get = (field: Field) => row[mapping[field] ?? -1]?.trim() ?? "";
    const company = get("company");
    const jobTitle = get("jobTitle");
    const url = get("url");
    const rawDate = get("appliedDate");
    const rawNextDate = get("nextStepDate");
    const date = rawDate ? normalizeCsvDate(rawDate, dateOrder) : "";
    const nextDate = rawNextDate ? normalizeCsvDate(rawNextDate, dateOrder) : "";
    const rawStatus = get("status");
    const status = rawStatus ? normalizeCsvStatus(rawStatus) : rawDate ? "Applied" : "Saved";
    const rawType = get("jobType");
    const jobType = csvJobType(rawType);
    const fillsDate = status !== undefined && status !== "Saved" && !rawDate;
    let reason = "";
    if (!company || !jobTitle) reason = "Company and job title are required.";
    else if (!status) reason = `Unknown status "${shown(rawStatus)}".`;
    else if (rawType && !jobType) reason = `Unknown job type "${shown(rawType)}".`;
    else if (date === null) reason = `Unrecognized date "${shown(rawDate)}".`;
    else if (nextDate === null) reason = `Unrecognized date "${shown(rawNextDate)}".`;
    const entry: LocalApplicationInput = {
      company, jobTitle, url, status, appliedDate: status === "Saved" ? null : fillsDate ? today : date,
      jobType: jobType ?? null, nextStepDate: nextDate || null,
      description: get("description") || null, notes: get("notes") || null,
      location: get("location") || null, salary: get("salary") || null,
      nextStep: get("nextStep") || null,
    };
    if (!reason) {
      try {
        const validated = makeApplication(entry);
        if (seen.has(validated)) reason = "Duplicate record.";
        else seen.add(validated);
      } catch (failure) {
        reason = failure instanceof Error ? failure.message : "Invalid application fields.";
      }
    }
    if (reason) {
      rejected.push({ row: index + 2, reason });
    } else {
      entries.push(entry);
      if (fillsDate) filledAppliedDates++;
    }
  });
  return { entries, rejected, filledAppliedDates };
}

export function exportCsv(records: LocalApplicationInput[]): string {
  function cell(value: string) {
    const safe = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  const headers = CSV_FIELDS.map(([, label]) => cell(label));
  const rows = records.map((record) => CSV_FIELDS.map(([field]) => {
    const value = field === "appliedDate" ? record.appliedDate?.slice(0, 10) : record[field];
    return cell(String(value ?? ""));
  }));
  return [headers, ...rows].map((row) => row.join(",")).join("\r\n") + "\r\n";
}
