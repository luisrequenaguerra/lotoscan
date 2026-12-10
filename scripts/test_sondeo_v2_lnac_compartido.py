import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

from transporte_lnac_compartido import BASE,allowed,protected_fetch,fetch
from presupuesto_sondeo_v2 import SharedBudget

class LNACSharedTransportTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.path=self.root/"datos/lotoscan/control_http/estado.json"
        self.path.parent.mkdir(parents=True)
        self.path.write_text(json.dumps({"last":0,"until":0,"reservations_v2":[]}))
        self.now=20000
        self.commits=[]
        self.calls=[]
        self.status=200
        self.retry=None
        self.body=b'{"ok":true}'
    def clock(self):return self.now
    def sleep(self,delay):self.now+=delay
    def persist(self,message):self.commits.append((message,json.loads(self.path.read_text())))
    def opener(self,request,timeout):
        assert self.commits[-1][0].startswith("LotoScan V2: reserve LNAC")
        assert self.commits[-1][1]["last"]==self.clock()
        assert self.commits[-1][1]["until"]>=self.clock()+3600
        self.calls.append(request.full_url)
        if self.status!=200:raise HTTPError(request.full_url,self.status,"error",{"Retry-After":self.retry} if self.retry else {},None)
        body=self.body
        class Response:
            status=200
            headers={}
            def __enter__(self):return self
            def __exit__(self,*args):pass
            def read(self,n):return body[:n]
        return Response()
    def get(self,url=BASE+"resultados1",**overrides):
        args=dict(root=self.root,clock=self.clock,sleep=self.sleep,opener=self.opener,ensure_fresh=lambda:None,persist=self.persist)
        args.update(overrides)
        return protected_fetch(url,**args)
    def test_lnac_then_v2_no_unaccounted_attempt(self):
        raw,meta=self.get()
        self.assertEqual(raw,self.body);self.assertEqual(meta["http"],200)
        self.assertEqual(len(self.commits),2)
        b=SharedBudget(self.path,self.clock,self.sleep)
        self.assertEqual(b.reserve(),"reserved")
        b.settle(200)
        self.assertEqual(len(json.loads(self.path.read_text())["reservations_v2"]),2)
        self.assertEqual(self.now,20008)
    def test_v2_then_lnac_same_budget(self):
        b=SharedBudget(self.path,self.clock,self.sleep)
        for i in range(8):
            self.assertEqual(b.reserve(),"reserved");b.settle(200)
        self.assertEqual(self.get()[1]["http"],200)
        self.assertEqual(self.get()[1]["error"],"global_budget_exhausted")
        self.assertEqual(len(self.calls),1)
    def test_real_block_honored_by_both(self):
        for status in (403,406,429):
            with self.subTest(status=status):
                self.path.write_text(json.dumps({"last":0,"until":0,"reservations_v2":[]}))
                self.status=status;self.retry="7200"
                self.assertEqual(self.get()[1]["http"],status)
                b=SharedBudget(self.path,self.clock,self.sleep)
                self.assertEqual(b.reserve(),"circuit_open")
                self.assertEqual(self.get()[1]["error"],"circuit_open")
                self.assertGreaterEqual(b.control.state["until"],self.now+7200)
    def test_never_send_without_durable_reservation(self):
        def fail(*args):raise RuntimeError("git push failed")
        with self.assertRaises(RuntimeError):self.get(persist=fail)
        self.assertEqual(self.calls,[])
        self.assertEqual(self.get()[1]["error"],"circuit_open")
    def test_no_redirect_or_unknown_source(self):
        self.status=302
        self.assertEqual(self.get()[1]["http"],302)
        self.assertEqual(len(self.calls),1)
        for bad in ("http://www.loteriasyapuestas.es/servicios/resultados1",BASE+"resultados2?idsorteo=1&x=2",BASE+"fechav3?game_id=BONO&fecha_sorteo=20261210"):
            with self.assertRaises(ValueError):self.get(bad)
        self.assertEqual(len(self.calls),1)
        for endpoint in ("resultados1","resultados2?idsorteo=1331209099","fecha2?game_id=LNAC&fecha_sorteo=20261210","fechav3?game_id=LNAC&fecha_sorteo=20261222"):
            self.assertTrue(allowed(BASE+endpoint))
        self.assertTrue(allowed("https://www.loteriasyapuestas.es/es/loteria-nacional/tablas-y-alambres?drawId=1331209099"))
    def test_preexisting_legacy_hold_preserved(self):
        self.path.write_text(json.dumps({"last":self.now-60,"until":0,"reservations_v2":[]}))
        self.assertEqual(self.get()[1]["error"],"unaccounted_legacy_attempt")
        self.assertEqual(self.calls,[])
    def test_production_no_fallback(self):
        with patch.dict(os.environ,{"LOTOSCAN_LNAC_SHARED":"1"}),patch("transporte_lnac_compartido.protected_fetch",return_value=(None,{"error":"global_budget_exhausted"})) as p,patch("transporte_lnac_compartido.legacy_fetch") as legacy:
            self.assertEqual(fetch(BASE+"resultados1",0)[1]["error"],"global_budget_exhausted")
            p.assert_called_once();legacy.assert_not_called()
            with self.assertRaises(ValueError):fetch(BASE+"resultados1",1)

if __name__=="__main__":unittest.main()
