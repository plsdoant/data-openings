"use client";

import React, { useEffect, useState } from "react";
import {
  APPLICATION_STATUSES,
  type Application,
  type ApplicationEvent,
  type ApplicationStatus,
} from "@/lib/types";
import { parsePostingLink, todayISO } from "@/lib/utils";
import { Dialog } from "../controls";
import { Icon } from "../plant/Plant";
import { requestJson, type NewApplication, type SaveResult } from "../useWorkspace";
import { clock, safeUrl } from "../words";
import { HistoryStalk } from "./HistoryStalk";
import { roleWords } from "./status";

interface Fields {
  company: string;
  role: string;
  req_id: string;
  status: ApplicationStatus;
  applied_date: string;
  last_update: string;
  latest_email: string;
  job_url: string;
  notes: string;
  location: string;
  source: string;
}

const SOURCES: [string, string][] = [
  ["linkedin", "LinkedIn"],
  ["handshake", "Handshake"],
  ["ats", "Company job board (Workday and others)"],
  ["company", "Company site"],
  ["manual", "Other"],
];

function fieldsOf(a: Application | null): Fields {
  return {
    company: a?.company || "",
    role: a?.role || "",
    req_id: a?.req_id || "",
    status: a?.status || "Waiting response",
    applied_date: a?.applied_date || todayISO(),
    last_update: a?.last_update || todayISO(),
    latest_email: a?.latest_email || "",
    job_url: a?.job_url || "",
    notes: a?.notes || "",
    location: "",
    source: "linkedin",
  };
}

/** Add or change one application. `app` is null when adding. */
export function ApplicationPanel({
  app,
  configured,
  simple = false,
  onClose,
  onAdd,
  onSave,
  onDelete,
}: {
  app: Application | null;
  configured: boolean;
  simple?: boolean;
  onClose: () => void;
  onAdd: (a: NewApplication) => SaveResult;
  onSave: (id: string, patch: Partial<Application>) => SaveResult;
  onDelete: (id: string) => SaveResult;
}) {
  // Keyed by application in the parent, so this starts fresh for each one. A
  // failed save rolls the row back, and must not wipe the form.
  const [start] = useState(() => fieldsOf(app));
  const [f, setF] = useState(start);
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<"leave" | "delete" | null>(null);
  const [events, setEvents] = useState<ApplicationEvent[] | null>(null);
  const [eventsError, setEventsError] = useState("");
  const [tries, setTries] = useState(0);

  const id = app?.id;
  useEffect(() => {
    if (!id || !configured) return;
    let live = true;
    setEventsError("");
    requestJson(`/api/applications/${id}`).then((r) => {
      if (!live) return;
      if (r.ok && Array.isArray(r.data.events)) setEvents(r.data.events);
      else setEventsError(r.error || "The history didn't load.");
    });
    return () => {
      live = false;
    };
  }, [id, configured, tries]);

  const changed = (Object.keys(f) as (keyof Fields)[]).some((k) => f[k] !== start[k]);
  const set = (patch: Partial<Fields>) => {
    setAsking(null);
    setF((prev) => ({ ...prev, ...patch }));
  };

  function close() {
    if (busy) return;
    if (changed && asking !== "leave") setAsking("leave");
    else if (asking) setAsking(null);
    else onClose();
  }

  function readLink(url: string) {
    const parsed = parsePostingLink(url, f.role);
    set({
      job_url: url,
      ...(!app && parsed.source !== "manual"
        ? { source: SOURCES.some(([k]) => k === parsed.source) ? parsed.source : f.source }
        : {}),
      ...(!app && parsed.reqId && !f.req_id ? { req_id: parsed.reqId } : {}),
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.company.trim() || busy) return;
    setBusy("save");
    setError(null);
    let why: string | null;
    if (app) {
      why = await onSave(app.id, {
        company: f.company.trim(),
        role: f.role.trim(),
        req_id: f.req_id.trim(),
        status: f.status,
        applied_date: f.applied_date,
        // Only send a date the owner changed; otherwise a new status sets today
        ...(f.last_update !== start.last_update ? { last_update: f.last_update } : {}),
        latest_email: f.latest_email.trim(),
        job_url: f.job_url.trim(),
        notes: f.notes,
      });
    } else {
      const parsed = parsePostingLink(f.job_url, f.role);
      why = await onAdd({
        company: f.company.trim(),
        role: f.role.trim(),
        req_id: f.req_id.trim() || parsed.reqId,
        status: f.status,
        applied_date: f.applied_date || todayISO(),
        job_url: parsed.canonicalUrl,
        locations: f.location.trim() ? [f.location.trim()] : [],
        source: f.source,
        notes: f.notes.trim(),
      });
    }
    setBusy(null);
    if (why) setError(why);
    else onClose();
  }

  async function remove() {
    if (!app) return;
    setBusy("delete");
    setError(null);
    const why = await onDelete(app.id);
    setBusy(null);
    setAsking(null);
    if (why) setError(why);
    else onClose();
  }

  const text = (
    key: keyof Fields,
    label: string,
    more: React.InputHTMLAttributes<HTMLInputElement> = {}
  ) => (
    <label className="labelled">
      {label}
      <input
        type="text"
        className="field"
        value={f[key]}
        onChange={(e) => set({ [key]: e.target.value })}
        {...more}
      />
    </label>
  );
  const statusField = (
    <label className="labelled">
      Status
      <select className="field" value={f.status} onChange={(e) => set({ status: e.target.value as ApplicationStatus })}>
        {APPLICATION_STATUSES.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
    </label>
  );
  const link = (
    <label className="labelled">
      Posting link
      <input
        type="text"
        inputMode="url"
        className="field"
        value={f.job_url}
        placeholder="https://"
        onChange={(e) => (app ? set({ job_url: e.target.value }) : readLink(e.target.value))}
      />
      {!app && <span className="hint">Paste it first and the source and req ID fill themselves in.</span>}
    </label>
  );

  const past = (list: ApplicationEvent[]) =>
    list.map((ev) => {
      const when = new Date(ev.created_at);
      return {
        id: ev.id,
        body: (
          <>
            <p>
              <b>
                {ev.to_status
                  ? ev.from_status && ev.from_status !== ev.to_status
                    ? `${ev.from_status} to ${ev.to_status}`
                    : ev.to_status
                  : "Note"}
              </b>
            </p>
            {ev.note && !/^Moved from /.test(ev.note) && <p>{ev.note}</p>}
            <p className="text-muted">
              {ev.actor === "agent" ? "Mailbox agent" : ev.actor === "sheet_import" ? "Sheet import" : "You"}
              , {when.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}, {clock(when)}
              {safeUrl(ev.email_url) && (
                <>
                  .{" "}
                  <a className="link" href={ev.email_url} target="_blank" rel="noopener noreferrer">
                    Open email
                  </a>
                </>
              )}
            </p>
          </>
        ),
      };
    });

  return (
    <Dialog className="panel" label={app ? `${app.company}, ${roleWords(app.role)}` : "Add an application"} onClose={close}>
      <div className="panel-head">
        <div className="min-w-0">
          <h2 tabIndex={-1} autoFocus>{app ? app.company : "Add an application"}</h2>
          {app && <p>{roleWords(app.role)}</p>}
        </div>
        {simple ? (
          <button type="button" className="link" onClick={close}>
            Close
          </button>
        ) : (
          <button type="button" className="icon-button" aria-label="Close" onClick={close}>
            <Icon name="cross" />
          </button>
        )}
      </div>

      {app && (safeUrl(app.latest_email) || safeUrl(app.job_url)) && (
        <p className="panel-links">
          {safeUrl(app.latest_email) && (
            <a className="link" href={app.latest_email} target="_blank" rel="noopener noreferrer">
              Latest email
            </a>
          )}
          {safeUrl(app.job_url) && (
            <a className="link" href={app.job_url} target="_blank" rel="noopener noreferrer">
              Job posting
            </a>
          )}
        </p>
      )}

      <form onSubmit={submit} className="panel-form">
        <fieldset disabled={!configured} className="contents">
          {!app && link}
          {text("company", "Company", { required: true })}
          {text("role", "Role", { required: true })}
          <div className="pair">
            {statusField}
            {text("req_id", "Req ID")}
          </div>
          <div className="pair">
            {text("applied_date", "Applied", { type: "date" })}
            {app
              ? text("last_update", "Last update", { type: "date" })
              : text("location", "Place")}
          </div>
          {!app && (
            <label className="labelled">
              Source
              <select className="field" value={f.source} onChange={(e) => set({ source: e.target.value })}>
                {SOURCES.map(([v, t]) => (
                  <option key={v} value={v}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
          )}
          {app && link}
          {app && text("latest_email", "Latest email link", { placeholder: "https://mail.google.com/", inputMode: "url" })}
          <label className="labelled">
            Notes
            <textarea className="field" rows={app ? 4 : 3} value={f.notes} onChange={(e) => set({ notes: e.target.value })} />
          </label>
        </fieldset>

        {error && (
          <p role="alert" className="text-error">
            {app ? "Not saved." : "Not added."} {error}
          </p>
        )}
        {asking === "leave" ? (
          <div className="panel-end" role="alert">
            <span>You have unsaved changes.</span>
            <button type="submit" className="button" disabled={!!busy}>{busy ? "Saving" : "Save"}</button>
            <button type="button" className="link" onClick={onClose}>Discard them</button>
          </div>
        ) : asking === "delete" ? (
          <div className="panel-end" role="alert">
            <span>Delete this application and its history?</span>
            <button type="button" className="button" disabled={!!busy} onClick={remove}>{busy ? "Deleting" : "Delete"}</button>
            <button type="button" className="link" onClick={() => setAsking(null)}>Keep it</button>
          </div>
        ) : (
          configured && (
            <div className="panel-end">
              <button type="submit" className="button" disabled={!!busy}>
                {app ? (busy ? "Saving" : "Save changes") : busy ? "Adding" : "Add application"}
              </button>
              {app ? (
                <button type="button" className="link" onClick={() => setAsking("delete")}>Delete</button>
              ) : (
                <button type="button" className="link" onClick={onClose}>Cancel</button>
              )}
            </div>
          )
        )}
      </form>

      {app && (
        <section className="history" aria-label="History">
          <h3>History</h3>
          {eventsError ? (
            <p className="text-muted">
              The history didn&apos;t load. {eventsError}{" "}
              <button type="button" className="link" onClick={() => setTries((n) => n + 1)}>
                Retry
              </button>
            </p>
          ) : events && events.length ? (
            simple ? (
              <ol className="history-list">
                {past(events).map((e) => (
                  <li key={e.id}>{e.body}</li>
                ))}
              </ol>
            ) : (
              <HistoryStalk>{past(events)}</HistoryStalk>
            )
          ) : (
            <p className="text-muted">
              {events || !configured
                ? "Nothing yet. Status changes and mailbox updates will show here."
                : ""}
            </p>
          )}
        </section>
      )}
    </Dialog>
  );
}
