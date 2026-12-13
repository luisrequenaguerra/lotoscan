"""Projection of committed HTTP budget; no network, writes or reservations."""
import datetime as dt
import json
import tempfile
import unittest
from copy import deepcopy
from pathlib import Path
from unittest.mock import patch
from planificador_lnac_respaldo import budget_capacity,budget_status
from produccion_sondeo_v2 import load_plan_inputs,make_plan_from_inputs
from exportar_plan_v2_sombra import observation
from validar_orden_v2_cloudflare import intent
from presupuesto_sondeo_v2 import SharedBudget

ROOT=Path(__file__).resolve().parents[1]
AT=dt.datetime.fromisoformat('2026-12-14T22:10:00+01:00')
NOW=AT.timestamp()
def state(ledger=(),**kwargs):
    return dict(last=ledger[-1] if ledger else 0,until=0,reservations_v2=list(ledger))|kwargs

class BudgetForecast(unittest.TestCase):
    def test_exact_rolling_hour_and_partial_capacity(self):
        ledger=[NOW-90+8*i for i in range(9)]
        s=state(ledger)
        self.assertEqual(budget_capacity(s,NOW),('global_budget_exhausted',0))
        self.assertEqual(budget_capacity(s,ledger[0]+3600),('available',1))
        self.assertEqual(budget_capacity(s,ledger[-1]+3600),('available',9))
        self.assertEqual(budget_capacity(state(ledger[:6]),NOW),('available',3))
    def test_protection_and_invalid_state(self):
        for data,reason in [
            (state(until=NOW+1),'circuit_open'),
            (state([NOW+1]),'clock_regression'),
            (dict(last=NOW-10,until=0),'legacy_accounting_unknown'),
            (state(last=NOW-10),'unaccounted_legacy_attempt'),
            (state([NOW-1]),'spacing'),
        ]:
            with self.subTest(reason=reason):
                self.assertEqual(budget_capacity(data,NOW),(reason,0))
        for bad in [state([NOW,NOW-1]),state([NOW],last=0),state(last=float('nan'))]:
            with self.assertRaises(ValueError):budget_capacity(bad,NOW)
    def test_projection_matches_live_budget_and_keeps_entry_contract(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/'http.json'
            for used in range(10):
                data=state([NOW-1000+8*i for i in range(used)])
                path.write_text(json.dumps(data))
                original=path.read_bytes()
                reason,n=budget_capacity(data,NOW)
                self.assertEqual(budget_status(path,NOW),reason)
                self.assertEqual(path.read_bytes(),original)
                clock=[NOW]
                transport=SharedBudget(path,lambda:clock[0],lambda delay:clock.__setitem__(0,clock[0]+delay))
                for i in range(n):
                    self.assertEqual(transport.reserve(),'reserved');transport.settle(200)
                self.assertEqual(transport.reserve(),'global_budget_exhausted')
    def test_snapshot_caps_real_plan_and_recovers_without_mutation(self):
        inputs=load_plan_inputs(ROOT)
        ledger=[NOW-90+8*i for i in range(9)]
        def with_control(control):return (*inputs[:-1],control)
        data=with_control(state(ledger))
        original=deepcopy(data)
        self.assertEqual(observation(data,AT)['targets'],[])
        next_at=dt.datetime.fromtimestamp(ledger[0]+3600,dt.timezone.utc)
        d=observation(data,next_at)
        self.assertEqual(len(d['targets']),1)
        p,_,_=make_plan_from_inputs(data,next_at,limit=1)
        self.assertEqual(d['targets'],[dict(game=g,date=day,key=intent(g,day,p['records'][(g,day)]['last_attempt'])) for g,day in p['targets']])
        self.assertEqual(data,original)
        full=observation(with_control(state()),AT)
        partial=observation(with_control(state(ledger[:2])),AT)
        self.assertEqual(partial['targets'],full['targets'][:7])
        self.assertGreater(len(full['targets']),1)
        self.assertEqual(observation(with_control(state(until=NOW+1800)),AT)['targets'],[])
        print('BUDGET_FORECAST_OK: 0 -> 1 -> 9 rolling capacity; no provider requests')
    def test_sports_lane_is_capped_as_well(self):
        at=dt.datetime.fromisoformat('2026-12-14T15:00:00+01:00')
        t=at.timestamp()
        inputs=(*load_plan_inputs(ROOT)[:-1],state([t-90+8*i for i in range(8)]))
        with patch('exportar_plan_v2_sombra.make_plan_from_inputs',return_value=({'targets':[('QGOL','2026-12-13')],'records':{('QGOL','2026-12-13'):{'last_attempt':None}},'deferred':[]},None,None)) as planner:
            self.assertEqual(observation(inputs,at)['lane'],'sports')
            planner.assert_called_once_with(inputs,at,limit=1,sports_only=True)

if __name__=='__main__':unittest.main(verbosity=2)
