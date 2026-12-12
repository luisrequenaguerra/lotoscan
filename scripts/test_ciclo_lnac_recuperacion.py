"""Offline regression: opt-in real-cycle recovery with fake responses only."""
import datetime as dt
import json
import tempfile
import unittest
from copy import deepcopy
from pathlib import Path
from ciclo_lnac_extraordinarios import cycle,select_recovery
from descubrir_calendario_lnac import metadata,MADRID

FULL=json.loads(Path('resultados/lnac/extra82_2026-10-12.json').read_text())
FULL.update(drawIdSorteo='9999999999',fechaSorteo='2026-12-06T21:00:00Z')
START=dt.datetime(2026,12,6,21,tzinfo=MADRID)

class RecoveryCycle(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.row=metadata(FULL)
        self.row.update(status='programado',attempts={},attempt_reference=self.row['source_time'])
        self.calls=[]
        self.save()
    def save(self):
        (self.root/'calendario.json').write_text(json.dumps({'version':1,'draws':{self.row['id']:self.row}}))
    def at(self,m):
        return START+dt.timedelta(minutes=m)
    def request(self,endpoint):
        self.calls.append(endpoint)
        self.assertEqual(endpoint,'resultados2?idsorteo='+self.row['id'])
        return json.dumps(FULL).encode()
    def run_cycle(self,m,enabled=False,verified=True):
        return cycle({},self.root,self.request,self.at(m),False,verified,enabled)['draws'][self.row['id']]
    def test_opt_in_and_dedup(self):
        self.assertFalse(self.run_cycle(300)['attempts'])
        self.assertFalse(self.run_cycle(300,True,False)['attempts'])
        r=self.run_cycle(300,True)
        self.assertEqual(list(r['attempts']),['240'])
        self.assertEqual(r['diagnostic']['status'],'validacion_motor_correcta')
        self.run_cycle(305,True)
        self.assertEqual(len(self.calls),1)
    def test_normal_window_has_priority(self):
        r=self.run_cycle(60,True)
        self.assertEqual(list(r['attempts']),['60'])
        self.assertEqual(len(self.calls),1)
    def test_unconfirmed_or_changed_reference_blocks_recovery(self):
        self.row['attempts']={'60':{'status':'started','time':self.at(60).isoformat()}}
        self.save()
        self.run_cycle(300,True)
        self.assertEqual(self.calls,[])
        self.row['attempts']={}
        self.row['attempt_reference']='changed'
        self.save()
        self.run_cycle(300,True)
        self.assertEqual(self.calls,[])
    def test_one_recovery_and_normal_priority_across_draws(self):
        other=deepcopy(self.row)
        other.update(id='9999999998',date='2026-12-06',source_time='2026-12-06T21:00:00Z')
        registry={'draws':{self.row['id']:self.row,other['id']:other}}
        self.assertEqual(select_recovery(registry,self.at(300),True),('9999999998',240))
        other.update(source_time='2026-12-07T01:00:00Z',attempt_reference='2026-12-07T01:00:00Z',date='2026-12-07')
        self.assertIsNone(select_recovery(registry,self.at(300),True))
    def test_expired_unknown_or_published_never_recovers(self):
        for changes in ({'status':'publicado'},{'model':114},{'kind':'navidad'}):
            row=dict(self.row,**changes)
            self.assertIsNone(select_recovery({'draws':{row['id']:row}},self.at(300),True))
        self.assertIsNone(select_recovery({'draws':{self.row['id']:self.row}},self.at(4321),True))

if __name__=='__main__':
    unittest.main(verbosity=2)
