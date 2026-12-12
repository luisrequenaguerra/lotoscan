import json
import unittest
from unittest.mock import patch
from test_planificador_lnac_respaldo import FallbackTests
from exportar_plan_lnac_sombra import export
from validar_orden_lnac_cloudflare import validate

class GateTests(unittest.TestCase):
    def setUp(self):
        self.f=FallbackTests()
        self.f.setUp()
        self.addCleanup(self.f.doCleanups)
        self.sha='a'*40
        self.now=self.f.at(60)
        p=export(self.f.root,self.now,self.sha)
        self.keys=json.dumps(next(i['keys'] for i in p['intervals'] if i['start']<=int(self.now.timestamp())<i['end']))
    def check(self,source=None,keys=None,now=None,force=False):
        return validate(self.f.root,now or self.now,self.sha,self.sha if source is None else source,self.keys if keys is None else keys,force)
    def test_normal_unchanged(self):
        self.assertEqual(self.check('',''),(True,'normal_entry'))
    def test_fresh_intent(self):
        self.assertEqual(self.check(),(True,'fresh_intent'))
    def test_stale_source(self):
        self.assertEqual(self.check('b'*40),(False,'source_changed'))
    def test_idle_or_wrong_intent(self):
        self.assertEqual(self.check(now=self.f.at(59)),(False,'no_confirmed_work'))
        self.assertEqual(self.check(keys=json.dumps(['b'*64])),(False,'intent_changed'))
    def test_bad_inputs(self):
        for k in ('{}','[]','["wrong"]','not json'):
            self.assertFalse(self.check(keys=k)[0])
        self.assertFalse(self.check(force=True)[0])
        self.assertFalse(self.check(source='')[0])
    def test_http_guard(self):
        self.f.guard(until=self.now.timestamp()+3600)
        self.assertEqual(self.check(),(False,'http_deferred'))
    def test_no_writes(self):
        before={p:p.read_bytes() for p in self.f.root.rglob('*') if p.is_file()}
        self.check()
        self.assertEqual(before,{p:p.read_bytes() for p in before})

if __name__=='__main__':unittest.main(verbosity=2)
