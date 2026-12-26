import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from planificador_lnac_ordinaria_sombra import MADRID, export, intent
from validar_orden_lnac_ordinaria_cloudflare import validate

ROOT = Path(__file__).resolve().parents[1]
SHA = "a" * 40
AT = dt.datetime(2026,12,24,22,0,tzinfo=MADRID)

class GateTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        p = self.root / "datos/lotoscan/lnac/calendario.json"
        p.parent.mkdir(parents=True)
        p.write_text(json.dumps({"draws":{"1332609103":{"id":"1332609103","date":"2026-12-24","kind":"ordinario"}}}))
        p = self.root / "resultados/lnac/manifest.json"
        p.parent.mkdir(parents=True)
        p.write_text(json.dumps({"draws":[]}))
        self.row = export(self.root, AT)["slots"][0]
        self.assertEqual(self.row["decision"], "candidate")

    def check(self, now=AT, **changes):
        args = dict(root=self.root, now=now, current=SHA, source=SHA,
                    slot=self.row["at"], day=self.row["date"], key=self.row["key"])
        args.update(changes)
        with patch("validar_orden_lnac_ordinaria_cloudflare.budget_status", return_value="available"):
            return validate(**args)

    def test_exact_intent_and_delay(self):
        self.assertEqual(self.check(), (True,"fresh_intent"))
        self.assertTrue(self.check(AT+dt.timedelta(minutes=19))[0])
        self.assertEqual(self.check(AT+dt.timedelta(minutes=20)), (False,"outside_window"))
        self.assertEqual(self.check(AT-dt.timedelta(seconds=1)), (False,"outside_window"))

    def test_invalid_source_date_key(self):
        self.assertEqual(self.check(source="b"*40), (False,"source_changed"))
        self.assertEqual(self.check(key="b"*64), (False,"intent_changed"))
        self.assertEqual(self.check(day="2026-12-25"), (False,"invalid_slot"))
        self.assertEqual(self.check(slot="2026-12-24T22:01:00+01:00"), (False,"invalid_slot"))
        self.assertFalse(self.check(slot="2026-12-24T21:00:00+00:00")[0])

    def test_published_and_unknown_calendar(self):
        for day, slot, reason in [
            ("2026-12-17", "2026-12-17T22:00:00+01:00", "published"),
            ("2026-12-19", "2026-12-19T14:00:00+01:00", "unknown_calendar")]:
            self.assertEqual(self.check(dt.datetime.fromisoformat(slot),day=day,slot=slot,key="b"*64,root=ROOT),(False,reason))

    def test_real_recovered_draw_is_not_dispatched(self):
        self.assertEqual(self.check(root=ROOT), (False,"published"))

    def test_budget_and_invalid_state(self):
        with patch("validar_orden_lnac_ordinaria_cloudflare.budget_status",return_value="circuit_open"):
            self.assertEqual(validate(self.root,AT,SHA,SHA,self.row["at"],self.row["date"],self.row["key"]),(False,"http_deferred"))
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(self.check(root=Path(tmp)),(False,"uncertain_state"))

    def test_midnight_belongs_to_previous_draw(self):
        now=dt.datetime(2026,12,25,0,0,tzinfo=MADRID)
        row=export(self.root,now)["slots"][0]
        self.assertEqual(row["date"],"2026-12-24")
        self.assertEqual(self.check(now,slot=row["at"],day=row["date"],key=row["key"]),(True,"fresh_intent"))

if __name__=="__main__":
    unittest.main(verbosity=2)
