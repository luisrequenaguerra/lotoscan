"""Consecutive offline night cycles. Synthetic draws never leave local clones."""
import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from coordinador_sondeo_v2 import run
from pendientes_sondeo_v2 import decode
from planificador_sondeo_v2 import TZ
from transporte_sondeo_v2 import Response
from publicacion_sondeo_v2 import HISTORY,INTERFACE,read
from transaccion_sondeo_v2 import git

ROOT=Path(__file__).resolve().parents[1]
NOW=dt.datetime(2026,12,1,20,7,tzinfo=TZ)

class Night(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup)
        self.dest=Path(tmp.name)/"candidate"
        self.now=NOW.timestamp()
        self.initial={"last":0,"until":0}
        self.base=git(ROOT,"rev-parse","HEAD")
        self.before=read(ROOT/INTERFACE)
        for name in ("socket.socket","socket.create_connection","socket.getaddrinfo"):
            p=patch(name,side_effect=AssertionError("network forbidden"));p.start();self.addCleanup(p.stop)
        self.addCleanup(self.unchanged)
    def unchanged(self):
        self.assertEqual(self.base,git(ROOT,"rev-parse","HEAD"))
        self.assertEqual(self.before,read(ROOT/INTERFACE))
        self.assertEqual(git(ROOT,"status","--porcelain"),"")
    def clock(self):return self.now
    def sleep(self,n):self.now+=n
    def call(self,responses,root=ROOT,**kw):
        kw.setdefault("http_snapshot",self.initial)
        return run(root,dt.datetime.fromtimestamp(self.now,TZ),responses,self.clock,self.sleep,**kw)
    def response(self,target,index):
        g,d=target
        old=max(self.before["games"][g])
        ident=self.before["games"][g][old]["draw"]["id_sorteo"]
        item=read(ROOT/HISTORY/g/ident/"actual.json")
        item["fecha_sorteo"]=d;item["id_sorteo"]=str(9999999800+index)
        return Response(200,json.dumps([item]).encode())
    def preview(self,budget):
        # Obtain target order without dispatch by forcing the first simulated request to fail.
        return self.call([Response(403)],budget=budget)["targets"]
    def test_batch_and_next_cycle(self):
        targets=self.preview(3)
        self.assertEqual(len(targets),3)
        # All current targets on the pinned fixture are fixed-calendar games.
        self.assertTrue(all(g in ("BONO","LAPR","EDMS","EMIL","ELGR") for g,d in targets))
        self.now=NOW.timestamp()
        a=self.call([self.response(k,i) for i,k in enumerate(targets)],budget=3,destination=self.dest)
        self.assertEqual(a["state"],"transaction_prepared")
        self.assertFalse(a["published"])
        self.assertEqual(a["transaction"]["count"],72)
        ledger=decode(a["pending"])
        self.assertTrue(all(ledger[tuple(k)]["status"]=="publication_pending" for k in targets))
        self.now+=1800
        b=self.call([Response(200,b"[]")]*3,root=self.dest,budget=3,records=ledger,http_snapshot=a["http_snapshot"])
        self.assertTrue(set(map(tuple,targets)).isdisjoint(map(tuple,b["targets"])))
        self.assertTrue(all(decode(b["pending"])[tuple(k)]["status"]=="published_complete" for k in targets))
    def test_block_after_valid(self):
        targets=self.preview(3);self.now=NOW.timestamp()
        a=self.call([self.response(targets[0],0),Response(403,retry_after="7200")],budget=3,destination=self.dest)
        self.assertEqual(a["state"],"access_denied")
        self.assertFalse(self.dest.exists())
        self.assertEqual(len(a["unprocessed"]),1)
        self.assertEqual(decode(a["pending"])[tuple(targets[0])]["status"],"publication_pending")
        self.now+=1800
        b=self.call([],records=decode(a["pending"]),http_snapshot=a["http_snapshot"])
        self.assertEqual(b["state"],"circuit_open")
        self.assertEqual(b["transport"]["simulated_attempts"],0)
    def test_budget_across_cycles(self):
        a=self.call([Response(200,b"[]")]*5,budget=5)
        self.assertEqual(a["transport"]["simulated_attempts"],5)
        self.now+=1800
        b=self.call([Response(200,b"[]")]*9,budget=9,records=decode(a["pending"]),http_snapshot=a["http_snapshot"])
        self.assertLessEqual(b["transport"]["simulated_attempts"],4)
        self.assertLessEqual(len(b["http_snapshot"]["reservations_v2"]),9)
    def test_pending_preserved(self):
        a=self.call([Response(200,b"[]")],budget=1)
        k=tuple(a["targets"][0])
        self.assertEqual(decode(a["pending"])[k]["status"],"no_draw_unconfirmed")
        self.now+=60
        b=self.call([],budget=0,records=decode(a["pending"]),http_snapshot=a["http_snapshot"])
        self.assertEqual(decode(b["pending"])[k]["http_attempts"],1)
        self.assertEqual(decode(b["pending"])[k]["status"],"no_draw_unconfirmed")
if __name__=="__main__":unittest.main()
