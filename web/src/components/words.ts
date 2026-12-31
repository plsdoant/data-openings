/* Turning stored values into the words shown on screen. */

import type { Job, JobGradWindow, JobPay } from "@/lib/types";

const DAY = 864e5;
const noon = (y: number, m: number, d: number) => new Date(y, m, d, 12).getTime();

export function plural(n: number, one: string, many = one + "s") {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

/** Some feeds leave HTML entities or a Markdown link in the title. */
export function cleanTitle(raw: string): string {
  let t = (raw || "").trim();
  const link = t.match(/^\[(.+)\]\(https?:\/\/[^)]*\)$/);
  if (link) t = link[1];
  return t
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Date-only postings arrive as midnight UTC; read those as a calendar date so
    they don't slip to the evening before. */
export function calendarNoon(ts: number): number {
  const d = new Date(ts * 1000);
  return ts % 86400 === 0
    ? noon(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
    : noon(d.getFullYear(), d.getMonth(), d.getDate());
}

export function daysAgo(ts: number, now = new Date()): number {
  const today = noon(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((today - calendarNoon(ts)) / DAY));
}

export function dayName(days: number): string {
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return new Date(Date.now() - days * DAY).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function longDate(ts: number): string {
  return new Date(calendarNoon(ts)).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function agoWords(ts: number): string {
  const s = Math.max(0, Date.now() / 1000 - ts);
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return plural(Math.floor(s / 3600), "hour") + " ago";
  return plural(Math.floor(s / 86400), "day") + " ago";
}

/** How long a job has been up. Many boards give only the date, so hours are
    said only where the time is known. */
export function postedWords(ts: number): string {
  if (!ts) return "";
  const hours = Math.floor((Date.now() / 1000 - ts) / 3600);
  if (ts % 86400 !== 0 && hours < 24) return hours < 1 ? "just now" : `${plural(hours, "hour")} ago`;
  const days = daysAgo(ts);
  return days ? `${plural(days, "day")} ago` : "today";
}

/** "last night", "yesterday", "9:40 am": when the owner was last here. */
export function sinceWords(ms: number): string {
  const then = new Date(ms);
  const days = daysAgo(ms / 1000 + 0.5);
  if (days === 0) return clock(then);
  if (days === 1) return then.getHours() >= 17 ? "last night" : "yesterday";
  if (days < 7) return then.toLocaleDateString("en-US", { weekday: "long" });
  return then.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function clock(d: Date): string {
  return d
    .toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
    .replace(/\s*([AP])M$/, (_, p) => ` ${p.toLowerCase()}m`);
}

/** "2026-12-25" as "Dec 25", with the year when it isn't this one. */
export function shortDate(iso?: string | null): string {
  const m = (iso || "").match(/^(\d{4})-(\d\d)-(\d\d)/);
  if (!m) return "";
  const d = new Date(+m[1], +m[2] - 1, +m[3], 12);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}),
  });
}

export function fullDate(iso?: string | null): string {
  const m = (iso || "").match(/^(\d{4})-(\d\d)-(\d\d)/);
  if (!m) return "";
  return new Date(+m[1], +m[2] - 1, +m[3], 12).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

export function payWords(pay?: JobPay | null): string {
  if (!pay || (!pay.min && !pay.max)) return "";
  const money = (n: number) =>
    pay.per === "year" || n >= 10000
      ? `$${Math.round(n / 1000)}k`
      : pay.per === "hour" && !Number.isInteger(n)
        ? `$${n.toFixed(2)}`
        : `$${Math.round(n).toLocaleString("en-US")}`;
  const unit = pay.per === "hour" ? "an hour" : `a ${pay.per}`;
  const lo = pay.min || pay.max;
  const hi = pay.max || pay.min;
  return lo === hi ? `${money(lo)} ${unit}` : `${money(lo)} to ${money(hi)} ${unit}`;
}

function month(ym: string): string {
  const m = ym.match(/^(\d{4})-(\d\d)/);
  if (!m) return ym;
  return new Date(+m[1], +m[2] - 1, 15).toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
  });
}

export function gradWords(grad?: JobGradWindow | null): string {
  if (!grad || (!grad.from && !grad.to)) return "";
  if (grad.from && grad.to)
    return grad.from === grad.to
      ? month(grad.from)
      : `${month(grad.from)} to ${month(grad.to)}`;
  return grad.from ? `${month(grad.from)} or later` : `${month(grad.to!)} or earlier`;
}

export function placeWords(job: Pick<Job, "locations">): string {
  const [first, ...rest] = job.locations;
  if (!first) return "";
  // "Boise, ID, United States" says no more than "Boise, ID"
  const short = first
    .replace(/\s+[\u2013\u2014-]\s+/g, ", ")
    .replace(/,\s*(United States( of America)?|USA|US)$/i, "");
  return rest.length ? `${short} and ${rest.length} more` : short;
}

export const MODE_WORDS = {
  remote: "Remote",
  hybrid: "Hybrid",
  onsite: "On site",
} as const;

export function sourceWords(job: Pick<Job, "source" | "board">): string {
  if (job.source === "ats") return job.board || "Company job board";
  if (job.source === "simplify") return "Simplify";
  if (job.source === "vansh") return "Vansh";
  if (job.source === "jobright") return "Jobright";
  return job.source;
}

export function safeUrl(url: string): string | undefined {
  return /^https?:\/\//i.test(url) ? url : undefined;
}
