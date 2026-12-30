import copy
import datetime as dt
import json
import unittest
from pathlib import Path
from unittest.mock import patch
from html import escape
from publicar_evidencia_hipica_operativa import madrid_reviewed,collect_date,CONFIG,HISTORY
from hipica_zarzuela_html import display,HOST
from test_hipica_zarzuela_html import table
ROOT=Path(__file__).resolve().parents[1]
DAY="2026-12-30"
CFG=json.loads((ROOT/CONFIG).read_text())[DAY]
GAMES=json.loads((ROOT/HISTORY).read_text())["games"]
# Transcribed numerical observations from the official race pages, not raw HTML.
ORDERS=[[5,3,2,7,4,1,9,6,8],[7,2,6,3,5,1,9,8,4],[7,3,5,4,6,1,8,9],[6,3,2,7,5,9,4,1],[4,1,3,6,2,5]]
IDS=[52856,52859,52855,52858,52857]
WITHDRAWN=[[],[],[],[8,10],[]]
NONFINISH=[[],[],[2],[],[]]
class Transport:
    def __init__(self):self.urls=[]
    def html(self,url):
        self.urls.append(url)
        if url==CFG["calendar_source"]:
            h="<h1>"+display(DAY)+"</h1>"+table([[f'<a href="{HOST}/carreras/carrera/{IDS[i]}/20261230">{escape(r["title"])}</a>',"Dist.:"+str(r["distance"]),"L","C","1","Hora: "+r["time"],"Carrera: "+str(i+1)] for i,r in enumerate(CFG["reviewed_program"]["races"])])
        else:
            i=IDS.index(int(url.split("/")[-2]))
            rows=[["Posición","Caballo","Peso","Edad","Dist.","Mant.","Divid.","Propietario","Entrenador","Jinete"]]
            rows.extend([[str(n).zfill(2),"Caballo","59","4","",str(d),"1","X","X","X"] for n,d in enumerate(ORDERS[i],1)])
            rows.extend([[pos,"Caballo","59","4","",str(d),"0","X","X","X"] for pos,ds in (("97",WITHDRAWN[i]),("95",NONFINISH[i])) for d in ds])
            h="<h1>"+escape(CFG["reviewed_program"]["races"][i]["title"])+"</h1><p>"+display(DAY)+"</p>"+table(rows)+"<p>95 - PARADO</p><p>97 - RETIRADO</p>"
        return h,"a"*64
class Recovery(unittest.TestCase):
    def test_exact_reviewed_roster_and_two_distinct_statuses(self):
        t=Transport()
        rec=madrid_reviewed(DAY,CFG,GAMES,{},DAY,t)
        self.assertEqual(len(t.urls),6)
        self.assertEqual(rec["final"][3]["unclassified"],[2])
        self.assertEqual(rec["final"][3]["withdrawn"],[])
        self.assertIn(2,rec["final"][3]["participants"])
        self.assertEqual(rec["final"][4]["withdrawn"],[8,10])
        self.assertEqual(rec["final"][5]["second"],[1])
        self.assertEqual([rec["final"][i]["winners"][0] for i in range(1,6)],[5,7,7,6,4])
    def test_reject_roster_or_winner_conflict(self):
        bad=copy.deepcopy(CFG);bad["programs"]["3"].remove(2)
        with self.assertRaises(ValueError):madrid_reviewed(DAY,bad,GAMES,{},DAY,Transport())
        games=copy.deepcopy(GAMES);games["QUPL"][DAY]["result"]["races"][0]=3
        with self.assertRaises(ValueError):madrid_reviewed(DAY,CFG,games,{},DAY,Transport())
    def test_only_missing_tables_fallback(self):
        now=dt.datetime.fromisoformat(DAY+"T19:30:00+01:00")
        with patch("publicar_evidencia_hipica_operativa.metadata",return_value=None),patch("publicar_evidencia_hipica_operativa.collect",side_effect=ValueError("five program and final result tables required")):
            self.assertEqual(collect_date(ROOT,{"fecha":DAY,"sede":"madrid"},now,GAMES,{},CFG,Transport())["jornada"],80)
        with patch("publicar_evidencia_hipica_operativa.metadata",return_value=None),patch("publicar_evidencia_hipica_operativa.collect",side_effect=ValueError("race and SELAE winning dorsals differ")):
            with self.assertRaises(ValueError):collect_date(ROOT,{"fecha":DAY,"sede":"madrid"},now,GAMES,{},CFG,Transport())
    def test_missing_nonfinish_legend(self):
        class Broken(Transport):
            def html(self,url):
                h,d=super().html(url)
                return h.replace("95 - PARADO","95 - OTRO"),d
        with self.assertRaisesRegex(ValueError,"nonfinish legend missing"):madrid_reviewed(DAY,CFG,GAMES,{},DAY,Broken())
if __name__=="__main__":unittest.main()
