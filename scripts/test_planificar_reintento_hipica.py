import datetime as dt
import unittest
from planificar_reintento_hipica import recovery,MONDAY

SUNDAY="2026-12-13"
MON=dt.date(2026,12,14)
CFG={SUNDAY:{"venue":"Gran Hipódromo de Andalucía"},"2026-12-12":{"venue":"Otro"},"2026-12-14":{"venue":"Otro"}}
GAMES={"QUPL":{SUNDAY:{}, "2026-12-12":{}, "2026-12-14":{}},"LOTU":{SUNDAY:{}}}
class RecoveryTests(unittest.TestCase):
    def plan(self,archive=None,day=MON,schedule=MONDAY,explicit="",games=GAMES,cfg=CFG):
        return recovery(day,schedule,explicit,cfg,games,archive or {})
    def test_monday_targets_sunday_only(self):
        self.assertEqual(self.plan(),dict(enabled=True,needs_pdf=True,retry_date=SUNDAY))
        self.assertEqual(self.plan({SUNDAY:{"final":{str(i):{} for i in range(1,6)}}}),dict(enabled=False,needs_pdf=False,retry_date=""))
    def test_partial_and_single_game(self):
        self.assertTrue(self.plan({SUNDAY:{"final":{"4":{}}}})["enabled"])
        self.assertFalse(self.plan({SUNDAY:{"final":{"4":{}}}},games={"QUPL":{},"LOTU":{SUNDAY:{}}})["enabled"])
    def test_no_result_no_configuration_or_late_dispatch(self):
        self.assertFalse(self.plan(games={"QUPL":{},"LOTU":{}})["enabled"])
        self.assertFalse(self.plan(cfg={})["enabled"])
        self.assertFalse(self.plan(day=MON+dt.timedelta(days=1))["enabled"])
    def test_normal_and_manual_preserved(self):
        self.assertTrue(self.plan(schedule="55 7 * * *")["enabled"])
        self.assertEqual(self.plan(schedule="",explicit=SUNDAY)["retry_date"],"")
        self.assertTrue(self.plan(schedule="",explicit="2026-12-01")["enabled"])
    def test_summer(self):
        d="2026-07-12"
        self.assertEqual(self.plan(day=dt.date(2026,7,13),cfg={d:{"venue":"Otro"}},games={"QUPL":{d:{}},"LOTU":{}}),dict(enabled=True,needs_pdf=False,retry_date=d))
if __name__=="__main__":unittest.main(verbosity=2)
