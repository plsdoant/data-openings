"""
Job descriptions, and what they say about who can apply.

The feeds and boards give a title, a location, and a date. This fetches each
listing's full posting once, from the public API behind the board it's on,
and pulls out what a student needs to know before applying: the degrees it
accepts, the graduation window, work authorization, clearance, pay, where
the work happens, and the tools it asks for. Only those fields are kept, in
details.json, and exported with the listing. The description itself isn't
stored: the repo and the site are public, and the fields are all the site
uses.

Where the text comes from, by the listing's link:

  Workday          <tenant>.wdN.myworkdayjobs.com, wdN.myworkdaysite.com
  Greenhouse       (job-)boards.greenhouse.io, or ?gh_jid= on a company site
  Lever            jobs.lever.co
  Ashby            jobs.ashbyhq.com (the board's listing carries the text)
  SmartRecruiters  jobs.smartrecruiters.com
  Workable         apply.workable.com
  Oracle           *.oraclecloud.com/hcmUI/CandidateExperience/...
  anything else    the schema.org JobPosting most career sites embed for
                   search engines (Jibe, newer Taleo, ...)

Each listing is fetched once. A failed fetch is retried a couple of times
over a few days, then left alone. Entries outlive their listing by a couple
of months, so a role that drops off the feed and comes back isn't fetched
again.

Check one posting by hand:  python3 details.py <url> [--text]
"""

import concurrent.futures as cf
import html
import json
import re
import sys
import threading
import time
import urllib.request
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import parse_qs, quote, urlparse

DETAILS_FILE = Path(__file__).parent / "details.json"

FETCH_PER_RUN = 40     # postings read per run; the rest wait for the next one
RETRY_DAYS = 2         # a failed fetch is tried again after this long...
MAX_TRIES = 3          # ...this many times in all
KEEP_DAYS = 60         # an entry is dropped this long after its listing closes

# Never fetched. Jobright's pages are its own write-ups of a posting rather
# than the posting, so they're left out for now, though its robots.txt
# allows them. LinkedIn and Handshake need a login. go.vansh.nyc only redirects
# to postings, and its robots.txt disallows bots.
SKIP_HOSTS = ("jobright.ai", "linkedin.com", "joinhandshake.com",
              "go.vansh.nyc")

# What a fetched posting contributes to the site. Anything not found is
# left out rather than guessed.
FIELDS = ("degrees", "grad", "sponsorship", "citizenship", "clearance",
          "pay", "mode", "skills", "gpa", "years")

_TIMEOUT = 20
_UA = "Mozilla/5.0 (job-watcher)"


# ---------------------------------------------------------------------------
# FETCH
# ---------------------------------------------------------------------------

def _get(url, ctx, accept="application/json"):
    """(body, final url)."""
    req = urllib.request.Request(url, headers={"User-Agent": _UA, "Accept": accept})
    with urllib.request.urlopen(req, timeout=_TIMEOUT, context=ctx) as r:
        return r.read().decode("utf-8", "replace"), r.geturl()


def _json(url, ctx):
    return json.loads(_get(url, ctx)[0])


class _Text(HTMLParser):
    """Visible text of an HTML fragment, one block element per line."""
    BLOCK = {"p", "div", "br", "li", "ul", "ol", "tr", "td", "section",
             "h1", "h2", "h3", "h4", "h5", "h6", "table", "article"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out, self.skip = [], 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.skip += 1
        elif tag in self.BLOCK:
            self.out.append("\n")

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.skip = max(0, self.skip - 1)
        elif tag in self.BLOCK:
            self.out.append("\n")

    def handle_data(self, data):
        if not self.skip:
            self.out.append(data)


def text_of(s):
    if not s:
        return ""
    if "&lt;" in s:                 # Greenhouse escapes its HTML
        s = html.unescape(s)
    p = _Text()
    p.feed(s)
    t = "".join(p.out)
    if "&#" in t or "&amp;" in t:     # double-escaped entities survive one pass
        t = html.unescape(t)
    t = re.sub(r"[ \t\r\f\v\xa0​]+", " ", t)
    t = re.sub(r"\n\s*\n+", "\n", t)
    return t.strip()


def _mode(s):
    """A board's own work-arrangement field, normalized."""
    s = re.sub(r"[^a-z]", "", str(s or "").lower())
    if s in ("onsite", "inoffice", "inperson"):
        return "onsite"
    if s in ("remote", "telecommute", "fullyremote"):
        return "remote"
    if s == "hybrid":
        return "hybrid"
    return None


_PER = {"hour": "hour", "hourly": "hour", "year": "year", "yearly": "year",
        "annual": "year", "annually": "year", "month": "month",
        "monthly": "month", "week": "week", "weekly": "week"}


def _per(s):
    s = str(s or "").lower()
    for k, v in _PER.items():
        if k in s:
            return v
    return None


def _workday(url, ctx):
    u = urlparse(url)
    parts = [p for p in u.path.split("/") if p]
    if parts and re.fullmatch(r"[a-z]{2}-[A-Za-z]{2}", parts[0]):
        parts = parts[1:]                                   # en-US
    if u.hostname.endswith("myworkdaysite.com"):
        if parts[:1] != ["recruiting"]:
            raise ValueError("unrecognized Workday link")
        tenant, parts = parts[1], parts[2:]
    else:
        tenant = u.hostname.split(".")[0]
    site, job = parts[0], parts.index("job")
    rest = [p for p in parts[job:] if p != "apply"]
    d = _json(f"https://{u.hostname}/wday/cxs/{tenant}/{site}/{'/'.join(rest)}", ctx)
    info = d.get("jobPostingInfo") or {}
    return {"text": text_of(info.get("jobDescription")), "via": "workday"}


def _greenhouse(url, ctx):
    u = urlparse(url)
    q = parse_qs(u.query)
    m = re.search(r"greenhouse\.io/(?:embed/job_app\?for=)?([^/?&]+)/jobs/(\d+)", url)
    if m:
        slug, jid = m[1], m[2]
    else:
        jid = (q.get("gh_jid") or q.get("token") or [None])[0]
        slug = (q.get("for") or [None])[0]
        if not jid:
            raise ValueError("no Greenhouse job id")
        if not slug:
            # A company site with ?gh_jid=: Greenhouse's embed link redirects
            # to one that names the board.
            _, final = _get(f"https://boards.greenhouse.io/embed/job_app?token={jid}", ctx, "text/html")
            slug = (parse_qs(urlparse(final).query).get("for") or [None])[0]
            if not slug:
                raise ValueError("couldn't find the Greenhouse board")
    d = _json(f"https://boards-api.greenhouse.io/v1/boards/{slug}/jobs/{jid}?pay_transparency=true", ctx)
    pay = None
    for r in d.get("pay_input_ranges") or []:
        lo, hi = (r.get("min_cents") or 0) / 100, (r.get("max_cents") or 0) / 100
        if lo or hi:
            pay = _plausible(lo or hi, hi or lo, _per(r.get("title")) or _per(r.get("blurb")))
            break
    return {"text": text_of(d.get("content")), "pay": pay, "via": "greenhouse"}


def _lever(url, ctx):
    m = re.search(r"lever\.co/([^/]+)/([0-9a-f-]{36})", url)
    if not m:
        raise ValueError("unrecognized Lever link")
    d = _json(f"https://api.lever.co/v0/postings/{m[1]}/{m[2]}", ctx)
    lists = "\n".join(f"{l.get('text', '')}\n{text_of(l.get('content'))}" for l in d.get("lists") or [])
    sal = d.get("salaryRange") or {}
    pay = _plausible(sal.get("min"), sal.get("max"), _per(sal.get("interval"))) if sal else None
    return {"text": "\n".join(filter(None, (d.get("descriptionPlain"), lists, d.get("additionalPlain")))),
            "mode": _mode(d.get("workplaceType")), "pay": pay, "via": "lever"}


# Ashby has no public endpoint for one posting, but its board listing
# carries every posting's text. Fetched once per board per run.
_ashby_boards, _ashby_lock = {}, threading.Lock()


def _ashby(url, ctx):
    m = re.search(r"ashbyhq\.com/([^/]+)/([0-9a-f-]{36})", url)
    if not m:
        raise ValueError("unrecognized Ashby link")
    slug, jid = m[1], m[2]
    with _ashby_lock:
        if slug not in _ashby_boards:
            _ashby_boards[slug] = _json(
                f"https://api.ashbyhq.com/posting-api/job-board/{quote(slug)}?includeCompensation=true", ctx)
    job = next((j for j in _ashby_boards[slug].get("jobs", []) if j.get("id") == jid), None)
    if not job:
        raise ValueError("posting not on the board")
    pay = None
    for c in (job.get("compensation") or {}).get("summaryComponents") or []:
        if c.get("compensationType") == "Salary":
            pay = _plausible(c.get("minValue"), c.get("maxValue"), _per(c.get("interval")))
            break
    mode = _mode(job.get("workplaceType")) or ("remote" if job.get("isRemote") else None)
    return {"text": job.get("descriptionPlain") or text_of(job.get("descriptionHtml")),
            "mode": mode, "pay": pay, "via": "ashby"}


def _smartrecruiters(url, ctx):
    m = re.search(r"smartrecruiters\.com/([^/]+)/(\d+)", url)
    if not m:
        raise ValueError("unrecognized SmartRecruiters link")
    d = _json(f"https://api.smartrecruiters.com/v1/companies/{m[1]}/postings/{m[2]}", ctx)
    sections = (d.get("jobAd") or {}).get("sections") or {}
    text = "\n".join(text_of(s.get("text")) for s in sections.values() if isinstance(s, dict))
    loc = d.get("location") or {}
    mode = "remote" if loc.get("remote") else "hybrid" if loc.get("hybrid") else None
    comp = d.get("compensation") or {}
    pay = _plausible(comp.get("min"), comp.get("max"), _per(comp.get("period"))) if comp else None
    return {"text": text, "mode": mode, "pay": pay, "via": "smartrecruiters"}


def _workable(url, ctx):
    m = re.search(r"workable\.com/([^/]+)/j/([0-9A-Za-z]+)", url)
    if not m:
        raise ValueError("unrecognized Workable link")
    d = _json(f"https://apply.workable.com/api/v2/accounts/{m[1]}/jobs/{m[2]}", ctx)
    text = "\n".join(text_of(d.get(k)) for k in ("description", "requirements", "benefits"))
    pay = None
    if d.get("salary_from") or d.get("salary_to"):
        pay = _plausible(d.get("salary_from"), d.get("salary_to"), _per(d.get("salary_frequency")))
    return {"text": text, "mode": _mode(d.get("workplace")), "pay": pay, "via": "workable"}


def _oracle(url, ctx):
    m = re.search(r"/sites/([^/]+)/(?:requisitions/preview|job)/(\d+)", url)
    if not m:
        return _jsonld(url, ctx)
    host = urlparse(url).hostname
    api = (f"https://{host}/hcmRestApi/resources/latest/recruitingCEJobRequisitionDetails"
           f"?expand=all&onlyData=true&finder=ById;Id=%22{m[2]}%22,siteNumber={m[1]}")
    items = _json(api, ctx).get("items") or []
    if not items:
        raise ValueError("posting not found")
    d = items[0]
    text = "\n".join(text_of(d.get(k)) for k in (
        "ShortDescriptionStr", "ExternalDescriptionStr",
        "ExternalResponsibilitiesStr", "ExternalQualificationsStr"))
    return {"text": text, "mode": _mode(d.get("WorkplaceTypeCode") or d.get("WorkplaceType")), "via": "oracle"}


def _jsonld(url, ctx):
    """The schema.org JobPosting a career page embeds for search engines."""
    body, _ = _get(url, ctx, "text/html")
    for raw in re.findall(r"<script[^>]+application/ld\+json[^>]*>(.*?)</script>", body, re.S | re.I):
        try:
            d = json.loads(raw.strip())
        except ValueError:
            continue
        items = d if isinstance(d, list) else d.get("@graph", [d]) if isinstance(d, dict) else []
        for it in items:
            if not isinstance(it, dict) or "JobPosting" not in str(it.get("@type")):
                continue
            text = "\n".join(text_of(it.get(k)) if isinstance(it.get(k), str) else ""
                             for k in ("description", "qualifications", "responsibilities",
                                       "educationRequirements", "experienceRequirements"))
            pay = None
            sal = it.get("baseSalary")
            if isinstance(sal, dict):
                v = sal.get("value")
                if isinstance(v, dict):
                    pay = _plausible(v.get("minValue") or v.get("value"), v.get("maxValue") or v.get("value"),
                                     _per(v.get("unitText")))
                elif isinstance(v, (int, float, str)):
                    pay = _plausible(v, v, _per(sal.get("unitText")))
            mode = "remote" if "TELECOMMUTE" in str(it.get("jobLocationType", "")).upper() else None
            return {"text": text, "mode": mode, "pay": pay, "via": "page"}
    raise ValueError("no JobPosting on the page")


_ROUTES = [
    (re.compile(r"\.myworkday(jobs|site)\.com$"), _workday),
    (re.compile(r"(^|\.)greenhouse\.io$"), _greenhouse),
    (re.compile(r"(^|\.)lever\.co$"), _lever),
    (re.compile(r"(^|\.)ashbyhq\.com$"), _ashby),
    (re.compile(r"(^|\.)smartrecruiters\.com$"), _smartrecruiters),
    (re.compile(r"(^|\.)workable\.com$"), _workable),
    (re.compile(r"\.oraclecloud\.com$"), _oracle),
]


def route(url):
    """The fetcher for a listing's link, or None for one that's skipped."""
    u = urlparse(url or "")
    host = (u.hostname or "").lower()
    if not host or any(host == h or host.endswith("." + h) for h in SKIP_HOSTS):
        return None
    if "gh_jid=" in u.query:
        return _greenhouse
    for rx, fetch in _ROUTES:
        if rx.search(host):
            return fetch
    return _jsonld


def fetch(url, ctx):
    post = route(url)(url, ctx)
    post["text"] = (post.get("text") or "").replace("\u2019", "'").replace("\u2018", "'")
    if len(post["text"]) < 200:
        raise ValueError("posting has no description")
    return post


# ---------------------------------------------------------------------------
# READ
# Plain patterns, run over the description's text. Each looks only where a
# posting usually says the thing, and anything it can't find is left out.
# ---------------------------------------------------------------------------

def _sentences(text):
    return [s.strip() for s in re.split(r"(?<=[.!?;:])\s+|\n+", text) if s.strip()]


# Degrees a posting accepts or asks students to be working toward. "Master
# Data Management" and "scrum master" aren't degrees, hence the apostrophes.
_DEGREES = [
    ("Associate's", re.compile(r"\bassociate'?s?\s+degree|\bassociate of (arts|science)", re.I), None),
    # Class years mean undergraduates: "rising junior", "Junior, Senior, or
    # Master's student", "entering their senior year".
    ("Bachelor's", re.compile(r"\bbachelor|\bbaccalaureate|\bundergrad|\b(four|4)[- ]year (degree|college|university)"
                              r"|\bsophomore|\brising\s+(junior|senior)|\b(junior|senior)s?\s+(year|standing|student)"
                              r"|\bjuniors?\s*(,|or|and)\s*(seniors?|master)|\bcollege\s+or\s+graduate\b", re.I),
     re.compile(r"\bB\.?[AS]\.?(?=\s+(degree|in|or|program)\b|/)|\bBSc?\b")),
    ("Master's", re.compile(r"\bmaster'?s\b|\bmasters\b|\bmaster of\b|\bgraduate (student|degree|program|level)", re.I),
     re.compile(r"\bM\.?S\.?(?=\s+(degree|in|or|program)\b|/)|\bMSc\b")),
    ("MBA", re.compile(r"\bmba\b", re.I), None),
    ("PhD", re.compile(r"\bph\.?\s?d\b|\bdoctora", re.I), None),
]
_EDU = re.compile(r"pursu|enrol|student|currently|working toward|candidate|degree|program|"
                  r"graduat|major|universit|college|school|education", re.I)
_EXCLUDED = re.compile(r"not eligible|ineligible|not be considered|not accepting|will not be|"
                       r"are not|excluding|does not apply", re.I)


def _degrees(sentences):
    found = set()
    for s in sentences:
        if not _EDU.search(s) or _EXCLUDED.search(s):
            continue
        for name, rx, rx_case in _DEGREES:
            if rx.search(s) or (rx_case and rx_case.search(s)):
                found.add(name)
    order = [d[0] for d in _DEGREES]
    return sorted(found, key=order.index) or None


_MONTH = {"jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6, "jul": 7,
          "aug": 8, "sep": 9, "oct": 10, "nov": 11, "dec": 12,
          "spring": 5, "summer": 8, "fall": 12, "autumn": 12, "winter": 12}
_DATE = re.compile(
    r"\b(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|spring|summer|fall|autumn|winter)"
    r"[a-z]*\.?,?\s+(?:of\s+)?)?(20[2-3]\d)\b", re.I)
_GRAD = re.compile(r"graduat|class of|degree (completion|conferral)|complet\w* (your |their |a )?degree", re.I)


def _ym(m):
    """'2027-05' from a _DATE match, or just '2027' with no month."""
    if not m[1]:
        return m[2]
    word = m[1].lower()
    return f"{m[2]}-{_MONTH.get(word[:3]) or _MONTH[word]:02d}"


def _grad(sentences):
    """{"from": "2026-12", "to": "2027-06"}, either end optional."""
    for s in sentences:
        g = _GRAD.search(s)
        if not g:
            continue
        # Dates near the mention, so "Summer 2027 internship for students
        # graduating in 2028" reads as 2028.
        lo, hi = g.start() - 40, g.end() + 90
        dates = [m for m in _DATE.finditer(s) if lo <= m.start() <= hi and 2024 <= int(m[2]) <= 2032]
        if not dates:
            continue
        low = s.lower()
        if len(dates) >= 2:
            return {"from": _ym(dates[0]), "to": _ym(dates[-1])}
        d = _ym(dates[0])
        if re.search(r"or later|or after|\bafter\b|no earlier than|onward|and beyond|or beyond"
                     r"|(cannot|can't|not)\s+(\w+\s+)?graduat\w*\s+(before|prior)", low):
            return {"from": d}
        if re.search(r"\bby\b|before|no later than|prior to|or earlier|or sooner", low):
            return {"to": d}
        return {"from": d, "to": d}
    return None


_NO_SPONSOR = re.compile(
    r"(not|unable to|cannot|can't|won't|will not|do not|does not|are not able to|is not able to)\s+"
    r"(\w+\s+){0,4}sponsor"
    r"|sponsorship\s+(is\s+|will\s+)?(not|un)\s*(available|be\s+(provided|offered|available))"
    r"|not\s+(eligible|available)\s+for\s+(\w+\s+){0,2}sponsorship"
    r"|without\s+(the\s+)?(need\s+for\s+|requiring\s+|requirement\s+(of|for)\s+)?"
    r"(current\s+or\s+future\s+|now\s+or\s+in\s+the\s+future\s+|future\s+)?(\w+\s+){0,2}sponsorship"
    r"|\bno\s+(visa\s+|immigration\s+)?sponsorship", re.I)
_SPONSOR = re.compile(
    r"sponsorship\s+(is\s+|may\s+be\s+|will\s+be\s+|can\s+be\s+)?(available|provided|offered|considered)"
    r"|\bwe\s+(will|can|may|do)\s+(\w+\s+)?sponsor|open\s+to\s+sponsor", re.I)
_CITIZEN = re.compile(
    r"must\s+(be|have|possess|hold)\s+(a\s+)?(u\.?\s?s\.?|united\s+states)\s+citizen"
    r"|(u\.?\s?s\.?|united\s+states)\s+citizenship\s+(is\s+)?(required|a\s+requirement|needed)"
    r"|requires?\s+(u\.?\s?s\.?|united\s+states)\s+citizenship"
    r"|only\s+(u\.?\s?s\.?|united\s+states)\s+citizens"
    r"|\bu\.?\s?s\.?\s+persons?\b|\bitar\b", re.I)
_CLEARANCE = re.compile(
    r"(security|secret|top\s+secret|ts/sci|public\s+trust|government|dod)\s+clearance"
    r"|clearance\s+(is\s+)?required|obtain\s+(and\s+maintain\s+)?(a|an)\s+(\w+\s+){0,2}clearance"
    r"|\bts/sci\b|active\s+secret", re.I)


# A requirement, not a heading, a "None required", or boilerplate about
# "some positions".
_REQUIRED = re.compile(r"requir|obtain|active|abilit|must|maintain|interim|eligib|need", re.I)
_NOT_REQUIRED = re.compile(r"none\s+required|not\s+required|\bnone\b|some\s+positions|certain\s+positions", re.I)


def _flag(rx, sentences):
    return True if any(rx.search(s) and _REQUIRED.search(s) and not _NOT_REQUIRED.search(s)
                       for s in sentences) else None


# "$26.50", "$45,000", "$45k"; not "$10 billion". The second number of a
# range may drop its "$": "$36 - 47 hourly".
_NUM = r"(\d{1,3}(?:,\d{3})+|\d+(?:\.\d{1,2})?)\s?([kK])?(?!\s?(?:million|billion|trillion|[mb]n?\b)|[\d,])"
_PAY = re.compile(r"\$\s?" + _NUM + r"(?:\s*(?:-|–|—|to)\s*\$?\s?" + _NUM + r")?", re.I)
_PAY_CONTEXT = re.compile(r"\bpay\b|salary|compensation|\bwages?\b|\brates?\b|\brange\b|stipend|"
                          r"\bearn|\bpaid\b|hourly", re.I)
_UNIT = [("hour", re.compile(r"hour|\bhr\b|/hr|hourly", re.I)),
         ("week", re.compile(r"week", re.I)),
         ("month", re.compile(r"month", re.I)),
         ("year", re.compile(r"year|\byr\b|annual|salary", re.I))]
_RANGE = {"hour": (10, 200), "week": (300, 5000), "month": (1500, 20000), "year": (20000, 400000)}


def _plausible(lo, hi, per):
    """{"min", "max", "per"} if the numbers look like a student's pay."""
    try:
        lo, hi = float(lo), float(hi)
    except (TypeError, ValueError):
        return None
    lo, hi = min(lo, hi), max(lo, hi)
    if not per:
        per = "hour" if 10 <= lo <= 200 else "year" if lo >= 20000 else None
    if not per or not (_RANGE[per][0] <= lo and hi <= _RANGE[per][1]):
        return None
    r = (lambda x: round(x, 2)) if per == "hour" else round
    return {"min": r(lo), "max": r(hi), "per": per}


def _amount(num, k):
    return float(num.replace(",", "")) * (1000 if k else 1)


def _pay(sentences):
    """The posted range. Postings that list one per city get the overall span."""
    found = []
    for n, s in enumerate(sentences):
        # The context can sit just before: "Pay range:" then the numbers.
        if "$" not in s or not (_PAY_CONTEXT.search(s) or n and _PAY_CONTEXT.search(sentences[n - 1][-40:])):
            continue
        for m in _PAY.finditer(s):
            lo = _amount(m[1], m[2])
            hi = _amount(m[3], m[4]) if m[3] else lo
            near = s[max(0, m.start() - 60):m.end() + 40]
            per = next((u for u, rx in _UNIT if rx.search(s[m.end():m.end() + 40])), None) \
                or next((u for u, rx in _UNIT if rx.search(near)), None)
            p = _plausible(lo, hi, per)
            if p:
                found.append(p)
    if not found:
        return None
    per = found[0]["per"]
    same = [p for p in found if p["per"] == per]
    return {"min": min(p["min"] for p in same), "max": max(p["max"] for p in same), "per": per}


def _work_mode(text):
    low = text.lower()
    if re.search(r"\bhybrid\b", low):
        return "hybrid"
    if re.search(r"\b(fully|100%|completely)\s+remote\b|\bremote\s+(role|position|internship|opportunity)\b"
                 r"|\bwork\s+(from|at)\s+home\b", low) and not re.search(r"\bnot\s+(a\s+)?remote\b|\bno\s+remote\b", low):
        return "remote"
    if re.search(r"\bon-?\s?site\b|\bin[- ]office\b|\bin[- ]person\b", low):
        return "onsite"
    return None


# Tools, in the order the site lists them. A tuple pattern is case-sensitive.
_SKILLS = [
    ("SQL", r"\bsql\b|\bmysql\b|\bpostgres|\bt-sql\b"),
    ("Python", r"\bpython\b"),
    ("R", None),
    ("Excel", r"\bexcel\b"),
    ("Tableau", r"\btableau\b"),
    ("Power BI", r"\bpower\s?bi\b"),
    ("Looker", r"\blooker\b"),
    ("SAS", (r"\bSAS\b",)),
    ("SPSS", r"\bspss\b"),
    ("Stata", r"\bstata\b"),
    ("MATLAB", r"\bmatlab\b"),
    ("Alteryx", r"\balteryx\b"),
    ("VBA", (r"\bVBA\b",)),
    ("Snowflake", r"\bsnowflake\b"),
    ("Databricks", r"\bdatabricks\b"),
    ("Spark", r"\b(py)?spark\b"),
    ("dbt", (r"\bdbt\b",)),
    ("Airflow", r"\bairflow\b"),
    ("AWS", (r"\bAWS\b",)),
    ("Azure", r"\bazure\b"),
    ("GCP", r"\bgcp\b|google cloud"),
    ("BigQuery", r"\bbigquery\b"),
    ("pandas", r"\bpandas\b"),
    ("scikit-learn", r"scikit|sklearn"),
    ("TensorFlow", r"tensorflow"),
    ("PyTorch", r"pytorch"),
    ("Java", r"\bjava\b(?!script)"),
    ("JavaScript", r"javascript|\btypescript\b"),
    ("Git", r"\bgit\b|github"),
    ("Salesforce", r"\bsalesforce\b"),
    ("SAP", (r"\bSAP\b",)),
]
_SKILL_RX = [(n, None if p is None else re.compile(p[0]) if isinstance(p, tuple) else re.compile(p, re.I))
             for n, p in _SKILLS]
# R is a letter, so it only counts beside another language or a word that
# makes it one: "Python, R, or SQL", "R programming", "RStudio".
_R_LANG = re.compile(r"(?<![\w&/'.-])R(?![\w&+#'-])")
_R_NEAR = re.compile(r"python|sql|sas|stata|matlab|programming|statistic|rstudio|language", re.I)


def _skills(text, sentences):
    found = [n for n, rx in _SKILL_RX if rx and rx.search(text)]
    if any(_R_LANG.search(s) and _R_NEAR.search(s) for s in sentences) or re.search(r"\bRStudio\b", text):
        found.insert(found.index("Python") + 1 if "Python" in found else 0, "R")
    return found or None


_GPA = re.compile(r"(?:gpa|grade point average)[^.\n\d]{0,40}?([234]\.\d{1,2})"
                  r"|([234]\.\d{1,2})\s*(?:/\s*4\.0+\s*)?(?:cumulative\s+|minimum\s+|overall\s+)?(?:gpa|grade point)", re.I)
_YEARS = re.compile(r"(\d{1,2})\s*\+?\s*(?:-\s*\d{1,2}\s*)?(?:or more\s+|plus\s+)?years?\s+(?:of\s+)?"
                    r"(?:\w+\s+){0,3}experience", re.I)


def _gpa(text):
    vals = [float(a or b) for a, b in _GPA.findall(text)]
    vals = [v for v in vals if 2.0 <= v <= 4.0]
    return min(vals) if vals else None


def _years(text):
    vals = [int(v) for v in _YEARS.findall(text) if 1 <= int(v) <= 20]
    return min(vals) if vals else None


def read(post):
    """The fields worth keeping from a fetched posting."""
    text = post["text"]
    sentences = _sentences(text)
    fields = {
        "degrees": _degrees(sentences),
        "grad": _grad(sentences),
        "sponsorship": "no" if _NO_SPONSOR.search(text) else "yes" if _SPONSOR.search(text) else None,
        "citizenship": _flag(_CITIZEN, sentences),
        "clearance": _flag(_CLEARANCE, sentences),
        "pay": post.get("pay") or _pay(sentences),
        "mode": post.get("mode") or _work_mode(text),
        "skills": _skills(text, sentences),
        "gpa": _gpa(text),
        "years": _years(text),
    }
    return {k: v for k, v in fields.items() if v is not None}


# ---------------------------------------------------------------------------
# CACHE
# ---------------------------------------------------------------------------

def load(ctx=None):
    if ctx is not None:
        try:
            import supabase_sync
            if supabase_sync.enabled():
                return supabase_sync.load_details_cache(ctx)
        except Exception as e:
            print(f"  WARN: Supabase details cache load failed: {e}", file=sys.stderr)
    try:
        return json.loads(DETAILS_FILE.read_text())
    except (FileNotFoundError, ValueError):
        return {}


def _due(entry, now):
    if not entry:
        return True
    if entry.get("ok"):
        return False
    return entry.get("tries", 0) < MAX_TRIES and now - entry.get("at", 0) > RETRY_DAYS * 86400


def update(listings, ctx, limit=FETCH_PER_RUN):
    """Read the postings not read yet. listings is [(id, url)] for everything
    currently matching; limit=None reads them all."""
    use_supabase = False
    try:
        import supabase_sync
        use_supabase = supabase_sync.enabled()
    except ImportError:
        supabase_sync = None

    cache = load(ctx if use_supabase else None)
    now = int(time.time())
    todo = [(i, u) for i, u in listings if route(u) and _due(cache.get(i), now)]
    batch = todo if limit is None else todo[:limit]

    def one(item):
        i, u = item
        try:
            post = fetch(u, ctx)
            return i, {"via": post["via"], **read(post)}, None
        except Exception as e:
            return i, None, f"{type(e).__name__}: {e}"[:160]

    ok = 0
    changed = {}
    with cf.ThreadPoolExecutor(6) as ex:
        for i, fields, err in ex.map(one, batch):
            if fields is not None:
                cache[i] = {"at": now, "ok": True, **fields}
                changed[i] = cache[i]
                ok += 1
            else:
                tries = (cache.get(i) or {}).get("tries", 0) + 1
                cache[i] = {"at": now, "ok": False, "tries": tries, "error": err}
                changed[i] = cache[i]

    live = {i for i, _ in listings}
    cache = {i: e for i, e in cache.items() if i in live or now - e.get("at", 0) < KEEP_DAYS * 86400}
    if use_supabase:
        supabase_sync.save_details_entries(changed, ctx, FIELDS)
    else:
        DETAILS_FILE.write_text(json.dumps(cache, indent=0, sort_keys=True, ensure_ascii=False) + "\n")
    waiting = len(todo) - len(batch)
    print(f"  read {ok} of {len(batch)} postings" + (f" ({waiting} waiting)" if waiting else ""))
    return cache


def public(entry):
    """What the site gets for a listing: the fields, if the posting was read."""
    if not entry or not entry.get("ok"):
        return None
    out = {k: entry[k] for k in FIELDS if k in entry}
    return out or None


if __name__ == "__main__":
    import ssl
    try:
        import certifi
        ctx = ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        ctx = ssl.create_default_context()
    if len(sys.argv) < 2:
        sys.exit("usage: python3 details.py <posting url> [--text]")
    post = fetch(sys.argv[1], ctx)
    if "--text" in sys.argv:
        print(post["text"], "\n")
    print(json.dumps({"via": post["via"], **read(post)}, indent=2))
