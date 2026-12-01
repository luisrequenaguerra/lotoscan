import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from email.utils import formatdate
from transporte_sondeo_v2 import OfflineTransport, Simulation, Response

class Clock:
    def __init__(self):self.now=1800000000
    def __call__(self):return self.now
    def sleep(self,delay):self.now+=delay

class TransportTests(unittest.TestCase):
    def setUp(self):
        for name in ("socket.socket","socket.create_connection","socket.getaddrinfo"):
            p=patch(name,side_effect=AssertionError("network forbidden"))
            p.start();self.addCleanup(p.stop)
        t=tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.path=Path(t.name)/"state.json"
        self.clock=Clock()
    def make(self,responses,budget=9):
        return OfflineTransport(self.path,Simulation(responses),self.clock,self.clock.sleep,budget)
    def test_success_spacing(self):
        t=self.make([Response(200,b"a"),Response(200,b"b")])
        self.assertEqual(t.request("BONO")[0],b"a")
        start=self.clock.now
        self.assertEqual(t.request("EMIL")[0],b"b")
        self.assertGreaterEqual(self.clock.now-start,8)
        self.assertEqual(t.report()["simulated_attempts"],2)
        self.assertEqual(t.report()["real_http"],0)
    def test_budget(self):
        t=self.make([Response(200)]*10)
        for i in range(9):self.assertEqual(t.request(i)[1]["attempts"],1)
        self.assertEqual(t.request(9)[1]["state"],"budget_exhausted")
        self.assertEqual(len(t.simulation.calls),9)
    def test_zero_budget(self):
        t=self.make([],0)
        self.assertEqual(t.request("BONO")[1]["attempts"],0)
    def test_blocks(self):
        for code in (403,406,429):
            with self.subTest(code=code):
                self.path.unlink(missing_ok=True)
                t=self.make([Response(code),Response(200)])
                self.assertEqual(t.request("LAQU")[1]["state"],"access_denied")
                self.assertEqual(t.request("BONO")[1]["attempts"],0)
                self.assertEqual(t.report()["simulated_attempts"],1)
                self.assertGreaterEqual(t.report()["blocked_until"],self.clock.now+3600)
    def test_retry_after_seconds(self):
        t=self.make([Response(429,retry_after="7200")])
        t.request("BONO")
        self.assertEqual(t.report()["blocked_until"],self.clock.now+7200)
    def test_retry_after_date(self):
        t=self.make([Response(403,retry_after=formatdate(self.clock.now+8000,usegmt=True))])
        t.request("BONO")
        self.assertEqual(t.report()["blocked_until"],self.clock.now+8000)
    def test_persistent_block(self):
        t=self.make([Response(406)])
        t.request("LAQU")
        t=self.make([Response(200)])
        self.assertEqual(t.request("BONO")[1]["state"],"circuit_open")
        self.assertEqual(t.simulation.calls,[])
    def test_invalid_retry_after(self):
        t=self.make([Response(429,retry_after="invalid")])
        t.request("BONO")
        self.assertEqual(t.report()["blocked_until"],self.clock.now+3600)
    def test_temporary_error(self):
        t=self.make([TimeoutError("timeout"),Response(200)])
        self.assertEqual(t.request("BONO")[1]["state"],"temporary_error")
        self.assertEqual(t.request("EMIL")[1]["attempts"],0)
    def test_503_retry_after(self):
        t=self.make([Response(503,retry_after="600")])
        t.request("BONO")
        self.assertEqual(t.report()["blocked_until"],self.clock.now+600)
    def test_redirect(self):
        t=self.make([Response(302),Response(200)])
        self.assertEqual(t.request("BONO")[1]["state"],"redirect_refused")
        self.assertEqual(t.request("EMIL")[1]["attempts"],0)
    def test_size(self):
        t=self.make([Response(200,b"x"*2000001)])
        self.assertEqual(t.request("BONO")[1]["state"],"response_too_large")
    def test_no_real_transport(self):
        with self.assertRaises(TypeError):
            OfflineTransport(self.path,object(),self.clock,self.clock.sleep)
    def test_corrupt_state(self):
        self.path.write_text('{"last":0,"until":-1}')
        with self.assertRaises(ValueError):self.make([])

if __name__=="__main__":unittest.main()
