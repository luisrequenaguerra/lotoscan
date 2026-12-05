"""Regression of midnight and morning recovery. No provider access."""
import datetime as dt
import unittest
from unittest.mock import patch
from planificador_sondeo_v2 import plan,window,draw_day,migrate,record_attempt,TZ

EMIL=("EMIL","2026-12-04")
BONO=("BONO","2026-12-05")
UNKNOWN=("LOTU","2026-12-04")
NOW=dt.datetime(2026,12,5,0,20,tzinfo=TZ)
class Windows(unittest.TestCase):
    def setUp(self):
        for name in ("socket.socket","socket.create_connection","socket.getaddrinfo"):
            p=patch(name,side_effect=AssertionError("network forbidden"))
            p.start();self.addCleanup(p.stop)
        self.records=migrate({"EMIL":[EMIL[1]],"LOTU":[UNKNOWN[1]]})
        record_attempt(self.records,EMIL,NOW-dt.timedelta(hours=2),1,"incomplete")
        self.records[EMIL]["evidence"].append("observed_response")
    def proposal(self,now,**kw):
        args=dict(now=now,records=self.records,calendar=[],completed=set(),historical={})
        args.update(kw)
        return plan(**args)
    def test_midnight(self):
        p=self.proposal(NOW)
        self.assertIn(EMIL,p["targets"]+p["deferred"])
        self.assertNotIn(BONO,p["targets"]+p["deferred"])
        self.assertEqual(draw_day(NOW),dt.date(2026,12,4))
        self.assertEqual(window(NOW.replace(minute=30)),"night")
        self.assertEqual(window(NOW.replace(minute=31)),"closed")
    def test_morning_prior_only(self):
        now=NOW.replace(hour=8)
        p=self.proposal(now)
        self.assertIn(EMIL,p["targets"]+p["deferred"])
        self.assertEqual(p["held"][BONO],"morning_recovery_only")
        self.assertEqual(p["held"][UNKNOWN],"existence_unverified")
        self.assertNotIn(EMIL,self.proposal(now,completed={EMIL})["targets"])
    def test_once_per_morning(self):
        now=NOW.replace(hour=8)
        record_attempt(self.records,EMIL,now,1,"incomplete")
        p=self.proposal(now.replace(hour=9))
        self.assertEqual(p["held"][EMIL],"morning_already_attempted")
        self.assertIn(EMIL,self.proposal(now.replace(hour=20))["targets"]+self.proposal(now.replace(hour=20))["deferred"])
    def test_block_and_cooldown(self):
        now=NOW.replace(hour=8)
        self.assertFalse(self.proposal(now,blocked_until=now+dt.timedelta(hours=1))["targets"])
        record_attempt(self.records,EMIL,NOW-dt.timedelta(minutes=5),1,"incomplete")
        self.assertEqual(self.proposal(NOW)["held"][EMIL],"cooldown")
    def test_madrid_offsets(self):
        for utc in ("2026-12-04T23:07:00+00:00","2026-07-04T22:07:00+00:00"):
            self.assertEqual(window(dt.datetime.fromisoformat(utc)),"night")
        for utc in ("2026-12-05T07:07:00+00:00","2026-07-05T06:07:00+00:00"):
            self.assertEqual(window(dt.datetime.fromisoformat(utc)),"morning")
if __name__=="__main__":unittest.main()
