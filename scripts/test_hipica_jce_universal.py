import json
import unittest
from actualizar_evidencia_hipica import HISTORY,OUT
from hipica_jce_universal import extract,classify,contrast_official,VENUES
from test_evidencia_hipica import table

class JCEUniversalTests(unittest.TestCase):
    def fixture(self,date,ident,record,offset=0):
        from datetime import date as D
        html="<h2>"+VENUES[ident]+" "+D.fromisoformat(date).strftime("%d/%m/%Y")+"</h2>"
        for key,p in record["programs"].items():
            i=int(key)+offset
            html+=f"<h4>{i}ª Carrera: Partants</h4>"+table([["Nº","Caballo","Peso","Jockey"]]+[[n,"Caballo",57,"J"] for n in p])
        for key,f in record["final"].items():
            i=int(key)+offset
            groups=f.get("rank_groups",[{"rank":k,"dorsals":[n]} for k,n in enumerate(f["order"],1)])
            rows=[[str(g["rank"])+(" (emp)" if len(g["dorsals"])>1 else ""),"Caballo",n,"-"] for g in groups for n in g["dorsals"]]
            rows += [["RET","Caballo",n,"-"] for n in f["withdrawn"]]
            html+=f"<h4>{i}ª Carrera: Resultado</h4>"+table([["Pos","Nombre","Nº","Dist."]]+rows)
        return html
    def test_archived_reconstruction(self):
        games=json.loads(HISTORY.read_text())["games"]
        archive=json.loads(OUT.read_text())
        for date,ident in [("2026-11-29",1),("2026-12-13",2),("2026-12-08",6)]:
            old=archive[date]
            for offset in (0,1):
                p,r=extract(self.fixture(date,ident,old,offset),date,ident,{i:i+offset for i in range(1,6)})
                self.assertEqual(contrast_official(date,games,r),old["jornada"])
                for i in range(1,6):
                    self.assertEqual(p[i],old["programs"][str(i)])
                    for k in ("order","participants","withdrawn","unclassified","winners","second"):
                        self.assertEqual(r[i][k],old["final"][str(i)][k])
                    if "rank_groups" in old["final"][str(i)]:
                        self.assertEqual(r[i]["rank_groups"],old["final"][str(i)]["rank_groups"])
    def test_all_venue_headings(self):
        old=json.loads(OUT.read_text())["2026-12-13"]
        for ident in VENUES:
            p,r=extract(self.fixture("2026-12-13",ident,old),"2026-12-13",ident,{i:i for i in range(1,6)})
            self.assertEqual(len(r),5)
    def test_fail_closed(self):
        def rows(*pairs): return [[pos,"Horse",str(n)] for pos,n in pairs]
        for pairs in [
            [("1",1),("1",2),("3",3)],
            [("1 (emp)",1),("1 (emp)",2),("3",3)],
            [("1",1),("2 (emp)",2),("2 (emp)",3)],
            [("1",1),("2",2),("3 (emp)",3),("3",4)],
            [("1",1),("2",2),("DSQ",3)],
            [("1",1),("2",1)],
            [("1",1),("3",3)],
        ]:
            with self.subTest(pairs=pairs),self.assertRaises(ValueError):
                classify(rows(*pairs))
        result=classify(rows(("1",1),("2",2),("3 (emp)",3),("3 (emp)",4),("5",5),("RET",6)))
        self.assertEqual(result["rank_groups"][2],{"rank":3,"dorsals":[3,4]})
        self.assertEqual(result["withdrawn"],[6])
    def test_wrong_mapping_and_incomplete(self):
        date="2026-12-13"
        old=json.loads(OUT.read_text())[date]
        html=self.fixture(date,2,old)
        for mapping in ({i:i+1 for i in range(1,6)},{1:1,2:2,3:3,4:4,5:4}):
            with self.assertRaises(ValueError):extract(html,date,2,mapping)
        with self.assertRaises(ValueError):
            extract(html,date,3,{i:i for i in range(1,6)})
        with self.assertRaises(ValueError):
            extract(html.replace("<td>RET</td>","<td>UNKNOWN</td>"),date,2,{i:i for i in range(1,6)})

if __name__=="__main__":unittest.main()
