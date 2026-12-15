"""Proposed five-slot independent fallback: no real HTTP and no Cloudflare."""
import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from planificador_sondeo_v2 import TZ,window,draw_day,plan,FIXED,record_attempt
from produccion_sondeo_v2 import make_plan_from_inputs
from preparar_calendario_inicial import seed
from exportar_plan_v2_sombra import observation
from test_sondeo_v2_produccion import Production, Response, DAY, LATEST
from publicacion_sondeo_v2 import read, HISTORY, INTERFACE
from produccion_sondeo_v2 import run_cycle
import subprocess
import yaml

ROOT=Path(__file__).resolve().parents[1]
BASE="cb15e2c38fdb695f7c208b71f5c253456fdd8ad0"
FILES={
    "sondeo-nocturno-selectivo": ["17 7,21,22 * * *"],
    "resultados-deportivos-v2": ["17 14 * * *", "47 23 * * *"],
}
def at(day,hour,minute=17):
    return dt.datetime.combine(dt.date.fromisoformat(day),dt.time(hour,minute),dt.timezone.utc).astimezone(TZ)

class FiveSlots(unittest.TestCase):
    def test_only_schedules_change(self):
        for name,cron in FILES.items():
            path=f".github/workflows/{name}.yml"
            old=yaml.safe_load(subprocess.check_output(["git","show",BASE+":"+path],cwd=ROOT))
            new=yaml.safe_load((ROOT/path).read_text())
            self.assertEqual(new[True]["schedule"],[{"cron":value} for value in cron])
            old[True]["schedule"]=new[True]["schedule"]
            self.assertEqual(old,new)
    def test_all_season_windows_and_draw_identity(self):
        # Every day across both DST transitions, including leap-day coverage.
        start=dt.date(2027,1,1)
        for offset in range(365):
            day=(start+dt.timedelta(days=offset)).isoformat()
            self.assertEqual([window(at(day,h)) for h in (7,14,21,22)],["morning","closed","night","night"])
            self.assertEqual(window(at(day,23,47)),"closed")
            for h in (21,22):
                self.assertEqual(draw_day(at(day,h)).isoformat(),day)
    def test_fixed_game_recovery_and_no_repeats(self):
        for day in ("2026-12-14","2026-07-13"):
            today=dt.date.fromisoformat(day)
            # Assume prior dates are published, avoiding synthetic old backlog.
            known={(g,(today-dt.timedelta(days=i)).isoformat()):"1234567890"
                   for i in range(1,8) for g,days in FIXED.items()
                   if (today-dt.timedelta(days=i)).weekday() in days}
            done=set(known)
            records={}
            for hour in (21,22):
                now=at(day,hour)
                p=plan(now,records,[],done,known)
                expected={(g,day) for g,days in FIXED.items() if today.weekday() in days}
                self.assertTrue(expected-done<=set(p["targets"]))
                # Completed games never queried again; one incomplete BONO persists.
                records=p["records"]
                for k in expected:
                    record_attempt(records,k,now,1,"incomplete")
                done|=expected-{("BONO",day)}
                self.assertTrue(done.isdisjoint(p["deferred"]))
            next_day=(today+dt.timedelta(days=1)).isoformat()
            p=plan(at(next_day,7),records,[],done,known)
            self.assertIn(("BONO",day),p["targets"])
            record_attempt(p["records"],("BONO",day),at(next_day,7),1,"incomplete")
            self.assertNotIn(("BONO",day),plan(at(next_day,7)+dt.timedelta(hours=1),p["records"],[],done,known)["targets"])
            self.assertFalse(plan(at(next_day,7),records,[],done,known,blocked_until=at(next_day,7)+dt.timedelta(hours=2))["targets"])
    def test_late_football_without_cloudflare(self):
        for day in ("2026-12-13","2026-07-12"):
            registry={"version":1,"mantenimiento":{},"jornadas":[]}
            for game,identity in (("LAQU","1234567890"),("QGOL","1234567891")):
                registry["jornadas"].append({"game_id":game,"id_sorteo":identity,
                    "inicio":day,"fin":day,"fecha_sorteo":day,"estado":"horarios_confirmados",
                    "consulta_desde":dt.datetime.combine(dt.date.fromisoformat(day),dt.time(23,30),TZ).isoformat(),
                    "confirmado_en":dt.datetime.combine(dt.date.fromisoformat(day),dt.time(12),TZ).isoformat(),
                    "apto_para_restringir_sondeo":False})
            targets={("LAQU",day),("QGOL",day)}
            control={"last":0,"until":0,"reservations_v2":[]}
            inputs=({}, {},set(),registry,{},control)
            now=at(day,23,47)
            self.assertEqual(window(now),"closed")
            p,_,_=make_plan_from_inputs(inputs,now,sports_only=True)
            self.assertEqual(set(p["targets"]),targets)
            self.assertEqual(p["fallback"],[])
            done,_,_=make_plan_from_inputs(({}, {},targets,registry,{},control),now,sports_only=True)
            self.assertEqual(done["targets"],[])
            blocked,_,_=make_plan_from_inputs(({}, {},set(),registry,{},dict(control,until=now.timestamp()+3600)),now,sports_only=True)
            self.assertEqual(blocked["targets"],[])
    def test_sports_recovery_independent_of_cloudflare(self):
        registry=seed()
        # Existing confirmed late sports example from the production regression.
        now=dt.datetime(2026,12,4,0,45,tzinfo=TZ)
        p=plan(now,{},registry["jornadas"],set(),{})
        self.assertIn(("LAQU","2026-12-02"),p["targets"])
        # Afternoon fallback only selects actual confirmed eligible schedules,
        # never speculative horse or fixed-game queries.
        for day in ("2026-12-04","2026-12-06","2026-07-13"):
            p,_,_=make_plan_from_inputs(({}, {},set(),registry,{},{"last":0,"until":0,"reservations_v2":[]}),at(day,14),sports_only=True)
            self.assertEqual(p["fallback"],[])
            self.assertTrue(all(g in ("LAQU","QGOL") for g,d in p["targets"]))

class IndependentPublication(Production):
    def test_no_cloudflare_partial_then_complete(self):
        base,remote,work=self.local_repo()
        first=at(DAY,21);second=at(DAY,22)
        clock=[first.timestamp()]
        before=read(work/INTERFACE)
        item=read(work/HISTORY/"BONO"/before["games"]["BONO"][LATEST]["draw"]["id_sorteo"]/"actual.json")
        item["fecha_sorteo"]=DAY+" 21:30:00";item["id_sorteo"]="9999999900"
        calls=[]
        def opener(request,timeout):
            calls.append(request.full_url)
            self.assertIn("game_id=BONO",request.full_url)
            return Response(json.dumps([] if len(calls)==1 else [item]).encode())
        def sleep(delay):clock[0]+=delay
        # Isolate a single target while still executing the real guarded engine,
        # Git reservations, candidate validation and publication.
        from produccion_sondeo_v2 import make_plan
        def bono_only(*args,**kw):
            p,expected,done=make_plan(*args,**kw)
            k=("BONO",DAY)
            p["targets"]=[k] if k in p["targets"]+p["deferred"] else []
            p["fallback"]=[]
            return p,expected,done
        with patch("produccion_sondeo_v2.make_plan",side_effect=bono_only):
            args=dict(clock=lambda:clock[0],sleep=sleep,opener=opener)
            r=run_cycle(work,base/"first",at=first,**args)
            self.assertFalse(r["published"]);self.assertEqual(r["real_http"],1)
            self.assertNotIn(DAY,read(work/INTERFACE)["games"]["BONO"])
            clock[0]=second.timestamp()
            r=run_cycle(work,base/"second",at=second,**args)
            self.assertTrue(r["published"]);self.assertEqual(r["real_http"],1)
            self.assertIn(DAY,read(work/INTERFACE)["games"]["BONO"])
            clock[0]=at((dt.date.fromisoformat(DAY)+dt.timedelta(days=1)).isoformat(),7).timestamp()
            r=run_cycle(work,base/"third",at=dt.datetime.fromtimestamp(clock[0],TZ),**args)
            self.assertEqual(r["real_http"],0)
            self.assertEqual(len(calls),2)

if __name__=="__main__":unittest.main(verbosity=2)
