import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from email.message import Message
from publicar_programa_hipico_piloto import Transport,enabled,STATE,DAY
from hipica_programa_compartido import INDEX

class Response:
    status=200
    def __init__(self,url):
        self.url=url;self.headers=Message();self.headers["Content-Type"]="text/html"
    def geturl(self):return self.url
    def read(self,n):return b"<html>fixture</html>"
    def __enter__(self):return self
    def __exit__(self,*args):pass

class PilotTests(unittest.TestCase):
    def test_protect_christmas_and_only_morning(self):
        for day,h,want in [(22,11,False),(23,11,True),(27,12,True),(27,13,False),(28,11,False)]:
            now=dt.datetime(2026,12,day,h,tzinfo=dt.timezone(dt.timedelta(hours=1)))
            self.assertEqual(enabled(now),want)
    def test_durable_reservation_before_call(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);path=root/STATE;path.parent.mkdir(parents=True)
            now=dt.datetime(2026,12,23,10,tzinfo=dt.timezone.utc).timestamp()
            path.write_text(json.dumps({"last":0,"until":0,"reservations_v2":[]}))
            events=[]
            def persist(root,message,paths):
                self.assertEqual(paths,(STATE,));events.append(("persist",json.loads(path.read_text())))
            def opener(req,timeout):
                self.assertEqual(events[-1][0],"persist")
                self.assertEqual(events[-1][1]["reservations_v2"],[now])
                self.assertGreater(events[-1][1]["until"],now)
                events.append(("http",req.full_url));return Response(req.full_url)
            t=Transport(root,clock=lambda:now,sleep=lambda _:None,opener=opener,check=lambda _:None,persist=persist)
            self.assertEqual(t(INDEX,"text/html",{})[0],200)
            self.assertEqual([x[0] for x in events],["persist","http","persist"])
            self.assertEqual(json.loads(path.read_text())["until"],0)
    def test_no_http_when_persist_fails_or_budget_low(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);path=root/STATE;path.parent.mkdir(parents=True)
            now=dt.datetime(2026,12,23,10,tzinfo=dt.timezone.utc).timestamp()
            def fail(*args):raise RuntimeError("git unavailable")
            def forbidden(*args,**kw):self.fail("provider must not be called")
            path.write_text(json.dumps({"last":0,"until":0,"reservations_v2":[]}))
            t=Transport(root,clock=lambda:now,sleep=lambda _:None,opener=forbidden,check=lambda _:None,persist=fail)
            with self.assertRaises(RuntimeError):t(INDEX,"text/html",{})
            ledger=[now-100+i*8 for i in range(7)]
            path.write_text(json.dumps({"last":ledger[-1],"until":0,"reservations_v2":ledger}))
            with self.assertRaises(OSError):t(INDEX,"text/html",{})
if __name__=="__main__":unittest.main(verbosity=2)
