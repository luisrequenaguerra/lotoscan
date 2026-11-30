import datetime as dt
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import sondeo_nocturno_selectivo as s

TODAY=dt.date(2026,11,30)
NOW=dt.datetime(2026,11,30,22,30,tzinfo=s.TZ)
def item(code,day,complete=True):
    return {'game_id':code,'id_sorteo':day.strftime('%Y%m%d')+'01','fecha_sorteo':str(day),
            'combinacion':'1 - 2 - 3 - 4 - 5 - 6' if complete else '',
            'escrutinio':[{'categoria':1,'premio':'0'}] if complete else [],
            'escrutinioElige8':[{'categoria':1,'premio':'0'}] if complete else []}

class RecoveryTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)
        self.history=self.root/'history'
        self.state=self.root/'pending.json'
        self.out=self.root/'out'
        for i in range(1,8):
            day=TODAY-dt.timedelta(days=i)
            for code,weekdays in s.FIXED.items():
                if day.weekday() in weekdays:self.store(code,day)
    def store(self,code,day,complete=True):
        obj=item(code,day,complete)
        p=self.history/code/obj['id_sorteo']/'actual.json'
        p.parent.mkdir(parents=True,exist_ok=True)
        p.write_text(json.dumps(obj))
        return p
    def run_sondeo(self,fetch,readonly=False):
        args=['sondeo','--historico',str(self.history),'--salida',str(self.out)]
        if readonly:args+=['--solo-lectura']
        with patch.object(sys,'argv',args),patch.dict(os.environ,{'LOTOSCAN_PENDING_STATE':str(self.state)}),patch.object(s,'fetch',side_effect=fetch) as mock,patch.object(s.time,'sleep'):
            s.main(NOW)
        return mock,json.loads((self.out/'informe.json').read_text())
    def test_missing_fixed(self):
        day=TODAY-dt.timedelta(days=1)
        self.store('ELGR',day).unlink()
        self.assertIn(('ELGR',day),s.plan(self.history,TODAY,{}))
    def test_complete_skipped(self):
        day=TODAY-dt.timedelta(days=1)
        self.assertNotIn(('ELGR',day),s.plan(self.history,TODAY,{'ELGR':[str(day)]}))
    def test_variable_no_blind_backfill(self):
        self.assertFalse(any(c in s.VARIABLE and d<TODAY for c,d in s.plan(self.history,TODAY,{})))
    def test_pending_variable(self):
        day=TODAY-dt.timedelta(days=1)
        self.assertEqual(s.plan(self.history,TODAY,{'LAQU':[str(day)]})[0],('LAQU',day))
    def test_expired_pending(self):
        self.assertNotIn(('LAQU',TODAY-dt.timedelta(days=8)),s.plan(self.history,TODAY,{'LAQU':['2026-11-22']}))
    def test_incomplete_archived(self):
        day=TODAY-dt.timedelta(days=2)
        self.store('QGOL',day,False)
        self.assertIn(('QGOL',day),s.plan(self.history,TODAY,{}))
    def test_block_stops_and_persists(self):
        mock,rep=self.run_sondeo(lambda *a,**k:(None,{'http':403,'intentos_http':[{'http':403}]}))
        self.assertEqual(mock.call_count,1)
        self.assertEqual(rep['resumen']['consultas_http'],1)
        pending=json.loads(self.state.read_text())
        self.assertIn(str(TODAY),pending['LAQU'])
        self.assertIn(str(TODAY),pending['BONO'])
    def test_incomplete_then_complete(self):
        day=TODAY-dt.timedelta(days=1)
        self.state.write_text(json.dumps({'LAQU':[str(day)]}))
        def fake(url,**kw):
            if 'game_id=LAQU' in url and '20261129' in url:
                return json.dumps([item('LAQU',day,False)]).encode(),{'http':200}
            return b'[]',{'http':200}
        self.run_sondeo(fake)
        self.assertIn(str(day),json.loads(self.state.read_text())['LAQU'])
        self.assertFalse((self.history/'LAQU').exists())
        def recovered(url,**kw):
            if 'game_id=LAQU' in url and '20261129' in url:
                return json.dumps([item('LAQU',day)]).encode(),{'http':200}
            return b'[]',{'http':200}
        self.run_sondeo(recovered)
        self.assertNotIn(str(day),json.loads(self.state.read_text())['LAQU'])
        self.assertTrue(list((self.history/'LAQU').glob('*/actual.json')))
    def test_read_only(self):
        self.run_sondeo(lambda *a,**k:(b'[]',{'http':200}),True)
        self.assertFalse(self.state.exists())
    def test_cap(self):
        for p in self.history.glob('*/*/actual.json'):p.unlink()
        mock,rep=self.run_sondeo(lambda *a,**k:(b'[]',{'http':200}))
        self.assertEqual(mock.call_count,s.MAX_REQUESTS)
        self.assertTrue(rep['diferidos'])
        self.assertTrue(json.loads(self.state.read_text()))
    def test_no_match_does_not_accumulate(self):
        self.run_sondeo(lambda *a,**k:(b'[]',{'http':200}))
        pending=json.loads(self.state.read_text())
        self.assertTrue(all(not pending.get(c) for c in s.VARIABLE))
if __name__=='__main__':unittest.main()
