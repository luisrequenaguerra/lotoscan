import datetime as dt
import io
import json
import tempfile
import unittest
import urllib.error
from pathlib import Path
from ciclo_calendario_variable import OfficialTransport,cycle,load_state
from mantener_calendario_variable import PDF,BASE
from test_mantener_calendario_variable import TODAY,transport,extract
from test_calendario_variable import allrows

class Response(io.BytesIO):
    status=200

class Tests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name);self.http=self.root/'http.json';self.calendar=self.root/'calendario.json'
        self.time=TODAY.timestamp();self.calls=[]
    def clock(self):return self.time
    def sleep(self,n):self.time+=n
    def opener(self,request,timeout):
        self.calls.append((request.full_url,self.time))
        return Response(b'%PDF-fixture' if request.full_url==PDF else b'[]')
    def make(self,opener=None):
        return OfficialTransport(self.http,opener or self.opener,self.clock,self.sleep)
    def test_spacing_persistent(self):
        self.make()(PDF);self.make()(BASE+'fechav3?game_id=LAQU')
        self.assertEqual(len(self.calls),2);self.assertGreaterEqual(self.calls[1][1]-self.calls[0][1],8)
    def test_block_persists(self):
        for status in (403,406,429):
            self.http.unlink(missing_ok=True)
            def blocked(req,timeout):
                raise urllib.error.HTTPError(req.full_url,status,'blocked',{'Retry-After':'7200'},None)
            raw,meta=self.make(blocked)(PDF)
            self.assertIsNone(raw);self.assertEqual(meta['http'],status)
            raw,meta=self.make()(PDF)
            self.assertIsNone(raw);self.assertEqual(meta['intentos_http'],[])
            self.time+=7200
            self.assertIsNotNone(self.make()(PDF)[0])
    def test_no_redirect(self):
        def redirect(req,timeout):
            raise urllib.error.HTTPError(req.full_url,302,'redirect',{'Location':PDF},None)
        raw,meta=self.make(redirect)(PDF)
        self.assertIsNone(raw);self.assertEqual(len(meta['intentos_http']),1)
    def test_no_retry_network(self):
        calls=[]
        def fail(req,timeout):
            calls.append(req);raise TimeoutError()
        raw,meta=self.make(fail)(PDF)
        self.assertIsNone(raw);self.assertEqual(len(calls),1)
    def test_pdf_limit(self):
        raw,meta=self.make(lambda req,timeout:Response(b'%PDF-'+b'x'*8000000))(PDF)
        self.assertIsNone(raw);self.assertEqual(meta['error'],'respuesta_no_admitida')
    def test_json_limit(self):
        raw,meta=self.make(lambda req,timeout:Response(b'x'*2000001))(BASE+'fechav3?game_id=LAQU')
        self.assertIsNone(raw)
    def test_not_pdf(self):
        raw,meta=self.make(lambda req,timeout:Response(b'<html>'))(PDF)
        self.assertIsNone(raw);self.assertEqual(meta['error'],'no_pdf')
    def test_unauthorized_url(self):
        with self.assertRaises(ValueError):self.make()('https://example.com')
        self.assertEqual(self.calls,[])
    def test_persistence(self):
        report=cycle(self.calendar,TODAY,transport,extract)
        rows,state=load_state(self.calendar)
        self.assertEqual(len(rows),3);self.assertEqual(state['pdf_intento'],'2026-11-30')
        report=cycle(self.calendar,TODAY+dt.timedelta(days=1),transport,extract)
        rows,state=load_state(self.calendar)
        self.assertEqual(len(rows),4);self.assertEqual(state['pdf_intento'],'2026-11-30')
        self.assertTrue(all(not r['apto_para_restringir_sondeo'] for r in rows))
    def test_corrupt_state(self):
        self.calendar.write_text('{')
        with self.assertRaises(ValueError):cycle(self.calendar,TODAY,lambda u:self.fail('unexpected request'),extract)
        self.assertEqual(self.calendar.read_text(),'{')
    def test_block_keeps_calendar(self):
        self.calendar.write_text(json.dumps({'version':1,'jornadas':allrows(),'mantenimiento':{}}))
        report=cycle(self.calendar,TODAY,lambda u:(None,{'http':429,'intentos_http':[{}]}),extract)
        self.assertTrue(report['detenido']);self.assertEqual(load_state(self.calendar)[0],allrows())
if __name__=='__main__':unittest.main()
