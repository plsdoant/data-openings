import { type Application, type ApplicationStatus } from "./types";
import { normalizeStatus, todayISO } from "./utils";

export interface ParsedSheetRow {
  company: string;
  role: string;
  req_id: string;
  status: ApplicationStatus;
  applied_date: string;
  last_update: string;
  latest_email: string;
  notes: string;
  job_url: string;
}

/** RFC-4180 compliant CSV parser handling quoted newlines and escaped quotes. */
export function parseCsvMatrix(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(field);
        field = "";
      } else if (ch === "\r") {
        if (src[i + 1] === "\n") i++;
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
      } else if (ch === "\n") {
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
      } else {
        field += ch;
      }
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

function normalizeDate(raw: string, fallback: string): string {
  const s = (raw || "").trim();
  if (!s) return fallback;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return fallback;
}

export function parseSheetApplicationsCsv(csvText: string): ParsedSheetRow[] {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length < 2) return [];

  const headers = matrix[0].map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) =>
    headers.findIndex((h) => names.includes(h));

  const idxCompany = col("company", "company name", "employer");
  const idxRole = col("role", "title", "job title", "position");
  const idxReq = col("req id", "req_id", "requisition id", "job id", "req");
  const idxStatus = col("status", "stage");
  const idxApplied = col("applied", "applied date", "date applied", "date");
  const idxUpdated = col("last update", "last_update", "updated", "last updated");
  const idxEmail = col("latest email", "latest_email", "email", "email link", "thread");
  const idxNotes = col("notes", "note", "comments");
  const idxUrl = col("job url", "job_url", "url", "link", "posting");

  if (idxCompany === -1) {
    throw new Error(
      `CSV header must contain a "Company" column (found: ${matrix[0].join(", ")})`
    );
  }

  const today = todayISO();
  const out: ParsedSheetRow[] = [];

  for (let r = 1; r < matrix.length; r++) {
    const cells = matrix[r];
    const get = (idx: number) => (idx >= 0 ? (cells[idx] || "").trim() : "");
    const company = get(idxCompany);
    if (!company) continue;

    const role = get(idxRole) || "(role not named in email)";
    const applied_date = normalizeDate(get(idxApplied), today);
    const last_update = normalizeDate(get(idxUpdated), applied_date);

    out.push({
      company,
      role,
      req_id: get(idxReq),
      status: normalizeStatus(get(idxStatus)),
      applied_date,
      last_update,
      latest_email: get(idxEmail),
      notes: get(idxNotes),
      job_url: get(idxUrl),
    });
  }

  return out;
}

export function extractGoogleSheetCsvUrl(input: string): string | null {
  const trimmed = (input || "").trim();
  if (!trimmed) return null;

  // Raw sheet ID
  if (/^[a-zA-Z0-9-_]{25,60}$/.test(trimmed)) {
    return `https://docs.google.com/spreadsheets/d/${trimmed}/export?format=csv`;
  }

  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (!match) return null;
  const sheetId = match[1];
  const gidMatch = trimmed.match(/[?#&]gid=(\d+)/);
  const gidParam = gidMatch ? `&gid=${gidMatch[1]}` : "";
  return `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv${gidParam}`;
}

function escCsv(val: string): string {
  const s = val ?? "";
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function serializeApplicationsCsv(apps: Application[]): string {
  const header = [
    "Company",
    "Role",
    "Req ID",
    "Status",
    "Applied",
    "Last update",
    "Latest email",
    "Notes",
    "Job URL",
  ];
  const lines = [header.join(",")];
  for (const a of apps) {
    lines.push(
      [
        a.company,
        a.role,
        a.req_id || "",
        a.status,
        a.applied_date || "",
        a.last_update || "",
        a.latest_email || "",
        a.notes || "",
        a.job_url || "",
      ]
        .map(escCsv)
        .join(",")
    );
  }
  return lines.join("\n");
}
