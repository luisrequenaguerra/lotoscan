import copy
import datetime as dt
import json
import unittest
from pathlib import Path
from calendario_deportivo import candidate,confirm,reconcile,due,TZ

ROOT=Path(__file__).resolve().parents[1]
FIX=json.loads((ROOT/'tests/fixtures/calendario_deportivo_fechav3_20261130.json').read_text())
AT=dt.datetime.fromisoformat(FIX['observed_at'])
DAY='2026-12-02'
def row(g):
    return {'game_id':g,'jornada':26 if g=='LAQU' else 28,'inicio':DAY,'fin':'2026-12-03'}
def confirmed(g):
    return confirm(candidate(row(g)),FIX['responses'][g],DAY,AT)
class CalendarTests(unittest.TestCase):
    def test_real_quiniela(self):
        r=confirmed('LAQU')
        self.assertEqual(r['id_sorteo'],'1330406071')
        self.assertEqual(r['partidos'],15)
        self.assertEqual(r['ultimo_inicio'],'2026-12-03T21:00:00+01:00')
        self.assertEqual(r['consulta_desde'],'2026-12-03T23:30:00+01:00')
    def test_real_quinigol(self):
        r=confirmed('QGOL')
        self.assertEqual(r['id_sorteo'],'1330407081')
        self.assertEqual(r['partidos'],6)
        self.assertEqual(r['ultimo_inicio'],'2026-12-02T21:30:00+01:00')
        self.assertEqual(r['consulta_desde'],'2026-12-03T00:00:00+01:00')
    def test_due_after_midnight(self):
        rows=[confirmed(g) for g in ('LAQU','QGOL')]
        self.assertEqual(due(rows,dt.datetime(2026,12,2,23,59,tzinfo=TZ),{}),[])
        self.assertEqual(due(rows,dt.datetime(2026,12,3,0,0,tzinfo=TZ),{}),[('QGOL',DAY)])
        self.assertEqual(due(rows,dt.datetime(2026,12,3,23,30,tzinfo=TZ),{}),[('LAQU',DAY),('QGOL',DAY)])
    def test_already_published(self):
        self.assertEqual(due([confirmed('LAQU')],dt.datetime(2026,12,4,tzinfo=TZ),{'LAQU':{DAY:{}}}),[])
    def test_unconfirmed(self):
        self.assertEqual(due([candidate(row('LAQU'))],dt.datetime(2026,12,4,tzinfo=TZ),{}),[])
    def test_wrong_game(self):
        with self.assertRaises(ValueError):confirm(row('LAQU'),FIX['responses']['QGOL'],DAY,AT)
    def test_wrong_jornada(self):
        r=row('LAQU');r['jornada']=27
        with self.assertRaises(ValueError):confirm(r,FIX['responses']['LAQU'],DAY,AT)
    def test_wrong_date(self):
        with self.assertRaises(ValueError):confirm(row('LAQU'),FIX['responses']['LAQU'],'2026-12-03',AT)
    def test_missing_matches(self):
        data=copy.deepcopy(FIX['responses']['LAQU']);data[0]['partidos'].pop()
        with self.assertRaises(ValueError):confirm(row('LAQU'),data,DAY,AT)
    def test_duplicate_matches(self):
        data=copy.deepcopy(FIX['responses']['QGOL']);data[0]['partidos'][1]=data[0]['partidos'][0]
        with self.assertRaises(ValueError):confirm(row('QGOL'),data,DAY,AT)
    def test_ambiguous_response(self):
        data=FIX['responses']['LAQU']*2
        with self.assertRaises(ValueError):confirm(row('LAQU'),data,DAY,AT)
    def test_preserve_confirmed(self):
        old=[confirmed('LAQU')]
        result,status=reconcile(old,{'jornadas':[row('LAQU'),row('QGOL')],'incidencias':[]},AT.date())
        self.assertEqual(status,'candidatos');self.assertIn(old[0],result);self.assertEqual(len(result),2)
    def test_changed_dates(self):
        old=[confirmed('LAQU')];r=row('LAQU');r['fin']='2026-12-04'
        self.assertEqual(reconcile(old,{'jornadas':[r],'incidencias':[]},AT.date()),(old,'confirmar_modificacion'))
    def test_stale(self):
        old=[confirmed('LAQU')]
        self.assertEqual(reconcile(old,{'jornadas':[row('QGOL')],'incidencias':[]},dt.date(2026,12,4)),(old,'conservar'))
    def test_ocr_error(self):
        old=[confirmed('LAQU')]
        self.assertEqual(reconcile(old,{'jornadas':[row('QGOL')],'incidencias':['error']},AT.date()),(old,'conservar'))
    def test_never_suppress(self):
        for g in ('LAQU','QGOL'):
            self.assertFalse(confirmed(g)['apto_para_restringir_sondeo'])
if __name__=='__main__':unittest.main()
