import datetime as dt
import tempfile
import unittest
from pathlib import Path
from registro_intentos_variable import load_attempts,record_report,run_window,TZ
class Tests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.path=Path(self.temp.name)/'intentos.json'
        self.now=dt.datetime(2026,12,3,0,7,tzinfo=TZ)
    def report(self,offset=0,game='QGOL',attempt=True):
        return {'consultas':[{'game_id':game,'fecha':'2026-12-02','intentos_http':[{'started':self.now.timestamp()+offset,'http':429}] if attempt else []}]}
    def test_persistent(self):
        record_report(self.path,self.report())
        self.assertEqual(load_attempts(self.path)['QGOL']['2026-12-02'],self.now.isoformat())
    def test_blocked_before(self):
        record_report(self.path,self.report(attempt=False))
        self.assertEqual(load_attempts(self.path),{})
    def test_monotonic(self):
        record_report(self.path,self.report(1800));record_report(self.path,self.report())
        self.assertEqual(load_attempts(self.path)['QGOL']['2026-12-02'],(self.now+dt.timedelta(minutes=30)).isoformat())
    def test_fixed_ignored(self):
        record_report(self.path,self.report(game='BONO'))
        self.assertEqual(load_attempts(self.path),{})
    def test_corrupt(self):
        self.path.write_text('{')
        with self.assertRaises(ValueError):record_report(self.path,self.report())
        self.assertEqual(self.path.read_text(),'{')
    def test_midnight(self):
        self.assertEqual(run_window(self.now),{'fijos':False,'variables':True,'mantenimiento':False})
    def test_night(self):
        self.assertTrue(run_window(self.now.replace(hour=21))['fijos'])
    def test_maintenance(self):
        self.assertTrue(run_window(self.now.replace(hour=12))['mantenimiento'])
    def test_summer_timezone(self):
        self.assertTrue(run_window(dt.datetime(2027,7,1,18,7,tzinfo=dt.timezone.utc))['fijos'])
if __name__=='__main__':unittest.main()
