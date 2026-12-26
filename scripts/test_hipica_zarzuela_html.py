import json
import unittest
from pathlib import Path
from html import escape
from hipica_zarzuela_html import meeting,race,display
ROOT=Path(__file__).resolve().parents[1]
F=json.loads((ROOT/"scripts/fixtures/hipica_zarzuela_contraste_20261129.json").read_text())
DAY=F["date"]
ARCHIVE=json.loads((ROOT/"resultados/hipica-complementaria.json").read_text())[DAY]
TITLES=["PREMIO JESÚS FERNÁNDEZ MUR (CATEGORÍA C) (POTRANCAS)","PREMIO CEFERINO CARRASCO (CATEGORÍA C) (POTROS)","PREMIO MARCOS CARRASCO (HÁNDICAP REFERENCIA: TRES AÑOS: 34; CUATRO AÑOS Y MÁS: 33)","PREMIO ENTRE COPAS (2011-2013) - GLADIATEUR (CATEGORÍA B)","PREMIO VEIL PICARD (CATEGORÍA B)"]
DIST=["1.600","1.600","1.600","4.000","2.000"]
TIMES=["11:30","12:05","12:40","13:15","13:50"]
def table(rows):
    return "<table>"+"".join("<tr>"+"".join(f"<td>{x}</td>" for x in row)+"</tr>" for row in rows)+"</table>"
def index():
    return "<h1>"+display(DAY)+"</h1>"+table([[f'<a href="{r["url"]}">{escape(TITLES[i])}</a>',"Dist.:"+DIST[i],"L","C","8000","Hora: "+TIMES[i],"Carrera: "+str(i+1)] for i,r in enumerate(F["races"])])
def page(i):
    r=F["races"][i]
    rows=[["Posición","Caballo","Peso","Edad","Dist.","Mant.","Divid.","Propietario","Entrenador","Jinete"]]
    for j,d in enumerate(r["order"],1):rows.append([str(j).zfill(2),"Caballo","59","4","",str(d).zfill(2),"1","X","X","X"])
    for d in r["withdrawn"]:rows.append(["97","Caballo","59","4","",str(d).zfill(2),"0","X","X","X"])
    return "<h1>"+escape(TITLES[i])+"</h1><p>"+display(DAY)+"</p>"+table(rows)+"<p>97 - RETIRADO</p>"
class MadridTests(unittest.TestCase):
    def test_compare_all_five(self):
        rows=meeting(index(),DAY)
        for i,r in enumerate(F["races"]):
            n=i+1
            self.assertEqual(rows[n]["url"],r["url"])
            result=race(page(i),DAY,rows[n],r["url"],ARCHIVE["programs"][str(n)])
            for key in ("order","participants","withdrawn","unclassified","winners","second"):
                self.assertEqual(result[key],ARCHIVE["final"][str(n)][key])
    def test_refuse_uncertain_evidence(self):
        r=meeting(index(),DAY)[4];raw=page(3);roster=ARCHIVE["programs"]["4"]
        for invalid in [raw.replace("97 - RETIRADO","97 - OTRO"),raw.replace("<td>97</td>","<td>94</td>"),raw.replace("<td>97</td>","<td>98</td>"),raw.replace(display(DAY),"otro día"),raw.replace("<td>02</td><td>0</td>","<td>03</td><td>0</td>")]:
            with self.assertRaises(ValueError):race(invalid,DAY,r,r["url"],roster)
        with self.assertRaises(ValueError):race(raw,DAY,r,r["url"],roster[:-1])
        with self.assertRaises(ValueError):race(raw,DAY,r,F["races"][0]["url"],roster)
    def test_no_unadvertised_ids(self):
        with self.assertRaises(ValueError):meeting(index().replace(F["races"][0]["url"],"https://other.example/carreras/carrera/123/20261129"),DAY)
        with self.assertRaises(ValueError):meeting(index().replace("Carrera: 2","Carrera: 1"),DAY)
if __name__=="__main__":unittest.main(verbosity=2)
