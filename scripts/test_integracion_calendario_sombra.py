import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from calendario_variable import save,TZ
from test_calendario_variable import allrows
from integracion_calendario_sombra import shadow

class Tests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)
        self.history=self.root/'historico';self.history.mkdir()
        self.calendar=self.root/'calendario.json'
        self.pending=self.root/'pendientes.json'
        self.http=self.root/'http.json'
        self.attempts=self.root/'intentos.json'
        save(self.calendar,allrows())
        self.pending.write_text('{}')
        self.http.write_text('{"last":0,"until":0}')
    def now(self,d,h,m=7):return dt.datetime(2026,12,d,h,m,tzinfo=TZ)
    def run_shadow(self,now):
        with patch('socket.create_connection',side_effect=AssertionError('red prohibida')),patch('urllib.request.urlopen',side_effect=AssertionError('red prohibida')):
            return shadow(self.history,self.calendar,self.pending,self.http,self.attempts,now)
    def historic(self,g,d,complete=True,ident='1'):
        p=self.history/g/ident/'actual.json';p.parent.mkdir(parents=True,exist_ok=True)
        p.write_text(json.dumps({'fecha_sorteo':d,'combinacion':'simulada' if complete else None,'escrutinio':[{}] if complete else [],'escrutinioElige8':[{}] if complete else []}))
    def test_midnight(self):
        r=self.run_shadow(self.now(3,0))
        self.assertIn(('QGOL','2026-12-02'),r['simulado'])
        self.assertEqual(r['produccion'],[])
    def test_unknown_late(self):
        for h in (20,21,22,23):
            r=self.run_shadow(self.now(4,h))
            self.assertIn(('LOTU','2026-12-04'),r['sin_cobertura'])
            self.assertIn(('LOTU','2026-12-04'),r['simulado']+r['diferidos'])
    def test_block_long(self):
        until=self.now(5,14)
        self.http.write_text(json.dumps({'until':until.timestamp()}))
        for now in (self.now(3,23,37),self.now(4,20),self.now(5,13)):
            r=self.run_shadow(now);self.assertTrue(r['bloqueado']);self.assertEqual(r['simulado'],[])
        r=self.run_shadow(until);self.assertFalse(r['bloqueado'])
        self.assertIn(('LAQU','2026-12-02'),r['simulado'])
    def test_missing(self):
        self.calendar.unlink()
        r=self.run_shadow(self.now(4,20))
        self.assertTrue(r['incidencias']);self.assertEqual(r['simulado'],r['produccion'])
    def test_corrupt(self):
        self.calendar.write_text('{')
        r=self.run_shadow(self.now(4,20))
        self.assertTrue(r['incidencias']);self.assertEqual(r['simulado'],r['produccion'])
    def test_pending(self):
        self.pending.write_text(json.dumps({'LAQU':['2026-11-29']}))
        r=self.run_shadow(self.now(3,20))
        self.assertIn(('LAQU','2026-11-29'),r['protegidos'])
        self.assertIn(('LAQU','2026-11-29'),r['simulado']+r['diferidos'])
    def test_incomplete(self):
        self.historic('LAQU','2026-12-02',False)
        r=self.run_shadow(self.now(3,20))
        self.assertIn(('LAQU','2026-12-02'),r['protegidos'])
        self.assertIn(('LAQU','2026-12-02'),r['simulado']+r['diferidos'])
    def test_complete(self):
        self.historic('QGOL','2026-12-02')
        r=self.run_shadow(self.now(3,0))
        self.assertNotIn(('QGOL','2026-12-02'),r['simulado'])
    def test_limit(self):
        r=self.run_shadow(self.now(3,20))
        self.assertLessEqual(len(r['simulado']),9);self.assertTrue(r['diferidos'])
        self.assertFalse(set(r['simulado'])&set(r['diferidos']))
    def test_attempts(self):
        self.attempts.write_text(json.dumps({'QGOL':{'2026-12-02':self.now(3,0,0).isoformat()}}))
        self.assertNotIn(('QGOL','2026-12-02'),self.run_shadow(self.now(3,0,20))['simulado'])
        self.assertIn(('QGOL','2026-12-02'),self.run_shadow(self.now(3,0,30))['simulado'])
    def test_attempts_delayed_seven_minutes(self):
        self.attempts.write_text(json.dumps({'QGOL':{'2026-12-02':self.now(3,0,7).isoformat()}}))
        self.assertNotIn(('QGOL','2026-12-02'),self.run_shadow(self.now(3,0,30))['simulado'])
        self.assertIn(('QGOL','2026-12-02'),self.run_shadow(self.now(3,0,37))['simulado'])
    def test_read_only(self):
        before={p:p.read_bytes() for p in self.root.rglob('*') if p.is_file()}
        r=self.run_shadow(self.now(3,20))
        self.assertFalse(r['ejecucion_real'])
        self.assertEqual(before,{p:p.read_bytes() for p in self.root.rglob('*') if p.is_file()})
if __name__=='__main__':unittest.main()
