"""Offline production integration: local temporary Git remote, fake HTTP only."""
import datetime as dt
import io
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from produccion_sondeo_v2 import make_plan,run_cycle,STATE,LEDGER,LEGACY
from planificador_sondeo_v2 import TZ
from publicacion_sondeo_v2 import HISTORY,INTERFACE,read
from transaccion_sondeo_v2 import git

ROOT=Path(__file__).resolve().parents[1]
# Use a synthetic next draw relative to the current archived data, not a
# historical date that may already have been published on main.
LATEST=max(read(ROOT/INTERFACE)["games"]["BONO"])
DAY=(dt.date.fromisoformat(LATEST)+dt.timedelta(days=1)).isoformat()
NOW=dt.datetime.combine(dt.date.fromisoformat(DAY),dt.time(22,7),TZ)

class Response:
    status=200
    headers={}
    def __init__(self,body):self.body=body
    def __enter__(self):return self
    def __exit__(self,*args):pass
    def read(self,n):return self.body[:n]

class Production(unittest.TestCase):
    def setUp(self):
        for name in ("socket.socket","socket.create_connection","socket.getaddrinfo"):
            guard=patch(name,side_effect=AssertionError("network forbidden"))
            guard.start();self.addCleanup(guard.stop)
    def test_planner(self):
        _,_,work=self.local_repo()
        p,expected,done=make_plan(work,NOW)
        self.assertIn(("BONO",DAY),p["targets"])
        self.assertTrue(done.isdisjoint(p["targets"]))
        self.assertLessEqual(len(p["targets"]),9)
        self.assertFalse(any(g in ("LAQU","QGOL","LOTU","QUPL") and d<DAY and (g,d) not in expected for g,d in p["targets"]))
        p,_,_=make_plan(work,NOW.replace(hour=12))
        # A confirmed sports recovery may be due outside the general window.
        self.assertTrue(all(g in ("LAQU","QGOL") for g,d in p["targets"]))
        self.assertEqual(p["fallback"],[])
    def local_repo(self):
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup)
        base=Path(tmp.name)
        remote=base/"remote.git";work=base/"work"
        subprocess.run(["git","clone","--quiet","--bare","--no-local",str(ROOT),str(remote)],check=True)
        git(remote,"update-ref","refs/heads/main",git(ROOT,"rev-parse","HEAD"))
        subprocess.run(["git","clone","--quiet","--branch","main",str(remote),str(work)],check=True)
        git(work,"config","user.name","Offline test")
        git(work,"config","user.email","offline@invalid.example")
        # Reset only the synthetic test's local control state and target.
        # Main may already contain a real attempt later than the fake clock.
        (work/STATE).write_text(json.dumps({"last":0,"until":0,"reservations_v2":[]}))
        ledger=read(work/LEDGER)
        ledger["records"]=[r for r in ledger["records"] if (r["game"],r["date"])!=("BONO",DAY)]
        (work/LEDGER).write_text(json.dumps(ledger,ensure_ascii=False))
        git(work,"add","--",str(STATE),str(LEDGER))
        git(work,"commit","-m","Isolate synthetic test clock and draw")
        git(work,"push","origin","HEAD:main")
        return base,remote,work
    def test_real_path_mocked(self):
        base,remote,work=self.local_repo()
        before=read(work/INTERFACE)
        item=read(work/HISTORY/"BONO"/before["games"]["BONO"][LATEST]["draw"]["id_sorteo"]/"actual.json")
        item["fecha_sorteo"]=DAY+" 21:30:00";item["id_sorteo"]="9999999900"
        calls=[]
        clock=[NOW.timestamp()]
        def opener(request,timeout):
            calls.append(request.full_url)
            durable=json.loads(git(remote,"show","main:"+str(STATE)))
            self.assertGreater(durable["until"],clock[0])
            self.assertIn("fecha_sorteo="+DAY.replace("-",""),request.full_url)
            return Response(json.dumps([item]).encode())
        def sleep(n):clock[0]+=n
        report=run_cycle(work,base/"out",at=NOW,clock=lambda:clock[0],sleep=sleep,opener=opener,limit=1)
        self.assertEqual(len(calls),1)
        self.assertTrue(report["published"])
        after=read(work/INTERFACE)
        self.assertIn(DAY,after["games"]["BONO"])
        for g,days in before["games"].items():
            for d,entry in days.items():self.assertEqual(after["games"][g][d],entry)
        self.assertEqual(git(remote,"rev-parse","main"),git(work,"rev-parse","HEAD"))
        self.assertTrue(report["draws"][0]["source"]["live_verified"])
        self.assertEqual(git(work,"status","--porcelain"),"")
    def test_403_stops_and_persists(self):
        base,remote,work=self.local_repo()
        before=read(work/INTERFACE);calls=[];clock=[NOW.timestamp()]
        def opener(request,timeout):
            calls.append(request.full_url)
            raise HTTPError(request.full_url,403,"Forbidden",{"Retry-After":"7200"},io.BytesIO(b""))
        def sleep(n):clock[0]+=n
        report=run_cycle(work,base/"out",at=NOW,clock=lambda:clock[0],sleep=sleep,opener=opener)
        self.assertEqual(len(calls),1);self.assertEqual(report["state"],"access_denied")
        self.assertFalse(report["published"]);self.assertEqual(read(work/INTERFACE),before)
        self.assertGreaterEqual(read(work/STATE)["until"],clock[0]+7200)
        self.assertEqual(read(work/STATE),json.loads(git(remote,"show","main:"+str(STATE))))
        blocked=run_cycle(work,base/"out2",at=NOW+dt.timedelta(minutes=30),clock=lambda:clock[0]+1800,sleep=sleep,opener=opener,force=True)
        self.assertEqual(blocked["real_http"],0);self.assertEqual(len(calls),1)
    def test_plan_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            report=run_cycle(ROOT,Path(tmp)/"out",at=NOW,plan_only=True,
                             opener=lambda *a,**k:self.fail("unexpected HTTP"))
            self.assertEqual(report["real_http"],0)
            self.assertFalse(report["published"])

if __name__=="__main__":unittest.main()
