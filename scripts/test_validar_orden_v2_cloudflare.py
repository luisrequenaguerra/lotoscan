"""Offline gate and actual live path (local git + fake transport)."""
import datetime as dt
import json
from unittest.mock import patch
from test_sondeo_v2_produccion import Production,NOW,DAY,LATEST,Response
from produccion_sondeo_v2 import run_cycle,make_plan,STATE
from validar_orden_v2_cloudflare import select,intent
from publicacion_sondeo_v2 import HISTORY,INTERFACE,read
from transaccion_sondeo_v2 import git

class CloudflareGate(Production):
    def test_denial_no_http_or_writes(self):
        base,remote,work=self.local_repo()
        head=git(work,'rev-parse','HEAD')
        p,_,_=make_plan(work,NOW)
        k=intent('BONO',DAY,p['records'][('BONO',DAY)]['last_attempt'])
        for source,encoded,lane,flags in [
            ('f'*40,json.dumps([k]),'general',{}),
            (head,'[]','general',{}),
            (head,json.dumps(['b'*64]),'general',{}),
            (head,json.dumps([k,k]),'general',{}),
            (head,json.dumps([k]),'sports',{}),
            (head,json.dumps([k]),'general',{'force':True}),
            (head,json.dumps([k]),'general',{'plan_only':True}),
            (head,json.dumps([k]),'general',{'read_only':True}),
        ]:
            with self.subTest(source=source,encoded=encoded,lane=lane,flags=flags):
                r=run_cycle(work,base/'denied',at=NOW,cloudflare_source=source,cloudflare_keys=encoded,cloudflare_lane=lane,opener=lambda *a,**k:self.fail('unexpected HTTP'),**flags)
                self.assertEqual(r['state'],'cloudflare_denied')
                self.assertEqual(r['real_http'],0)
                self.assertEqual(git(remote,'rev-parse','main'),head)
                self.assertEqual(git(work,'status','--porcelain'),'')
    def test_exact_target_publishes_and_cannot_repeat(self):
        base,remote,work=self.local_repo()
        head=git(work,'rev-parse','HEAD')
        p,_,_=make_plan(work,NOW)
        k=intent('BONO',DAY,p['records'][('BONO',DAY)]['last_attempt'])
        before=read(work/INTERFACE)
        item=read(work/HISTORY/'BONO'/before['games']['BONO'][LATEST]['draw']['id_sorteo']/'actual.json')
        item['fecha_sorteo']=DAY+' 21:30:00';item['id_sorteo']='9999999900'
        calls=[]
        clock=[NOW.timestamp()]
        def opener(request,timeout):
            calls.append(request.full_url)
            self.assertIn('game_id=BONO',request.full_url)
            self.assertGreater(json.loads(git(remote,'show','main:'+str(STATE)))['until'],clock[0])
            return Response(json.dumps([item]).encode())
        def sleep(n):clock[0]+=n
        args=dict(at=NOW,clock=lambda:clock[0],sleep=sleep,opener=opener,cloudflare_keys=json.dumps([k]),cloudflare_lane='general')
        r=run_cycle(work,base/'live',cloudflare_source=head,**args)
        self.assertEqual(r['gate'],'fresh_intent')
        self.assertEqual(r['real_http'],1)
        self.assertTrue(r['published'])
        self.assertEqual(len(calls),1)
        after=read(work/INTERFACE)
        self.assertIn(DAY,after['games']['BONO'])
        for g,days in before['games'].items():
            for d,entry in days.items():self.assertEqual(after['games'][g][d],entry)
        r=run_cycle(work,base/'repeat',cloudflare_source=git(work,'rev-parse','HEAD'),**args)
        self.assertEqual(r['state'],'cloudflare_denied')
        self.assertEqual(len(calls),1)
    def test_budget_and_lane_precheck(self):
        base,remote,work=self.local_repo()
        p,_,_=make_plan(work,NOW)
        head=git(work,'rev-parse','HEAD')
        k=intent('BONO',DAY,p['records'][('BONO',DAY)]['last_attempt'])
        with patch('validar_orden_v2_cloudflare.budget_status',return_value='circuit_open'):
            self.assertEqual(select(work,NOW,head,head,json.dumps([k]),'general',p),([], 'http_deferred'))

if __name__=='__main__':
    import unittest
    unittest.main(verbosity=2)
