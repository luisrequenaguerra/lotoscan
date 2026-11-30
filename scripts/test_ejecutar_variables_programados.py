import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from calendario_variable import save,TZ
from ejecutar_variables_programados import execute
from registro_intentos_variable import load_attempts
from test_calendario_variable import allrows

class Tests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name);self.cal=self.root/'calendar.json';self.ledger=self.root/'attempts.json'
        self.rows=allrows();save(self.cal,self.rows)
        self.now=dt.datetime(2026,12,3,0,7,tzinfo=TZ)
        self.done=set();self.calls=[]
    def published(self,r):return r['id_sorteo'] in self.done
    def publish(self,item,g):self.done.add(str(item['id_sorteo']))
    def transport(self,u):
        self.calls.append(u)
        return json.dumps([{'game_id':'QGOL','fecha_sorteo':'2026-12-02 00:00:00','id_sorteo':'1330407081'}]).encode(),{'http':200,'intentos_http':[{'started':self.now.timestamp()}]}
    def run_it(self,transport=None,validator=None,publisher=None):
        return execute(self.cal,self.ledger,self.now,transport or self.transport,self.published,validator or (lambda i,g:True),publisher or self.publish)
    def test_midnight_and_stop(self):
        r=self.run_it();self.assertEqual(r['consultas'][0]['estado'],'publicado')
        self.assertIn('20261202',self.calls[0]);self.now+=dt.timedelta(hours=1)
        self.assertEqual(self.run_it()['consultas'],[])
    def test_incomplete(self):
        r=self.run_it(validator=lambda i,g:False)
        self.assertEqual(r['consultas'][0]['estado'],'incompleto');self.assertFalse(self.done)
        self.now+=dt.timedelta(minutes=20);self.assertEqual(self.run_it()['consultas'],[])
        self.now+=dt.timedelta(minutes=10);self.assertEqual(self.run_it()['consultas'][0]['estado'],'publicado')
    def test_wrong_identity(self):
        def wrong(u):
            raw,meta=self.transport(u);data=json.loads(raw);data[0]['id_sorteo']='9999999999';return json.dumps(data).encode(),meta
        self.assertEqual(self.run_it(transport=wrong)['consultas'][0]['estado'],'identidad_no_confirmada')
        self.assertFalse(self.done)
    def test_block_before_request(self):
        r=self.run_it(transport=lambda u:(None,{'http':None,'intentos_http':[]}))
        self.assertEqual(r['estado'],'detenido');self.assertEqual(load_attempts(self.ledger),{})
    def test_actual_block(self):
        r=self.run_it(transport=lambda u:(None,{'http':429,'intentos_http':[{'started':self.now.timestamp()}]}))
        self.assertEqual(r['estado'],'detenido');self.assertIn('QGOL',load_attempts(self.ledger))
    def test_publish_failure_keeps_attempt(self):
        def failure(i,g):raise RuntimeError('publication failed')
        with self.assertRaises(RuntimeError):self.run_it(publisher=failure)
        self.assertIn('QGOL',load_attempts(self.ledger));self.assertFalse(self.done)
    def test_missing_calendar(self):
        self.cal.unlink();self.assertEqual(self.run_it()['estado'],'sin_calendario');self.assertEqual(self.calls,[])
    def test_corrupt_calendar(self):
        self.cal.write_text('{')
        with self.assertRaises(ValueError):self.run_it()
        self.assertEqual(self.calls,[])
    def test_unpublished(self):
        self.assertEqual(self.run_it(publisher=lambda i,g:None)['consultas'][0]['estado'],'pendiente_publicacion')
if __name__=='__main__':unittest.main()
