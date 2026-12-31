"""
Permanent job records.

A job gets one id the first time any source lists it and keeps it for good.
Every listing seen after that, from whichever source, is either a sighting of
a known job or the start of a new one. So a repost, a new Jobright id, or a
board that is down for an hour can't make a job look new, and a pass or an
application saved against the id stays put.

  job       one row in `jobs`: what the site shows
  sighting  one row in `job_sightings`: one source's copy of a job

This module only decides; supabase_sync.py loads and saves.
"""

import time
from collections import defaultdict

from matching import (_company, _own_keys, core_words, job_key, loosely_same,
                      posting_id, seasons_clash)

DAY = 86400
# A listing closes after its source has loaded this many times without it.
MISSES_TO_CLOSE = 3
# After this long unseen, the same title is a new opening, not a repost.
FORGET_AFTER = 180 * DAY
# A source's new date counts as a repost only when it moves by this much.
REPOST_GAP = 2 * DAY

_ID_PREFIX = {"greenhouse": "gh", "lever": "lv", "ashby": "as",
              "smartrecruiters": "sr", "workday": "wd"}


def family(listing):
    """'ats', 'jobright', 'vansh' or 'simplify'."""
    src = str(listing.get("source", ""))
    return "ats" if src.startswith("ats:") else \
        src if src in ("jobright", "vansh") else "simplify"


def _rank(listing):
    """Which copy speaks for the job. The employer's own posting wins."""
    return {"ats": 0, "simplify": 1, "vansh": 2, "jobright": 3}[family(listing)]


class Job:
    def __init__(self, id, posted, first_seen, last_seen, listing, keys=(),
                 active=False, reposted=0):
        self.id, self.posted, self.first_seen = id, posted, first_seen
        self.last_seen, self.reposted = last_seen, reposted
        self.listing = listing      # the copy that speaks for it
        self.keys, self.words = set(keys), set()    # what it is indexed under
        self.active = active        # as last saved
        self.sightings = {}         # listing id -> Sighting

    def copies(self):
        return [s.listing for s in self.sightings.values()] or [self.listing]

    def open_sightings(self):
        return [s for s in self.sightings.values() if s.open]


class Sighting:
    def __init__(self, listing, source, first_seen, last_seen, posted,
                 misses=0, open=True):
        self.listing, self.source = listing, source
        self.first_seen, self.last_seen = first_seen, last_seen
        self.posted = posted        # the date this source gave first
        self.misses, self.open = misses, open
        self.dirty = False


class Records:
    def __init__(self, now=None):
        self.now = int(now or time.time())
        self.jobs = {}
        self.taken = set()          # every id ever used, merged ones included
        self.saved = set()          # the ids `jobs` already holds
        self.by_key = defaultdict(set)
        self.by_words = defaultdict(set)
        self.by_listing = {}
        self.merged = {}            # merged id -> surviving id, this run
        self.created = []           # jobs first seen this run

    # --- lookup ------------------------------------------------------------

    def _index(self, job, listing, keys):
        job.keys |= keys
        for k in keys:
            self.by_key[k].add(job.id)
        co = _company(listing)
        if co:
            words = co[0], core_words(listing)
            self.by_words[words].add(job.id)
            job.words.add(words)

    def _recent(self, ids):
        return [self.jobs[i] for i in ids
                if self.now - self.jobs[i].last_seen < FORGET_AFTER]

    def find(self, listing, keys=None):
        """Every job this listing is a copy of, surest first."""
        keys = keys or _own_keys(listing)
        exact = {k for k in keys if not k.startswith("dk:")}
        sure = self._recent({i for k in exact for i in self.by_key.get(k, ())})
        ids = {i for k in keys - exact for i in self.by_key.get(k, ())}
        named = [j for j in self._recent(ids)
                 if not any(seasons_clash(listing, c) for c in j.copies())]
        co = _company(listing)
        loose = [j for j in self._recent(
                     self.by_words.get((co[0], core_words(listing)), ()))
                 if any(loosely_same(listing, c) for c in j.copies())
                 and not any(seasons_clash(listing, c) for c in j.copies())
                 ] if co else []
        out = []
        for j in sorted(sure, key=_age) + sorted(named, key=_age) + sorted(loose, key=_age):
            if j not in out:
                out.append(j)
        return out

    def resolve(self, listing, keys=None):
        """The one job this listing belongs to, or None. If it shows that two
        known jobs are the same, they are merged into the older."""
        found = self.find(listing, keys)
        if not found:
            return None
        keep = found[0]
        for other in found[1:]:
            # An undated listing can fit both the spring and the summer job.
            if any(seasons_clash(a, b) for a in keep.copies() for b in other.copies()):
                continue
            keep = self.merge(keep, other)
        return keep

    def merge(self, a, b):
        keep, gone = sorted((a, b), key=_age)
        self.merged[gone.id] = keep.id
        for old, new in self.merged.items():
            if new == gone.id:
                self.merged[old] = keep.id
        for lid, s in gone.sightings.items():
            s.dirty = True
            keep.sightings[lid] = s
            self.by_listing[lid] = keep
        keep.keys |= gone.keys
        keep.last_seen = max(keep.last_seen, gone.last_seen)
        for k in gone.keys:
            self.by_key[k] = self.by_key[k] - {gone.id} | {keep.id}
        for k in gone.words:
            self.by_words[k] = self.by_words[k] - {gone.id} | {keep.id}
        keep.words |= gone.words
        self.created = [j for j in self.created if j is not gone]
        del self.jobs[gone.id]
        return keep

    # --- loading -----------------------------------------------------------

    def load(self, rows, sightings=()):
        """Rows of `jobs` and `job_sightings`. Rows saved before records
        existed hold one job under several ids; those are merged here."""
        by_job = defaultdict(list)
        for s in sightings:
            by_job[s["job_id"]].append(s)
        self.taken = {r["id"] for r in rows}
        self.saved = set(self.taken)
        into = {r["id"]: r["merged_into"] for r in rows if r.get("merged_into")}
        absorbed = defaultdict(set)     # what merged rows were known by
        for r in rows:
            end, hops = r["id"], 0
            while end in into and hops < len(into):
                end, hops = into[end], hops + 1
            if end != r["id"]:
                absorbed[end] |= {r["id"], *(r.get("seen_keys") or ())}
        rows = [r for r in rows if r["id"] not in into]
        for r in sorted(rows, key=lambda r: (r.get("first_seen_ts") or 0, r["id"])):
            first = r.get("first_seen_ts") or 0
            posted = r.get("posted_ts") or 0
            mine = by_job.get(r["id"], [])
            if first and not mine:
                # Saved before dates were frozen. A posting can't be newer than
                # the first time it was seen, so a later date is a repost's.
                posted = min(posted, first)
            listing = _listing_of(r)
            job = Job(r["id"], posted, first, r.get("last_seen_ts") or first,
                      listing, active=bool(r.get("is_active")),
                      reposted=r.get("reposted_ts") or 0)
            keys = {*(r.get("seen_keys") or ()), *absorbed[r["id"]], *_own_keys(listing)}
            known = None if mine else self.resolve(listing, keys)
            self.jobs[job.id] = job
            for s in mine:
                self._attach(job, Sighting(
                    s["listing"], s["source_key"], s["first_seen_ts"],
                    s["last_seen_ts"], s["posted_ts"], s["misses"], s["is_open"]))
            if not mine and job.active:
                self._attach(job, Sighting(listing, "", first, job.last_seen, posted))
                job.sightings[job_key(listing)].dirty = True
            self._index(job, listing, keys)
            if known:
                self.merge(known, job)

    def _attach(self, job, s):
        lid = job_key(s.listing)
        job.sightings[lid] = s
        job.last_seen = max(job.last_seen, s.last_seen)
        self.by_listing[lid] = job
        self._index(job, s.listing, _own_keys(s.listing))

    # --- one run -----------------------------------------------------------

    def update(self, listings, wanted, usable, failed):
        """Take in one run. `listings` is everything fetched, `usable(l)` says
        a listing is open and passes the title and place filters, `wanted(l)`
        that it is also recent enough to start a job with. `failed` holds the
        source keys that didn't load."""
        present = set()
        for l in listings:
            lid = job_key(l)
            job = self.by_listing.get(lid)
            if job and self.now - job.last_seen >= FORGET_AFTER:
                job = None
            if not usable(l):
                if job:     # still listed, but closed or no longer a match
                    present.add(lid)
                    s = job.sightings[lid]
                    if s.open:
                        s.open, s.dirty = False, True
                continue
            if not job and not wanted(l):
                continue
            present.add(lid)
            self._see(l, lid)
        for job in self.jobs.values():
            for lid, s in job.sightings.items():
                if s.open and lid not in present and not _is_down(s, lid, failed):
                    s.misses += 1
                    s.open = s.misses < MISSES_TO_CLOSE
                    s.dirty = True

    def _see(self, l, lid):
        date = l.get("date_posted") or 0
        job = self.resolve(l)
        if not job:
            job = Job(self._new_id(lid), date, self.now, self.now, l)
            self.jobs[job.id] = job
            self.created.append(job)
        s = job.sightings.get(lid)
        if s:
            earlier = [s.posted]
        else:
            earlier = [x.posted for x in job.sightings.values()
                       if family(x.listing) == family(l)]
        if date and any(earlier) and date - max(earlier) >= REPOST_GAP:
            job.reposted = max(job.reposted, date)
        if not s:
            s = Sighting(l, l.get("source_key", ""), self.now, self.now, date)
        s.listing, s.source = l, l.get("source_key", "")
        s.last_seen, s.misses, s.open, s.dirty = self.now, 0, True, True
        self._attach(job, s)

    def _new_id(self, lid):
        id, n = lid, 2
        while id in self.taken:
            id, n = f"{lid}~{n}", n + 1
        self.taken.add(id)
        return id

    # --- results -----------------------------------------------------------

    def cards(self, max_age):
        """The jobs to list: still open somewhere, and first posted recently.
        The date is the one the job started with, so a repost can't renew it."""
        out = []
        for job in self.jobs.values():
            live = job.open_sightings()
            if not live or (job.posted and self.now - job.posted > max_age):
                continue
            job.listing = min(live, key=lambda s: (_rank(s.listing), s.first_seen,
                                                   job_key(s.listing))).listing
            out.append(job)
        return sorted(out, key=lambda j: (-j.posted, j.id))

    def is_news(self, job, seen):
        """Whether to announce a job first seen this run. `seen` also holds
        keys older than these records, and one of those means it was already
        announced. A key some other record accounts for doesn't: that record
        is another season's job, or one long gone."""
        return not any(k in seen and not (self.by_key.get(k, set()) - {job.id})
                       for k in job.keys)


def _age(job):
    return job.first_seen, job.id


def _is_down(sighting, lid, failed):
    if sighting.source:
        return sighting.source in failed
    # Carried over from a row that didn't say which board it came from.
    if family(sighting.listing) != "ats":
        return family(sighting.listing) in failed
    for key in failed:
        kind, _, slug = key.partition("/")
        tenant = slug.split("/")[0].split(".")[0] if kind == "workday" else slug
        if lid.startswith(f"{_ID_PREFIX.get(kind, kind)}-{tenant}-"):
            return True
    return False


def _listing_of(row):
    """A `jobs` row back in the shape the fetchers produce."""
    src = row.get("source")
    return {
        "id": row["id"], "title": row.get("title") or "",
        "company_name": row.get("company") or "",
        "locations": row.get("locations") or [], "terms": row.get("terms") or [],
        "url": row.get("url") or "", "date_posted": row.get("posted_ts") or 0,
        "date_updated": row.get("updated_ts") or 0,
        "category": row.get("category"), "sponsorship": row.get("sponsorship"),
        "degrees": row.get("degrees") or [], "company_url": row.get("company_url"),
        "active": True, "is_visible": True,
        "source": "ats:" if src == "ats" else src or "",
    }


def places(job):
    """Every location its open copies name, the speaking copy's first."""
    copies = [job.listing] + [s.listing for s in job.open_sightings()]
    if posting_id(job.listing.get("url")) or family(job.listing) == "ats":
        # Feeds spell the same city their own way; trust the employer's copies.
        copies = [c for c in copies
                  if c is job.listing or posting_id(c.get("url"))]
    out = []
    for c in copies:
        for l in c.get("locations") or []:
            if l and l not in out:
                out.append(l)
    return out


def openings(job):
    """The separate employer postings behind one job, when there are several:
    the same role in three cities is one card with three links."""
    found = {}
    for s in sorted(job.open_sightings(), key=lambda s: (_rank(s.listing), s.first_seen,
                                                         job_key(s.listing))):
        pid = posting_id(s.listing.get("url"))
        if pid and pid not in found:
            found[pid] = {"title": s.listing.get("title") or "",
                          "locations": [l for l in s.listing.get("locations") or [] if l],
                          "url": s.listing.get("url") or ""}
    return list(found.values()) if len(found) > 1 else []


def as_listing(job):
    """A job in the shape the exporter and the notifiers take: the speaking
    copy, under the job's own id and dates."""
    return {**job.listing, "date_posted": job.posted,
            "locations": places(job), "_job_id": job.id, "_keys": set(job.keys),
            "_first_seen": job.first_seen, "_reposted": job.reposted,
            "_openings": openings(job)}
