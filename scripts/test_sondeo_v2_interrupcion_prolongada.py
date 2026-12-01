"""Long outage regression: persistent pending ledger, no network or publication."""
import datetime as dt
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from planificador_sondeo_v2 import FIXED, TZ, migrate, plan, record_attempt
from pendientes_sondeo_v2 import load, save

START = dt.datetime(2026, 12, 1, 20, 7, tzinfo=TZ)
OLD = ("BONO", "2026-11-30")
UNKNOWN = ("LAQU", "2026-11-29")
DONE = ("BONO", "2026-11-29")

class LongOutage(unittest.TestCase):
    def setUp(self):
        for name in ("socket.socket", "socket.create_connection", "socket.getaddrinfo"):
            guard = patch(name, side_effect=AssertionError("network forbidden"))
            guard.start()
            self.addCleanup(guard.stop)

    def simulate(self, days):
        records = migrate({"BONO": [OLD[1], DONE[1]], "LAQU": [UNKNOWN[1]]})
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "pending.json"
            expected = {OLD}
            for offset in range(days):
                now = START + dt.timedelta(days=offset)
                for game, weekdays in FIXED.items():
                    if now.weekday() in weekdays:
                        expected.add((game, now.date().isoformat()))
                p = plan(now, records, [], {DONE}, {},
                         blocked_until=now + dt.timedelta(hours=3), budget=9)
                self.assertEqual(p["targets"], [])
                self.assertEqual(p["real_http"], 0)
                self.assertEqual(p["held"][OLD], "circuit_open")
                save(path, p["records"])
                records = load(path)
                self.assertTrue(expected <= records.keys())
                self.assertEqual(records[UNKNOWN]["status"], "unverified")
                self.assertEqual(records[DONE]["status"], "published_complete")
                self.assertTrue(all(records[k]["http_attempts"] == 0 for k in expected))
            # Offline planning only: eligibility after a hypothetical authorized recovery.
            now = START + dt.timedelta(days=days)
            p = plan(now, records, [], {DONE}, {}, budget=9)
            eligible = set(p["targets"] + p["deferred"])
            self.assertTrue(expected <= eligible)
            self.assertNotIn(DONE, eligible)
            self.assertEqual(p["held"][UNKNOWN], "existence_unverified")
            self.assertLessEqual(len(p["targets"]), 9)
            self.assertEqual(p["real_http"], 0)
            # A failed simulated attempt cannot close an old pending draw.
            record_attempt(p["records"], OLD, now, 1, "access_denied")
            save(path, p["records"])
            self.assertEqual(load(path)[OLD]["status"], "access_denied")
            print(f"OUTAGE_{days}D_OK retained_fixed={len(expected)} eligible={len(eligible)} real_http=0")

    def test_seven_days(self):
        self.simulate(7)

    def test_fifteen_days(self):
        self.simulate(15)

    def test_thirty_days(self):
        self.simulate(30)

    def test_scheduler_stopped(self):
        # No plan calls during outage; dates must be reconstructed at restart.
        for days in (7, 15, 30):
            with self.subTest(days=days):
                historical = {}
                for game, weekdays in FIXED.items():
                    day = START.date()-dt.timedelta(days=1)
                    while day.weekday() not in weekdays:
                        day -= dt.timedelta(days=1)
                    historical[(game, day.isoformat())] = "1234567890"
                completed = set(historical)
                initial = migrate({"LAQU": [UNKNOWN[1]]})
                before = plan(START, initial, [], completed, historical, budget=0)
                with tempfile.TemporaryDirectory() as tmp:
                    path = Path(tmp)/"pending.json"
                    save(path, before["records"])
                    now = START+dt.timedelta(days=days)
                    after = plan(now, load(path), [], completed, historical, budget=9)
                expected = set()
                for offset in range(1, days+1):
                    day = START.date()+dt.timedelta(days=offset)
                    for game, weekdays in FIXED.items():
                        if day.weekday() in weekdays:
                            expected.add((game, day.isoformat()))
                self.assertTrue(expected <= set(after["targets"]+after["deferred"]))
                self.assertTrue(completed.isdisjoint(after["targets"]+after["deferred"]))
                self.assertEqual(after["held"][UNKNOWN], "existence_unverified")
                self.assertEqual(after["real_http"], 0)
                print(f"SCHEDULER_OUTAGE_{days}D_OK reconstructed={len(expected)}")

if __name__ == "__main__":
    unittest.main()
