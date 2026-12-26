"""Offline end-to-end pilot with a real local Git transaction and simulated HTTP."""
import json
import unittest
from unittest.mock import patch
import test_sondeo_v2_produccion as local
from test_hipica_sondeo_piloto import DAY,META,L,Q,at
from hipica_sondeo_piloto import CACHE
from produccion_sondeo_v2 import run_cycle,make_plan,STATE,LEDGER
from publicacion_sondeo_v2 import HISTORY,INTERFACE,read
from actualizar_resultados_130 import write_json
from pendientes_sondeo_v2 import load
from transaccion_sondeo_v2 import git

class PilotIntegration(unittest.TestCase):
    def setUp(self):
        for name in ("socket.socket","socket.create_connection","socket.getaddrinfo"):
            guard=patch(name,side_effect=AssertionError("network forbidden"))
            guard.start();self.addCleanup(guard.stop)
    def test_independent_publication_and_recovery(self):
        base,remote,work=local.Production.local_repo(self)
        before=read(work/INTERFACE)
        self.assertNotIn(DAY,before["games"]["QUPL"])
        self.assertNotIn(DAY,before["games"]["LOTU"])
        write_json(work/CACHE,{DAY:{"metadata":META,"checked_at":at("11:15").isoformat()}})
        git(work,"add","--",str(CACHE))
        git(work,"commit","-m","Simulated December 27 official program cache")
        git(work,"push","origin","HEAD:main")
        items={}
        for g,stamp,ident in [("QUPL","14:47:00","9999998079"),("LOTU","21:21:00","9999993079")]:
            old=before["games"][g]["2026-12-20"]["draw"]["id_sorteo"]
            item=read(work/HISTORY/g/old/"actual.json")
            item.update(fecha_sorteo=DAY+" "+stamp,id_sorteo=ident)
            items[g]=item
        clock=[at("15:25").timestamp()];calls=[]
        def opener(request,timeout):
            g="QUPL" if "game_id=QUPL" in request.full_url else "LOTU" if "game_id=LOTU" in request.full_url else None
            self.assertIsNotNone(g)
            self.assertIn("fecha_sorteo=20261227",request.full_url)
            durable=json.loads(git(remote,"show","main:"+str(STATE)))
            self.assertGreater(durable["until"],clock[0])
            self.assertIn(clock[0],durable["reservations_v2"])
            calls.append(g)
            return local.Response(json.dumps([items[g]]).encode())
        def sleep(n):clock[0]+=n
        report=run_cycle(work,base/"early",at=at("15:25"),clock=lambda:clock[0],sleep=sleep,opener=opener,horse_pilot=True)
        self.assertEqual(calls,["QUPL"])
        self.assertTrue(report["published"],report)
        mid=read(work/INTERFACE)
        self.assertIn(DAY,mid["games"]["QUPL"])
        self.assertNotIn(DAY,mid["games"]["LOTU"])
        clock[0]=at("16:25").timestamp()
        report=run_cycle(work,base/"later",at=at("16:25"),clock=lambda:clock[0],sleep=sleep,opener=opener,horse_pilot=True)
        self.assertEqual(report["real_http"],0)
        self.assertEqual(calls,["QUPL"])
        early,_,_=make_plan(work,at("20:05"))
        self.assertNotIn(L,early["targets"]+early["deferred"])
        clock[0]=at("21:45").timestamp()
        # Simulate the evening dispatcher selecting just the Lototurf intent
        # from a genuine normal V2 plan, without simulating unrelated draws.
        def select_lotu(*args,**kw):
            p,expected,done=make_plan(*args,**kw)
            self.assertIn(L,p["targets"]+p["deferred"])
            p["targets"]=[L]
            p["fallback"]=[k for k in p["fallback"] if k==L]
            return p,expected,done
        with patch("produccion_sondeo_v2.make_plan",side_effect=select_lotu):
            report=run_cycle(work,base/"evening",at=at("21:45"),clock=lambda:clock[0],sleep=sleep,opener=opener)
        self.assertEqual(calls,["QUPL","LOTU"])
        self.assertTrue(report["published"],report)
        after=read(work/INTERFACE)
        self.assertEqual(after["games"]["QUPL"][DAY],mid["games"]["QUPL"][DAY])
        self.assertIn(DAY,after["games"]["LOTU"])
        for g,days in before["games"].items():
            for d,entry in days.items():self.assertEqual(after["games"][g][d],entry)
        self.assertEqual(load(work/LEDGER)[Q]["status"],"published_complete")
        self.assertEqual(load(work/LEDGER)[L]["status"],"published_complete")
        self.assertEqual(git(remote,"rev-parse","main"),git(work,"rev-parse","HEAD"))
        self.assertEqual(git(work,"status","--porcelain"),"")
    def test_late_run_crosses_general_boundary(self):
        base,remote,work=local.Production.local_repo(self)
        before=read(work/INTERFACE)
        write_json(work/CACHE,{DAY:{"metadata":META,"checked_at":at("11:15").isoformat()}})
        git(work,"add","--",str(CACHE))
        git(work,"commit","-m","Simulated December 27 official program cache")
        git(work,"push","origin","HEAD:main")
        old=before["games"]["QUPL"]["2026-12-20"]["draw"]["id_sorteo"]
        item=read(work/HISTORY/"QUPL"/old/"actual.json")
        item.update(fecha_sorteo=DAY+" 14:47:00",id_sorteo="9999998079")
        # Planned just before 20:00; actual execution after normal window opens.
        clock=[at("20:07").timestamp()]
        calls=[]
        def opener(request,timeout):
            self.assertIn("game_id=QUPL",request.full_url)
            calls.append(request.full_url)
            return local.Response(json.dumps([item]).encode())
        report=run_cycle(work,base/"late",at=at("19:55"),clock=lambda:clock[0],
                         sleep=lambda n:clock.__setitem__(0,clock[0]+n),opener=opener,horse_pilot=True)
        self.assertEqual(len(calls),1)
        self.assertTrue(report["published"],report)
        self.assertIn(DAY,read(work/INTERFACE)["games"]["QUPL"])
if __name__=="__main__":unittest.main(verbosity=2)

