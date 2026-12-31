import {
  APPLICATION_STATUSES,
  type ApplicationStatus,
  type Job,
  type JobDetails,
  type JobGradWindow,
  type JobPay,
} from "./types";

const CO_SUFFIXES =
  /\b(inc|llc|ltd|corp|corporation|co|company|group|holdings|technologies|technology|usa|us|the)\b/g;
const SEASON_RE = /\b(summer|fall|autumn|winter|spring)\b|\b20\d\d\b|\bfy\d\d\b/g;
const REQ_TOKEN_RE = /\b[a-z]?\d{4,}\b/g;

export function normText(s: string, extra?: (x: string) => string): string {
  let out = (s || "")
    .toLowerCase()
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/&/g, " and ");
  if (extra) out = extra(out);
  return out
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** Matches Python _company_key(name) in job_bot.py */
export function companyKey(name: string): string {
  const cleaned = normText(name, (s) => s.replace(CO_SUFFIXES, " ")).replace(
    /\s+/g,
    ""
  );
  return cleaned || normText(name).replace(/\s+/g, "") || "unknown";
}

export function normalizeRoleKey(title: string): string {
  return normText(title, (s) =>
    s.replace(SEASON_RE, " ").replace(REQ_TOKEN_RE, " ")
  )
    .replace(/\binternships?\b/g, "intern")
    .replace(/\b(co op|coop)\b/g, "intern");
}

export function isUnnamedRole(role: string): boolean {
  const low = (role || "").trim().toLowerCase();
  return (
    !low ||
    low.includes("not named") ||
    low === "internship" ||
    low === "intern" ||
    low === "unknown"
  );
}

export function normalizeStatus(raw?: string | null): ApplicationStatus {
  const val = (raw || "").trim();
  if (!val) return "Waiting response";
  const exact = APPLICATION_STATUSES.find(
    (s) => s.toLowerCase() === val.toLowerCase()
  );
  if (exact) return exact;

  const low = val.toLowerCase();
  if (low.includes("saved") || low.includes("watch") || low.includes("bookmark"))
    return "Saved";
  if (
    low.includes("oa") ||
    low.includes("assess") ||
    low.includes("hackerrank") ||
    low.includes("codesignal") ||
    low.includes("hirevue")
  )
    return "Assessment";
  if (low.includes("interview") || low.includes("screen") || low.includes("phone"))
    return "Interviewing";
  if (low.includes("offer") || low.includes("accepted")) return "Offer";
  if (low.includes("reject") || low.includes("declined") || low.includes("closed"))
    return "Rejected";
  if (low.includes("withdraw")) return "Withdrawn";
  if (low.includes("no response") || low.includes("ghost")) return "No response";
  if (low.includes("wait") || low.includes("applied") || low.includes("pending"))
    return "Waiting response";
  return "Waiting response";
}

export function parsePostingLink(
  rawUrl: string,
  title = ""
): {
  canonicalUrl: string;
  source: string;
  reqId: string;
} {
  let s = (rawUrl || "").trim();
  if (!s) return { canonicalUrl: "", source: "manual", reqId: "" };
  if (!/^https?:\/\//i.test(s)) s = "https://" + s;

  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return { canonicalUrl: rawUrl.trim(), source: "manual", reqId: "" };
  }

  const host = u.hostname.toLowerCase();
  let source = "company";
  let reqId = "";
  let canonicalUrl = u.href;

  if (host.endsWith("linkedin.com")) {
    source = "linkedin";
    const m = u.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d+)/);
    const id = m ? m[1] : u.searchParams.get("currentJobId") || "";
    if (id && /^\d+$/.test(id)) {
      reqId = id;
      canonicalUrl = `https://www.linkedin.com/jobs/view/${id}/`;
    }
  } else if (host.endsWith("joinhandshake.com")) {
    source = "handshake";
    const m = u.pathname.match(/\/(?:jobs|job-search)\/(\d+)/);
    if (m) reqId = m[1];
  } else if (
    host.endsWith("myworkdayjobs.com") ||
    host.endsWith("myworkdaysite.com")
  ) {
    source = "ats";
    const m = u.pathname.match(/\/job\/[^/]+\/[^/?#]*?_([A-Za-z0-9-]+?)(?:-\d+)?$/);
    if (m) reqId = m[1];
  } else if (host.endsWith("greenhouse.io") || u.searchParams.has("gh_jid")) {
    source = "ats";
    const m = u.pathname.match(/\/jobs\/(\d+)/);
    reqId = m ? m[1] : u.searchParams.get("gh_jid") || "";
  } else if (host.endsWith("smartrecruiters.com")) {
    source = "ats";
    const m = u.pathname.match(/\/[^/]+\/(\d+)/);
    if (m) reqId = m[1];
  } else if (host.endsWith("lever.co") || host.endsWith("ashbyhq.com")) {
    source = "ats";
  } else if (host.endsWith("oraclecloud.com")) {
    source = "ats";
    const m = u.pathname.match(/\/(?:requisitions\/preview|job)\/(\d+)/);
    if (m) reqId = m[1];
  }

  if (!reqId && title) {
    const tm = title.match(/\b((?:JR|REQ|R)-?\d{4,})\b/i);
    if (tm) reqId = tm[1];
  }

  return { canonicalUrl, source, reqId };
}

export type RoleCategory =
  | "analyst"
  | "science"
  | "bi"
  | "engineering"
  | "other";

export function roleCategoryOf(title: string): RoleCategory {
  const t = (title || "").toLowerCase();
  if (/data scien|scientist|decision scien|applied scien/.test(t)) return "science";
  if (
    /data engineer|analytics engineer|data platform|\betl\b|pipeline|warehouse/.test(
      t
    )
  )
    return "engineering";
  if (
    /business intelligence|\bbi\b|power bi|business analy|reporting|insights/.test(
      t
    )
  )
    return "bi";
  if (/analy/.test(t) || /\bdata\b/.test(t)) return "analyst";
  return "other";
}

export const STATE_NAMES: Record<string, string> = {
  AL: "Alabama",
  AK: "Alaska",
  AZ: "Arizona",
  AR: "Arkansas",
  CA: "California",
  CO: "Colorado",
  CT: "Connecticut",
  DE: "Delaware",
  DC: "Washington, DC",
  FL: "Florida",
  GA: "Georgia",
  HI: "Hawaii",
  ID: "Idaho",
  IL: "Illinois",
  IN: "Indiana",
  IA: "Iowa",
  KS: "Kansas",
  KY: "Kentucky",
  LA: "Louisiana",
  ME: "Maine",
  MD: "Maryland",
  MA: "Massachusetts",
  MI: "Michigan",
  MN: "Minnesota",
  MS: "Mississippi",
  MO: "Missouri",
  MT: "Montana",
  NE: "Nebraska",
  NV: "Nevada",
  NH: "New Hampshire",
  NJ: "New Jersey",
  NM: "New Mexico",
  NY: "New York",
  NC: "North Carolina",
  ND: "North Dakota",
  OH: "Ohio",
  OK: "Oklahoma",
  OR: "Oregon",
  PA: "Pennsylvania",
  RI: "Rhode Island",
  SC: "South Carolina",
  SD: "South Dakota",
  TN: "Tennessee",
  TX: "Texas",
  UT: "Utah",
  VT: "Vermont",
  VA: "Virginia",
  WA: "Washington",
  WV: "West Virginia",
  WI: "Wisconsin",
  WY: "Wyoming",
};

const STATE_RE =
  /\b(A[LKZR]|C[AOT]|DE|DC|FL|GA|HI|I[DLNA]|K[SY]|LA|M[EDAINSOT]|N[EVHJMYCD]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[TA]|W[AVIY])\b/g;

const METRO_STATE: [RegExp, string][] = [
  [/\bnyc\b|new york city|manhattan|brooklyn/i, "NY"],
  [
    /san francisco|bay area|palo alto|mountain view|sunnyvale|santa clara|cupertino|san jose|los angeles|san diego/i,
    "CA",
  ],
  [/\bseattle\b|redmond|bellevue/i, "WA"],
  [/\bboston\b|cambridge/i, "MA"],
  [/\bchicago\b/i, "IL"],
  [/\baustin\b|\bdallas\b|\bhouston\b/i, "TX"],
  [/\batlanta\b/i, "GA"],
  [/\bdenver\b/i, "CO"],
  [/\bmiami\b|\borlando\b|\btampa\b/i, "FL"],
  [/philadelphia|pittsburgh/i, "PA"],
  [/\bphoenix\b/i, "AZ"],
  [/mclean|reston|arlington/i, "VA"],
  [/bethesda/i, "MD"],
];

export function regionsOf(locations: string[]): string[] {
  const out = new Set<string>();
  for (const loc of locations || []) {
    if (/remote/i.test(loc)) out.add("Remote");
    const codes = loc.match(STATE_RE);
    if (codes) {
      codes.forEach((c) => {
        if (STATE_NAMES[c]) out.add(STATE_NAMES[c]);
      });
    } else {
      for (const [re, st] of METRO_STATE) {
        if (re.test(loc)) {
          out.add(STATE_NAMES[st]);
          break;
        }
      }
    }
  }
  if (!out.size) out.add("United States");
  return [...out];
}

export function workModeOf(job: Job): "remote" | "hybrid" | "onsite" | null {
  if (job.details?.mode) return job.details.mode;
  const locStr = (job.locations || []).join(" ").toLowerCase();
  if (/\bhybrid\b/.test(locStr)) return "hybrid";
  if (/\bremote\b/.test(locStr)) return "remote";
  return null;
}

export function isGradOnly(job: Job): boolean {
  const degs = job.details?.degrees?.length
    ? job.details.degrees
    : job.degrees || [];
  const t = (job.title || "").toLowerCase();
  if (/\bundergrad|\bbachelor/.test(t)) return false;
  if (/\bmaster'?s\b|\bmba\b|\bph\.?d|\bgraduate (student|intern)/.test(t))
    return true;
  if (!degs.length) return false;
  const acceptsUndergrad = degs.some((d) => /bachelor|associate/i.test(d));
  return !acceptsUndergrad;
}

export function hasWorkAuthRestriction(job: Job): boolean {
  const d: JobDetails | null = job.details;
  if (d?.citizenship || d?.clearance || d?.sponsorship === "no") return true;
  if (
    job.sponsorship &&
    /does not offer|no sponsor|u\.?s\.? citizen/i.test(job.sponsorship)
  ) {
    return true;
  }
  const t = (job.title || "").toLowerCase();
  return /clearance|ts\/sci|\bu\.?s\.? citizen/.test(t);
}

export function formatPay(pay?: JobPay | null): string | null {
  if (!pay || (!pay.min && !pay.max)) return null;
  const unit =
    pay.per === "hour"
      ? "/hr"
      : pay.per === "month"
        ? "/mo"
        : pay.per === "week"
          ? "/wk"
          : "/yr";
  const fmt = (n: number) => {
    if (pay.per === "year" || n >= 10000) {
      return `$${Math.round(n / 1000)}k`;
    }
    if (pay.per === "hour") {
      return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`;
    }
    return `$${Math.round(n).toLocaleString()}`;
  };
  if (pay.min === pay.max || !pay.max) return `${fmt(pay.min)}${unit}`;
  return `${fmt(pay.min)}–${fmt(pay.max)}${unit}`;
}

export function hourlyEquivalent(pay?: JobPay | null): number {
  if (!pay) return 0;
  const mid = ((pay.min || pay.max) + (pay.max || pay.min)) / 2;
  if (pay.per === "hour") return mid;
  if (pay.per === "week") return mid / 40;
  if (pay.per === "month") return mid / 173.33;
  if (pay.per === "year") return mid / 2080;
  return 0;
}

export function formatGradWindow(grad?: JobGradWindow | null): string | null {
  if (!grad || (!grad.from && !grad.to)) return null;
  if (grad.from && grad.to) {
    if (grad.from === grad.to) return `Grad ${grad.from}`;
    return `Grad ${grad.from} → ${grad.to}`;
  }
  if (grad.from) return `Grad ≥ ${grad.from}`;
  return `Grad ≤ ${grad.to}`;
}

export function shortAgo(tsSeconds?: number | null): string {
  if (!tsSeconds) return "—";
  const s = Math.max(0, Date.now() / 1000 - tsSeconds);
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

export function timeAgo(tsSeconds?: number | null): string {
  if (!tsSeconds) return "unknown";
  const s = Date.now() / 1000 - tsSeconds;
  if (s < 300) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  const d = Math.floor(s / 86400);
  if (d < 14) return `${d}d ago`;
  return `${Math.floor(d / 7)}w ago`;
}

export function formatTsDate(tsSeconds?: number | null): string {
  if (!tsSeconds) return "Unknown";
  return new Date(tsSeconds * 1000).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function sourceLabel(job: Pick<Job, "source" | "board">): string {
  if (job.source === "ats") return job.board ? job.board : "Direct ATS";
  if (job.source === "simplify") return "Simplify";
  if (job.source === "vansh") return "Vansh";
  if (job.source === "jobright") return "Jobright";
  return job.source;
}
