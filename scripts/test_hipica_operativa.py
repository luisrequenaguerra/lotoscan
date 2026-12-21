import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from hipica_calendario_operativo import calendar,meetings,metadata,CACHE,PUBLIC,CONFIG
from hipica_sondeo_operativo import enabled,plan_operativo,dispatch_allowed
from hipica_horario_sorteo import lototurf_first_check
from preparar_calendario_inicial import seed
from publicar_evidencia_hipica_operativa import provenance,assemble,collect_date,run as evidence_run
from test_hipica_sondeo_piloto import META
from planificador_sondeo_v2 import migrate,record_attempt
from actualizar_resultados_130 import write_json

ROOT=Path(__file__).resolve().parents[1]
def at(day,h="15:25"):return dt.datetime.fromisoformat(day+"T"+h+":00+01:00")
def inputs(completed=None,records=None):return records or {},{},completed or set(),seed(),{},{"last":0,"until":0,"reservations_v2":[]}
class Operational(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)
        for p in (PUBLIC,CONFIG):
            write_json(self.root/p,json.loads((ROOT/p).read_text()))
    def test_calendar_all_80_meetings_and_december(self):
        rows=calendar(self.root)["jornadas"]
        self.assertIn({"fecha":"2026-12-27","sede":"dos_hermanas","estado":"programada_anual"},rows)
        self.assertEqual(len([r for r in rows if r["fecha"].startswith("2027")]),80)
        self.assertFalse(enabled(self.root,at("2026-12-22")))
        for row in rows:
            day=row["fecha"];l,q=("LOTU",day),("QUPL",day)
            t=lototurf_first_check(day)+dt.timedelta(minutes=10)
            p,_,_=plan_operativo(self.root,inputs(),t,{"targets":[]})
            # Adjacent meeting recovery may get first priority; either selected or deferred.
            self.assertIn(l,p["targets"]+p["deferred"])
            self.assertIn(q,p["targets"]+p["deferred"])
            self.assertTrue(dispatch_allowed(self.root,t,l))
            self.assertTrue(dispatch_allowed(self.root,t,q))
            self.assertFalse(dispatch_allowed(self.root,t,("BONO",day)))
            self.assertFalse(dispatch_allowed(self.root,lototurf_first_check(day)-dt.timedelta(seconds=1),l))
    def test_program_earlier_and_delayed_across_window(self):
        day="2027-01-10";l,q=("LOTU",day),("QUPL",day)
        meta=dict(META,date=day,source=META["source"].replace("27_12_26","10_01_27"))
        meta["source"]=meta["source"].replace("Temporada%202026","Temporada%202027").replace("Temporada 2026","Temporada 2027")
        write_json(self.root/CACHE,{day:{"metadata":meta,"checked_at":at(day,"11:15").isoformat()}})
        for t in (at(day,"15:25"),at(day,"20:07"),at("2027-01-11","14:25")):
            p,_,_=plan_operativo(self.root,inputs({l}),t,{"targets":[]})
            self.assertIn(q,p["targets"]+p["deferred"])
            self.assertTrue(dispatch_allowed(self.root,t,q))
        self.assertFalse(dispatch_allowed(self.root,at(day,"15:19"),q))
        self.assertEqual(plan_operativo(self.root,inputs({l,q}),at(day,"15:25"),{"targets":[]})[0]["targets"],[])
    def test_source_routing_all_seven(self):
        day="2027-01-10";now=at(day)
        for provider,vid,venue in [("JCE",1,"madrid"),("JCE",2,"dos_hermanas"),("JCE",3,"san_sebastian"),("JCE",6,"pineda"),("JCE",10,"sanlucar"),("FBT",1,"trote_balear"),("FBT",2,"trote_balear")]:
            row={"fecha":day,"sede":venue};meta={"provider":provider,"venue_id":vid}
            with patch("publicar_evidencia_hipica_operativa.metadata",return_value=meta),patch("publicar_evidencia_hipica_operativa.gha",return_value="gha"),patch("publicar_evidencia_hipica_operativa.jce",return_value="jce"),patch("publicar_evidencia_hipica_operativa.fbt",return_value="fbt"):
                self.assertEqual(collect_date(self.root,row,now,{}, {},None,None),"gha" if vid==2 and provider=="JCE" else provider.lower())
if __name__=="__main__":unittest.main()
