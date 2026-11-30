"""Verify cron syntax and planned local windows without executing any workflow."""
import datetime as dt
import re
import unittest
from pathlib import Path
from registro_intentos_variable import run_window,TZ
ROOT=Path(__file__).resolve().parents[1]
def expand(expr,lo,hi):
    result=set()
    for part in expr.split(','):
        ends=part.split('-')
        if len(ends)>2:raise ValueError(expr)
        a,b=int(ends[0]),int(ends[-1])
        if not lo<=a<=b<=hi:raise ValueError(expr)
        result.update(range(a,b+1))
    return result
def times(day):
    raw=(ROOT/'.github/workflows/ciclo-variable-programado.yml').read_text()
    result=[]
    for cron in re.findall(r"cron: '([^']+)'",raw):
        m,h,*rest=cron.split()
        assert rest==['*','*','*']
        for hour in expand(h,0,23):
            for minute in expand(m,0,59):
                result.append(dt.datetime.combine(day,dt.time(hour,minute),dt.timezone.utc).astimezone(TZ))
    return result
class Tests(unittest.TestCase):
    def test_descending_invalid(self):
        with self.assertRaises(ValueError):expand('21-2',0,23)
    def test_no_night_overlap(self):
        for day in (dt.date(2026,12,3),dt.date(2027,7,3)):
            slots=times(day)
            self.assertTrue(all(not run_window(t)['fijos'] for t in slots))
    def test_maintenance(self):
        for day in (dt.date(2026,12,3),dt.date(2027,7,3)):
            self.assertEqual(sum(run_window(t)['mantenimiento'] for t in times(day)),1)
    def test_recovery(self):
        for day in (dt.date(2026,12,3),dt.date(2027,7,3)):
            slots=times(day)
            for h in (0,1,2,8,14):
                self.assertTrue(any(t.hour==h for t in slots),h)
    def test_guard(self):
        raw=(ROOT/'.github/workflows/ciclo-variable-programado.yml').read_text()
        self.assertIn("github.ref == 'refs/heads/main' && vars.LOTOSCAN_VARIABLES_ACTIVOS == 'true'",raw)
        self.assertIn('group: lotoscan-historico-oficial',raw)
        self.assertIn('cancel-in-progress: false',raw)
    def test_dst_transition(self):
        for day in (dt.date(2027,3,28),dt.date(2027,10,31)):
            self.assertTrue(all(not run_window(t)['fijos'] for t in times(day)))
if __name__=='__main__':unittest.main()
