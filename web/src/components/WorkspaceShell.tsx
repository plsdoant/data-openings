"use client";

import React, { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { CompaniesView } from "./CompaniesView";
import { Cut } from "./controls";
import { FeedView } from "./feed/FeedView";
import { watchVisit } from "./feed/visit";
import { isSimple, keysBusy, useEvent } from "./hooks";
import { ImportView } from "./ImportView";
import { Crown, PlantDefs } from "./plant/Plant";
import { BareStalk, SnappedStalk } from "./plant/Scenes";
import { TrackerView } from "./tracker/TrackerView";
import { useWorkspace } from "./useWorkspace";
import { agoWords } from "./words";

type TabId = "feed" | "tracker" | "companies" | "sync";

const TABS: [TabId, string][] = [
  ["feed", "Feed"],
  ["tracker", "Tracker"],
  ["companies", "Companies"],
  ["sync", "Import"],
];

const LOADING: Record<TabId, string> = {
  feed: "Loading jobs.",
  tracker: "Loading applications.",
  companies: "Loading companies.",
  sync: "Loading your workspace.",
};

const TOLD = "do_guest_told";

/** The open job, or else the first row in the window, to find again after the
    page has been drawn another way. */
function reading() {
  const seen = (el: Element) => {
    const { top } = el.getBoundingClientRect();
    return top >= 0 && top < window.innerHeight;
  };
  const rows = [...document.querySelectorAll<HTMLElement>("main :is([data-job], [data-app], .index li, section)")];
  const el =
    rows.find((r) => seen(r) && r.querySelector('[data-job-title][aria-expanded="true"]')) || rows.find(seen);
  if (!el) return null;
  const { job, app } = el.dataset;
  const same = job ? `[data-job="${CSS.escape(job)}"]` : app ? `[data-app="${CSS.escape(app)}"]` : "";
  return {
    top: el.getBoundingClientRect().top,
    find: () => (same ? document.querySelector(same) : el.isConnected ? el : null),
  };
}

export function WorkspaceShell({ guest = false }: { guest?: boolean }) {
  const ws = useWorkspace();
  const [tab, setTab] = useState<TabId>("feed");
  const [focusAppId, setFocusAppId] = useState<string | null>(null);
  const [dark, setDark] = useState(false);
  const [simple, setSimple] = useState(false);
  const [, tick] = useState(0);
  const [told, setTold] = useState(true);

  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
    setSimple(isSimple());
    const t = new URLSearchParams(window.location.search).get("tab");
    if (TABS.some(([id]) => id === t)) setTab(t as TabId);
    if (guest) {
      try {
        setTold(localStorage.getItem(TOLD) === "yes");
      } catch {
        setTold(false);
      }
    }
    // keeps "Checked 9 min ago" true
    const clock = setInterval(() => tick((n) => n + 1), 60_000);
    const stop = watchVisit();
    return () => {
      clearInterval(clock);
      stop();
    };
  }, [guest]);

  const go = useEvent((next: TabId) => {
    if (next === tab) {
      window.scrollTo(0, 0);
      return;
    }
    setTab(next);
    const url = new URL(window.location.href);
    if (next === "feed") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url.toString());
    window.scrollTo(0, 0);
  });

  // "/" goes to this page's search, wherever that is.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || keysBusy(e)) return;
      const field = document.querySelector<HTMLInputElement>("main input[type=search]");
      const sheet = document.querySelector<HTMLElement>("main .filter-line");
      if (!field && !sheet) return;
      e.preventDefault();
      if (!field) return sheet!.click();
      field.focus();
      field.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("do_theme", next ? "dark" : "light");
    } catch {
      /* lasts until the page closes */
    }
  }

  /** Bamboo or simple. What was being read stays at the same height. */
  function toggleLook() {
    const next = !simple;
    const hold = window.scrollY > 0 ? reading() : null;
    if (next) document.documentElement.dataset.look = "simple";
    else delete document.documentElement.dataset.look;
    flushSync(() => setSimple(next));
    const el = hold?.find();
    if (el) window.scrollBy(0, el.getBoundingClientRect().top - hold!.top);
    try {
      if (next) localStorage.setItem("do_look", "simple");
      else localStorage.removeItem("do_look");
    } catch {
      /* lasts until the page closes */
    }
  }

  const checked = ws.pollMeta?.generated_at;
  const boards = ws.companiesPolled.length || ws.pollMeta?.scanned?.boards || 0;
  const ready = ws.loadedAt !== null;

  return (
    <div className="site">
      <PlantDefs />
      <header className="top">
        <button type="button" className="wordmark" onClick={() => go("feed")}>
          Data Openings
        </button>
        <nav className="tabs" aria-label="Pages">
          {TABS.map(([id, label]) => (
            <button key={id} type="button" aria-current={tab === id ? "page" : undefined} onClick={() => go(id)}>
              {label}
              {tab === id && <Cut />}
            </button>
          ))}
        </nav>
        <div className="top-end">
          <button
            type="button"
            title="Refresh"
            aria-label={checked ? `Refresh. Checked ${agoWords(checked)}` : "Refresh"}
            disabled={ws.refreshing || ws.loading}
            onClick={() => ws.load(true)}
          >
            {ws.refreshing ? (
              "Checking"
            ) : checked ? (
              <>
                <span className="wide">Checked </span>
                {agoWords(checked)}
                {boards > 0 && <span className="wide">, {boards.toLocaleString("en-US")} boards</span>}
              </>
            ) : (
              "Refresh"
            )}
          </button>
          {/* Both names are here and CSS shows one, so it is right from the
              first paint and takes the same room in either view. */}
          <button type="button" className="look" onClick={toggleLook}>
            <span className="to-simple">
              Simple<span className="look-view"> view</span>
            </span>
            <span className="to-bamboo">
              Bamboo<span className="look-view"> view</span>
            </span>
          </button>
          <button type="button" title="Change theme" onClick={toggleTheme}>
            {dark ? "Light" : "Dark"}
          </button>
          {guest && <a href="/login">Sign in</a>}
          {ws.configured && ws.userEmail && (
            <form className="top-signout" action="/auth/signout" method="post">
              <button type="submit" title={`Signed in as ${ws.userEmail}`}>
                Sign out
              </button>
            </form>
          )}
        </div>
      </header>

      {ready && guest && !told && (
        <p className="notice">
          You&apos;re looking around without an account. What you pass on, save and track is kept in
          this browser only.{" "}
          <button
            type="button"
            className="link"
            onClick={() => {
              setTold(true);
              try {
                localStorage.setItem(TOLD, "yes");
              } catch {
                /* it will say so again next time */
              }
            }}
          >
            Got it
          </button>
        </p>
      )}
      {ready && !ws.configured && (
        <p className="notice">
          This is a read-only preview of <code>docs/jobs.json</code>. To sort jobs and track
          applications, copy <code>web/.env.example</code> to <code>web/.env.local</code> and add your
          Supabase URL and keys.
        </p>
      )}
      {ready && ws.loadError && (
        <p className="notice" role="alert">
          Couldn&apos;t refresh. {ws.loadError} Showing what loaded{" "}
          {agoWords(ws.loadedAt! / 1000)}.{" "}
          <button type="button" className="link" disabled={ws.refreshing} onClick={() => ws.load(true)}>
            {ws.refreshing ? "Retrying" : "Retry"}
          </button>
        </p>
      )}

      <main>
        {ready ? (
          <>
            {tab === "feed" && (
              <FeedView
                ws={ws}
                simple={simple}
                onOpenInTracker={(id) => {
                  setFocusAppId(id);
                  go("tracker");
                }}
                onChooseCompanies={() => go("companies")}
                onSeeTracker={() => go("tracker")}
              />
            )}
            {tab === "tracker" && (
              <TrackerView ws={ws} simple={simple} focusId={focusAppId} onFocused={() => setFocusAppId(null)} />
            )}
            {tab === "companies" && <CompaniesView ws={ws} />}
            {tab === "sync" && <ImportView ws={ws} guest={guest} />}
            {/* On phones the header has no room for it. */}
            {tab === "sync" && ws.configured && ws.userEmail && (
              <form className="foot-signout" action="/auth/signout" method="post">
                Signed in as {ws.userEmail}.{" "}
                <button type="submit" className="link">
                  Sign out
                </button>
              </form>
            )}
          </>
        ) : ws.loading ? (
          <div className="waiting" role="status" data-stalk={tab === "feed" || undefined}>
            <p>{LOADING[tab]}</p>
            {tab === "feed" && (
              <>
                <Crown leaves={0} height={150} width={26} oneSided={false} />
                <BareStalk height={2160} />
              </>
            )}
          </div>
        ) : (
          <div className="broken" role="alert">
            <SnappedStalk />
            <div>
              <h1>{guest ? "The jobs didn't load." : "Your workspace didn't load."}</h1>
              <p>{ws.loadError}</p>
              <button type="button" className="button" onClick={() => ws.load(false)}>
                Retry
              </button>
            </div>
          </div>
        )}
      </main>

      {ws.toast && (
        <div className="toast" role={ws.toast.isError ? "alert" : "status"}>
          <span>{ws.toast.msg}</span>
          {ws.toast.actions.map((a) => (
            <button
              key={a.label}
              type="button"
              onClick={() => {
                ws.closeToast();
                a.run();
              }}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
