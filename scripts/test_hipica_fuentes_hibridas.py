import json
import unittest
from copy import deepcopy
from pathlib import Path
from hipica_fuentes_hibridas import route,jce_candidate,fbt_mapping,fbt_candidate
from hipica_asignacion_programa import bind_program
from test_evidencia_hipica import table
ROOT=Path(__file__).resolve().parents[1]
F=json.loads((ROOT/"scripts/fixtures/hipica_programas_validados.json").read_text())
G=json.loads((ROOT/"resultados/selae-interfaz.json").read_text())["games"]
A=json.loads((ROOT/"resultados/hipica-complementaria.json").read_text())
C=json.loads((ROOT/"datos/lotoscan/fuentes_hipicas.json").read_text())

def galope(meta,old,needed=range(1,6)):
    html="<h2>G.H. Andalucía 13/12/2026</h2>"
    for i,r in enumerate(meta["races"],1):
        title=r["title"].split(" (")[0]
        html+=f'<h4>{i+1}ª Carrera ({400+i}): {title} - {r["distance"]} m.</h4>'
        html+=table([["No","Caballo","Peso","Jockey"]]+[[n,"Caballo",57,"J"] for n in old["programs"][str(i)]])
        if i not in needed:continue
        f=old["final"][str(i)]
        html+=table([["Pos","Nombre","No","Dist."]]+[[j,"Caballo",n,""] for j,n in enumerate(f["order"],1)]+[["RET","Caballo",n,""] for n in f["withdrawn"]])
    # The unselected first race is present in the independent meeting program.
    html+='<h4>1ª Carrera (399): Otra carrera - 1500 m.</h4>'+table([["No","Caballo","Peso","Jockey"],[1,"Caballo",57,"J"]])
    return html

def trote_pages(meta,old,needed):
    ids=[156472,*C[meta["date"]]["race_ids"]]
    titles=["Otra carrera"]+[r["title"] for r in meta["races"]]
    pp,rp={},{}
    for i in needed:
        o=i+1;rid=ids[o-1]
        html='<h2>Lista Carreras Jornada (12-11-2026)</h2>'
        for j,other in enumerate(ids,1):
            if j!=o:html+=f'<a href="verCarrera.php?idCarrera={other}&amp;idTipo=1">{j} {titles[j-1]} 19:00 h.</a>'
        html+=f'<h1>{o} - {titles[o-1]}</h1><a href="jornada.php?idPrograma=57496">12-11-2026</a>'
        html+='<a href="calendarioCarreras.php?anyo=2026&amp;idHipodromo=1">Son Pardo</a>'
        html+=f'<a href="verCarrera.php?idCarrera={rid}&amp;idTipo=2">Origenes</a>'
        pp[i]=html+table([["Dorsal","Colores","%","Caballos"]]+[[n,"","","Caballo"] for n in old["programs"][str(i)]])
        f=old["final"][str(i)]
        rp[i]=html+table([["Posición","Tiempo KM","Caballos","Conductor","Premio (€)","Dorsal"]]+
            [[f".{j}","","Caballo","","",n] for j,n in enumerate(f["order"],1)]+
            [["R","","Caballo","","",n] for n in f["withdrawn"]]+
            [["A","","Caballo","","",n] for n in f["unclassified"]])
    return pp,rp

class HybridTests(unittest.TestCase):
    def test_routes_and_no_unnecessary_evidence(self):
        day="2026-12-13";m=F[day]["metadata"]
        self.assertEqual(route(m,day,C,G,A)["reason"],"already_certified")
        self.assertEqual(route(m,day,C,G,{})["action"],"existing_collector")
        self.assertEqual(route(m,day,{},G,{})["action"],"discover_official_GHA_event")
        for venue in (1,3,6,10):
            self.assertEqual(route(dict(m,venue_id=venue),day,{},G,{})["action"],"jce_candidate")
        with self.assertRaises(ValueError):route(dict(m,venue_id=3),day,C,G,{})
        self.assertEqual(route(m,day,{},{"LOTU":{},"QUPL":{}},{})["reason"],"awaiting_results")
        day="2026-11-12";m=F[day]["metadata"]
        for venue in (1,2):self.assertEqual(route(dict(m,venue_id=venue),day,{},G,{})["action"],"fbt_candidate")
    def test_galope_independent_mapping_and_partial(self):
        day="2026-12-13";m=F[day]["metadata"];old=A[day]
        full=jce_candidate(m,day,galope(m,old),G,A)
        self.assertEqual(full["mapping"],{i:i+1 for i in range(1,6)})
        self.assertFalse(full["publishable"])
        games={**G,"QUPL":{}}
        partial=jce_candidate(m,day,galope(m,old,{4}),games,{})
        self.assertEqual(set(partial["final"]),{4})
        with self.assertRaises(ValueError):jce_candidate(m,day,galope(m,old,{4}),G,{})
        invalid=deepcopy(m);invalid["races"][3]["distance"]+=1
        with self.assertRaises(ValueError):jce_candidate(invalid,day,galope(m,old),G,{})
    def test_trote_mapping_and_partial(self):
        day="2026-11-12";m=F[day]["metadata"];old=A[day]
        ids=C[day]["race_ids"]
        meeting={"date":day,"provider":"FBT","venue_id":1,
                 "races":[{"ordinal":1,"id":156472,"title":"Otra carrera","time":"18:00"}]+
                         [dict(r,ordinal=i+1,id=ids[i-1]) for i,r in enumerate(m["races"],1)]}
        mapping=bind_program(m,meeting)
        self.assertEqual([x["ordinal"] for x in mapping["mapping"].values()],[2,3,4,5,6])
        pp,rp=trote_pages(m,old,{4})
        partial=fbt_candidate(m,day,mapping,pp,rp,{**G,"QUPL":{}},{})
        self.assertEqual(set(partial["final"]),{4})
        self.assertEqual(partial["final"][4]["withdrawn"],old["final"]["4"]["withdrawn"])
        pp,rp=trote_pages(m,old,set(range(1,6)))
        full=fbt_candidate(m,day,mapping,pp,rp,G,A)
        self.assertEqual(set(full["final"]),set(range(1,6)))
        wrong=deepcopy(mapping);wrong["mapping"][4]["ordinal"]=4
        with self.assertRaises(ValueError):fbt_candidate(m,day,wrong,pp,rp,G,A)
    def test_seven_venues_no_silent_publish(self):
        self.assertFalse(jce_candidate(F["2026-12-13"]["metadata"],"2026-12-13",
                         galope(F["2026-12-13"]["metadata"],A["2026-12-13"]),G,A)["certified_for_prizes"])
if __name__=="__main__":unittest.main(verbosity=2)
