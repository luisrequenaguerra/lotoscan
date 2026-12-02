"""Historical and mutation tests. No network, no production writes."""
import copy
import json
import unittest
from pathlib import Path
from unittest.mock import patch
from validar_sondeo_v2 import validate,response_candidates,COUNTS,EXTRAS

ROOT=Path(__file__).resolve().parents[1]
class Validators(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        interface=json.loads((ROOT/"resultados/selae-interfaz.json").read_text())
        cls.records=[]
        for game,days in interface["games"].items():
            for day,entry in days.items():
                ident=entry["draw"]["id_sorteo"]
                path=ROOT/"datos/lotoscan/historico_oficial"/game/ident/"actual.json"
                cls.records.append((game,day,ident,json.loads(path.read_text())))
    def setUp(self):
        for name in ("socket.socket","socket.create_connection","socket.getaddrinfo"):
            p=patch(name,side_effect=AssertionError("network forbidden"))
            p.start();self.addCleanup(p.stop)
    def test_historical(self):
        self.assertEqual({g for g,d,i,x in self.records},set(COUNTS))
        for g,d,i,x in self.records:
            with self.subTest(game=g,day=d):
                self.assertEqual(validate(x,g,d,i),[])
    def mutate(self,change,filter=lambda g:True):
        for g,d,i,x in self.records:
            if not filter(g):continue
            y=copy.deepcopy(x);change(y)
            with self.subTest(game=g,day=d):
                self.assertTrue(validate(y,g,d,i))
    def test_missing_category(self):
        self.mutate(lambda x:x["escrutinio"].pop())
    def test_duplicate_category(self):
        self.mutate(lambda x:x["escrutinio"].__setitem__(-1,x["escrutinio"][0]))
    def test_missing_amount(self):
        self.mutate(lambda x:x["escrutinio"][0].pop("premio"))
    def test_malformed_amount(self):
        self.mutate(lambda x:x["escrutinio"][0].update(premio="1.2"))
    def test_negative_amount(self):
        self.mutate(lambda x:x["escrutinio"][0].update(premio="-1"))
    def test_missing_winners(self):
        self.mutate(lambda x:x["escrutinio"][0].pop("ganadores"))
    def test_missing_europe(self):
        self.mutate(lambda x:x["escrutinio"][0].pop("ganadores_eu"),lambda g:g in ("EMIL","EDMS"))
    def test_combination(self):
        self.mutate(lambda x:x.update(combinacion="99"))
    def test_missing_extra(self):
        self.mutate(lambda x:x.pop(EXTRAS[x["game_id"]][2]),lambda g:g in EXTRAS)
    def test_missing_extra_table(self):
        fields={"LAPR":"escrutinio_joker","EMIL":"escrutinio_millon","LAQU":"escrutinioElige8"}
        self.mutate(lambda x:x.pop(fields[x["game_id"]]),lambda g:g in fields)
    def test_joker_code(self):
        self.mutate(lambda x:x["joker"].update(combinacion="123456"),lambda g:g=="LAPR")
    def test_millon_code(self):
        self.mutate(lambda x:x["millon"].update(combinacion="ABC1234"),lambda g:g=="EMIL")
    def test_identity(self):
        for g,d,i,x in self.records:
            self.assertTrue(validate(x,g,d,"9999999999"))
            self.assertTrue(validate(x,g,"2000-01-01",i))
            self.assertTrue(validate(x,"LNAC",d,i))
    def test_ambiguous(self):
        g,d,i,x=self.records[0]
        self.assertEqual(response_candidates([x,x],g,d,i),(None,["ambiguous_draw"]))
    def test_empty(self):
        self.assertEqual(response_candidates([],"BONO","2026-11-29"),(None,["draw_not_confirmed"]))
    def test_zero_allowed(self):
        g,d,i,x=next(row for row in self.records if row[0]=="BONO" and any(str(p["ganadores"])=="0" for p in row[3]["escrutinio"]))
        self.assertEqual(validate(x,g,d,i),[])
if __name__=="__main__":unittest.main()
