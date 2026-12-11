import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from planificador_lnac_sombra import plan
from sondeo_lnac_extraordinarios import MADRID, due
from publicar_extraordinarios_certificados import publish


class ShadowTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.state = self.root / "datos/lotoscan/lnac"
        self.hist = self.root / "resultados/lnac"
        self.state.mkdir(parents=True)
        self.hist.mkdir(parents=True)
        self.start = dt.datetime(2026, 12, 6, 21, tzinfo=MADRID)
        self.id = "9999999999"
        self.row = dict(id=self.id, date="2026-12-06", model=82, kind="extraordinario",
                        source_time="2026-12-06T21:00:00Z", status="programado",
                        attempt_reference="2026-12-06T21:00:00Z", attempts={})
        self.save()
        (self.hist / "manifest.json").write_text('{"draws":[]}')
        self.mark("2026-12-06")

    def mark(self, day):
        for name in ("ultimo-descubrimiento", "ultimo-intento-descubrimiento"):
            (self.state / name).write_text(day)

    def save(self):
        (self.state / "calendario.json").write_text(json.dumps({"draws": {self.id: self.row}}))

    def test_exact_slot_parity_all_models(self):
        for model in (82, 101, 105, 112, 113):
            self.row["model"] = model
            self.save()
            for minute in range(-60, 3001, 15):
                now = self.start + dt.timedelta(minutes=minute)
                expected = due(self.row, now, self.row["attempts"], True)
                p = plan(self.root, now)
                self.assertEqual(p["polls"], [] if expected is None else [{"id": self.id, "slot": expected}])
                self.assertEqual(p["real_http"], 0)

    def test_attempt_dedup_and_recovery(self):
        self.row["attempts"] = {"60": {"status": "unavailable"}}
        self.save()
        self.assertFalse(plan(self.root, self.start + dt.timedelta(minutes=65))["wake"])
        self.assertEqual(plan(self.root, self.start + dt.timedelta(minutes=90))["polls"][0]["slot"], 90)
        self.assertEqual(plan(self.root, self.start + dt.timedelta(days=2))["polls"][0]["slot"], 2880)

    def test_completed_and_other_draws(self):
        for kind, model, status in (("extraordinario", 82, "publicado"), ("ordinario", 88, "pendiente"),
                                    ("navidad", 108, "programado")):
            self.row.update(kind=kind, model=model, status=status)
            self.save()
            self.assertFalse(plan(self.root, self.start + dt.timedelta(minutes=60))["wake"])

    def test_unknown_model_alert_no_poll(self):
        self.row.update(kind="desconocido", model=114)
        self.save()
        p = plan(self.root, self.start)
        self.assertTrue(p["alerts"][0]["near"])
        self.assertEqual(p["alerts"][0]["model"], 114)
        self.assertEqual(p["polls"], [])

    def test_refresh_cooldown(self):
        now = self.start.replace(hour=10) + dt.timedelta(days=8)
        self.assertIn("calendar_refresh", plan(self.root, now)["reasons"])
        (self.state / "ultimo-intento-descubrimiento").write_text(now.date().isoformat())
        self.assertNotIn("calendar_refresh", plan(self.root, now)["reasons"])

    def test_changed_clock(self):
        self.row["source_time"] = "2026-12-06T20:00:00Z"
        self.row["attempts"] = {"60": {"status": "unavailable"}}
        self.save()
        p = plan(self.root, self.start)
        self.assertIn("changed_reference", p["reasons"])
        self.assertEqual(p["polls"][0]["slot"], 60)

    def test_certification_parity_and_failed_retry(self):
        self.row["diagnostic"] = {"status": "validacion_motor_correcta"}
        self.save()
        folder = self.state / self.id
        folder.mkdir()
        (folder / "consolidado.json").write_text("{}")
        calls = []
        def unavailable(endpoint):
            calls.append(endpoint)
            return None
        for minute in (0, 30, 60):
            self.assertEqual(plan(self.root, self.start + dt.timedelta(minutes=minute))["certificates"], [self.id])
            self.assertEqual(publish(self.state, self.hist, unavailable), [])
        self.assertEqual(calls, ["fecha2?game_id=LNAC&fecha_sorteo=20261206"] * 3)
        (self.hist / "manifest.json").write_text('{"draws":[{"date":"2026-12-06","file":"resultados/lnac/test.json"}]}')
        (self.hist / "test.json").write_text(json.dumps({"drawIdSorteo":self.id,"modelDraw":82,"lotoscan":{"complete":True}}))
        self.assertEqual(plan(self.root, self.start)["certificates"], [])
        self.assertEqual(plan(self.root, self.start)["polls"], [])
        self.assertEqual(publish(self.state, self.hist, unavailable), [])
        self.assertEqual(len(calls), 3)

    def test_corrupt_state_conservative(self):
        (self.state / "calendario.json").write_text("bad")
        p = plan(self.root, self.start)
        self.assertTrue(p["wake"])
        self.assertTrue(p["reasons"][0].startswith("state_uncertain"))

    def test_read_only_and_no_transport(self):
        before = {p: p.read_bytes() for p in self.root.rglob("*") if p.is_file()}
        with patch("socket.socket", side_effect=AssertionError("network forbidden")):
            p = plan(self.root, self.start + dt.timedelta(minutes=60))
        self.assertTrue(p["wake"])
        self.assertEqual(before, {p: p.read_bytes() for p in self.root.rglob("*") if p.is_file()})

    def test_real_snapshot(self):
        root = Path(__file__).resolve().parents[1]
        p = plan(root, dt.datetime(2026,12,11,15,0,tzinfo=MADRID))
        self.assertFalse(any(r.startswith("state_uncertain") for r in p["reasons"]), p)
        self.assertEqual(p["real_http"], 0)
        print("REAL_SNAPSHOT", json.dumps(p, ensure_ascii=False))


if __name__ == "__main__":
    unittest.main()
