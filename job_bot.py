#!/usr/bin/env python3
"""
Data analyst internship watcher.

Polls the Simplify/Pitt CSC internship feed (and optionally company ATS boards
directly), filters for roles you care about, and posts new ones to Discord/Slack.

First run:   python job_bot.py --seed     (marks everything as seen, no spam)
Every run:   python job_bot.py
Dry run:     python job_bot.py --dry-run  (prints instead of posting)
New boards:  python job_bot.py --suggest-boards  (adds feed companies' boards;
             --open-prs proposes them as pull requests instead)
"""

import argparse
import json
import os
import re
import ssl
import subprocess
import sys
import time
import urllib.request
from collections import defaultdict
from datetime import date, datetime, timezone
from itertools import combinations
from pathlib import Path

import ats
import details
import jobright
import supabase_sync

# ---------------------------------------------------------------------------
# CONFIG
# ---------------------------------------------------------------------------

try:
    import certifi
    SSL_CTX = ssl.create_default_context(cafile=certifi.where())
except ImportError:
    SSL_CTX = ssl.create_default_context()

WEBHOOK_URL = os.environ.get("WEBHOOK_URL", "")
# Optional: separate channel for direct-ATS alerts. Falls back to WEBHOOK_URL.
WEBHOOK_URL_ATS = os.environ.get("WEBHOOK_URL_ATS", "")
WEBHOOK_KIND = os.environ.get("WEBHOOK_KIND", "discord")  # "discord" or "slack"

FEEDS = [
    "https://raw.githubusercontent.com/SimplifyJobs/Summer2027-Internships/dev/.github/scripts/listings.json",
    # Same schema, different community. Uncomment for more coverage:
    # "https://raw.githubusercontent.com/vanshb03/Summer2027-Internships/dev/.github/scripts/listings.json",
]

# A title must contain at least one of these (case-insensitive).
INCLUDE = [
    "analyst",
    "analytics",
    "data",
    "data analyst",
    "data analytics",
    "data-analytics",
    "data engineering",
    "data processing",
    "processing",
    "business analyst",
    "business intelligence",
    "analytics intern",
    "analytics co-op",
    "reporting analyst",
    "insights analyst",
    "data science",
]

# ...and none of these. Tune this — it's what keeps the noise down.
EXCLUDE = [
    "phd",
    "graduate student",
    "machine learning engineer",
    "research scientist",
    "principal",
    "senior",
    "manager",
]

# Only alert on these terms. Empty list = any term.
TERMS = []

# Optional location filter, e.g. ["CA", "Remote", "New York"]. Empty = anywhere.
LOCATIONS = []

# Drop anything that isn't clearly US-based. ATS boards are global, so this is
# what keeps Singapore/Mumbai/Buenos Aires roles out of the channel.
US_ONLY = True

# Explicit non-US signals, checked first: "Toronto, ON, Canada" is out even
# though "ON" would otherwise look like a state code.
_NON_US = [
    "canada", "mexico", "brazil", "argentina", "chile", "colombia", "peru",
    "costa rica", "united kingdom", "england", "scotland", "ireland", "france",
    "germany", "spain", "portugal", "italy", "netherlands", "belgium",
    "sweden", "norway", "denmark", "finland", "poland", "romania",
    "switzerland", "austria", "greece", "turkey", "israel", "india", "china",
    "japan", "korea", "singapore", "malaysia", "indonesia", "thailand",
    "vietnam", "philippines", "australia", "new zealand", "south africa",
    "egypt", "nigeria", "kenya", "uae", "dubai", "qatar", "saudi arabia",
    "emea", "apac", "latam", "emirates", "uk", "london", "dublin", "paris",
    "berlin", "munich", "amsterdam", "zurich", "madrid", "barcelona", "milan",
    "warsaw", "prague", "bucharest", "stockholm", "toronto", "vancouver",
    "montreal", "ottawa", "bangalore", "bengaluru", "hyderabad", "mumbai",
    "delhi", "gurgaon", "pune", "chennai", "noida", "tokyo", "osaka", "seoul",
    "beijing", "shanghai", "shenzhen", "taipei", "hong kong", "sydney",
    "melbourne", "auckland", "tel aviv", "sao paulo", "guadalajara", "bogota",
    "buenos aires", "santiago", "lima", "manila", "jakarta", "bangkok",
    "kuala lumpur", "ho chi minh",
]

_US_STATES = [
    "alabama", "alaska", "arizona", "arkansas", "california", "colorado",
    "connecticut", "delaware", "florida", "georgia", "hawaii", "idaho",
    "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine",
    "maryland", "massachusetts", "michigan", "minnesota", "mississippi",
    "missouri", "montana", "nebraska", "nevada", "new hampshire", "new jersey",
    "new mexico", "new york", "north carolina", "north dakota", "ohio",
    "oklahoma", "oregon", "pennsylvania", "rhode island", "south carolina",
    "south dakota", "tennessee", "texas", "utah", "vermont", "virginia",
    "washington", "west virginia", "wisconsin", "wyoming", "puerto rico",
    "district of columbia",
]

# Common US metros that often appear without a state.
_US_CITIES = [
    "new york city", "nyc", "san francisco", "sf bay area", "bay area",
    "seattle", "boston", "chicago", "austin", "atlanta", "denver", "dallas",
    "houston", "miami", "philadelphia", "phoenix", "san diego", "san jose ca",
    "los angeles", "portland", "pittsburgh", "detroit", "minneapolis",
    "charlotte", "nashville", "cincinnati", "columbus", "cleveland",
    "st. louis", "kansas city", "salt lake city", "las vegas", "orlando",
    "tampa", "raleigh", "durham", "arlington", "bentonville", "sunnyvale",
    "mountain view", "palo alto", "santa clara", "cupertino", "redmond",
    "bellevue", "hoboken", "jersey city", "mclean", "reston", "bethesda",
]

_NON_US_RE = re.compile(r"\b(" + "|".join(map(re.escape, _NON_US)) + r")\b")
_US_TEXT_RE = re.compile(
    r"\b(" + "|".join(map(re.escape, _US_STATES + _US_CITIES)) + r"|"
    r"united states|usa|u\.s\.a?\.?|us remote|remote in usa|nationwide)\b")
# Two-letter state codes, matched case-sensitively so "in"/"or"/"me" don't hit.
_US_ABBR_RE = re.compile(
    r"\b(A[LKZR]|C[AOT]|DE|DC|FL|GA|HI|I[DLNA]|K[SY]|LA|M[EDAINSOT]|"
    r"N[EVHJMYCD]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[TA]|W[AVIY])\b")


def is_us(job):
    """True if the listing looks US-based. Unknown locations are dropped."""
    locs = ", ".join(job.get("locations") or []).strip()
    if not locs:
        return False
    low = locs.lower()
    if _NON_US_RE.search(low):
        return False
    if _US_TEXT_RE.search(low) or _US_ABBR_RE.search(locs):
        return True
    # Bare "Remote" with no country attached — usually US on these boards.
    return "remote" in low

# Ignore anything first posted more than this many days ago. Guards against a
# feed re-flagging an old listing as active and pinging you about a stale role.
MAX_AGE_DAYS = 14

STATE_FILE = Path(__file__).parent / "seen.json"
# Everything currently matching, written for the GitHub Pages site in docs/.
SITE_FILE = Path(__file__).parent / "docs" / "jobs.json"
UA = {"User-Agent": "Mozilla/5.0 (job-watcher)"}


# ---------------------------------------------------------------------------
# FETCH + FILTER
# ---------------------------------------------------------------------------

def get_json(url, timeout=60):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout, context=SSL_CTX) as r:
        return json.loads(r.read().decode())


def fetch_feeds():
    """Simplify and Jobright listings, without the ATS boards."""
    jobs = []
    for url in FEEDS:
        try:
            data = get_json(url)
            jobs.extend(data)
            print(f"  fetched {len(data):,} from {url.split('/')[4]}")
        except Exception as e:
            print(f"  WARN: {url} failed: {e}", file=sys.stderr)
    jobs.extend(jobright.fetch_jobright(SSL_CTX))
    return jobs


def fetch_all():
    return fetch_feeds() + ats.fetch_ats(SSL_CTX)


# Whole words only, so "International" and "Internal" don't count as intern.
_INTERN_RE = re.compile(r"\b(intern(ship)?s?|co-?ops?)\b")


def matches(job):
    if not (job.get("active") and job.get("is_visible", True)):
        return False
    if not relevant(job):
        return False
    posted = job.get("date_posted") or 0
    if posted and (time.time() - posted) > MAX_AGE_DAYS * 86400:
        return False
    return True


def relevant(job):
    """The title, term, and location filters, whether or not the listing is
    still open or recent."""
    title = (job.get("title") or "").lower()
    if str(job.get("source", "")).startswith("ats:") and not _INTERN_RE.search(title):
        return False
    if not any(k in title for k in INCLUDE):
        return False
    if any(k in title for k in EXCLUDE):
        return False

    terms = job.get("terms") or []
    if TERMS and terms and not any(t in terms for t in TERMS):
        return False   # ATS listings have no term tags; keep them

    if US_ONLY and not is_us(job):
        return False

    if LOCATIONS:
        locs = " ".join(job.get("locations") or []).lower()
        if not any(l.lower() in locs for l in LOCATIONS):
            return False

    return True


def job_key(job):
    """Stable identity. Falls back to company+title if the feed has no id."""
    return job.get("id") or f"{job.get('company_name')}::{job.get('title')}"


# Simplify rewrites titles ("Reliability Data Analyst Intern- CO" becomes
# "Data Analyst Intern") but links straight to the company's own posting, so
# the posting id in the URL is the surest cross-source match there is.
_POSTING_IDS = [
    # Workday, on {tenant}.wdN.myworkdayjobs.com or wdN.myworkdaysite.com/
    # recruiting/{tenant}: tenant plus the last path segment, which always
    # ends in _{req id}. Requiring the underscore keeps "/apply" out.
    (re.compile(r"//(?:([a-z0-9-]+)\.)?wd\d+\.myworkday(?:jobs|site)\.com/"
                r"(?:[a-z]{2}-[a-z]{2}/)?(?:recruiting/([^/]+)/)?"
                r"[^/]+/job/[^/]+/([^/?#]*_[^/?#]+)", re.I),
     lambda m: f"wd:{m[1] or m[2]}:{m[3]}"),
    (re.compile(r"greenhouse\.io/.*?jobs/(\d+)|[?&]gh_jid=(\d+)", re.I),
     lambda m: f"gh:{m[1] or m[2]}"),
    (re.compile(r"(?:lever\.co|ashbyhq\.com)/[^/]+/([0-9a-f-]{36})", re.I),
     lambda m: f"uuid:{m[1]}"),
    (re.compile(r"smartrecruiters\.com/[^/]+/(\d{6,})", re.I),
     lambda m: f"sr:{m[1]}"),
]

_CO_SUFFIXES = re.compile(
    r"\b(inc|llc|ltd|corp|corporation|co|company|group|holdings|technologies|"
    r"technology|usa|us|the)\b")
_SEASON = re.compile(
    r"\b(summer|fall|autumn|winter|spring)\b|\b20\d\d\b|\bfy\d\d\b")
_REQ_ID = re.compile(r"\b[a-z]?\d{4,}\b")
_FILLER = {"a", "an", "and", "at", "for", "in", "of", "the", "to", "with",
           "u", "s", "usa"}
# "Data Analyst Intern - TX", "Data Science Intern CO, MN". Case-sensitive
# like _US_ABBR_RE, so "Intern - IT" keeps its IT.
_TRAILING_STATES = re.compile(
    r"(?:[^A-Za-z0-9]+" + _US_ABBR_RE.pattern + r")+[^A-Za-z0-9]*$")
_STATE_CODES = dict(zip(_US_STATES, (
    "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS "
    "MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV "
    "WI WY PR DC").split()))
_STATE_NAME_RE = re.compile(r"\b(" + "|".join(_US_STATES) + r")\b")


def posting_id(url):
    """'https://x.wd5.myworkdayjobs.com/en-US/Site/job/City/Title_R123' ->
    'wd:x:title_r123'. None for URLs not on a board we recognize."""
    for rx, fmt in _POSTING_IDS:
        m = rx.search(url or "")
        if m:
            return fmt(m).lower()
    return None


def _norm(s, extra=None):
    s = (s or "").lower()
    s = re.sub(r"[‐-―]", "-", s)      # unicode dashes -> ascii
    s = s.replace("&", " and ")
    if extra:
        s = extra(s)
    s = re.sub(r"[^a-z0-9]+", " ", s)
    return " ".join(s.split())


def _title_words(title):
    t = _norm(title, lambda s: _REQ_ID.sub(" ", _SEASON.sub(" ", s)))
    t = re.sub(r"\binternships?\b", "intern", t)
    return re.sub(r"\b(co op|coop)\b", "intern", t)


def dedupe_key(job):
    """Source-agnostic identity, so the same role from the Simplify feed and
    from a company's own ATS board doesn't get posted twice.

    Normalizes away the things that differ between sources: company suffixes,
    season/year tags, requisition ids, and 'internship' vs 'intern'. These
    keys live in seen.json, so changing what this returns re-alerts roles."""
    company = _norm(job.get("company_name"), lambda s: _CO_SUFFIXES.sub(" ", s))
    title = _title_words(job.get("title"))
    if not company or not title:      # too little to match on — stay unique
        return f"!{job_key(job)}"
    return f"{company.replace(' ', '')}::{title}"


def _company(job):
    """'The Hartford' -> ('hartford',). Unlike dedupe_key, suffixes stay:
    _same_role matches on prefixes, and with 'Group' stripped, Capital Group
    would be a prefix of Capital One."""
    words = _norm(job.get("company_name")).split()
    return tuple(words[1:] if words[:1] == ["the"] else words)


def _loose_title(job):
    """dedupe_key's title, loosened for _same_role: trailing state codes and
    filler words dropped and the rest sorted, so 'Summer 2027 Intern - Data
    Analyst' and 'Data Analyst Intern - WI' both become 'analyst data intern'."""
    t = _title_words(_TRAILING_STATES.sub("", job.get("title") or ""))
    return " ".join(sorted(set(t.split()) - _FILLER))


def _states(job):
    """US state codes named in the listing's locations."""
    found = set()
    for loc in job.get("locations") or []:
        found.update(_US_ABBR_RE.findall(loc))
        found.update(_STATE_CODES[n] for n in _STATE_NAME_RE.findall(loc.lower()))
    return found


def _own_keys(job):
    keys = {job_key(job), f"dk:{dedupe_key(job)}"}
    if pid := posting_id(job.get("url")):
        keys.add(f"pid:{pid}")
    return keys


def seen_keys(job):
    """Every key that should mark this job as seen. A listing that absorbed
    duplicates carries their keys too: if any copy was seen, it was."""
    return job.get("_keys") or _own_keys(job)


def _same_role(a, b):
    """The looser match, for two listings with the same _loose_title. The
    company names must agree as far as the shorter one goes ('Corning' /
    'Corning Incorporated'), and the locations must share a state, so 'Data
    Analyst Intern - TX' can't swallow a Denver role that Simplify retitled
    'Data Analyst Intern'."""
    ca, cb = _company(a), _company(b)
    n = min(len(ca), len(cb))
    if not n or ca[:n] != cb[:n]:
        return False
    sa, sb = _states(a), _states(b)
    return not sa or not sb or bool(sa & sb)


def drop_cross_source_dupes(jobs):
    """Within one run, keep one copy of each role. Prefer the direct-ATS
    version — it links to the company's own posting.

    Listings are the same role if they share any key (id, dedupe key, posting
    id) or pass _same_role. Matches chain, so a Simplify copy can tie a board
    copy to a Jobright copy, but _same_role never joins two groups that each
    point at a different posting. The kept copy carries every copy's seen
    keys."""
    parent = list(range(len(jobs)))
    pids = [{p} if (p := posting_id(j.get("url"))) else set() for j in jobs]

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    def join(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[ra] = rb
            pids[rb] |= pids[ra]

    owner, by_title = {}, defaultdict(list)
    for i, j in enumerate(jobs):
        for k in _own_keys(j):
            join(i, owner.setdefault(k, i))
        if t := _loose_title(j):
            by_title[t].append(i)
    for idxs in by_title.values():
        for a, b in combinations(idxs, 2):
            pa, pb = pids[find(a)], pids[find(b)]
            if pa and pb and not pa & pb:
                continue    # two postings, however alike the titles
            if _same_role(jobs[a], jobs[b]):
                join(a, b)

    groups = defaultdict(list)
    for i, j in enumerate(jobs):
        groups[find(i)].append(j)
    is_ats = lambda x: str(x.get("source", "")).startswith("ats:")
    out = []
    for copies in groups.values():
        keep = next((c for c in copies if is_ats(c)), copies[0])
        if len(copies) > 1:
            keep = {**keep, "_keys": set().union(*map(_own_keys, copies))}
        out.append(keep)
    return out


# ---------------------------------------------------------------------------
# NOTIFY
# ---------------------------------------------------------------------------

def post(payload, hook=None):
    hook = hook or WEBHOOK_URL
    if not hook:
        print("ERROR: WEBHOOK_URL not set", file=sys.stderr)
        return False
    req = urllib.request.Request(
        hook,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", **UA},
    )
    try:
        with urllib.request.urlopen(req, timeout=30, context=SSL_CTX) as r:
            return r.status < 300
    except Exception as e:
        print(f"ERROR posting: {e}", file=sys.stderr)
        return False


def human_age(ts):
    """'3h ago' style, for Slack and dry-run output."""
    if not ts:
        return "unknown"
    secs = time.time() - ts
    if secs < 0:
        return "just posted"
    mins = secs / 60
    if mins < 60:
        return "just posted" if mins < 5 else f"{int(mins)}m ago"
    hours = mins / 60
    if hours < 24:
        return f"{int(hours)}h ago"
    days = hours / 24
    if days < 14:
        return f"{int(days)}d ago"
    return f"{int(days / 7)}w ago"


def freshness_color(ts):
    """Green under a day, amber under three, grey beyond."""
    if not ts:
        return 0x95A5A6
    hrs = (time.time() - ts) / 3600
    return 0x2ECC71 if hrs < 24 else 0xF1C40F if hrs < 72 else 0x95A5A6


def fmt_line(job):
    loc = ", ".join((job.get("locations") or ["—"])[:3])
    terms = "/".join(job.get("terms") or [])
    return (job["company_name"], job["title"], loc, terms,
            job.get("url", ""), job.get("date_posted") or 0)


def notify_discord(jobs, hook=None):
    # Discord allows 10 embeds per message.
    for i in range(0, len(jobs), 10):
        chunk = jobs[i:i + 10]
        embeds = []
        for j in chunk:
            company, title, loc, terms, url, posted = fmt_line(j)
            embeds.append({
                "title": f"{title[:200]}",
                "url": url,
                "color": freshness_color(posted),
                "fields": [
                    {"name": "Company", "value": company[:100], "inline": True},
                    {"name": "Location", "value": loc[:100], "inline": True},
                    {"name": "Term", "value": terms[:100] or "—", "inline": True},
                    {"name": "Posted", "value": (
                        f"<t:{posted}:d> — <t:{posted}:R>" if posted else "unknown"
                    ), "inline": False},
                ],
            })
        post({"content": f"**{len(chunk)} new analyst role(s)**", "embeds": embeds}, hook)
        time.sleep(1)  # stay under Discord's rate limit


def notify_slack(jobs, hook=None):
    for i in range(0, len(jobs), 20):
        chunk = jobs[i:i + 20]
        lines = []
        for j in chunk:
            company, title, loc, terms, url, posted = fmt_line(j)
            lines.append(f"• <{url}|*{title}*> — {company} · {loc} · {terms}"
                         f" · _posted {human_age(posted)}_")
        post({
            "text": f"{len(chunk)} new analyst role(s)",
            "blocks": [{
                "type": "section",
                "text": {"type": "mrkdwn", "text": "\n".join(lines)[:2900]},
            }],
        }, hook)
        time.sleep(1)


# ---------------------------------------------------------------------------
# SITE EXPORT
# ---------------------------------------------------------------------------

_BOARD_NAMES = {"gh": "Greenhouse", "lv": "Lever", "as": "Ashby",
                "sr": "SmartRecruiters", "wd": "Workday"}


def _site_source(job):
    """('simplify' | 'jobright' | 'ats', board name or None)."""
    src = str(job.get("source", ""))
    if src.startswith("ats:"):
        return "ats", _BOARD_NAMES.get(str(job.get("id", ""))[:2])
    if src == "jobright":
        return "jobright", None
    return "simplify", None


def export_site(hits, all_jobs, details_cache=None):
    """Export every listing that currently passes the filters.

    When Supabase is configured, upserts listings + extracted details into
    Supabase (and marks dropped listings inactive without deleting them).
    Otherwise writes docs/jobs.json as a local/static fallback."""
    use_sb = supabase_sync.enabled()
    prev = {}
    prev_active_ids = set()
    if use_sb:
        prev, prev_active_ids = supabase_sync.load_existing_first_seen(SSL_CTX, SITE_FILE)
    elif SITE_FILE.exists():
        try:
            prev = {j["id"]: j.get("first_seen")
                    for j in json.loads(SITE_FILE.read_text()).get("jobs", [])}
        except (ValueError, KeyError, TypeError):
            pass

    now = int(time.time())
    info = details_cache if details_cache is not None else details.load(SSL_CTX if use_sb else None)
    jobs = []
    sb_rows = []
    for j in sorted(hits, key=lambda x: x.get("date_posted") or 0, reverse=True):
        source, board = _site_source(j)
        jid = job_key(j)
        company = j.get("company_name", "")
        title = j.get("title", "")
        url = j.get("url", "")
        locations = [l for l in (j.get("locations") or []) if l]
        terms = [t for t in (j.get("terms") or [])
                 if t.strip().lower() not in ("n/a", "na", "")]
        posted = j.get("date_posted") or 0
        updated = j.get("date_updated") or 0
        s_keys = sorted(seen_keys(j))
        first_seen = min((prev[k] for k in s_keys if prev.get(k)), default=now)
        read_details = details.public(info.get(jid))

        entry = {
            "id": jid,
            "title": title,
            "company": company,
            "locations": locations,
            "terms": terms,
            "url": url,
            "posted": posted,
            "updated": updated,
            "first_seen": first_seen,
            "source": source,
            "board": board,
            "category": j.get("category"),
            "sponsorship": j.get("sponsorship"),
            "degrees": j.get("degrees") or [],
            "company_url": j.get("company_url"),
        }
        if read_details:
            entry["details"] = read_details
        jobs.append(entry)

        sb_rows.append({
            "id": jid,
            "dedupe_key": dedupe_key(j),
            "req_id": supabase_sync.extract_req_id(jid, url, title) or None,
            "title": title,
            "company": company,
            "company_key": _company_key(company) or _norm(company).replace(" ", "") or "unknown",
            "locations": locations,
            "terms": terms,
            "url": url,
            "posted_ts": posted,
            "updated_ts": updated,
            "first_seen_ts": first_seen,
            "last_seen_ts": now,
            "source": source,
            "board": board,
            "category": j.get("category"),
            "sponsorship": j.get("sponsorship"),
            "degrees": j.get("degrees") or [],
            "company_url": j.get("company_url"),
            "details": read_details,
            "seen_keys": s_keys,
            "is_active": True,
        })

    is_ats = lambda j: str(j.get("source", "")).startswith("ats:")
    scanned = {
        "feeds": sum(1 for j in all_jobs if not is_ats(j)),
        "ats": sum(1 for j in all_jobs if is_ats(j)),
        "boards": len(ats.COMPANIES),
    }
    polled_names = ats.company_names()

    if use_sb:
        supabase_sync.sync_jobs(sb_rows, prev_active_ids, scanned, polled_names, now, SSL_CTX)
        return

    payload = {
        "generated_at": now,
        "scanned": scanned,
        "companies_polled": polled_names,
        "jobs": jobs,
    }
    SITE_FILE.parent.mkdir(exist_ok=True)
    SITE_FILE.write_text(json.dumps(payload, indent=0, ensure_ascii=False))
    print(f"  exported {len(jobs)} listings to {SITE_FILE.relative_to(Path(__file__).parent)}")


# ---------------------------------------------------------------------------
# BOARD DISCOVERY
# ---------------------------------------------------------------------------

# A board that didn't respond when checked is tried again after this long.
RETRY_FAILED_DAYS = 7

# Queued companies checked per run, so a long board_queue.json opens its pull
# requests over a few runs instead of all at once.
QUEUE_PER_RUN = 40


def _company_key(name):
    """'Expedia Group, Inc.' -> 'expedia': dedupe_key's company half."""
    return _norm(name, lambda s: _CO_SUFFIXES.sub(" ", s)).replace(" ", "")


def _file_stem(name):
    """'Bank of Montreal' -> 'bank-of-montreal', the company's file in boards/."""
    return _norm(name).replace(" ", "-")


def _tag_board(tag):
    """'workday/geico.wd1/External' -> ('workday', 'geico.wd1/external')."""
    kind, _, slug = tag.partition("/")
    return kind, slug.lower()


def suggest_boards(mode="write"):
    """Find the job boards of feed companies that aren't polled directly yet.

    Every visible feed listing that passes the title and location filters
    counts, open or closed: a company that posted an analyst internship this
    season is worth watching for its next one. Simplify links straight to the
    company's posting, so the link names the board. Each new board is fetched
    once first. One that fails is noted under "failed" in board_notes.json and
    tried again after RETRY_FAILED_DAYS. A company whose links all point
    somewhere ats.py can't poll (iCIMS, Taleo, its own careers site, or
    Jobright, which never links out) is noted under "unsupported" and left to
    the feeds, which keep fetching its listings either way.

    Boards in board_queue.json count as if a feed had linked to them, for up
    to QUEUE_PER_RUN companies a run. A queued board leaves the queue once it's polled or
    proposed; one that fails stays and is retried like any other.

    mode "write" adds the new boards to boards/ directly, "dry-run" only
    prints them, and "prs" opens a pull request per company (the Friday
    workflow). A board already proposed in a pull request isn't proposed
    again, whether that pull request was merged or closed."""
    notes = ats.load_notes()
    today = date.today()
    polled = {(kind, slug.lower()) for kind, slug in ats.COMPANIES}
    proposed = {_tag_board(tag) for tag in notes["proposed"]}
    polled_names = {_company_key(n) for n in ats.company_names()}

    boards, elsewhere, names = defaultdict(set), defaultdict(set), {}
    links = defaultdict(list)          # board -> a few feed listings naming it
    for j in fetch_feeds():
        if not (j.get("is_visible", True) and relevant(j)):
            continue
        key = _company_key(j.get("company_name"))
        if not key:
            continue
        names.setdefault(key, j["company_name"].strip())
        kind, where = ats.board_for_link(j.get("url"))
        if not kind:
            elsewhere[key].add(where)
            continue
        boards[key].add((kind, where))
        if len(refs := links[(kind, where.lower())]) < 5:
            refs.append(j)

    # Boards queued by hand, with the reason each was picked.
    queue = ats.load_queue()
    feed_boards = {(kind, slug.lower()) for bs in boards.values() for kind, slug in bs}
    why = {}
    for tag, q in queue.items():
        kind, _, slug = tag.partition("/")
        key = _company_key(q.get("company") or "")
        if not key or not slug or kind not in ats._FETCHERS:
            continue
        names.setdefault(key, q["company"].strip())
        boards[key].add((kind, slug))
        why[(kind, slug.lower())] = q.get("why") or "added to board_queue.json"

    def due(kind, slug):
        failed = notes["failed"].get(f"{kind}/{slug}")
        return not failed or (today - date.fromisoformat(failed["checked"])).days \
            >= RETRY_FAILED_DAYS

    # Links spell some slugs in more than one case ("BoschGroup", "boschgroup"),
    # and one board can be linked from two companies' listings: check it once.
    todo, queued, from_queue = [], set(), set()
    for key in sorted(boards):
        for kind, slug in sorted(boards[key]):
            board = (kind, slug.lower())
            if board in polled or board in proposed or board in queued \
                    or not due(kind, slug):
                continue
            if board not in feed_boards:
                if key not in from_queue and len(from_queue) >= QUEUE_PER_RUN:
                    continue
                from_queue.add(key)
            queued.add(board)
            todo.append((key, kind, slug))
    print(f"  {len(boards)} feed or queued companies have a board; "
          f"{len(todo)} new board(s) to check, {len(from_queue)} queued"
          f" companies among them")
    results = ats.probe_boards(SSL_CTX, [(kind, slug) for _, kind, slug in todo])

    new = defaultdict(list)            # company key -> [(kind, slug, listings)]
    failed = 0
    for (key, kind, slug), (jobs, err) in zip(todo, results):
        tag = f"{kind}/{slug}"
        if err:
            failed += 1
            notes["failed"][tag] = {"company": names[key], "error": err[:200],
                                    "checked": today.isoformat()}
            print(f"    failed  {names[key]}: {tag} ({err[:120]})")
            continue
        notes["failed"].pop(tag, None)
        new[key].append((kind, slug, jobs))
        print(f"    found   {names[key]}: {tag} ({len(jobs)} open roles, "
              f"{sum(map(matches, jobs))} pass the filters)")

    # Unsupported: no board link at all, and not already polled under its name.
    # A company that gets a board later comes off the list.
    has_board = set(boards) | polled_names
    unsupported = {name: v for name, v in notes["unsupported"].items()
                   if _company_key(name) not in has_board}
    listed = {_company_key(name): name for name in unsupported}
    noted = 0
    for key in sorted(elsewhere.keys() - has_board):
        name = listed.get(key, names[key])
        entry = unsupported.get(name)
        if entry is None:
            noted += 1
            entry = unsupported[name] = {"via": [], "noted": today.isoformat()}
        entry["via"] = sorted(set(entry.get("via") or []) | elsewhere[key])
    notes["unsupported"] = dict(sorted(unsupported.items(), key=lambda kv: kv[0].lower()))
    notes["failed"] = {tag: v for tag, v in sorted(notes["failed"].items())
                       if _tag_board(tag) not in polled | proposed}

    print(f"  {sum(map(len, new.values()))} new board(s) at {len(new)} companies,"
          f" {failed} failed; {len(unsupported)} companies can't be polled"
          f" directly ({noted} new), left to the feeds")
    if mode == "dry-run":
        print("  dry run: boards/ and board_notes.json not written")
        return

    # Each company's file in boards/ after its new boards are added. A company
    # that already has one (a second board turned up) keeps its file name.
    found = ats.load_found()
    stems = {_company_key(d.get("company")): stem for stem, d in found.items()}
    files = {}
    for key, found_boards in new.items():
        stem = stems.get(key) or _file_stem(names[key])
        data = found.get(stem) or {"company": names[key], "boards": []}
        data["boards"] = sorted(
            data["boards"] + [{"kind": kind, "slug": slug, "added": today.isoformat()}
                              for kind, slug, _ in found_boards],
            key=lambda b: (b["kind"], b["slug"].lower()))
        files[key] = (stem, data)

    missed = 0
    if mode == "prs":
        missed = _open_board_prs(new, files, names, links, notes, today, why)
    else:
        for stem, data in files.values():
            ats.save_found(stem, data)
            polled |= {(b["kind"], b["slug"].lower()) for b in data["boards"]}
    ats.save_notes(notes)

    # Drop queued boards that are now polled or offered in a pull request.
    done = polled | {_tag_board(tag) for tag in notes["proposed"]}
    left = {tag: q for tag, q in queue.items() if _tag_board(tag) not in done}
    if left != queue:
        ats.save_queue(left)
        print(f"  board_queue.json: {len(queue) - len(left)} done,"
              f" {len(left)} still queued")
    return missed


def _run(*cmd, stdin=None):
    """Run git or gh and return its output. Raises RuntimeError on failure."""
    r = subprocess.run(cmd, input=stdin, capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(f"{' '.join(cmd[:3])}: {(r.stderr or r.stdout).strip()[:300]}")
    return r.stdout.strip()


def _md(text):
    """Feed text that's safe inside a markdown link label."""
    return str(text or "").replace("[", "(").replace("]", ")").strip()


def _pr_body(company, found_boards, links, why=None):
    why = why or {}
    reasons = [why[(kind, slug.lower())] for kind, slug, _ in found_boards
               if (kind, slug.lower()) in why]
    fed = any(links[(kind, slug.lower())] for kind, slug, _ in found_boards)
    if reasons and not fed:
        intro = (f"{company} was queued for review in board_queue.json: "
                 f"{reasons[0]}")
    else:
        intro = (f"Simplify links {company}'s analyst internships to "
                 f"{'a board' if len(found_boards) == 1 else 'boards'} the"
                 f" watcher doesn't poll yet.")
    lines = [intro, "",
             "| Board | Open roles | Pass your filters now |", "|---|---|---|"]
    hits = []
    for kind, slug, jobs in found_boards:
        ok = [j for j in jobs if matches(j)]
        hits += ok
        lines.append(f"| [{kind} `{slug}`]({ats.board_url(kind, slug)}) "
                     f"| {len(jobs)} | {len(ok)} |")
    if hits:
        lines += ["", "Roles on it that pass your filters:"]
        for j in hits[:10]:
            where = ", ".join(l for l in j.get("locations") or [] if l)
            lines.append(f"- [{_md(j.get('title'))}]({j.get('url')})"
                         + (f" ({where})" if where else ""))
        if len(hits) > 10:
            lines.append(f"- and {len(hits) - 10} more")
    if fed:
        lines += ["", "Feed listings that link here:"]
        for kind, slug, _ in found_boards:
            for j in links[(kind, slug.lower())]:
                lines.append(f"- [{_md(j.get('title'))}]({j.get('url')})")
    lines += ["", "Merge to start polling on the next run. Closing declines it:"
              " board_notes.json records this pull request, so the board isn't"
              " proposed again."]
    return "\n".join(lines)


def _open_board_prs(new, files, names, links, notes, today, why=None):
    """One branch and pull request per company, each adding or updating that
    company's file in boards/. Expects a clean checkout of the base branch,
    git push access, and an authenticated gh; leaves the base checked out. A
    company whose pull request couldn't be opened isn't recorded, so the next
    run tries again. Returns how many companies didn't get one."""
    base = _run("git", "rev-parse", "--abbrev-ref", "HEAD")
    opened = 0
    for key in sorted(new):
        stem, data = files[key]
        company = names[key]
        noun = "job board" if len(new[key]) == 1 else "job boards"
        branch = f"boards/{stem}-{today:%Y%m%d}"
        pushed, url = False, None
        try:
            _run("git", "switch", "-c", branch)
            _run("git", "add", str(ats.save_found(stem, data)))
            _run("git", "commit", "-m", f"poll {company}'s {noun}")
            _run("git", "push", "-f", "origin", branch)
            pushed = True
            url = _run("gh", "pr", "create", "--base", base, "--head", branch,
                       "--title", f"Poll {company}'s {noun}", "--body-file", "-",
                       stdin=_pr_body(company, new[key], links, why))
        except RuntimeError as e:
            print(f"  WARN: no pull request for {company}: {e}", file=sys.stderr)
        finally:
            subprocess.run(["git", "switch", "-f", base], capture_output=True)
            subprocess.run(["git", "branch", "-D", branch], capture_output=True)
            if pushed and not url:
                subprocess.run(["git", "push", "origin", "--delete", branch],
                               capture_output=True)
        if url:
            opened += 1
            for kind, slug, _ in new[key]:
                notes["proposed"][f"{kind}/{slug}"] = {
                    "company": company, "pr": url, "proposed": today.isoformat()}
            print(f"    opened  {company}: {url}")
    notes["proposed"] = dict(sorted(notes["proposed"].items()))
    print(f"  {opened} pull request(s) opened")
    return len(new) - opened


# ---------------------------------------------------------------------------
# MAIN
# ---------------------------------------------------------------------------

def dispatch(jobs):
    """Route ATS-sourced jobs to their own channel when one is configured."""
    notify = notify_slack if WEBHOOK_KIND == "slack" else notify_discord
    is_ats = lambda j: str(j.get("source", "")).startswith("ats:")
    if WEBHOOK_URL_ATS:
        ats_jobs = [j for j in jobs if is_ats(j)]
        feed_jobs = [j for j in jobs if not is_ats(j)]
        if ats_jobs:
            notify(ats_jobs, WEBHOOK_URL_ATS)
        if feed_jobs:
            notify(feed_jobs)
    else:
        notify(jobs)


def _discord_heartbeat(msg, hook, state, key, repost=False):
    """Post the heartbeat once, then edit that same message every later run.

    With repost=True (channel just got new job posts), delete and re-post
    instead, so the heartbeat stays the newest message in the channel.
    """
    if not hook:
        return
    ids = state.setdefault("heartbeat", {})
    body = json.dumps({"content": msg}).encode()
    headers = {"Content-Type": "application/json", **UA}

    mid = ids.get(key)
    if mid and repost:  # drop the old message; fresh one lands below the jobs
        req = urllib.request.Request(f"{hook}/messages/{mid}",
                                     method="DELETE", headers=dict(UA))
        try:
            with urllib.request.urlopen(req, timeout=30, context=SSL_CTX):
                pass
        except Exception:
            pass  # already gone — fine either way
        mid = None

    if mid:  # try editing the existing message
        req = urllib.request.Request(f"{hook}/messages/{mid}", data=body,
                                     method="PATCH", headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=30, context=SSL_CTX):
                return
        except Exception:
            pass  # message deleted or id stale — post a fresh one

    sep = "&" if "?" in hook else "?"
    req = urllib.request.Request(f"{hook}{sep}wait=true", data=body,
                                 headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=30, context=SSL_CTX) as r:
            ids[key] = json.loads(r.read().decode()).get("id")
    except Exception as e:
        print(f"ERROR heartbeat: {e}", file=sys.stderr)


def company_summary(budget=1200):
    """Company names for the heartbeat, trimmed to fit. Discord caps a message
    at 2,000 characters and the full list is now longer than that, so name as
    many as fit and count the rest. The site lists all of them."""
    names = ats.company_names()
    shown, used = [], 0
    for n in names:
        if used + len(n) + 2 > budget:
            break
        shown.append(n)
        used += len(n) + 2
    rest = len(names) - len(shown)
    return ", ".join(shown) + (f", and {rest} more" if rest else "")


def post_status(fresh, all_jobs, state):
    """Self-editing heartbeat per channel: what was checked, and when."""
    is_ats = lambda j: str(j.get("source", "")).startswith("ats:")
    ats_new = sum(1 for j in fresh if is_ats(j))
    feed_new = len(fresh) - ats_new
    feed_total = sum(1 for j in all_jobs if not is_ats(j))
    stamp = f"<t:{int(time.time())}:R>"

    ats_msg = (f"Checked {len(ats.COMPANIES)} company boards for analyst "
               f"openings — {company_summary()} — last run {stamp}")
    if ats_new:
        ats_msg += f" — **{ats_new} new this run**"
    feed_msg = (f"Checked {feed_total:,} Simplify + Jobright feed listings"
                f" for analyst openings — last run {stamp}")
    if feed_new:
        feed_msg += f" — **{feed_new} new this run**"

    if WEBHOOK_KIND == "slack":  # Slack webhooks can't edit; post plainly
        post({"text": ats_msg}, WEBHOOK_URL_ATS or WEBHOOK_URL)
        post({"text": feed_msg}, WEBHOOK_URL)
        return
    _discord_heartbeat(ats_msg, WEBHOOK_URL_ATS or WEBHOOK_URL, state, "ats",
                       repost=ats_new > 0)
    _discord_heartbeat(feed_msg, WEBHOOK_URL, state, "main",
                       repost=feed_new > 0)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seed", action="store_true",
                    help="mark everything currently open as seen, send nothing")
    ap.add_argument("--dry-run", action="store_true",
                    help="print matches instead of posting")
    ap.add_argument("--check-ats", action="store_true",
                    help="verify every configured ATS slug responds, then exit")
    ap.add_argument("--test", type=int, metavar="N", nargs="?", const=3,
                    help="post the N newest matches to check formatting; "
                         "does not modify seen.json")
    ap.add_argument("--export", action="store_true",
                    help="sync active listings to Supabase (or docs/jobs.json) "
                         "and exit; posts nothing, leaves seen state alone")
    ap.add_argument("--details", action="store_true",
                    help="read every unread matching posting now, export "
                         "listings, and exit; posts nothing")
    ap.add_argument("--sync-supabase", action="store_true",
                    help="bootstrap/sync seen state, posting details, and "
                         "active listings into Supabase without posting to Discord")
    ap.add_argument("--suggest-boards", action="store_true",
                    help="add boards/ files for feed companies that aren't "
                         "polled directly yet, then exit (with --dry-run, "
                         "print them without writing)")
    ap.add_argument("--open-prs", action="store_true",
                    help="with --suggest-boards: open a pull request per "
                         "company instead of writing boards/ (needs gh)")
    args = ap.parse_args()

    if args.check_ats:
        sys.exit(0 if ats.check_ats(SSL_CTX) else 1)
    if args.suggest_boards:
        print(f"[{datetime.now(timezone.utc):%Y-%m-%d %H:%M UTC}] looking for new boards...")
        mode = "dry-run" if args.dry_run else "prs" if args.open_prs else "write"
        sys.exit(1 if suggest_boards(mode) else 0)   # a PR that didn't open

    print(f"[{datetime.now(timezone.utc):%Y-%m-%d %H:%M UTC}] polling...")
    if supabase_sync.enabled():
        supabase_sync.verify_connection(SSL_CTX)
    all_jobs = fetch_all()
    hits = [j for j in all_jobs if matches(j)]
    deduped = drop_cross_source_dupes(hits)
    if len(deduped) < len(hits):
        print(f"  {len(hits)} listings match your filters"
              f" ({len(hits) - len(deduped)} cross-source duplicates merged)")
    else:
        print(f"  {len(hits)} listings match your filters")
    hits = deduped

    if args.export:
        export_site(hits, all_jobs)
        return

    if args.details:
        d_cache = details.update([(job_key(j), j.get("url")) for j in hits], SSL_CTX, limit=None)
        export_site(hits, all_jobs, details_cache=d_cache)
        return

    use_sb = supabase_sync.enabled()
    initial_seen = set()
    if use_sb:
        state, initial_seen = supabase_sync.load_watcher_state(SSL_CTX, STATE_FILE)
    else:
        state = json.loads(STATE_FILE.read_text()) if STATE_FILE.exists() else {}
    seen = set(state.get("seen", []))

    if args.sync_supabase:
        if not use_sb:
            sys.exit("ERROR: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set for --sync-supabase")
        d_cache = details.update([(job_key(j), j.get("url")) for j in hits], SSL_CTX, limit=None)
        export_site(hits, all_jobs, details_cache=d_cache)
        for j in hits:
            seen |= seen_keys(j)
        state["seen"] = sorted(seen)
        supabase_sync.save_watcher_state(state, initial_seen, SSL_CTX)
        return

    fresh = [j for j in hits if not (seen_keys(j) & seen)]
    fresh.sort(key=lambda j: j.get("date_posted", 0), reverse=True)
    print(f"  {len(fresh)} are new since last run")

    if args.test:
        sample = sorted(hits, key=lambda j: j.get("date_posted", 0),
                        reverse=True)[:args.test]
        print(f"  TEST: posting {len(sample)} newest match(es), state untouched")
        dispatch(sample)
        return

    if args.seed:
        seeded = set(seen)
        if hits:
            seeded |= set().union(*(seen_keys(j) for j in hits))
        state["seen"] = sorted(seeded)
        if use_sb:
            supabase_sync.save_watcher_state(state, initial_seen, SSL_CTX)
        else:
            STATE_FILE.write_text(json.dumps(state))
        print(f"  seeded {len(hits)} listings. Future runs alert on new ones only.")
        return

    if fresh and args.dry_run:
        for j in fresh:
            company, title, loc, terms, url, posted = fmt_line(j)
            print(f"    [{human_age(posted):>12}] {company} | {title} | {loc}")
    elif fresh:
        dispatch(fresh)
        print(f"  posted {len(fresh)}")

    # Persist. Keep seen keys for everything currently matching so a role that
    # briefly disappears from the feed doesn't re-alert when it comes back.
    # post_status may stash heartbeat message ids in state, so save after.
    if not args.dry_run:
        d_cache = None
        try:
            d_cache = details.update([(job_key(j), j.get("url")) for j in hits], SSL_CTX)
        except Exception as e:
            print(f"  WARN: reading postings failed: {e}", file=sys.stderr)
        export_site(hits, all_jobs, details_cache=d_cache)
        post_status(fresh, all_jobs, state)
        for j in hits:
            seen |= seen_keys(j)
        state["seen"] = sorted(seen)
        if use_sb:
            supabase_sync.save_watcher_state(state, initial_seen, SSL_CTX)
        else:
            STATE_FILE.write_text(json.dumps(state))


if __name__ == "__main__":
    main()
