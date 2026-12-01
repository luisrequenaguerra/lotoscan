"""End-to-end offline tests against the archived official data."""
import copy
import datetime as dt
import hashlib
import json
import unittest
from pathlib import Path
from unittest.mock import patch
from coordinador_sondeo_v2 import run,inventory
from publicacion_sondeo_v2 import candidate,preserve,HISTORY,INTERFACE
from transporte_sondeo_v2 import Response
from fuente_sondeo_v2 import url
from planificador_sondeo_v2 import TZ

ROOT=Path(__file__).resolve().parents[1]
NOW=dt.datetime(2026,12,1,20,7,tzinfo=TZ)

class Clock:
    def __init__(self):self.now=NOW.timestamp()
    def __call__(self):return self.now
    def sleep(self,delay):self.now+=delay

def snapshot():
    paths=list((ROOT/HISTORY).rglob("*.json"))+[ROOT/INTERFACE,ROOT/"datos/lotoscan/sondeo_pendientes.json",ROOT/"datos/lotoscan/control_http/estado.json"]
    return {str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}

class Integration(unittest.TestCase):
    def setUp(self):
        for name in ("socket.socket","socket.create_connection","socket.getaddrinfo"):
            p=patch(name,side_effect=AssertionError("network forbidden"))
            p.start();self.addCleanup(p.stop)
        self.before=snapshot()
        self.addCleanup(lambda:self.assertEqual(self.before,snapshot()))
        self.interface=json.loads((ROOT/INTERFACE).read_text())
        self.g="BONO";self.d="2026-11-29"
        self.i=self.interface["games"][self.g][self.d]["draw"]["id_sorteo"]
        self.item=json.loads((ROOT/HISTORY/self.g/self.i/"actual.json").read_text())
    def raw(self,item):return json.dumps([item]).encode()
    def test_existing(self):
        result=candidate(ROOT,self.raw(self.item),self.g,self.d,self.i)
        self.assertEqual(result["state"],"staged_only")
        self.assertEqual(result["action"],"sin_cambios")
        self.assertFalse(result["published"])
    def test_rejected(self):
        item=copy.deepcopy(self.item);item["escrutinio"].pop()
        self.assertEqual(candidate(ROOT,self.raw(item),self.g,self.d)["state"],"rejected")
    def test_conflicting_id(self):
        item=copy.deepcopy(self.item);item["id_sorteo"]="9999999999"
        self.assertEqual(candidate(ROOT,self.raw(item),self.g,self.d)["state"],"identity_conflict")
    def test_revision(self):
        item=copy.deepcopy(self.item);item["escrutinio"][0]["ganadores"]="1"
        result=candidate(ROOT,self.raw(item),self.g,self.d,self.i)
        self.assertEqual(result["action"],"revisado")
        self.assertEqual(result["before_count"],result["after_count"])
    def test_new(self):
        item=copy.deepcopy(self.item);item["id_sorteo"]="9999999999";item["fecha_sorteo"]="2026-12-01"
        result=candidate(ROOT,self.raw(item),self.g,"2026-12-01")
        self.assertEqual(result["action"],"nuevo")
        self.assertEqual(result["after_count"],result["before_count"]+1)
    def test_preserve(self):
        changed=copy.deepcopy(self.interface);del changed["games"][self.g][self.d]
        with self.assertRaises(ValueError):preserve(self.interface,changed)
    def test_inventory(self):
        historical,completed=inventory(ROOT)
        self.assertIn((self.g,self.d),completed)
        self.assertTrue(completed<=set(historical))
    def test_coordinator_block(self):
        c=Clock()
        report=run(ROOT,NOW,[Response(403)],c,c.sleep)
        self.assertEqual(report["state"],"access_denied")
        self.assertEqual(report["transport"]["simulated_attempts"],1)
        self.assertEqual(report["real_http"],0)
        self.assertFalse(report["published"])
    def test_coordinator_empty(self):
        c=Clock()
        report=run(ROOT,NOW,[Response(200,b"[]")],c,c.sleep,budget=1)
        self.assertEqual(report["state"],"no_validated_candidates")
        self.assertEqual(len(report["results"]),1)
        self.assertTrue(any(x["status"]=="no_draw_unconfirmed" for x in report["pending"]["records"]))
    def test_source(self):
        self.assertEqual(url("BONO","2026-11-29"),"https://www.loteriasyapuestas.es/servicios/fechav3?game_id=BONO&fecha_sorteo=20261129")
        with self.assertRaises(ValueError):url("LNAC","2026-11-29")

if __name__=="__main__":unittest.main()
