import copy
import json
import unittest
from actualizar_evidencia_hipica import CONFIG
from hipica_asignacion_programa import bind_program

# Manually transcribed race titles and times from the published SELAE program,
# 12 November 2026; physical list from FBT live run 49907454635.
SOURCE="https://www.loteriasyapuestas.es/f/loterias/documentos/Qu%C3%ADntuple%20Plus/Programas%20de%20carreras/Temporada%202026/PROGRAMA_DE_CARRERAS_APUESTA_H%C3%8DPICA_12_11_26.pdf"
TITLES=["FINAL TORNEIG TROTADOR FRANCES (PREMIUM)","Premi APOLO Y.C. (PREMIUM)","Premi QUEL ATOUT G (PREMIUM)","Premi HOURVARI (PREMIUM)","Premi LEVIATAN (PREMIUM)"]
TIMES=["19:07","19:39","20:11","20:43","21:15"]
IDS=[156467,156470,156469,156468,156471]
REFERENCE={"date":"2026-11-12","venue_id":1,"provider":"FBT","source":SOURCE,"races":[{"ordinal":i,"title":t,"time":h} for i,(t,h) in enumerate(zip(TITLES,TIMES),1)]}
MEETING={"date":"2026-11-12","venue_id":1,"provider":"FBT","races":[{"ordinal":1,"title":"Premi SIURELL DES PONT","time":"18:40","id":156472}]+[{"ordinal":i,"title":t,"time":h,"id":n} for i,(t,h,n) in enumerate(zip(TITLES,TIMES,IDS),2)]}

class AssignmentTests(unittest.TestCase):
    def test_son_pardo_offset(self):
        got=bind_program(REFERENCE,MEETING)
        cfg=json.loads(CONFIG.read_text())["2026-11-12"]
        self.assertEqual([x["id"] for x in got["mapping"].values()],cfg["race_ids"])
        self.assertEqual([x["ordinal"] for x in got["mapping"].values()],[2,3,4,5,6])
        self.assertFalse(got["publishable"])
    def test_reject_ambiguity_and_changes(self):
        for mutate in [
            lambda r,m:m["races"][0].update(title=TITLES[0],time=TIMES[0]),
            lambda r,m:m["races"][1].update(time="19:08"),
            lambda r,m:m["races"][1].update(title="different"),
            lambda r,m:m.update(venue_id=2),
            lambda r,m:m.update(date="2026-11-13"),
            lambda r,m:r.update(source=SOURCE.replace("www.loteriasyapuestas.es","example.org")),
            lambda r,m:r.update(source=SOURCE.replace("12_11_26","13_11_26")),
            lambda r,m:m["races"][1].update(id=156472),
            lambda r,m:r["races"].pop(),
        ]:
            r=copy.deepcopy(REFERENCE);m=copy.deepcopy(MEETING);mutate(r,m)
            with self.assertRaises(ValueError):bind_program(r,m)
    def test_normalization(self):
        r=copy.deepcopy(REFERENCE)
        r["races"][1]["title"]="Premio Apolo Y.C. (Premium)"
        self.assertEqual(bind_program(r,MEETING)["mapping"][2]["id"],156470)

if __name__=="__main__":unittest.main()
