"""python3 -m unittest discover tests     (no network, no waiting)"""
import io
import json
import sys
import unittest
import urllib.error
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent))
import ats


class Clock:
    def __init__(self):
        self.now = 1000.0

    def monotonic(self):
        return self.now

    def sleep(self, s):
        self.now += s


def refusal(req):
    return urllib.error.HTTPError(req.full_url, 429, "Too Many Requests", {}, io.BytesIO())


class PacingTest(unittest.TestCase):
    def setUp(self):
        self.clock, self.sent, self.answer = Clock(), [], lambda req: None
        for p in (mock.patch.object(ats.time, "monotonic", self.clock.monotonic),
                  mock.patch.object(ats.time, "sleep", self.clock.sleep),
                  mock.patch.object(ats, "_WD_WORKERS", 1),
                  mock.patch.object(ats.urllib.request, "urlopen", self.urlopen)):
            p.start()
            self.addCleanup(p.stop)

    def urlopen(self, req, **_):
        self.sent.append((self.clock.now, req.full_url))
        err = self.answer(req)
        if err:
            raise err
        return io.BytesIO(json.dumps({"total": 1, "jobPostings": [
            {"title": "Data Intern", "externalPath": "/job/1", "bulletFields": ["R1"]}]}).encode())

    def fetch(self, *slugs):
        failed, out = set(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(out):
            jobs = ats.fetch_ats(None, [("workday", s) for s in slugs], failed)
        return jobs, failed, out.getvalue()

    def test_requests_to_a_server_are_spaced(self):
        jobs, failed, _ = self.fetch("a.wd1/X", "b.wd1/X", "c.wd1/X")
        self.assertEqual([j["source_key"] for j in jobs],
                         ["workday/a.wd1/X", "workday/b.wd1/X", "workday/c.wd1/X"])
        self.assertFalse(failed)
        times = [t for t, _ in self.sent]
        self.assertTrue(all(b - a >= ats._WD_GAP - 1e-6 for a, b in zip(times, times[1:])))

    def test_refused_board_is_retried_after_a_pause(self):
        self.answer = lambda req: refusal(req) if len(self.sent) == 1 else None
        jobs, failed, log = self.fetch("a.wd1/X")
        self.assertEqual((len(jobs), failed), (1, set()))
        self.assertGreaterEqual(self.sent[1][0] - self.sent[0][0], ats._WD_PAUSES[0])
        self.assertIn("1 refused", log)

    def test_server_that_keeps_refusing_is_left_alone(self):
        self.answer = lambda req: refusal(req) if ".wd1." in req.full_url else None
        jobs, failed, _ = self.fetch(*[f"t{i}.wd1/X" for i in range(20)], "ok.wd5/X")
        wd1 = [u for _, u in self.sent if ".wd1." in u]
        self.assertEqual(len(wd1), len(ats._WD_PAUSES) + 1)
        self.assertEqual(len(failed), 20)
        self.assertEqual([j["source_key"] for j in jobs], ["workday/ok.wd5/X"])

    def test_a_burst_counts_as_one_refusal(self):
        pace = ats._Pace()
        sent = [pace.wait() for _ in range(4)]
        for t in sent:
            pace.refuse(t)
        self.assertEqual((pace.refusals, pace.refused, pace.closed), (1, 4, False))

    def drive(self, pace, n, refuse=()):
        """Send n requests one after another, the numbered ones refused."""
        for i in range(n):
            sent = pace.wait()
            pace.refuse(sent) if i in refuse else pace.answered(sent)

    def test_full_pace_returns_after_enough_answers(self):
        pace = ats._Pace()
        self.drive(pace, ats._WD_RECOVER, refuse={0})
        self.assertGreater(pace.gap, ats._WD_GAP)
        self.drive(pace, 1)
        self.assertEqual((pace.gap, pace.refusals), (ats._WD_GAP, 0))

    def test_answers_from_before_the_pause_dont_count(self):
        pace = ats._Pace()
        early, sent = pace.wait(), pace.wait()
        pace.refuse(sent)
        pace.answered(early)
        self.assertEqual(pace.answers, 0)

    def test_a_refusal_restarts_the_count(self):
        pace = ats._Pace()
        self.drive(pace, ats._WD_RECOVER + 5, refuse={0, 30})
        self.assertEqual(pace.refusals, 2)
        self.assertGreater(pace.gap, ats._WD_GAP)

    def test_total_pause_is_capped_however_often_it_recovers(self):
        pace, start = ats._Pace(), self.clock.now
        with self.assertRaises(ats.Refused):
            self.drive(pace, 5000, refuse=set(range(0, 5000, ats._WD_RECOVER + 1)))
        self.assertLessEqual(pace.paused, ats._WD_MAX_PAUSED)
        self.assertLess(self.clock.now - start, 600)

    def test_coop_search_stops_at_a_page_without_coops(self):
        asked = []

        def urlopen(req, **_):
            q = json.loads(req.data)
            asked.append((q["searchText"], q["offset"]))
            coop = q["searchText"] == "co-op" and q["offset"] < 20
            title = "Quality Co-op" if coop else "Data Intern"
            return io.BytesIO(json.dumps({"total": 60, "jobPostings": [
                {"title": title, "externalPath": f"/{q}", "bulletFields": [str(q)]}]}).encode())

        with mock.patch.object(ats.urllib.request, "urlopen", urlopen):
            self.fetch("a.wd1/X")
        self.assertEqual(asked, [("intern", 0), ("intern", 20), ("intern", 40),
                                 ("co-op", 0), ("co-op", 20)])

    def test_other_errors_are_not_retried(self):
        self.answer = lambda req: urllib.error.HTTPError(req.full_url, 404, "x", {}, io.BytesIO())
        _, failed, _ = self.fetch("a.wd1/X")
        self.assertEqual((len(self.sent), failed), (1, {"workday/a.wd1/X"}))


if __name__ == "__main__":
    unittest.main()
