import copy
import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from calendario_variable import horse,merge_horse,validate,save,load,due_all
from test_calendario_deportivo import confirmed,TZ
FIX=json.loads((Path(__file__).resolve().parents[1]/'tests/fixtures/calendario_hipico_fechav3_20261130.json').read_text())
AT=dt.datetime.fromisoformat(FIX['observed_at'])
DAY='2026-12-06'
def h(g):return horse(FIX['responses'][g],g,DAY,AT)
def allrows():return [confirmed('LAQU'),confirmed('QGOL'),h('LOTU'),h('QUPL')]
class Tests(unittest.TestCase):
    def test_lototurf(self):
        self.assertEqual(h('LOTU')['id_sorteo'],'1330803075')
    def test_quintuple(self):
        self.assertEqual(h('QUPL')['id_sorteo'],'1330808075')
    def test_unknown_time(self):
        for g in ('LOTU','QUPL'):
            self.assertEqual(h(g)['consulta_desde'],'2026-12-06T20:00:00+01:00')
            self.assertTrue(h(g)['horario_provisional'])
    def test_roundtrip(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'registro.json';self.assertEqual(load(p),[])
            save(p,allrows());self.assertEqual(load(p),allrows())
    def test_corrupt(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'registro.json';p.write_text('{')
            with self.assertRaises(ValueError):load(p)
    def test_invalid_save_preserves_previous(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'registro.json';save(p,allrows())
            with self.assertRaises(ValueError):save(p,allrows()+[h('LOTU')])
            self.assertEqual(load(p),allrows())
    def test_due(self):
        self.assertEqual(due_all(allrows(),dt.datetime(2026,12,6,19,59,tzinfo=TZ),{}),[('LAQU','2026-12-02'),('QGOL','2026-12-02')])
        self.assertEqual(due_all(allrows(),dt.datetime(2026,12,6,20,tzinfo=TZ),{}),[('LAQU','2026-12-02'),('LOTU',DAY),('QGOL','2026-12-02'),('QUPL',DAY)])
    def test_published(self):
        history={'LAQU':{'2026-12-02':{}},'QGOL':{'2026-12-02':{}},'LOTU':{DAY:{}}}
        self.assertEqual(due_all(allrows(),dt.datetime(2026,12,6,20,tzinfo=TZ),history),[('QUPL',DAY)])
    def test_changed_id(self):
        old=allrows();new=dict(h('LOTU'),id_sorteo='9999999999')
        self.assertEqual(merge_horse(old,new),(old,'confirmar_modificacion'))
    def test_changed_date(self):
        old=allrows();new=dict(h('LOTU'),fecha_sorteo='2026-12-07')
        self.assertEqual(merge_horse(old,new),(old,'confirmar_modificacion'))
    def test_merge_idempotent(self):
        result,status=merge_horse(allrows(),h('LOTU'))
        self.assertEqual(status,'candidatos');self.assertEqual(len(result),4);self.assertIn(confirmed('LAQU'),result)
    def test_wrong_game(self):
        with self.assertRaises(ValueError):horse(FIX['responses']['LOTU'],'QUPL',DAY,AT)
    def test_wrong_date(self):
        with self.assertRaises(ValueError):horse(FIX['responses']['LOTU'],'LOTU','2026-12-07',AT)
    def test_ambiguous(self):
        with self.assertRaises(ValueError):horse(FIX['responses']['LOTU']*2,'LOTU',DAY,AT)
    def test_never_suppress(self):
        rows=allrows();self.assertTrue(all(not r['apto_para_restringir_sondeo'] for r in validate(rows)))
        rows[0]['apto_para_restringir_sondeo']=True
        with self.assertRaises(ValueError):validate(rows)
if __name__=='__main__':unittest.main()
