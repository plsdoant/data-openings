"""
What makes two listings the same job.

Each source describes a posting its own way, so a listing is reduced to a set
of keys (own_keys) and a few looser signs: company, title words, states and
season. job_bot.py uses them within one run, records.py across runs.
"""

import re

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

# Two-letter state codes, matched case-sensitively so "in"/"or"/"me" don't hit.
_US_ABBR_RE = re.compile(
    r"\b(A[LKZR]|C[AOT]|DE|DC|FL|GA|HI|I[DLNA]|K[SY]|LA|M[EDAINSOT]|"
    r"N[EVHJMYCD]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[TA]|W[AVIY])\b")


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


# ---------------------------------------------------------------------------
# Across runs (records.py)
# ---------------------------------------------------------------------------

_SEASON_WORD = re.compile(r"\b(summer|fall|autumn|winter|spring)\b", re.I)
_SEASON_YEAR = re.compile(r"\b20\d\d\b")
# Words that say nothing about which job it is. Not "graduate", "bachelors" or
# "masters": employers post those as separate jobs.
_GENERIC = _FILLER | {"program", "programme", "opportunity", "opportunities",
                      "student", "students", "university", "hybrid", "remote",
                      "onsite", "new"}


def season(job):
    """({'summer'}, {'2027'}) from the title, or from the feed's term tags
    when the title names no season."""
    for text in (job.get("title") or "", " ".join(job.get("terms") or [])):
        words = {w.lower().replace("autumn", "fall")
                 for w in _SEASON_WORD.findall(text)}
        if words:
            return words, set(_SEASON_YEAR.findall(text))
    return set(), set(_SEASON_YEAR.findall(job.get("title") or ""))


def seasons_clash(a, b):
    """True if both name a season, or both a year, and none agree. A listing
    that names neither can match any."""
    return any(x and y and not x & y for x, y in zip(season(a), season(b)))


def core_words(job):
    """The title's words that identify the job, in any order: no season, state,
    city or filler, so 'Data Analyst Intern - Tampa, FL' and 'Intern, Data
    Analyst (Summer 2027)' are equal when both are in Tampa."""
    title = _title_words(_TRAILING_STATES.sub("", job.get("title") or ""))
    places = set(_norm(" ".join(job.get("locations") or [])).split())
    return frozenset(w for w in title.split()
                     if w not in _GENERIC and w not in places and not w.isdigit())


def loosely_same(a, b):
    """The last resort, for listings with equal core_words: two words at least,
    companies and states that agree, no clash of season, and never two
    different employer postings."""
    if len(core_words(a)) < 2 or seasons_clash(a, b):
        return False
    pa, pb = posting_id(a.get("url")), posting_id(b.get("url"))
    if pa and pb and pa != pb:
        return False
    return _same_role(a, b)
