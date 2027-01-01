import datetime as dt
import json
import unittest
from pathlib import Path
from hipica_programa_horarios import parse_text
from hipica_programa_compartido import INDEX,discover,cycle,usable_programs,evidence_policy
from hipica_calendario_coordinado import program_schedule

ROOT=Path(__file__).resolve().parents[1]
F=json.loads((ROOT/"scripts/fixtures/hipica_programas_validados.json").read_text())
DAY="2026-12-13"
META=F[DAY]["metadata"]
URL=META["source"]
CAL={"version":1,"jornadas":[{"fecha":DAY,"sede":"dos_hermanas","estado":"programada_anual"}]}
def at(day,h="10:00"):return day+"T"+h+":00+01:00"

class SharedProgramTests(unittest.TestCase):
    def test_existing_parser_formats(self):
        for day,row in F.items():
            meta=row["metadata"];d=dt.date.fromisoformat(day)
            if meta["provider"]=="JCE":
                text="PROGRAMA DE CARRERAS\n13 de diciembre de 2026\nGran Hipódromo de Andalucía\n"
                text+="\n".join(f'{r["ordinal"]}ª CARRERA {r["title"]}\n8.500 € a repartir. Distancia: {r["distance"]} metros. Hora: {r["time"]} h.\nTexto' for r in meta["races"])
            else:
                text="PROGRAMA DE CARRERAS\n12 de noviembre de 2026\nHipódromo de Son Pardo\n"
                text+="\n".join(f'{r["ordinal"]}ª CARRERA {r["title"]} A las {r["time"]}\nTexto' for r in meta["races"])
            text+="\nSUBDIRECCIÓN DE COMUNICACIÓN\n"
            result=parse_text(text,day,meta["source"])
            self.assertEqual([r["time"] for r in result["races"]],[r["time"] for r in meta["races"]])
            self.assertEqual(result["provider"],meta["provider"])
            with self.assertRaises(ValueError):parse_text(text.replace("5ª CARRERA","4ª CARRERA"),day,meta["source"])
    def test_discover_and_conditional_cache(self):
        calls=[]
        def fetch(url,mime,headers):
            calls.append((url,headers))
            if url==INDEX:return 200,f'<a href="{URL}">programa</a>'.encode(),{}
            if headers:return 304,None,{}
            return 200,b"%PDF-fixture",{"ETag":'"real-version"'}
        def parse(raw,day,url):
            self.assertEqual((raw,day,url),(b"%PDF-fixture",DAY,URL))
            return META
        cache,report=cycle(CAL,{},at("2026-12-09"),set(),fetch,parse)
        self.assertEqual(report["requests"],2)
        self.assertEqual(report["draw_requests"],0)
        self.assertEqual(usable_programs(CAL,cache,at(DAY)),{})
        cache,report=cycle(CAL,cache,at(DAY),set(),fetch,lambda *_:self.fail("304 must not parse PDF"))
        self.assertEqual(report["events"],[{"date":DAY,"status":"not_modified"}])
        self.assertEqual(calls[-1],(URL,{"If-None-Match":'"real-version"'}))
        self.assertEqual(program_schedule(usable_programs(CAL,cache,at(DAY))[DAY],DAY)["first_check"],at(DAY,"15:20"))
        for h in ("11:00","16:00","20:00"):
            _,report=cycle(CAL,cache,at(DAY,h),set(),fetch,parse)
            self.assertEqual(report["requests"],0)
        self.assertEqual(len(calls),3)
    def test_unavailable_program_keeps_fallback(self):
        def fetch(*args):raise TimeoutError("source unavailable")
        cache,report=cycle(CAL,{},at(DAY),set(),fetch)
        self.assertEqual(report["requests"],1)
        self.assertEqual(usable_programs(CAL,cache,at(DAY)),{})
        _,report=cycle(CAL,cache,at(DAY,"11:00"),set(),fetch)
        self.assertEqual(report["requests"],0)
    def test_missing_dated_link_retries_next_slot_not_next_day(self):
        calls=[]
        def missing(url,mime,headers):
            calls.append(url)
            self.assertEqual(url,INDEX)
            return 200,b"<html><a href='/other'>other</a></html>",{}
        cache={"2026-12-13":{"failures":2,"retry_at":at(DAY,"03:00")}}
        cache,report=cycle(CAL,cache,at(DAY,"09:20"),set(),missing,max_requests=2)
        self.assertEqual(report["events"][0]["reason"],"dated program not yet advertised")
        self.assertEqual(cache[DAY]["failures"],3)
        self.assertEqual(cache[DAY]["retry_at"],at(DAY,"10:50"))
        _,report=cycle(CAL,cache,at(DAY,"10:49"),set(),missing,max_requests=2)
        self.assertEqual(report["requests"],0)
        cache,report=cycle(CAL,cache,at(DAY,"11:15"),set(),missing,max_requests=2)
        self.assertEqual(report["requests"],1)
        self.assertEqual(cache[DAY]["retry_at"],at(DAY,"12:45"))
        self.assertEqual(len(calls),2)
        self.assertEqual(report["draw_requests"],0)
        # Missing link the preceding afternoon cannot block race-day morning.
        cache={DAY:{"failures":2,"retry_at":at("2026-12-12","03:00")}}
        cache,_=cycle(CAL,cache,at("2026-12-12","14:15"),set(),missing,max_requests=2)
        self.assertEqual(cache[DAY]["retry_at"],at(DAY,"08:15"))

    def test_missing_link_does_not_skip_next_morning_slot(self):
        day="2027-01-03"
        cal={"version":1,"jornadas":[{"fecha":day,"sede":"madrid","estado":"programada_anual"}]}
        calls=[]
        def missing(url,mime,headers):
            calls.append(url)
            self.assertEqual(url,INDEX)
            return 200,b"<html><a href='/other'>other</a></html>",{}
        old={day:{"failures":2,"retry_at":"2026-12-30T08:15:00+01:00"}}
        cache,report=cycle(cal,old,"2026-12-31T08:16:18.592623+01:00",set(),missing,max_requests=2)
        self.assertEqual(cache[day]["retry_at"],"2027-01-01T08:15:00+01:00")
        _,report=cycle(cal,cache,"2027-01-01T08:14:59+01:00",set(),missing,max_requests=2)
        self.assertEqual(report["requests"],0)
        cache,report=cycle(cal,cache,"2027-01-01T08:16:11+01:00",set(),missing,max_requests=2)
        self.assertEqual(report["requests"],1)
        self.assertEqual(cache[day]["retry_at"],"2027-01-02T08:15:00+01:00")
        self.assertEqual(len(calls),2)

    def test_transport_failure_before_meeting_does_not_shorten_protection(self):
        day="2027-01-03"
        cal={"version":1,"jornadas":[{"fecha":day,"sede":"madrid","estado":"programada_anual"}]}
        def blocked(*args):
            raise OSError("HTTP 429")
        old={day:{"failures":2,"retry_at":"2026-12-30T08:15:00+01:00"}}
        cache,report=cycle(cal,old,"2026-12-31T08:16:18.592623+01:00",set(),blocked,max_requests=2)
        self.assertEqual(cache[day]["retry_at"],"2027-01-01T08:16:18.592623+01:00")
        _,report=cycle(cal,cache,"2027-01-01T08:16:11+01:00",set(),blocked,max_requests=2)
        self.assertEqual(report["requests"],0)

    def test_real_transport_failure_keeps_exponential_backoff(self):
        def blocked(*args):raise OSError("HTTP 429")
        old={DAY:{"failures":2,"retry_at":at(DAY,"03:00")}}
        cache,report=cycle(CAL,old,at(DAY,"09:20"),set(),blocked,max_requests=2)
        self.assertEqual(cache[DAY]["retry_at"],at("2026-12-14","09:20"))
        self.assertEqual(report["requests"],1)
        _,report=cycle(CAL,cache,at(DAY,"11:15"),set(),blocked,max_requests=2)
        self.assertEqual(report["requests"],0)
    def test_completed_and_no_budget(self):
        def fetch(*args):self.fail("unexpected request")
        for completed,budget in [({("LOTU",DAY),("QUPL",DAY)},3),(set(),0),(set(),1)]:
            _,r=cycle(CAL,{},at(DAY),completed,fetch,max_requests=budget)
            self.assertEqual(r["requests"],0)
    def test_hybrid_preserves_certified_real_archive(self):
        archive=json.loads((ROOT/"resultados/hipica-complementaria.json").read_text())
        cfg=json.loads((ROOT/"datos/lotoscan/fuentes_hipicas.json").read_text())
        d="2026-12-20"
        self.assertEqual(archive[d]["final"]["4"]["withdrawn"],[4,8])
        self.assertEqual(evidence_policy(d,cfg[d],archive,range(1,6))["action"],"none")
        policy=evidence_policy(d,cfg[d],{},range(1,6))
        self.assertEqual(policy["primary"],"official_GHA_documents")
        self.assertFalse(policy["html_required"])
        self.assertEqual(evidence_policy("2026-11-12",cfg["2026-11-12"],{},[4])["primary"],"fbt")
if __name__=="__main__":unittest.main(verbosity=2)
