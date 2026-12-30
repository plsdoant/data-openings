"""
Supabase REST client for job_bot.py and details.py.

Uses Python's standard-library urllib so GitHub Actions needs zero pip
dependencies. Activated automatically whenever SUPABASE_URL and
SUPABASE_SERVICE_ROLE_KEY are set in the environment.
"""

import gzip
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

def _clean_supabase_url(raw):
    u = (raw or "").strip().rstrip("/")
    return re.sub(r"/(?:rest|auth|storage)/v1$", "", u, flags=re.I)


SUPABASE_URL = _clean_supabase_url(os.environ.get("SUPABASE_URL", ""))
SUPABASE_SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()

PAGE_SIZE = 1000
BATCH_SIZE = 500
_TIMEOUT = 30
# Must NOT start with "Mozilla/": Supabase blocks sb_secret_ keys when User-Agent looks like a browser.
_UA = "job-watcher-python/1.0"


def enabled():
    return bool(SUPABASE_URL and SUPABASE_SERVICE_KEY)


def _headers(extra=None):
    h = {
        "apikey": SUPABASE_SERVICE_KEY,
        "Content-Type": "application/json",
        "User-Agent": _UA,
        "Accept-Encoding": "gzip",
    }
    # Legacy JWT service_role keys (eyJ...) require Authorization: Bearer;
    # newer opaque sb_secret_... keys are passed solely in the apikey header.
    if not SUPABASE_SERVICE_KEY.startswith(("sb_secret_", "sb_publishable_")):
        h["Authorization"] = f"Bearer {SUPABASE_SERVICE_KEY}"
    if extra:
        h.update(extra)
    return h


def verify_connection(ctx):
    """Fail fast in <1s before spending 5+ minutes polling 1,000 ATS boards."""
    _request("GET", "watcher_meta", ctx, query={"select": "key", "limit": "1"})


def _request(method, path, ctx, query=None, body=None, prefer=None):
    url = f"{SUPABASE_URL}/rest/v1/{path}"
    if query:
        url += "?" + urllib.parse.urlencode(query, safe="(),.*:")
    data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
    extra = {"Prefer": prefer} if prefer else None
    req = urllib.request.Request(url, data=data, method=method, headers=_headers(extra))
    try:
        with urllib.request.urlopen(req, timeout=_TIMEOUT, context=ctx) as r:
            raw = r.read()
            if r.headers.get("Content-Encoding") == "gzip":
                raw = gzip.decompress(raw)
            raw = raw.decode("utf-8", "replace")
            return json.loads(raw) if raw.strip() else None
    except urllib.error.HTTPError as e:
        raw = e.read()
        if e.headers.get("Content-Encoding") == "gzip":
            raw = gzip.decompress(raw)
        detail = raw.decode("utf-8", "replace")[:400]
        raise RuntimeError(f"Supabase {method} {path} HTTP {e.code}: {detail}") from e


def select_all(table, select_cols, ctx, order_col, filters=None):
    """Fetch every row across PostgREST's 1,000-row page cap."""
    out = []
    offset = 0
    while True:
        q = {
            "select": select_cols,
            "order": f"{order_col}.asc",
            "limit": str(PAGE_SIZE),
            "offset": str(offset),
        }
        if filters:
            q.update(filters)
        rows = _request("GET", table, ctx, query=q) or []
        out.extend(rows)
        if len(rows) < PAGE_SIZE:
            break
        offset += PAGE_SIZE
    return out


def upsert_batches(table, rows, on_conflict, ctx, ignore_duplicates=False):
    if not rows:
        return
    resolution = "ignore-duplicates" if ignore_duplicates else "merge-duplicates"
    prefer = f"resolution={resolution},return=minimal"
    for i in range(0, len(rows), BATCH_SIZE):
        chunk = rows[i:i + BATCH_SIZE]
        _request(
            "POST",
            table,
            ctx,
            query={"on_conflict": on_conflict},
            body=chunk,
            prefer=prefer,
        )


# ---------------------------------------------------------------------------
# Requisition ID helper (aligns ATS listings with email Req IDs)
# ---------------------------------------------------------------------------

_WD_ID_RE = re.compile(r"^wd-[^-]+-(.+)$", re.I)
_WD_URL_RE = re.compile(r"/job/[^/]+/[^/?#]*?_([A-Za-z0-9-]+?)(?:-\d+)?(?:[/?#]|$)")
_GH_URL_RE = re.compile(r"greenhouse\.io/.*?/jobs/(\d+)|[?&]gh_jid=(\d+)", re.I)
_SR_URL_RE = re.compile(r"smartrecruiters\.com/[^/]+/(\d+)", re.I)
_OR_URL_RE = re.compile(r"/sites/[^/]+/(?:requisitions/preview|job)/(\d+)", re.I)
_TITLE_REQ_RE = re.compile(r"\b((?:JR|REQ|R)-?\d{4,})\b", re.I)


def extract_req_id(job_id, url, title=""):
    """Best-effort requisition ID from an ATS job id, URL, or title."""
    jid = str(job_id or "")
    u = str(url or "")
    if m := _WD_ID_RE.match(jid):
        return m[1]
    if m := _WD_URL_RE.search(u):
        return m[1]
    if m := _GH_URL_RE.search(u):
        return m[1] or m[2]
    if m := _SR_URL_RE.search(u):
        return m[1]
    if m := _OR_URL_RE.search(u):
        return m[1]
    if m := _TITLE_REQ_RE.search(str(title or "")):
        return m[1]
    return ""


# ---------------------------------------------------------------------------
# Watcher state (seen_keys + watcher_meta)
# ---------------------------------------------------------------------------

def get_meta(key, ctx):
    rows = _request("GET", "watcher_meta", ctx, query={"select": "value", "key": f"eq.{key}"}) or []
    return rows[0]["value"] if rows else None


def set_meta(key, value, ctx):
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    _request(
        "POST",
        "watcher_meta",
        ctx,
        query={"on_conflict": "key"},
        body=[{"key": key, "value": value, "updated_at": now_iso}],
        prefer="resolution=merge-duplicates,return=minimal",
    )


def load_watcher_state(ctx, fallback_state_file=None):
    """Return ({'seen': [...], 'heartbeat': {...}}, initial_seen_set).

    On the very first run against an empty Supabase database, automatically
    seeds seen_keys and heartbeat from seen.json if present so Discord never
    double-posts historical listings."""
    seen_rows = select_all("seen_keys", "key", ctx, order_col="key")
    seen_set = {r["key"] for r in seen_rows if r.get("key")}
    heartbeat = get_meta("heartbeat", ctx) or {}

    if not seen_set and fallback_state_file and fallback_state_file.exists():
        try:
            legacy = json.loads(fallback_state_file.read_text())
            legacy_seen = set(legacy.get("seen") or [])
            legacy_hb = legacy.get("heartbeat") or {}
            if legacy_seen:
                print(f"  bootstrapping Supabase with {len(legacy_seen):,} seen keys from {fallback_state_file.name}...")
                upsert_batches(
                    "seen_keys",
                    [{"key": k} for k in sorted(legacy_seen)],
                    on_conflict="key",
                    ctx=ctx,
                    ignore_duplicates=True,
                )
                seen_set = legacy_seen
            if legacy_hb and not heartbeat:
                set_meta("heartbeat", legacy_hb, ctx)
                heartbeat = dict(legacy_hb)
        except Exception as e:
            print(f"  WARN: could not bootstrap seen.json into Supabase: {e}", file=sys.stderr)

    state = {"seen": sorted(seen_set), "heartbeat": dict(heartbeat)}
    return state, set(seen_set)


def save_watcher_state(state, initial_seen, ctx):
    """Persist only newly added seen keys plus the Discord heartbeat IDs."""
    current_seen = set(state.get("seen") or [])
    added = sorted(current_seen - (initial_seen or set()))
    if added:
        upsert_batches(
            "seen_keys",
            [{"key": k} for k in added],
            on_conflict="key",
            ctx=ctx,
            ignore_duplicates=True,
        )
    set_meta("heartbeat", state.get("heartbeat") or {}, ctx)
    print(f"  supabase state saved (+{len(added)} new seen keys)")


# ---------------------------------------------------------------------------
# Details cache (job_details_cache)
# ---------------------------------------------------------------------------

def load_details_cache(ctx):
    """Load cached posting details into the dict shape details.py expects."""
    rows = select_all(
        "job_details_cache",
        "job_id,fetched_at,ok,tries,via,error,details",
        ctx,
        order_col="job_id",
    )
    cache = {}
    for r in rows:
        jid = r.get("job_id")
        if not jid:
            continue
        entry = {"at": r.get("fetched_at") or 0, "ok": bool(r.get("ok"))}
        if entry["ok"]:
            if r.get("via"):
                entry["via"] = r["via"]
            if isinstance(r.get("details"), dict):
                entry.update(r["details"])
        else:
            entry["tries"] = r.get("tries") or 0
            if r.get("error"):
                entry["error"] = r["error"]
        cache[jid] = entry
    return cache


def save_details_entries(entries, ctx, fields):
    """Upsert modified details cache entries ({job_id: entry}) to Supabase."""
    if not entries:
        return
    rows = []
    for jid, e in entries.items():
        ok = bool(e.get("ok"))
        details_obj = {k: e[k] for k in fields if k in e} if ok else None
        rows.append({
            "job_id": jid,
            "fetched_at": int(e.get("at") or 0),
            "ok": ok,
            "tries": int(e.get("tries") or (1 if ok else 0)),
            "via": e.get("via") if ok else None,
            "error": None if ok else e.get("error"),
            "details": details_obj,
        })
    upsert_batches("job_details_cache", rows, on_conflict="job_id", ctx=ctx)


# ---------------------------------------------------------------------------
# Jobs feed sync
# ---------------------------------------------------------------------------

def load_existing_first_seen(ctx, fallback_site_file=None):
    """Map every known job id / seen_key -> earliest first_seen_ts."""
    rows = select_all("jobs", "id,first_seen_ts,seen_keys,is_active", ctx, order_col="id")
    prev = {}
    active_ids = set()
    for r in rows:
        ts = r.get("first_seen_ts") or 0
        if r.get("is_active"):
            active_ids.add(r["id"])
        if ts:
            prev[r["id"]] = min(prev.get(r["id"], ts), ts)
            for k in r.get("seen_keys") or []:
                prev[k] = min(prev.get(k, ts), ts)

    if not prev and fallback_site_file and fallback_site_file.exists():
        try:
            for j in json.loads(fallback_site_file.read_text()).get("jobs", []):
                if j.get("id") and j.get("first_seen"):
                    prev[j["id"]] = j["first_seen"]
        except Exception:
            pass

    return prev, active_ids


def _in(ids):
    """A PostgREST in.(...) filter."""
    return "in.(" + ",".join(f'"{i.replace(chr(34), "")}"' for i in ids) + ")"


def sync_jobs(job_rows, prev_active_ids, scanned, companies_polled, now_ts, ctx):
    """Upsert active listings, deactivate dropped ones, and update poll metadata."""
    upsert_batches("jobs", job_rows, on_conflict="id", ctx=ctx)

    live_ids = {r["id"] for r in job_rows}
    dropped = sorted(prev_active_ids - live_ids)
    for i in range(0, len(dropped), 100):
        _request("PATCH", "jobs", ctx, query={"id": _in(dropped[i:i + 100])},
                 body={"is_active": False}, prefer="return=minimal")

    set_meta("last_poll", {"generated_at": now_ts, "scanned": scanned, "active_jobs": len(job_rows)}, ctx)
    set_meta("companies_polled", {"companies": companies_polled, "count": len(companies_polled)}, ctx)
    print(f"  synced {len(job_rows)} active jobs to Supabase"
          + (f" ({len(dropped)} marked inactive)" if dropped else ""))


# ---------------------------------------------------------------------------
# Permanent job records (records.py; tables from 002_job_records.sql)
# ---------------------------------------------------------------------------

_JOB_COLS = ("id,title,company,locations,terms,url,posted_ts,updated_ts,"
             "first_seen_ts,last_seen_ts,source,category,sponsorship,degrees,"
             "company_url,seen_keys,is_active")


def has_records(ctx):
    """Whether 002_job_records.sql has been run."""
    try:
        _request("GET", "job_sightings", ctx, query={"select": "listing_id", "limit": "1"})
        return True
    except RuntimeError as e:
        # "Could not find the table" / undefined_table. Anything else is a real
        # failure, and must not be mistaken for a database without records.
        if "PGRST205" in str(e) or "42P01" in str(e):
            return False
        raise


def load_records(rec, ctx, migrated=True):
    cols = _JOB_COLS + (",reposted_ts,merged_into" if migrated else "")
    rows = select_all("jobs", cols, ctx, order_col="id")
    sightings = select_all("job_sightings", "*", ctx, order_col="listing_id") if migrated else []
    rec.load(rows, sightings)
    return {r["id"] for r in rows if r.get("is_active")}


def carry_over(merged, ctx):
    """Point passes and applications at the job each merged copy became.
    Runs before the copies are marked, so a run that dies here starts over."""
    if not merged:
        return
    passes = [p for p in select_all("dismissed_jobs", "job_id,company,title,dismissed_at",
                                    ctx, order_col="job_id") if p["job_id"] in merged]
    rows = {merged[p["job_id"]]: {**p, "job_id": merged[p["job_id"]]} for p in passes}
    upsert_batches("dismissed_jobs", list(rows.values()), on_conflict="job_id",
                   ctx=ctx, ignore_duplicates=True)

    apps = [a for a in select_all("applications", "id,job_id", ctx, order_col="id")
            if a.get("job_id") in merged]
    for a in apps:
        _request("PATCH", "applications", ctx, query={"id": f"eq.{a['id']}"},
                 body={"job_id": merged[a["job_id"]]}, prefer="return=minimal")
    print(f"  merged {len(merged)} copies into their jobs"
          f" ({len(passes)} passes and {len(apps)} applications carried over)")


def save_records(rec, ctx):
    """Save the sightings that changed and mark the merged copies. The jobs
    themselves must be saved first."""
    rows = [{
        "listing_id": lid,
        "job_id": job.id,
        "source_key": s.source,
        "listing": {k: v for k, v in s.listing.items() if not k.startswith("_")},
        "posted_ts": s.posted,
        "first_seen_ts": s.first_seen,
        "last_seen_ts": s.last_seen,
        "misses": s.misses,
        "is_open": s.open,
    } for job in rec.jobs.values() if job.id in rec.saved
        for lid, s in job.sightings.items() if s.dirty]
    upsert_batches("job_sightings", rows, on_conflict="listing_id", ctx=ctx)

    saved = {old: new for old, new in rec.merged.items() if old in rec.saved}
    carry_over(saved, ctx)
    into = {}
    for old, new in saved.items():
        into.setdefault(new, []).append(old)
    for new, olds in into.items():
        for i in range(0, len(olds), 100):
            _request("PATCH", "jobs", ctx, query={"id": _in(olds[i:i + 100])},
                     body={"merged_into": new, "is_active": False},
                     prefer="return=minimal")
