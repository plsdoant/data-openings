import type { Application, ApplicationStatus } from "@/lib/types";

export const CLOSED: ApplicationStatus[] = ["No response", "Rejected", "Withdrawn"];
export const isClosed = (a: Pick<Application, "status">) => CLOSED.includes(a.status);

export type Filter = "active" | "all" | ApplicationStatus;

const DAY = 864e5;
const at = (iso: string) => Date.parse(iso.slice(0, 10) + "T12:00:00");

export function daysBetween(from: string, to: string | number): number {
  const b = typeof to === "number" ? to : at(to);
  const n = Math.round((b - at(from)) / DAY);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

/** Days it waited for an answer, or has been waiting so far. */
export function waited(a: Application, now: number): number {
  return a.status === "Rejected"
    ? daysBetween(a.applied_date, a.last_update || a.applied_date)
    : daysBetween(a.applied_date, now);
}

export function roleWords(role: string): string {
  return /not named/i.test(role) ? "Role not named in email" : role;
}
