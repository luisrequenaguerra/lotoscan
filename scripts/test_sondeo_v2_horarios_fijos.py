"""First same-day consultation floors: no network or publication."""
import datetime as dt
import unittest
from planificador_sondeo_v2 import plan, TZ, FIXED_FIRST_CHECK, record_attempt
from produccion_sondeo_v2 import load_plan_inputs, make_plan_from_inputs
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]

class FixedHours(unittest.TestCase):
    def proposal(self,at,**kw):
        args=dict(now=at,records={},calendar=[],completed=set(),historical={},budget=9)
        args.update(kw)
        return plan(**args)
    def test_exact_boundaries_every_fixed_game_winter_summer(self):
        dates={'BONO':('2026-12-13','2026-07-12'),
               'EMIL':('2026-12-15','2026-07-14'),
               'LAPR':('2026-12-14','2026-07-13'),
               'EDMS':('2026-12-14','2026-07-13'),
               'ELGR':('2026-12-13','2026-07-12')}
        for game,days in dates.items():
            for day in days:
                k=(game,day)
                at=dt.datetime.combine(dt.date.fromisoformat(day),FIXED_FIRST_CHECK[game],TZ)
                with self.subTest(game=game,day=day):
                    early=self.proposal(at-dt.timedelta(seconds=1))
                    self.assertEqual(early['held'][k],'before_first_check')
                    ready=self.proposal(at.astimezone(dt.timezone.utc))
                    self.assertIn(k,ready['targets']+ready['deferred'])
                    forced=self.proposal(at-dt.timedelta(minutes=20),force=True)
                    self.assertIn(k,forced['targets']+forced['deferred'])
    def test_older_draws_and_midnight_are_not_delayed(self):
        k=('BONO','2026-12-12')
        for at in ('2026-12-13T00:05:00+01:00','2026-12-13T08:05:00+01:00','2026-12-13T20:05:00+01:00'):
            p=self.proposal(dt.datetime.fromisoformat(at))
            self.assertIn(k,p['targets']+p['deferred'])
    def test_existing_guards_remain_authoritative(self):
        at=dt.datetime(2026,12,13,22,0,tzinfo=TZ)
        k=('BONO','2026-12-13')
        p=self.proposal(at)
        record_attempt(p['records'],k,at,1,'incomplete')
        again=self.proposal(at+dt.timedelta(minutes=5),records=p['records'])
        self.assertEqual(again['held'][k],'cooldown')
        self.assertNotIn(k,self.proposal(at,completed={k})['targets'])
        self.assertFalse(self.proposal(at,blocked_until=at+dt.timedelta(hours=1))['targets'])
    def test_real_archive_no_early_today_fixed(self):
        inputs=load_plan_inputs(ROOT)
        for day in ('2026-12-14','2026-07-13'):
            at=dt.datetime.fromisoformat(day+'T21:40:00').replace(tzinfo=TZ)
            p,_,_=make_plan_from_inputs(inputs,at)
            self.assertFalse(any(g in FIXED_FIRST_CHECK and d==day for g,d in p['targets']+p['deferred']))
if __name__=='__main__':unittest.main(verbosity=2)
