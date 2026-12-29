/* When the owner was last here. The mark only moves after half an hour away,
   so reloading doesn't make new jobs look old. */

const SINCE = "do_visit_since";
const SEEN = "do_visit_seen";
const AWAY = 30 * 60 * 1000;

let since: number | null | undefined;

export function lastVisit(): number | null {
  if (since !== undefined) return since;
  since = null;
  try {
    const seen = Number(localStorage.getItem(SEEN)) || 0;
    const mark = Number(localStorage.getItem(SINCE)) || 0;
    if (seen && Date.now() - seen > AWAY) {
      since = seen;
      localStorage.setItem(SINCE, String(seen));
    } else if (mark) since = mark;
    localStorage.setItem(SEEN, String(Date.now()));
  } catch {
    /* private mode: treat every visit as the first */
  }
  return since;
}

let lead: boolean | undefined;

/** Whether what's new goes first. Settled once, when there first is something
    new, so jobs don't change places while they are being sorted. When most of
    the jobs are new, setting them apart says nothing. */
export function leadWithNew(fresh: number, inbox: number): boolean {
  if (lead === undefined && fresh > 0) lead = fresh * 2 <= inbox;
  return lead ?? false;
}

/** Keep noting that the page is being looked at. Returns a stop function. */
export function watchVisit(): () => void {
  const note = () => {
    if (document.visibilityState !== "visible") return;
    try {
      localStorage.setItem(SEEN, String(Date.now()));
    } catch {
      /* nothing to keep it in */
    }
  };
  const timer = setInterval(note, 60_000);
  document.addEventListener("visibilitychange", note);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", note);
  };
}

const FOLDS = "do_folded_days";

/** Folded days are remembered until midnight. */
export function readFolds(today: string): Set<string> {
  try {
    const saved = JSON.parse(localStorage.getItem(FOLDS) || "null");
    if (saved?.day === today) return new Set(saved.keys);
  } catch {
    /* start fresh */
  }
  return new Set();
}

export function saveFolds(today: string, keys: Set<string>) {
  try {
    localStorage.setItem(FOLDS, JSON.stringify({ day: today, keys: [...keys] }));
  } catch {
    /* not remembered */
  }
}
