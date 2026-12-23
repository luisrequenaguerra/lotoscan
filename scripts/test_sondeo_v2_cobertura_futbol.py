"""Offline regression: only tightly corroborated football gaps skip discovery."""
import datetime as dt
import json
import unittest
from copy import deepcopy
from pathlib import Path
from calendario_deportivo_v2 import json_gap_covered
from produccion_sondeo_v2 import make_plan_from_inputs
from preparar_calendario_inicial import seed
from planificador_sondeo_v2 import FIXED, migrate, record_attempt
from exportar_plan_v2_sombra import observation
ROOT=Path(__file__).resolve().parents[1]
DAY="2026-12-23"
def at(day=DAY,h="20:05"):return dt.datetime.fromisoformat(day+"T"+h+":00+01:00")
def row(game,n,d,fin,observed):
    count=15 if game=="LAQU" else 6
    last=at(fin,"20:00")
    return {"game_id":game,"jornada":n,"temporada":"2026-2027","fecha_sorteo":d,"inicio":d,"fin":fin,
            "estado":"horarios_confirmados","fuente_confirmacion":"fechav3","id_sorteo":str(1332206000+n),
            "equipos":[{"local":f"Local {i}","visitante":f"Visitante {i}"} for i in range(count)],
            "ultimo_inicio":last.isoformat(),"consulta_desde":(last+dt.timedelta(minutes=150)).isoformat(),
            "confirmado_en":at(observed,"08:15").isoformat(),"apto_para_restringir_sondeo":False}
def fixture(game="LAQU"):
    a=row(game,31,"2026-12-20","2026-12-21","2026-12-19")
    b=row(game,32,"2026-12-27","2026-12-27","2026-12-22")
    reg={"version":1,"mantenimiento":{"modo":"json"},"jornadas":[a,b]}
    hist={(game,a["fecha_sorteo"]):a["id_sorteo"]}
    return reg,set(hist),hist
class Gap(unittest.TestCase):
    def test_exact_gap_and_not_on_round_dates(self):
        for game in ("LAQU","QGOL"):
            reg,done,hist=fixture(game)
            for d in ("2026-12-22","2026-12-23","2026-12-24","2026-12-25","2026-12-26"):
                # The next observation cannot be in the future.
                self.assertTrue(json_gap_covered(reg,game,d,done,hist))
            for d in ("2026-12-20","2026-12-21","2026-12-27","2026-12-28"):
                self.assertFalse(json_gap_covered(reg,game,d,done,hist))
            self.assertFalse(json_gap_covered(reg,"LOTU",DAY,done,hist))
    def test_uncertainty_restores_fallback(self):
        reg,done,hist=fixture()
        self.assertFalse(json_gap_covered(reg,"LAQU",DAY,set(),hist))
        self.assertFalse(json_gap_covered(reg,"LAQU",DAY,done,{}))
        self.assertFalse(json_gap_covered(reg,"LAQU",DAY,done,{**hist,("LAQU","2026-12-22"):"1234567890"}))
        for change in ({"estado":"por_confirmar"},{"jornada":33},{"confirmado_en":at("2026-12-15").isoformat()},
                       {"confirmado_en":at("2026-12-24").isoformat()},{"fuente_confirmacion":"avance_html_el_teso"},
                       {"equipos":[]},{"consulta_desde":at("2026-12-27","20:15").isoformat()}):
            bad=deepcopy(reg);bad["jornadas"][1].update(change)
            self.assertFalse(json_gap_covered(bad,"LAQU",DAY,done,hist),change)
        bad=deepcopy(reg);bad["jornadas"].append({"game_id":"LAQU","jornada":32,"temporada":"2026-2027","inicio":DAY,"fin":DAY,"estado":"por_confirmar"})
        self.assertFalse(json_gap_covered(bad,"LAQU",DAY,done,hist))
    def test_planner_and_shadow_skip_only_covered_game(self):
        reg,done,hist=fixture()
        done|={(g,(dt.date.fromisoformat(DAY)-dt.timedelta(days=i)).isoformat()) for g in FIXED for i in range(1,9)}
        data=({},hist,done,reg,hist,{"last":0,"until":0,"reservations_v2":[]})
        before=deepcopy(data)
        p,_,_=make_plan_from_inputs(data,at())
        self.assertEqual(p["held"][("LAQU",DAY)],"calendar_gap_covered")
        self.assertNotIn(("LAQU",DAY),p["targets"]+p["deferred"])
        self.assertIn(("QGOL",DAY),p["targets"]+p["deferred"])
        self.assertNotIn("LAQU",[x["game"] for x in observation(data,at())["targets"]])
        self.assertEqual(before,data)
    def test_real_archive_no_earlier_query_for_known_round(self):
        # Freeze the audited 23 December snapshot, so future confirmations
        # and calendar roll-forward cannot invalidate the regression fixture.
        snap=json.loads((ROOT/"scripts/fixtures/calendario_gap_20261223.json").read_text())
        reg=snap["registry"]
        hist={(x["game"],x["date"]):x["id"] for x in snap["published"]}
        done=set(hist)
        a=next(r for r in reg["jornadas"] if r["game_id"]=="LAQU" and r.get("jornada")==31 and r.get("temporada")=="2026-2027")
        b=next(r for r in reg["jornadas"] if r["game_id"]=="LAQU" and r.get("jornada")==32 and r.get("temporada")=="2026-2027")
        self.assertEqual(a["fin"],"2026-12-21")
        self.assertEqual(b["consulta_desde"],"2026-12-27T22:30:00+01:00")
        self.assertTrue(json_gap_covered(reg,"LAQU",DAY,done,hist))
        self.assertFalse(json_gap_covered(reg,"QGOL",DAY,done,hist))
        self.assertFalse(json_gap_covered(reg,"LAQU","2026-12-27",done,hist))
if __name__=="__main__":unittest.main(verbosity=2)
