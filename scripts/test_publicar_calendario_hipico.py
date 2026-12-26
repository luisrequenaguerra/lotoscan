import datetime as dt
import json
import shutil
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from publicar_calendario_hipico import BASELINE,STATE,PUBLIC,publish,project
from hipica_estado_anual import load
from hipica_calendario_operativo import CONFIG

ROOT=Path(__file__).resolve().parents[1]
class PublicationTests(unittest.TestCase):
    def setUp(self):
        self.tmp=TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        for p in (BASELINE,STATE,PUBLIC,CONFIG):
            dest=self.root/p;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/p,dest)
        self.events=[]
        self.baseline=json.loads((self.root/BASELINE).read_text())
    def fresh(self,root):self.assertEqual(root,self.root);self.events.append("fresh")
    def persist(self,root,msg,paths):
        self.assertEqual(root,self.root)
        self.events.append(paths)
        self.assertTrue(all((root/p).is_file() for p in paths))
    def test_seed_exact(self):
        state=load(self.root/STATE,self.baseline)
        self.assertEqual(project(state,json.loads((self.root/CONFIG).read_text())),json.loads((self.root/PUBLIC).read_text()))
    def test_configured_meeting_and_conflict(self):
        state=load(self.root/STATE,self.baseline)
        cfg=json.loads((self.root/CONFIG).read_text())
        rows=project(state,cfg)["jornadas"]
        self.assertIn({"fecha":"2026-12-27","sede":"dos_hermanas","estado":"programada_anual"},rows)
        self.assertEqual(len(rows),len({r["fecha"] for r in rows}))
        with self.assertRaises(ValueError):
            project(state,{"2027-01-03":{"venue":"Gran Hipódromo de Andalucía"}})
    def test_due_gate_and_reservation(self):
        def fetch(url):
            self.assertEqual(self.events[-1],(STATE,))
            self.assertEqual(load(self.root/STATE,self.baseline)["ultimo_informe"]["status"],"reserved")
            self.events.append("fetch")
            raise TimeoutError("simulated source outage")
        before=(self.root/PUBLIC).read_bytes()
        report=publish(self.root,dt.date(2026,12,22),fetch,self.fresh,self.persist)
        self.assertEqual(report["status"],"not_due");self.assertEqual(self.events,["fresh"])
        report=publish(self.root,dt.date(2026,12,28),fetch,self.fresh,self.persist)
        self.assertEqual(report["status"],"source_unavailable")
        self.assertEqual(self.events,["fresh","fresh",(STATE,),"fetch",(STATE,PUBLIC)])
        self.assertEqual(json.loads(before),json.loads((self.root/PUBLIC).read_text()))
        self.assertEqual(publish(self.root,dt.date(2026,12,28),fetch,self.fresh,self.persist)["status"],"not_due")
    def test_failed_reservation_never_fetches(self):
        def denied(*args):raise RuntimeError("unconfirmed Git push")
        def fetch(url):self.fail("provider call before durable reservation")
        with self.assertRaises(RuntimeError):publish(self.root,dt.date(2026,12,28),fetch,self.fresh,denied)
if __name__=="__main__":unittest.main(verbosity=2)
