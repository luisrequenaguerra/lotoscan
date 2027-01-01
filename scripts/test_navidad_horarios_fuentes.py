import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from zoneinfo import ZoneInfo
import yaml
from actualizar_lnac_navidad import poll,calendar_id,major_ready,BASE,extract
from publicar_lnac_navidad import scheduled_window,update

ROOT=Path(__file__).resolve().parents[1]
YEAR=2026
DRAW="1332409102"
DAY="2026-12-22"
TZ=ZoneInfo("Europe/Madrid")
def historical():
    raw=json.loads((ROOT/"resultados/lnac/extra108_2025-12-22.json").read_text())
    raw.update(drawIdSorteo=DRAW,fechaSorteo=DAY+"T08:30:00Z")
    return raw
def tables(raw):
    pedreas=raw["extraccionesDeCincoCifras"]
    entries=[(e["decimo"],e["tabla"],e["alambre"]) for e in pedreas]
    from collections import Counter
    from consultar_navidad_119 import premios_mayores
    slots=Counter({(t,w):20 for t in range(1,10) for w in range(1,11)})+Counter({(10,1):7})
    free=list((slots-Counter((t,w) for n,t,w in entries)).elements())
    majors=list(premios_mayores(raw))
    assert len(free)==len(majors)==13
    entries.extend((n,t,w) for n,(t,w) in zip(majors,free))
    return ("startSimpleTablas"+"".join(f"[{n}]={t}:{w};" for n,t,w in entries)+"endSimpleTablas").encode()

class Navidad(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.cal=self.root/"datos/lotoscan/lnac/calendario.json"
        self.cal.parent.mkdir(parents=True)
        self.cal.write_text(json.dumps({"draws":{DRAW:{"id":DRAW,"date":DAY,"kind":"navidad","model":108,"name":"SORTEO EXTRAORDINARIO DE NAVIDAD"}}}))
        self.raw=historical()
        self.calls=[]
    def run_poll(self):
        def fetch(url,retries=0):
            self.calls.append(url)
            if "fechav3?" in url:
                return json.dumps([{"game_id":"LNAC","fecha_sorteo":DAY,"nombre":"NAVIDAD","id_sorteo":DRAW}]).encode(),{"http":200}
            if "resultados2?" in url:return json.dumps(self.raw).encode(),{"http":200}
            return tables(self.raw),{"http":200}
        with patch("actualizar_lnac_navidad.fetch",side_effect=fetch),patch("actualizar_lnac_navidad.time.sleep"):
            return poll(YEAR,self.root)
    def test_complete_two_calls_real_historical_fixture(self):
        r=self.run_poll()
        self.assertEqual(r["status"],"complete",r.get("reason"))
        self.assertEqual(len(self.calls),2)
        self.assertEqual(r["data"]["lotoscan"]["pedreaCount"],1794)
    def test_incomplete_majors_one_call_no_tables(self):
        self.raw["quintosPremios"]=self.raw["quintosPremios"][:7]
        self.assertEqual(self.run_poll()["status"],"pending")
        self.assertEqual(len(self.calls),1)
    def test_wrong_identity_no_tables(self):
        self.raw["drawIdSorteo"]="123456789"
        self.assertEqual(self.run_poll()["status"],"pending")
        self.assertEqual(len(self.calls),1)
    def test_missing_registry_fallback(self):
        self.cal.unlink()
        self.assertEqual(self.run_poll()["status"],"complete")
        self.assertEqual(len(self.calls),3)
        self.assertIn("fechav3?",self.calls[0])
    def test_incomplete_tables_no_publication(self):
        with patch("actualizar_lnac_navidad.fetch",side_effect=[(json.dumps(self.raw).encode(),{"http":200}),(b"startSimpleTablas[1]=1:1;endSimpleTablas",{"http":200})]),patch("actualizar_lnac_navidad.time.sleep"):
            self.assertEqual(poll(YEAR,self.root)["status"],"pending")
    def test_six_digit_zero_padded_tables(self):
        import re
        original=tables(self.raw).decode()
        padded=re.sub(r"\[(\d{5})\]",r"[0\1]",original)
        self.assertEqual(extract(original),extract(padded))
        self.assertEqual(len(extract(padded)),1807)
    def test_duplicate_rejected_even_with_correct_slots(self):
        import re
        original=tables(self.raw).decode()
        numbers=re.findall(r"\[(\d{5})\]",original)
        invalid=original.replace("["+numbers[1]+"]","["+numbers[0]+"]",1)
        with self.assertRaises(ValueError):extract(invalid)
    def test_out_of_range_number_rejected(self):
        import re
        invalid=re.sub(r"\[(\d{5})\]",r"[1\1]",tables(self.raw).decode(),count=1)
        with self.assertRaises(ValueError):extract(invalid)
    def test_schedule_exact(self):
        def vals(s):
            out=[]
            for x in s.split(","):
                if "-" in x:
                    a,b=map(int,x.split("-"));out.extend(range(a,b+1))
                else:out.append(int(x))
            return out
        w=yaml.safe_load((ROOT/".github/workflows/actualizar-lnac-navidad.yml").read_text())
        actual={22:[],23:[]}
        for c in w[True]["schedule"]:
            m,h,d,month,weekday=c["cron"].split()
            self.assertEqual(month,"12");self.assertEqual(weekday,"*")
            for hour in vals(h):
                for minute in vals(m):
                    t=dt.datetime(2026,12,int(d),hour,minute,tzinfo=dt.timezone.utc).astimezone(TZ)
                    actual[t.day].append(t.strftime("%H:%M"))
                    self.assertTrue(scheduled_window(t))
        self.assertEqual(sorted(actual[22]),["12:45","13:00","13:30","14:00","14:30","15:00","15:30","16:00","17:00","18:00","20:00","23:00"])
        self.assertEqual(sorted(actual[23]),["08:00","12:00","16:00","23:00"])
        self.assertFalse(scheduled_window(dt.datetime(2026,12,22,12,44,tzinfo=TZ)))
    def test_already_published_no_query(self):
        folder=self.root/"resultados/lnac";folder.mkdir(parents=True)
        target=folder/f"extra108_{DAY}.json"
        target.write_text(json.dumps({"modelDraw":108,"lotoscan":{"complete":True}}))
        (folder/"manifest.json").write_text(json.dumps({"draws":[{"date":DAY,"file":f"./resultados/lnac/{target.name}"}]}))
        def unexpected(*args):self.fail("query after publication")
        self.assertEqual(update(self.root,YEAR,query=unexpected),"already_complete")

if __name__=="__main__":unittest.main(verbosity=2)
