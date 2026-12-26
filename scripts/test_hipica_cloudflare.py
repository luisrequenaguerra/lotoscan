"""Real local Git transaction for a Cloudflare horse order, with simulated HTTP."""
import json
import unittest
from test_sondeo_v2_produccion import Production,Response
from test_hipica_sondeo_piloto import DAY,META,Q,L,at
from hipica_calendario_operativo import CACHE
from exportar_plan_v2_sombra import horse_observation,export
from produccion_sondeo_v2 import load_plan_inputs,run_cycle,STATE
from publicacion_sondeo_v2 import HISTORY,INTERFACE,read
from actualizar_resultados_130 import write_json
from transaccion_sondeo_v2 import git

class HorseCloudflare(unittest.TestCase):
    def test_exact_intent_survives_delay_and_source_change(self):
        base,remote,work=Production.local_repo(self)
        write_json(work/CACHE,{DAY:{"metadata":META,"checked_at":at("11:15").isoformat()}})
        git(work,"add","--",str(CACHE));git(work,"commit","-m","Simulated official program")
        git(work,"push","origin","HEAD:main")
        source=git(work,"rev-parse","HEAD")
        p=horse_observation(work,load_plan_inputs(work),at("15:25"))
        self.assertEqual([(t["game"],t["date"]) for t in p["targets"]],[Q])
        key=p["targets"][0]["key"]
        # An unrelated update after dispatch must not invalidate an unchanged intent.
        (work/"test-note.txt").write_text("unrelated")
        git(work,"add","test-note.txt");git(work,"commit","-m","Unrelated change")
        git(work,"push","origin","HEAD:main")
        before=read(work/INTERFACE)
        old=before["games"]["QUPL"]["2026-12-20"]["draw"]["id_sorteo"]
        item=read(work/HISTORY/"QUPL"/old/"actual.json")
        item.update(fecha_sorteo=DAY+" 14:47:00",id_sorteo="9999998079")
        calls=[];clock=[at("20:07").timestamp()]
        def opener(request,timeout):
            self.assertIn("game_id=QUPL",request.full_url)
            self.assertGreater(json.loads(git(remote,"show","main:"+str(STATE)))["until"],clock[0])
            calls.append(request.full_url)
            return Response(json.dumps([item]).encode())
        args=dict(at=at("20:07"),clock=lambda:clock[0],sleep=lambda n:clock.__setitem__(0,clock[0]+n),opener=opener,
                  cloudflare_source=source,cloudflare_keys=json.dumps([key]),cloudflare_lane="horse")
        # Other evening work may fill the baseline: simulate it already accounted
        # for by the normal lane, while retaining the actual shared transport.
        from unittest.mock import patch
        from produccion_sondeo_v2 import make_plan_from_inputs as original
        def baseline(*a,**kw):
            p,e,c=original(*a,**kw)
            p["targets"]=[]
            return p,e,c
        with patch("produccion_sondeo_v2.make_plan_from_inputs",side_effect=baseline):
            r=run_cycle(work,base/"live",**args)
            self.assertTrue(r["published"],r)
            self.assertEqual(r["gate"],"fresh_intent")
            self.assertEqual(len(calls),1)
            r=run_cycle(work,base/"duplicate",**args)
            self.assertEqual(r["real_http"],0)
            self.assertEqual(len(calls),1)
        self.assertIn(DAY,read(work/INTERFACE)["games"]["QUPL"])
        self.assertNotIn(DAY,read(work/INTERFACE)["games"]["LOTU"])

if __name__=="__main__":unittest.main()
