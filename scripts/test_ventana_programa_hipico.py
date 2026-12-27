import datetime as dt
import unittest
from ventana_programa_hipico import permitted,TZ
class Gate(unittest.TestCase):
    def test_exact_windows_and_dst(self):
        for day,offset in (("2026-12-27","+01:00"),("2027-07-04","+02:00")):
            for h in ("08:15","11:15","14:15"):
                slot=day+"T"+h
                start=dt.datetime.fromisoformat(slot+":00"+offset)
                for seconds,want in ((-1,False),(0,True),(5400,True),(7199,True),(7200,False)):
                    self.assertEqual(permitted((start+dt.timedelta(seconds=seconds)).astimezone(dt.timezone.utc),slot),want)
    def test_manual_and_invalid(self):
        now=dt.datetime(2026,12,27,9,15,tzinfo=TZ)
        self.assertTrue(permitted(now,""))
        for slot in ("2026-12-26T08:15","2026-12-27T09:15","2026-12-27T11:15","2026-02-30T08:15","2026-12-27T08:15+01:00",None,0):
            self.assertFalse(permitted(now,slot))
        self.assertFalse(permitted(now.replace(tzinfo=None),""))
if __name__=="__main__":unittest.main()
