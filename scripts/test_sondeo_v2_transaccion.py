"""Rehearse multi-draw consolidation from archived SELAE fixtures.
All generated results are synthetic and remain in temporary local repositories.
"""
import copy
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from transaccion_sondeo_v2 import prepare,git
from publicacion_sondeo_v2 import HISTORY,INTERFACE,read
from fuente_sondeo_v2 import GAMES
from auditar_integridad_historico import audit
from exportar_resultados_interfaz import build

ROOT=Path(__file__).resolve().parents[1]

class Transaction(unittest.TestCase):
    def setUp(self):
        for name in ("socket.socket","socket.create_connection","socket.getaddrinfo"):
            p=patch(name,side_effect=AssertionError("network forbidden"));p.start();self.addCleanup(p.stop)
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup)
        self.dest=Path(tmp.name)/"candidate"
        self.base=git(ROOT,"rev-parse","HEAD")
        self.before=read(ROOT/INTERFACE)
        self.addCleanup(self.unchanged)
    def unchanged(self):
        self.assertEqual(self.base,git(ROOT,"rev-parse","HEAD"))
        self.assertEqual(self.before,read(ROOT/INTERFACE))
        self.assertEqual(git(ROOT,"status","--porcelain"),"")
    def fixture(self,g,new=False):
        day=max(self.before["games"][g])
        ident=self.before["games"][g][day]["draw"]["id_sorteo"]
        item=read(ROOT/HISTORY/g/ident/"actual.json")
        if new:
            day="2026-12-01"
            ident=str(9999999900+sorted(GAMES).index(g))
            item["fecha_sorteo"]=day
            item["id_sorteo"]=ident
        return g,day,json.dumps([item]).encode(),ident
    def test_existing_nine(self):
        report=prepare(ROOT,[self.fixture(g) for g in sorted(GAMES)],self.dest)
        self.assertEqual(report["count"],69)
        self.assertEqual(report["commit"],self.base)
        self.assertEqual(report["changed"],[])
        self.assertFalse(report["published"])
        self.assertEqual(git(self.dest,"remote"),"")
    def test_night_batch(self):
        # Synthetic date and IDs are used solely to test consolidation.
        entries=[self.fixture(g,True) for g in ("BONO","LAPR","EDMS")]
        report=prepare(ROOT,entries,self.dest)
        self.assertEqual(report["count"],72)
        self.assertNotEqual(report["commit"],self.base)
        self.assertEqual(git(self.dest,"rev-parse","HEAD^"),self.base)
        self.assertEqual(git(self.dest,"rev-list","--count",self.base+"..HEAD"),"1")
        self.assertEqual(build(self.dest),read(self.dest/INTERFACE))
        self.assertFalse(audit(self.dest/HISTORY)["errores"])
        after=read(self.dest/INTERFACE)
        for g,days in self.before["games"].items():
            for d,item in days.items():self.assertEqual(after["games"][g][d],item)
        self.assertEqual(git(self.dest,"remote"),"")
    def test_rollback_on_invalid_second(self):
        first=self.fixture("BONO",True)
        g,d,raw,i=self.fixture("LAPR",True)
        item=json.loads(raw);item[0]["escrutinio"].pop()
        with self.assertRaises(ValueError):prepare(ROOT,[first,(g,d,json.dumps(item).encode(),i)],self.dest)
        self.assertFalse(self.dest.exists())
    def test_duplicate(self):
        item=self.fixture("BONO",True)
        with self.assertRaises(ValueError):prepare(ROOT,[item,item],self.dest)
        self.assertFalse(self.dest.exists())
    def test_empty(self):
        with self.assertRaises(ValueError):prepare(ROOT,[],self.dest)
    def test_existing_destination(self):
        self.dest.mkdir()
        with self.assertRaises(ValueError):prepare(ROOT,[self.fixture("BONO")],self.dest)
    def test_source_destination(self):
        with self.assertRaises(ValueError):prepare(ROOT,[self.fixture("BONO")],ROOT/"must-not-be-created")
    def test_identity_conflict(self):
        g,d,raw,i=self.fixture("BONO")
        item=json.loads(raw);item[0]["id_sorteo"]="9999999999"
        with self.assertRaises(ValueError):prepare(ROOT,[(g,d,json.dumps(item).encode(),None)],self.dest)
        self.assertFalse(self.dest.exists())

if __name__=="__main__":unittest.main()
