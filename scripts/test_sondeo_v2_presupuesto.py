"""Offline persistent budget regression."""
import json
import tempfile
import unittest
from pathlib import Path
from presupuesto_sondeo_v2 import SharedBudget
from transporte_sondeo_v2 import OfflineTransport,Simulation,Response

class Tests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path=Path(tmp.name)/"state.json"
        self.now=1800000000
    def clock(self):return self.now
    def sleep(self,n):self.now+=n
    def budget(self):return SharedBudget(self.path,self.clock,self.sleep)
    def transport(self,responses):return OfflineTransport(self.path,Simulation(responses),self.clock,self.sleep)
    def test_across_runs(self):
        a=self.transport([Response(200)]*5)
        for i in range(5):self.assertEqual(a.request(i)[1]["attempts"],1)
        b=self.transport([Response(200)]*5)
        for i in range(4):self.assertEqual(b.request(i)[1]["attempts"],1)
        self.assertEqual(b.request(4)[1]["state"],"global_budget_exhausted")
        self.assertEqual(len(b.simulation.calls),4)
    def test_window(self):
        a=self.budget()
        for i in range(9):
            self.assertEqual(a.reserve(),"reserved");a.settle(200)
        self.now+=3600
        self.assertEqual(self.budget().reserve(),"reserved")
    def test_crash(self):
        self.assertEqual(self.budget().reserve(),"reserved")
        self.assertEqual(self.budget().reserve(),"circuit_open")
    def test_legacy_recent(self):
        self.path.write_text(json.dumps({"last":self.now-10,"until":0}))
        self.assertEqual(self.budget().reserve(),"legacy_accounting_unknown")
    def test_legacy_block(self):
        self.path.write_text(json.dumps({"last":self.now-4000,"until":self.now+500}))
        self.assertEqual(self.budget().reserve(),"circuit_open")
    def test_legacy_old(self):
        self.path.write_text(json.dumps({"last":self.now-4000,"until":0}))
        self.assertEqual(self.budget().reserve(),"reserved")
    def test_legacy_unaccounted(self):
        a=self.budget();a.reserve();a.settle(200)
        raw=json.loads(self.path.read_text())
        self.now+=10;raw["last"]=self.now
        self.path.write_text(json.dumps(raw))
        self.assertEqual(self.budget().reserve(),"unaccounted_legacy_attempt")
    def test_block_persists(self):
        a=self.budget();a.reserve();a.settle(429,"7200")
        self.now+=3601
        self.assertEqual(self.budget().reserve(),"circuit_open")
    def test_clock_regression(self):
        self.path.write_text(json.dumps({"last":self.now+10,"until":0}))
        self.assertEqual(self.budget().reserve(),"clock_regression")
    def test_invalid_ledger(self):
        self.path.write_text(json.dumps({"last":self.now,"until":0,"reservations_v2":[self.now,self.now-1]}))
        with self.assertRaises(ValueError):self.budget()
    def test_timeout_charged(self):
        a=self.transport([TimeoutError()])
        self.assertEqual(a.request("BONO")[1]["attempts"],1)
        self.assertEqual(len(json.loads(self.path.read_text())["reservations_v2"]),1)
if __name__=="__main__":unittest.main()
