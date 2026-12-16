import json
import unittest
from copy import deepcopy
from hipica_asignacion_galope import parse_galope_text,jce_program,bind_galope
from actualizar_evidencia_hipica import OUT
from test_evidencia_hipica import table

DATE="2026-12-13"
SOURCE="https://www.loteriasyapuestas.es/f/loterias/documentos/Qu%C3%ADntuple%20Plus/Programas%20de%20carreras/Temporada%202026/PROGRAMA_DE_CARRERAS_APUESTA_H%C3%8DPICA_13_12_26.pdf"
TITLES=["Dos Hermanas al día","Asociación de Mujeres Profesionales del Turf","Hipotour","Programa Todo Caballo","Programa La Tarde aquí y ahora"]
DISTANCES=[1500,2200,1500,1500,1800]
TIMES=["12:00","12:35","13:10","13:45","14:20"]

def fixture():
    return "PROGRAMA DE CARRERAS\n13 de diciembre de 2026\nGran Hipódromo de Andalucía\n"+"\n".join(f"{i}ª CARRERA Premio {t} (PISTA HIERBA)\n8.500 € a repartir. Distancia: {d} metros. Hora: {h} h.\nTexto" for i,(t,d,h) in enumerate(zip(TITLES,DISTANCES,TIMES),1))+"\nSUBDIRECCIÓN DE COMUNICACIÓN\n"

def html_fixture():
    archive=json.loads(OUT.read_text())[DATE]
    return "<h2>G.H. Andalucía 13/12/2026</h2>"+"".join(f"<h4>{i}ª Carrera ({411+i}): {t} - {d} m. premios.</h4>"+table([["Nº","Caballo","Peso","Jockey"]]+[[n,"Caballo",57,"J"] for n in archive["programs"][str(i)]]) for i,(t,d) in enumerate(zip(TITLES,DISTANCES),1))

class GalopeAssignmentTests(unittest.TestCase):
    def test_extract_and_bind(self):
        ref=parse_galope_text(fixture(),DATE,SOURCE)
        physical=jce_program(html_fixture(),DATE,2)
        self.assertEqual(bind_galope(ref,physical),{i:i for i in range(1,6)})
        shifted={i+1:dict(r,ordinal=i+1) for i,r in physical.items()}
        shifted[1]={"ordinal":1,"id":999,"title":"Other","distance":1500}
        self.assertEqual(bind_galope(ref,shifted),{i:i+1 for i in range(1,6)})
    def test_ambiguity_and_missing_race(self):
        ref=parse_galope_text(fixture(),DATE,SOURCE)
        physical=jce_program(html_fixture(),DATE,2)
        for change in (lambda p:p[1].update(distance=1600),lambda p:p[6] if False else p.update({6:dict(p[1],ordinal=6,id=999)}),lambda p:p.pop(2)):
            p=deepcopy(physical);change(p)
            with self.assertRaises(ValueError):bind_galope(ref,p)
    def test_wrong_document(self):
        for bad in (fixture().replace("13 de diciembre","14 de diciembre"),fixture().replace("Gran Hipódromo de Andalucía","Unknown"),fixture().replace("5ª CARRERA","4ª CARRERA")):
            with self.assertRaises(ValueError):parse_galope_text(bad,DATE,SOURCE)

if __name__=="__main__":unittest.main()
