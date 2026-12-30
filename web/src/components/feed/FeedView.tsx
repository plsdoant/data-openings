"use client";

import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CompanyRuleKind, Job } from "@/lib/types";
import { todayISO } from "@/lib/utils";
import { Words } from "../controls";
import { keysBusy, useEvent, useMedia } from "../hooks";
import { Crown, Foot, Shoot, tone } from "../plant/Plant";
import { ROOMY, soil, TIGHT } from "../plant/stalk";
import type { Workspace } from "../useWorkspace";
import { plural, sinceWords } from "../words";
import { actsShown, hideActs, showActs } from "./acts";
import { DaySegment } from "./DaySegment";
import { heir, newDeal, ROW, type Deal } from "./deal";
import { FilterLine, FilterSentence, SearchField } from "./FilterSentence";
import type { JobActions } from "./JobDetail";
import { MiniStalk } from "./MiniStalk";
import {
  buildSegments,
  byDate,
  compare,
  countFilters,
  inView,
  isPassed,
  jointX,
  know,
  leads,
  matchApplications,
  matches,
  NO_FILTERS,
  ONE_GREEN,
  readingOrder,
  type Item,
  type KnownJob,
  type View,
} from "./model";
import {
  dayOf,
  dropLeaf,
  growLeaf,
  passedQuickly,
  settle,
  snapshot,
  type Snapshot,
} from "./motion";
import { PassedList } from "./PassedList";
import { SimpleDays, SimpleHead, SimpleList } from "./SimpleFeed";
import { useFilters } from "./useFilters";
import { lastVisit, leadWithNew, readFolds, saveFolds } from "./visit";

const DAY_LINE = 44;

interface Props {
  ws: Workspace;
  /** Words only: the same jobs and actions with none of the plant. */
  simple: boolean;
  onOpenInTracker: (appId: string) => void;
  onChooseCompanies: () => void;
  onSeeTracker: () => void;
}

export function FeedView({ ws, simple, onOpenInTracker, onChooseCompanies, onSeeTracker }: Props) {
  const { filters, change, clear } = useFilters();
  const { view } = filters;
  const phone = useMedia("(max-width: 639px)");
  const narrow = useMedia("(max-width: 899px)");
  const oneSided = narrow || simple;
  const stacked = useMedia("(max-width: 999px)");
  const reach = phone ? TIGHT : ROOMY;
  const [since] = useState(lastVisit);
  const [folded, setFolded] = useState(() => readFolds(todayISO()));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);

  // --- what is on the stalk ---

  const known = useMemo(() => ws.jobs.map(know), [ws.jobs]);
  const items = useMemo<Item[]>(() => {
    const rules = new Map(ws.companyRules.map((r) => [r.company_key, r.rule]));
    const passed = new Set(ws.dismissedJobs.map((d) => d.job_id));
    const apps = matchApplications(ws.jobs, ws.applications);
    const newFrom = since ? since / 1000 : Infinity; // a first visit marks nothing
    return known.map((job) => {
      const rule = rules.get(job.company_key) || null;
      const app = apps.get(job.id) || null;
      const gone = passed.has(job.id);
      return {
        job,
        rule,
        app,
        passed: gone,
        isNew: job.first_seen_ts > newFrom,
        open: !gone && rule !== "hide" && !app,
      };
    });
  }, [known, ws.jobs, ws.companyRules, ws.dismissedJobs, ws.applications, since]);
  const byId = useMemo(() => new Map(items.map((i) => [i.job.id, i])), [items]);

  const counts = useMemo(() => {
    const c = { inbox: 0, preferred: 0, passed: 0, fresh: 0 };
    for (const i of items) {
      if (isPassed(i)) c.passed++;
      else if (!i.app) {
        c.inbox++;
        if (i.rule === "prefer") c.preferred++;
        if (i.isNew) c.fresh++;
      }
    }
    return c;
  }, [items]);

  const lead = leadWithNew(counts.fresh, counts.inbox);

  const regions = useMemo(() => {
    const n = new Map<string, number>();
    for (const j of known) for (const r of j.regions) n.set(r, (n.get(r) || 0) + 1);
    const states = [...n.keys()]
      .filter((r) => r !== "Remote" && r !== "United States")
      .sort((a, b) => a.localeCompare(b));
    return ["Remote", ...states, "United States"]
      .filter((r) => n.has(r))
      .map((name) => ({ name, count: n.get(name)! }));
  }, [known]);

  const { shown, all } = useMemo(() => {
    const now = Date.now() / 1000;
    const all = items.filter((i) => matches(i, filters, now));
    const shown = all
      .filter((i) => inView(i, view, ws.handledHere))
      .sort(compare(filters.sort));
    return { shown, all: all.filter((i) => view !== "preferred" || i.rule === "prefer") };
  }, [items, filters, view, ws.handledHere]);

  // Where each job hangs. Kept while jobs come and go, dealt again when the
  // filters, order, layout or load change.
  const dealt = useRef<{ key: unknown[]; deal: Deal }>({ key: [], deal: newDeal(false, new Map()) });
  const segments = useMemo(() => {
    const key = [filters, ws.jobs, oneSided];
    if (!dealt.current.key.length || dealt.current.key.some((k, i) => k !== key[i]))
      dealt.current = { key, deal: newDeal(oneSided, dealt.current.deal.heights) };
    return view === "passed"
      ? []
      : buildSegments(shown, all, filters, since, lead, dealt.current.deal);
  }, [shown, all, filters, ws.jobs, since, lead, oneSided, view]);

  const order = useMemo(
    () =>
      view === "passed"
        ? shown.map((i) => i.job.id)
        : simple
          ? segments.filter((s) => !folded.has(s.key)).flatMap((s) => s.items.map((i) => i.job.id))
          : readingOrder(segments, folded),
    [view, shown, segments, folded, simple]
  );

  const openJob = openId ? byId.get(openId)?.job : undefined;
  const others = useMemo<KnownJob[]>(
    () =>
      openJob
        ? known.filter((j) => j.company_key === openJob.company_key && j.id !== openJob.id)
        : [],
    [known, openJob]
  );

  // --- keeping the page still while the stalk changes ---

  const before = useRef<
    (Snapshot & { order: Set<string>; ms: number; had: { id: string; what: string } | null }) | null
  >(null);
  const holdStill = useRef<{ id: string; top: number } | null>(null);
  const pace = useRef(160);
  const focusNext = useRef<{ id: string; what: "title" | "cross"; scroll: boolean } | null>(null);
  const lastIndex = useRef(-1);
  /** Applied by a button that then goes away: where the focus belongs next. */
  const focusApplied = useRef<{ id: string; area: string } | null>(null);
  const actsFor = useRef<string | null>(null);

  const row = (id: string) =>
    root.current?.querySelector<HTMLElement>(`[data-job="${CSS.escape(id)}"]`) || null;
  /** Rows that take three lines make the two sides of a joint uneven. */
  const measure = () => {
    const { heights } = dealt.current.deal;
    if (!oneSided)
      root.current?.querySelectorAll<HTMLElement>(".stalk [data-job]").forEach((el) => {
        const words =
          el.querySelector<HTMLElement>("h3")!.offsetHeight +
          el.querySelector<HTMLElement>(".line-two")!.offsetHeight;
        const h = Math.max(ROW, words + 10);
        heights.set(el.dataset.job!, h);
      });
  };
  const note = (ms = pace.current) => {
    pace.current = 160;
    if (!root.current) return;
    measure();
    const el = document.activeElement;
    const id = el?.closest<HTMLElement>("[data-job]")?.dataset.job;
    const had = id
      ? { id, what: el!.matches("[data-cross]") ? "[data-cross]" : "[data-job-title]" }
      : null;
    before.current = { ...snapshot(root.current), order: new Set(order), ms, had };
  };
  /** The row in hand stays 35 to 50% down the window, with the next in view. */
  const intoView = (el: HTMLElement) => {
    const { top } = el.getBoundingClientRect();
    const h = window.innerHeight;
    if (top > h * 0.5) window.scrollBy(0, top - h * 0.5);
    else if (top < h * 0.35) window.scrollBy(0, top - h * 0.35);
  };
  const noteChange = useEvent(() => note());

  useEffect(() => {
    ws.beforeChange.current = noteChange;
    return () => {
      ws.beforeChange.current = null;
    };
  }, [ws.beforeChange, noteChange]);

  useLayoutEffect(() => {
    const was = before.current;
    const hold = holdStill.current;
    const focus = focusNext.current;
    before.current = null;
    holdStill.current = null;
    focusNext.current = null;

    if (hold) {
      const el = row(hold.id);
      if (el) window.scrollBy(0, el.getBoundingClientRect().top - hold.top);
    }
    if (was && root.current) {
      const back = order.filter((id) => !was.order.has(id));
      // Whatever was being read stays put if something changed above it.
      const kept = !hold && was.hold && row(was.hold.id);
      if (kept && dayOf(kept) === was.hold!.day)
        window.scrollBy(0, kept.getBoundingClientRect().top - was.hold!.top);
      if (!simple) settle(root.current, was, was.ms);
      if (back.length <= 60) back.forEach((id) => growLeaf(row(id)?.querySelector(".blade")));
    }
    if (focus) {
      const el = row(focus.id);
      const target =
        (focus.what === "cross" && el?.querySelector<HTMLElement>("[data-cross]")) ||
        el?.querySelector<HTMLElement>("[data-job-title]");
      target?.focus({ preventScroll: true });
      if (focus.scroll && el) intoView(el);
      lastIndex.current = Math.max(0, order.indexOf(focus.id));
    }
    // A row that changed sides was drawn anew, which drops the focus it had.
    else if (was?.had && document.activeElement === document.body && !(simple && focusApplied.current))
      row(was.had.id)?.querySelector<HTMLElement>(was.had.what)?.focus({ preventScroll: true });
    const at = selectedId ? order.indexOf(selectedId) : -1;
    if (at >= 0) lastIndex.current = at;
    const applied = focusApplied.current;
    if (applied) {
      const now = document.activeElement as HTMLElement | null;
      const area = row(applied.id)?.querySelector(applied.area);
      const track = area?.querySelector<HTMLElement>("[data-track]");
      const again = busyId !== applied.id && area?.querySelector<HTMLElement>("[data-apply]");
      if (!area || (now !== document.body && !now?.closest(applied.area))) focusApplied.current = null;
      else if (track || again) {
        focusApplied.current = null;
        (track || (again as HTMLElement)).focus({ preventScroll: true });
      }
    }
    if (simple) hideActs();
    else if (selectedId && (selectedId !== actsFor.current || !actsShown())) showActs(row(selectedId));
    else showActs(actsShown());
    actsFor.current = selectedId;
  });
  useEffect(() => hideActs, []);

  // --- moving around ---

  function moveTo(id: string | undefined, open: boolean) {
    if (!id || id === selectedId) return;
    if (open && openId) {
      const top = row(openId)?.getBoundingClientRect().top;
      if (top !== undefined) holdStill.current = { id, top };
    }
    focusNext.current = { id, what: "title", scroll: true };
    setSelectedId(id);
    if (openId) setOpenId(open ? id : null);
  }

  /** The next job down the same side. */
  function nextOnSide(id: string, gone: Set<string>): string | undefined {
    const side = row(id)?.parentElement?.dataset.side;
    if (!side) return nextInOrder(id, gone);
    const lane = segments
      .filter((s) => !folded.has(s.key))
      .flatMap((s) => s.internodes.flatMap((n) => (side === "left" ? n.left : n.right)))
      .map((i) => i.job.id);
    const at = lane.indexOf(id);
    return (
      lane.slice(at + 1).find((x) => !gone.has(x)) ??
      lane.slice(0, at).findLast((x) => !gone.has(x)) ??
      nextInOrder(id, gone)
    );
  }

  function nextInOrder(id: string, gone: Set<string>): string | undefined {
    const at = order.indexOf(id);
    return (
      order.slice(at + 1).find((x) => !gone.has(x)) ??
      order.slice(0, Math.max(0, at)).findLast((x) => !gone.has(x))
    );
  }

  /** `gone` are about to leave: go on to whatever takes this one's place. */
  function leave(id: string, gone: Set<string>, how: "cross" | "detail" | "key") {
    measure();
    const here = simple ? undefined : heir(dealt.current.deal, id, gone);
    const next = here ?? (how === "key" ? nextInOrder(id, gone) : nextOnSide(id, gone));
    const wasOpen = openId === id;
    const keepOpen = wasOpen && how !== "cross";
    if (!next) {
      setSelectedId(null);
      setOpenId(null);
      return;
    }
    // It arrives where this one was, even from the next joint, so the pointer
    // or the eye can stay where it is.
    const down = order.indexOf(next) > order.indexOf(id);
    const top = row(id)?.getBoundingClientRect().top;
    if (top !== undefined && (here || (down && how !== "key") || keepOpen))
      holdStill.current = { id: next, top };
    focusNext.current = {
      id: next,
      what: how === "cross" ? "cross" : "title",
      scroll: how === "key",
    };
    setSelectedId(how === "cross" ? null : next);
    if (wasOpen) setOpenId(keepOpen ? next : null);
  }

  // --- actions ---

  function pass(id: string, how: "cross" | "detail" | "key") {
    const item = byId.get(id);
    if (!item || !ws.configured || (item.app && !item.passed)) return;
    const undo = item.passed;
    const leaves = undo
      ? view === "passed" && item.rule !== "hide"
      : view === "inbox" || view === "preferred";
    if (!undo && !passedQuickly()) dropLeaf(row(id)?.querySelector(".blade"));
    if (leaves) leave(id, new Set([id]), how);
    ws.dismiss([item.job as Job], undo);
  }

  async function apply(id: string, status: "Waiting response" | "Saved" = "Waiting response") {
    const item = byId.get(id);
    if (!item || item.app || busyId === id) return;
    const area = [".detail-acts", ".acts", ".row-acts"].find((a) => document.activeElement?.closest(a));
    if (area && row(id)?.contains(document.activeElement)) focusApplied.current = { id, area };
    setBusyId(id);
    try {
      await ws.quickApply(item.job, status);
    } finally {
      setBusyId((b) => (b === id ? null : b));
    }
  }

  function setRule(id: string, rule: CompanyRuleKind | null, how: "detail" | "key" = "detail") {
    const item = byId.get(id);
    if (!item || !ws.configured) return;
    const key = item.job.company_key;
    const drops = rule === "hide" && (view === "inbox" || view === "preferred");
    // Preferring moves the company's jobs to the top, or out of this view.
    const moves =
      view === "preferred"
        ? rule !== "prefer"
        : view !== "passed" &&
          filters.sort === "smart" &&
          (rule === "prefer") !== (item.rule === "prefer");
    if (drops) dropLeaf(row(id)?.querySelector(".blade"));
    // What's new stays with the new ones either way.
    const goes = (i: Item) =>
      i.job.company_key === key && (drops || view === "preferred" || !leads(i, filters, lead));
    if ((drops || moves) && goes(item)) {
      leave(id, new Set(items.filter(goes).map((i) => i.job.id)), how);
      if (how === "detail") {
        // Nobody asked for the next job, so it only takes the place.
        setSelectedId(null);
        setOpenId(null);
      }
    }
    ws.setCompanyRule(item.job.company, key, rule);
  }

  function toggleOpen(id: string) {
    const top = row(id)?.getBoundingClientRect().top;
    note(180);
    if (top !== undefined) holdStill.current = { id, top };
    setSelectedId(id);
    setOpenId(openId === id ? null : id);
  }

  const wantJob = useRef<string | null>(null);
  function goTo(id: string) {
    if (!order.includes(id)) {
      wantJob.current = id;
      const home = segments.find((s) => s.items.some((i) => i.job.id === id));
      if (home) fold(home.key, false);
      else change({ ...NO_FILTERS, view: "all" });
      return;
    }
    focusNext.current = { id, what: "title", scroll: true };
    setSelectedId(id);
    setOpenId(id);
  }
  useEffect(() => {
    const id = wantJob.current;
    if (!id || !order.includes(id)) return;
    wantJob.current = null;
    goTo(id);
  });

  function fold(key: string, shut = !folded.has(key)) {
    note(180);
    if (before.current) before.current.hold = null;
    const next = new Set(folded);
    if (shut) next.add(key);
    else next.delete(key);
    setFolded(next);
    saveFolds(todayISO(), next);
  }

  function passRest(key: string) {
    const segment = segments.find((s) => s.key === key);
    const el = root.current?.querySelector(`[data-segment="${CSS.escape(key)}"]`);
    if (!segment || !el) return;
    // From here down: anything already scrolled past stays.
    const rest = segment.items.filter((i) => {
      const box = row(i.job.id)?.getBoundingClientRect();
      return i.open && box && box.top > DAY_LINE - 16;
    });
    if (!rest.length) return;
    rest
      .filter((i) => {
        const box = row(i.job.id)!.getBoundingClientRect();
        return box.top < window.innerHeight;
      })
      .slice(0, 8)
      .forEach((i, n) => dropLeaf(row(i.job.id)?.querySelector(".blade"), n * 30, 11));
    const gone = new Set(rest.map((i) => i.job.id));
    pace.current = 260;
    if (view !== "all") {
      leave(rest[0].job.id, gone, "detail");
      holdStill.current = null;
      setSelectedId(null);
      focusNext.current = null;
    }
    if (openId && gone.has(openId)) setOpenId(null);
    ws.dismiss(
      rest.map((i) => i.job as Job),
      false,
      segment.key.startsWith("new") ? undefined : segment.name
    );
  }

  const doOpen = useEvent(toggleOpen);
  const doPass = useEvent(pass);
  const doApply = useEvent(apply);
  const doRule = useEvent((id: string, rule: CompanyRuleKind | null) => setRule(id, rule));
  const doTrack = useEvent(onOpenInTracker);
  const doGo = useEvent(goTo);
  const act = useMemo<JobActions>(
    () => ({ open: doOpen, pass: doPass, apply: doApply, rule: doRule, track: doTrack, goTo: doGo }),
    [doOpen, doPass, doApply, doRule, doTrack, doGo]
  );
  const onFold = useEvent((key: string) => fold(key));
  const onPassRest = useEvent(passRest);

  // Keys: j k move, Enter opens, o a x u p h act, Escape closes
  const onKey = useEvent((e: KeyboardEvent) => {
    if (keysBusy(e)) return;
    if (e.key === "Escape") {
      if (openId) {
        const id = openId;
        toggleOpen(id);
        focusNext.current = { id, what: "title", scroll: true };
      }
      return;
    }
    if (e.key === "u" && !e.repeat) {
      ws.undoLast();
      return;
    }
    if (!order.length) return;
    const at = selectedId ? order.indexOf(selectedId) : -1;
    const last = order.length - 1;
    const step = (i: number) => moveTo(order[Math.max(0, Math.min(i, last))], true);
    if (e.key === "j" || e.key === "ArrowDown") {
      e.preventDefault();
      step(at >= 0 ? at + 1 : Math.max(0, lastIndex.current));
      return;
    }
    if (e.key === "k" || e.key === "ArrowUp") {
      e.preventDefault();
      step((at >= 0 ? at : lastIndex.current) - 1);
      return;
    }
    // After a ✕ nothing is chosen, but the keys still act on the row in hand.
    const mine = selectedId ?? (e.target as HTMLElement).closest<HTMLElement>("[data-job]")?.dataset.job;
    const item = mine ? byId.get(mine) : undefined;
    if (!item || !order.includes(item.job.id) || e.repeat) return;
    const id = item.job.id;
    if (e.key === "Enter") {
      // A focused button or link handles its own Enter.
      if (!(e.target as HTMLElement).closest("button, a, summary")) {
        e.preventDefault();
        toggleOpen(id);
      }
    } else if (e.key === "o") window.open(item.job.url, "_blank", "noopener");
    else if (!ws.configured) return;
    else if (e.key === "a") apply(id);
    else if (e.key === "x") pass(id, "key");
    else if (e.key === "p") setRule(id, item.rule === "prefer" ? null : "prefer", "key");
    else if (e.key === "h") setRule(id, item.rule === "hide" ? null : "hide", "key");
  });
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);

  // --- the page ---

  const filtered = countFilters(filters) > 0;
  const total = view === "all" ? items.length : counts[view];
  const headline = !ws.jobs.length
    ? "No openings yet."
    : filtered
      ? `${shown.length.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} ${shown.length === 1 ? "matches" : "match"}.`
    : !counts.inbox
      ? "Nothing left to sort."
      : `${counts.inbox.toLocaleString("en-US")} to sort${
          since
            ? `, ${counts.fresh ? `${counts.fresh.toLocaleString("en-US")} new` : "nothing new"} since ${sinceWords(since)}`
            : ""
        }.`;
  const sayNew = shown.filter((i) => i.isNew).length * 2 <= shown.length;
  const cleared = view === "inbox" && !shown.length && !filtered && ws.jobs.length > 0;
  const hadJobs = useRef(shown.length > 0);
  if (shown.length) hadJobs.current = true;

  const views: [View, string, number][] = [
    ["inbox", "Inbox", counts.inbox],
    ["preferred", "Preferred", counts.preferred],
    ["all", "All open", items.length],
    ["passed", "Passed", counts.passed],
  ];
  // Nothing to hang on it: the plant stands there with its crown and its foot.
  const empty = !shown.length && ws.jobs.length > 0 && view !== "passed" && !cleared;
  const plant = segments.length > 0 || empty;
  const base = phone ? 14 : oneSided ? 22 : 26;
  const grow = phone ? 4 : 6;
  const width = (i: number) =>
    base + (segments.length > 1 ? (i / (segments.length - 1)) * grow : 0);
  const mode = phone ? "phone" : oneSided ? "one" : "two";
  const filterProps = { filters, change, clear, regions, matching: shown.length };

  const foot = (w: number, days: number) => (
    <div className="ground" data-flip="ground" data-piece={w} data-soil={soil(w)} style={tone(days)}>
      <Foot
        width={w}
        x={jointX("foot", 0)}
        left={phone ? 20 : oneSided ? 60 : 420}
        right={phone ? 300 : oneSided ? 520 : 470}
      />
    </div>
  );
  // --- what both views end with ---

  const nothing = cleared ? (
    <Cleared
      ws={ws}
      phone={phone}
      simple={simple}
      grow={hadJobs.current}
      onPassed={() => change({ view: "passed" })}
      onTracker={onSeeTracker}
    />
  ) : (
    !shown.length && (
      <div className={empty && !simple ? "nothing planted" : "nothing"}>
        {empty && !simple && foot(base, ONE_GREEN)}
        <div>
          {!ws.jobs.length ? (
            <p>Openings appear here after the next check, which runs every 15 minutes.</p>
          ) : filtered ? (
            <button type="button" className="link" onClick={clear}>
              Clear filters
            </button>
          ) : view === "preferred" ? (
            <>
              <p>Nothing open at companies you prefer.</p>
              <button type="button" className="link" onClick={onChooseCompanies}>
                Choose companies
              </button>
            </>
          ) : (
            <p>You haven&apos;t passed on anything. Passed jobs land here, and you can bring them back.</p>
          )}
        </div>
      </div>
    )
  );
  const keys = shown.length > 0 && (
    <p className="keys">
      Keys: j and k move, Enter opens, o goes to the posting, a marks applied, x passes, u
      undoes, p prefers the company, h hides it, / searches, Esc closes.
    </p>
  );

  if (simple) {
    const rows = { selectedId, openId, busyId, others, configured: ws.configured, stacked, phone, act };
    return (
      <div className="feed" ref={root}>
        <SimpleHead
          {...filterProps}
          headline={headline}
          views={views}
          phone={phone}
          any={ws.jobs.length > 0}
          onView={(v) => {
            setOpenId(null);
            change({ view: v });
          }}
        />
        {view === "passed" ? (
          <SimpleList items={shown} unsaid="Passed" {...rows} />
        ) : (
          <SimpleDays
            segments={segments}
            folded={folded}
            sayNew={sayNew}
            preferredOnly={view === "preferred"}
            onFold={onFold}
            onPassRest={onPassRest}
            {...rows}
          />
        )}
        {nothing}
        {keys}
      </div>
    );
  }

  return (
    <div className="feed" data-mode={mode} ref={root}>
      <header className="feed-head" data-crown={plant || undefined} data-flip="head">
        <div className="feed-say">
          <h1 aria-live="polite">{headline}</h1>
          <Words
            label="Which jobs to show"
            value={view}
            onChange={(v) => {
              setOpenId(null);
              change({ view: v });
            }}
            items={views}
            scroll={phone}
            brief={phone ? ["all", "passed"] : undefined}
          />
        </div>
        {plant && (
          <div className="feed-crown">
            <Crown
              leaves={Math.min(18, since ? counts.fresh : counts.inbox)}
              fresh={!!since}
              height={phone ? 88 : 150}
              width={base}
              oneSided={oneSided}
              edge={phone ? 54 : undefined}
            />
          </div>
        )}
        {ws.jobs.length > 0 && (
          <div className="feed-filter">
            {phone ? (
              <FilterLine {...filterProps} />
            ) : (
              <>
                <SearchField
                  label="Search jobs"
                  placeholder="Search title, company, skill or req ID"
                  value={filters.q}
                  onChange={(q) => change({ q })}
                />
                <FilterSentence {...filterProps} />
              </>
            )}
          </div>
        )}
      </header>

      {segments.length > 0 && (
        <>
          <div
            className="stalk"
            onPointerOver={(e) => showActs((e.target as HTMLElement).closest<HTMLElement>(".job"))}
            onPointerLeave={() => {
              hideActs();
              if (selectedId) showActs(row(selectedId));
            }}
            onFocus={(e) => showActs(e.target.closest<HTMLElement>(".job"))}
          >
            {segments.map((s, i) => {
              const mine = (id: string | null) =>
                id && s.items.some((x) => x.job.id === id) ? id : null;
              return (
                <DaySegment
                  key={s.key}
                  segment={s}
                  nextKey={segments[i + 1]?.key || "foot"}
                  width={Math.round(width(i) * 2) / 2}
                  reach={reach}
                  oneSided={oneSided}
                  phone={phone}
                  folded={folded.has(s.key)}
                  selectedId={mine(selectedId)}
                  openId={mine(openId)}
                  busyId={mine(busyId)}
                  others={mine(openId) ? others : null}
                  configured={ws.configured}
                  canPass={ws.configured}
                  sayNew={sayNew}
                  plain={!byDate(filters.sort)}
                  act={act}
                  onFold={onFold}
                  onPassRest={onPassRest}
                />
              );
            })}
            {foot(base + grow, segments[segments.length - 1].days)}
          </div>
          <MiniStalk segments={segments} folded={folded} />
        </>
      )}

      {view === "passed" && shown.length > 0 && (
        <PassedList
          items={shown}
          selectedId={selectedId}
          openId={openId}
          busyId={busyId}
          others={others}
          configured={ws.configured}
          act={act}
        />
      )}

      {nothing}
      {keys}
    </div>
  );
}

function Cleared({
  ws,
  phone,
  simple,
  grow,
  onPassed,
  onTracker,
}: {
  ws: Workspace;
  phone: boolean;
  simple: boolean;
  grow: boolean;
  onPassed: () => void;
  onTracker: () => void;
}) {
  const today = todayISO();
  const passed = ws.dismissedJobs.filter((d) => {
    const t = new Date(d.dismissed_at);
    return t.toDateString() === new Date().toDateString();
  }).length;
  const applied = ws.applications.filter(
    (a) => a.applied_date === today && a.status !== "Saved"
  ).length;
  const next = ws.pollMeta?.generated_at
    ? Math.ceil((ws.pollMeta.generated_at + 900 - Date.now() / 1000) / 60)
    : 0;
  const did = [
    passed && `passed on ${passed.toLocaleString("en-US")}`,
    applied && `applied to ${applied}`,
  ].filter(Boolean);
  return (
    <div className="cleared">
      {!simple && <Shoot height={phone ? 120 : 170} left={phone ? 60 : 130} right={phone ? 230 : 420} grow={grow} />}
      <div>
        <p>
          {did.length > 0 && `Today you ${did.join(" and ")}. `}
          {next > 0 && `Next check in about ${plural(next, "minute")}.`}
        </p>
        <p className="cleared-links">
          <button type="button" className="link" onClick={onPassed}>
            See passed
          </button>
          <button type="button" className="link" onClick={onTracker}>
            Open Tracker
          </button>
        </p>
      </div>
    </div>
  );
}
