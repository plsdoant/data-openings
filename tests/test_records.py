"""python3 -m unittest discover tests     (no network, no database)"""
import copy
import io
import sys
import time
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent))
import details
import job_bot
import jobright
import records
import supabase_sync
from matching import seasons_clash

DAY = 86400
NOW = int(time.time())
MAX_AGE = 14 * DAY


def listing(id, source="simplify", title="Data Analyst Intern", company="Acme",
            place="Austin, TX", posted=None, url=None, key=None, **more):
    return {"id": id, "title": title, "company_name": company, "locations": [place],
            "terms": [], "url": url or f"https://example.test/{id}",
            "date_posted": NOW - DAY if posted is None else posted,
            "active": True, "is_visible": True, "source": source,
            "source_key": key or ("greenhouse/acme" if source.startswith("ats:") else source),
            **more}


BOARD = listing("gh-acme-1", "ats:acme", url="https://boards.greenhouse.io/acme/jobs/1")
FEED = listing("simp-1", url="https://boards.greenhouse.io/acme/jobs/1?utm=x")


class RecordsTest(unittest.TestCase):
    def setUp(self):
        self.rec = records.Records(NOW)

    def run_with(self, *listings, failed=(), later=0):
        self.rec.now += later
        self.rec.created, self.rec.merged = [], {}
        self.rec.update(list(listings), job_bot.matches, job_bot.usable, set(failed))
        return self.rec.cards(MAX_AGE)

    def test_board_failure_changes_nothing(self):
        before, = self.run_with(BOARD, FEED)
        for _ in range(10):
            after, = self.run_with(FEED, failed={"greenhouse/acme"}, later=900)
            self.assertEqual(after.id, before.id)
            self.assertEqual(after.listing["id"], "gh-acme-1")

    def test_closes_only_after_repeated_absence(self):
        self.run_with(BOARD)
        self.assertEqual(len(self.run_with()), 1)
        self.assertEqual(len(self.run_with()), 1)
        self.assertEqual(len(self.run_with()), 0)
        back, = self.run_with(BOARD)
        self.assertEqual((back.id, self.rec.created), ("gh-acme-1", []))

    def test_absences_must_be_in_a_row(self):
        for _ in range(4):
            self.run_with(BOARD)
            self.run_with()
            self.assertEqual(len(self.run_with()), 1)

    def test_feed_marking_it_closed_closes_it_at_once(self):
        self.run_with(FEED)
        self.assertEqual(self.run_with({**FEED, "active": False}), [])

    def test_new_date_does_not_renew_a_job(self):
        a = listing("jr-1", "jobright", posted=NOW - 10 * DAY)
        first, = self.run_with(a)
        again, = self.run_with({**a, "date_posted": NOW})
        self.assertEqual(again.posted, NOW - 10 * DAY)
        self.assertEqual(again.reposted, NOW)
        self.assertEqual(self.run_with({**a, "date_posted": NOW + 5 * DAY}, later=5 * DAY), [])

    def test_repost_under_new_id_is_the_same_job(self):
        self.run_with(listing("jr-1", "jobright", posted=NOW - 9 * DAY))
        self.run_with(listing("jr-2", "jobright", posted=NOW))
        job, = self.rec.jobs.values()
        self.assertEqual((job.id, job.reposted, self.rec.created), ("jr-1", NOW, []))

    def test_another_source_listing_it_later_is_not_a_repost(self):
        self.run_with(listing("jr-1", "jobright", posted=NOW - 9 * DAY))
        job, = self.run_with(listing("jr-1", "jobright", posted=NOW - 9 * DAY), listing("s-1"))
        self.assertEqual(job.reposted, 0)

    def test_seasons_stay_apart_and_both_are_news(self):
        spring = listing("a", title="Data Analyst Intern - Spring 2027")
        summer = listing("b", title="Data Analyst Intern - Summer 2027")
        self.assertTrue(seasons_clash(spring, summer))
        job, = self.run_with(spring)
        seen = set(job.keys)
        self.assertEqual(len(self.run_with(spring, summer)), 2)
        self.assertTrue(self.rec.is_news(self.rec.created[0], seen))

    def test_already_announced_before_records_is_not_news(self):
        self.run_with(FEED)
        self.assertFalse(self.rec.is_news(self.rec.created[0], {"dk:acme::data analyst intern"}))

    def test_looser_titles(self):
        self.run_with(listing("a", title="Data Science Intern - Workforce Intelligence"),
                      listing("b", "jobright", title="Summer 2027 - Data Science (Workforce Intelligence) Intern"))
        self.assertEqual(len(self.rec.jobs), 1)

    def test_kept_apart(self):
        for a, b in [
            (dict(company="Capital Group"), dict(company="Capital One")),
            (dict(title="Data Science Masters Intern"), dict(title="Data Science Bachelors Intern")),
            (dict(title="Intern, Data Analyst - TX"),
             dict(title="Data Analyst Intern, Growth", place="Denver, CO")),
        ]:
            self.setUp()
            self.run_with(listing("a", **a), listing("b", **b))
            self.assertEqual(len(self.rec.jobs), 2, (a, b))

    def test_openings_in_several_cities(self):
        two = listing("gh-acme-2", "ats:acme", place="Reno, NV",
                      url="https://boards.greenhouse.io/acme/jobs/2")
        job, = self.run_with(BOARD, two)
        self.assertEqual(len(records.openings(job)), 2)
        self.assertEqual(records.places(job), ["Austin, TX", "Reno, NV"])

    def test_same_title_much_later_is_a_new_job(self):
        self.run_with(BOARD)
        for _ in range(3):
            self.run_with()
        later = 200 * DAY
        self.run_with({**BOARD, "date_posted": NOW + later}, later=later)
        self.assertEqual([j.id for j in self.rec.created], ["gh-acme-1~2"])

    def test_jobright_fallback_id_is_stable(self):
        md = "| **[Acme](https://a.test)** | Data Intern | Austin, TX | On Site | Dec 01 |"
        self.assertEqual(jobright.parse_table(md)[0]["id"], "jr-" + __import__("hashlib")
                         .sha1(b"Acme|Data Intern|Austin, TX").hexdigest()[:20])


class FakeDatabase:
    """Just enough PostgREST for supabase_sync._request."""
    KEYS = {"jobs": "id", "job_sightings": "listing_id", "dismissed_jobs": "job_id",
            "seen_keys": "key", "watcher_meta": "key", "applications": "id",
            "job_details_cache": "job_id"}

    def __init__(self, migrated):
        self.t = {k: {} for k in self.KEYS if migrated or k != "job_sightings"}
        self.migrated = migrated

    def __call__(self, method, path, ctx, query=None, body=None, prefer=None):
        q = dict(query or {})
        if path not in self.t:
            raise RuntimeError(f"Supabase {method} {path} HTTP 404: PGRST205")
        table, pk = self.t[path], self.KEYS[path]
        if method == "GET":
            if not self.migrated and "merged_into" in q["select"]:
                raise RuntimeError("42703")
            rows = [r for r in table.values()
                    if "key" not in q or q["key"] == f"eq.{r['key']}"]
            off = int(q.get("offset", 0))
            return copy.deepcopy(sorted(rows, key=lambda r: r[pk])[off:off + int(q.get("limit", 1000))])
        if method == "POST":
            if len({frozenset(r) for r in body}) > 1:
                raise RuntimeError("PGRST102: all object keys must match")
            if len({r[pk] for r in body}) < len(body):
                raise RuntimeError("21000: ON CONFLICT cannot affect row a second time")
            for r in body:
                if path == "job_sightings" and r["job_id"] not in self.t["jobs"]:
                    raise RuntimeError("23503: foreign key")
                if r[pk] in table and "ignore" in prefer:
                    continue
                table.setdefault(r[pk], {}).update(copy.deepcopy(r))
        if method == "PATCH":
            want = q[pk]
            for r in table.values():
                if want == f"eq.{r[pk]}" or want.startswith("in.") and f'"{r[pk]}"' in want:
                    r.update(copy.deepcopy(body))


def row(id, **more):
    return {"id": id, "title": "Data Analyst Intern", "company": "Acme",
            "locations": ["Austin, TX"], "terms": [], "url": f"https://example.test/{id}",
            "posted_ts": NOW - 3 * DAY, "updated_ts": 0, "first_seen_ts": NOW - 3 * DAY,
            "last_seen_ts": NOW - 900, "source": "simplify", "category": None,
            "sponsorship": None, "degrees": [], "company_url": None,
            "seen_keys": [id, "dk:acme::data analyst intern"], "is_active": True, **more}


class WholeRunTest(unittest.TestCase):
    def bot(self, db, listings, failed=()):
        posted, out = [], io.StringIO()

        def fetch(f=None):
            f.update(failed)
            return copy.deepcopy(listings)
        with mock.patch.multiple(supabase_sync, _request=db, SUPABASE_URL="x", SUPABASE_SERVICE_KEY="x"), \
             mock.patch.multiple(job_bot, fetch_all=fetch, dispatch=posted.extend, post_status=lambda *a: None), \
             mock.patch.object(details, "route", lambda u: None), \
             mock.patch.object(sys, "argv", ["job_bot.py"]), \
             redirect_stdout(out), redirect_stderr(out):
            job_bot.main()
        self.out = out.getvalue()
        return posted

    def active(self, db):
        return sorted(i for i, r in db.t["jobs"].items() if r["is_active"])

    def old_rows(self, db):
        db.t["jobs"] = {r["id"]: r for r in (
            row("jr-old", source="jobright", is_active=False, first_seen_ts=NOW - 8 * DAY, posted_ts=NOW - 8 * DAY),
            row("simp-1"))}
        db.t["dismissed_jobs"] = {"simp-1": {"job_id": "simp-1", "company": "Acme", "title": "x", "dismissed_at": "d"}}
        db.t["applications"] = {"app": {"id": "app", "job_id": "simp-1"}}
        db.t["seen_keys"] = {k: {"key": k} for k in ("simp-1", "jr-old", "dk:acme::data analyst intern")}

    def test_first_run_merges_old_copies_and_carries_choices_over(self):
        db = FakeDatabase(migrated=True)
        self.old_rows(db)
        self.assertEqual(self.bot(db, [FEED]), [])
        self.assertEqual(self.active(db), ["jr-old"])
        self.assertEqual(db.t["jobs"]["simp-1"]["merged_into"], "jr-old")
        self.assertIn("jr-old", db.t["dismissed_jobs"])
        self.assertEqual(db.t["applications"]["app"]["job_id"], "jr-old")
        # Taking the pass back sticks.
        del db.t["dismissed_jobs"]["jr-old"]
        self.bot(db, [FEED])
        self.assertNotIn("jr-old", db.t["dismissed_jobs"])
        self.assertEqual(self.active(db), ["jr-old"])

    def test_later_runs(self):
        db = FakeDatabase(migrated=True)
        self.assertEqual([j["title"] for j in self.bot(db, [BOARD, FEED])], ["Data Analyst Intern"])
        self.assertEqual(self.bot(db, [FEED], failed={"greenhouse/acme"}), [])
        self.assertEqual(self.active(db), ["gh-acme-1"])
        repost = listing("jr-9", "jobright", posted=NOW)
        self.assertEqual(self.bot(db, [repost, FEED], failed={"greenhouse/acme"}), [])
        self.assertEqual(self.active(db), ["gh-acme-1"])
        self.assertEqual(db.t["job_sightings"]["jr-9"]["job_id"], "gh-acme-1")
        for n in range(3):
            self.assertEqual(self.active(db), ["gh-acme-1"])
            self.bot(db, [])
        self.assertEqual(self.active(db), [])

    def test_without_the_migration_it_runs_the_old_way(self):
        db = FakeDatabase(migrated=False)
        self.old_rows(db)
        self.bot(db, [FEED])
        self.assertEqual(self.active(db), ["simp-1"])
        self.assertNotIn("merged_into", db.t["jobs"]["simp-1"])
        self.assertIn("would merge 1 saved copies", self.out)
        self.assertIn("1 of them already passed on", self.out)


class VanshTest(unittest.TestCase):
    RAW = {"id": "v-1", "title": "Data Analyst Intern", "company_name": "Acme",
           "locations": ["Austin, TX"], "season": "Summer", "source": "vanshb03",
           "url": "https://go.vansh.nyc/abc", "date_posted": NOW - DAY,
           "active": True, "is_visible": True}

    def fetch(self, get_json):
        failed = set()
        with mock.patch.object(job_bot, "get_json", get_json), \
                mock.patch.object(jobright, "fetch_jobright", return_value=[]), \
                redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            return job_bot.fetch_feeds(failed), failed

    def test_listing_is_normalized(self):
        (job,), failed = self.fetch(lambda url: [self.RAW] if "vanshb03" in url else [])
        self.assertEqual((job["source"], job["source_key"], job["terms"], failed),
                         ("vansh", "vansh", ["Summer"], set()))
        self.assertEqual(job_bot._site_source(job), ("vansh", None))
        self.assertEqual(records.family(job), "vansh")
        self.assertTrue(job_bot.matches(job))

    def test_seasons(self):
        for season, terms in (("Spring/Summer", ["Spring", "Summer"]),
                              ("null", []), (None, []), ("", [])):
            self.assertEqual(job_bot._from_vansh({"season": season})["terms"], terms)

    def test_one_feed_failing_leaves_the_other(self):
        def get_json(url):
            if "vanshb03" in url:
                raise OSError("down")
            return [FEED]
        jobs, failed = self.fetch(get_json)
        self.assertEqual(([j["id"] for j in jobs], failed), (["simp-1"], {"vansh"}))

    def test_merges_with_other_sources_which_speak_for_it(self):
        mine = {**job_bot._from_vansh(self.RAW), "source_key": "vansh"}
        for other in (BOARD, FEED):
            rec = records.Records(NOW)
            rec.update([mine, other], job_bot.matches, job_bot.usable, set())
            job, = rec.cards(MAX_AGE)
            self.assertEqual(job.listing["id"], other["id"])

    def test_short_links_are_never_opened(self):
        self.assertIsNone(details.route(self.RAW["url"]))


if __name__ == "__main__":
    unittest.main()
