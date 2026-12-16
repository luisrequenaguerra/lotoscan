import json
import unittest
from actualizar_evidencia_hipica import OUT,CONFIG
from hipica_fbt_universal import program,result,select_mapping
from test_evidencia_hipica import table

class FBTUniversalTests(unittest.TestCase):
    def fixture(self,rows,kind=1,venue=1,race=156467,ordinal=2,date="12-11-2026"):
        name={1:"Son Pardo",2:"Manacor"}[venue]
        ids=[156472,156467,156470,156469,156468,156471]
        html=f'<h2>Lista Carreras Jornada ({date})</h2>'
        for i,rid in enumerate(ids,1):
            if i!=ordinal:
                html+=f'<a href="verCarrera.php?idCarrera={rid}&amp;idTipo=1">{i} Premi {i} 19:00 h.</a>'
        html+=f'<h1>{ordinal} - Premi actual</h1><a href="jornada.php?idPrograma=57496">{date}</a>'
        html+=f'<a href="calendarioCarreras.php?anyo=2026&amp;idHipodromo={venue}">{name}</a>'
        html+=f'<a href="verCarrera.php?idCarrera={race}&amp;idTipo=2">Origenes</a>'
        cols=["Dorsal","Colores","%","Caballos"] if kind==1 else ["Posición","Tiempo KM","Caballos","Conductor","Premio (€)","Dorsal"]
        return html+table([cols]+rows)

    def test_son_pardo_roster_and_mapping(self):
        old=json.loads(OUT.read_text())["2026-11-12"]
        cfg=json.loads(CONFIG.read_text())["2026-11-12"]
        meta,p=program(self.fixture([[n,"","",str(n)] for n in old["programs"]["1"]]),"2026-11-12",1,156467)
        self.assertEqual(p,old["programs"]["1"])
        self.assertEqual(meta["meeting_id"],57496)
        self.assertEqual(list(select_mapping(meta,[2,3,4,5,6]).values()),cfg["race_ids"])
        self.assertNotEqual(list(select_mapping(meta,[1,2,3,4,5]).values()),cfg["race_ids"])
        f=old["final"]["1"]
        rows=[["."+str(i),"-","Horse","-","-",n] for i,n in enumerate(f["order"],1)]
        rows += [["A","-","Horse","-","-",n] for n in f["unclassified"][:-1]]
        rows += [["D","-","Horse","-","-",f["unclassified"][-1]]]
        m,r=result(self.fixture(rows,3),"2026-11-12",1,156467,p)
        for k in ("participants","withdrawn","unclassified","order","winners","second"):
            self.assertEqual(r[k],f[k])
        self.assertEqual(set(r["nonfinish_status"].values()),{"abandoned","disqualified"})

    def test_explicit_retirement_and_manacor_structure(self):
        rows=[[pos,"-","Horse","-","-",n] for pos,n in [(".1",1),(".2",2),("R",3),("A",4),("D",5)]]
        for venue in (1,2):
            m,r=result(self.fixture(rows,3,venue=venue),"2026-11-12",venue,156467,[1,2,3,4,5])
            self.assertEqual(r["withdrawn"],[3])
            self.assertEqual(r["participants"],[1,2,4,5])
            self.assertEqual(r["nonfinish_status"],{4:"abandoned",5:"disqualified"})

    def test_fail_closed(self):
        rows=[[pos,"-","Horse","-","-",n] for pos,n in [(".1",1),(".2",2),("R",3)]]
        html=self.fixture(rows,3)
        for bad in (html.replace("<td>R</td>","<td>?</td>"),html.replace("<td>.2</td>","<td>.1</td>"),html.replace("idPrograma=57496","idPrograma=bad"),html.replace("idCarrera=156470","idCarrera=156469")):
            with self.assertRaises(ValueError):result(bad,"2026-11-12",1,156467,[1,2,3])
        for date,venue,expected in [("2026-11-13",1,[1,2,3]),("2026-11-12",2,[1,2,3]),("2026-11-12",1,[1,2,3,4])]:
            with self.assertRaises(ValueError):result(html,date,venue,156467,expected)
        m,r=result(html,"2026-11-12",1,156467,[1,2,3])
        with self.assertRaises(ValueError):select_mapping(m,[1,2,3,4,4])

if __name__=="__main__":unittest.main()
