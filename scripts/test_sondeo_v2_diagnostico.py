"""Exercise the actual HTTP diagnostic without opening a socket."""
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch,Mock
from urllib.error import HTTPError
from diagnostico_real_sondeo_v2 import probe
from fuente_sondeo_v2 import url

ROOT=Path(__file__).resolve().parents[1]
class Reply:
    status=200
    headers={}
    def __init__(self,body):self.body=io.BytesIO(body)
    def __enter__(self):return self
    def __exit__(self,*args):self.body.close()
    def read(self,n):return self.body.read(n)

class Diagnostic(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup)
        self.path=Path(tmp.name)/"state.json"
        self.path.write_text('{"last":0,"until":0}')
        self.now=1800000000
        self.open=Mock(side_effect=AssertionError("unexpected dispatch"))
        for name in ("socket.socket","socket.create_connection","socket.getaddrinfo"):
            p=patch(name,side_effect=AssertionError("network forbidden"));p.start();self.addCleanup(p.stop)
        self.game="BONO";self.day="2026-11-29"
    def clock(self):return self.now
    def sleep(self,n):self.now+=n
    def call(self,permission=True,shared=True):
        return probe(self.game,self.day,self.path,provider_permission=permission,shared_state_ready=shared,clock=self.clock,sleep=self.sleep,opener=self.open)
    def test_disabled(self):
        for permission,shared in ((False,False),(True,False),(False,True)):
            self.assertEqual(self.call(permission,shared)["attempts"],0)
        self.open.assert_not_called()
    def test_block(self):
        self.open.side_effect=HTTPError(url(self.game,self.day),403,"Forbidden",{"Retry-After":"7200"},None)
        self.assertEqual(self.call()["state"],"access_denied")
        self.assertEqual(self.call()["attempts"],0)
        self.open.assert_called_once()
        self.assertGreaterEqual(json.loads(self.path.read_text())["until"],self.now+7200)
    def test_redirect(self):
        self.open.side_effect=HTTPError(url(self.game,self.day),302,"Found",{"Location":"https://example.com"},None)
        self.assertEqual(self.call()["http"],302)
        self.open.assert_called_once()
    def test_timeout(self):
        self.open.side_effect=TimeoutError()
        self.assertEqual(self.call()["state"],"http_error")
        self.assertEqual(len(json.loads(self.path.read_text())["reservations_v2"]),1)
    def test_empty(self):
        self.open.side_effect=None;self.open.return_value=Reply(b"[]")
        self.assertEqual(self.call()["state"],"rejected")
    def test_invalid_json(self):
        self.open.side_effect=None;self.open.return_value=Reply(b"<html>")
        self.assertEqual(self.call()["state"],"invalid_payload")
    def test_success(self):
        interface=json.loads((ROOT/"resultados/selae-interfaz.json").read_text())
        ident=interface["games"][self.game][self.day]["draw"]["id_sorteo"]
        item=json.loads((ROOT/"datos/lotoscan/historico_oficial"/self.game/ident/"actual.json").read_text())
        self.open.side_effect=None;self.open.return_value=Reply(json.dumps([item]).encode())
        result=self.call()
        self.assertEqual(result["state"],"validated")
        self.assertEqual(result["draw_id"],ident)
        self.assertFalse(result["published"])
        self.assertEqual(self.open.call_args.args[0].full_url,url(self.game,self.day))
    def test_oversized(self):
        self.open.side_effect=None;self.open.return_value=Reply(b"x"*2000001)
        self.assertEqual(self.call()["state"],"invalid_body")
if __name__=="__main__":unittest.main()
