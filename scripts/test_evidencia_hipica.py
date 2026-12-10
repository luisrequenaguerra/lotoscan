import datetime as dt
import json
import unittest
from actualizar_evidencia_hipica import (
    ROOT, CONFIG, HISTORY, parse_jce, parse_fbt, result_rows, collect, draw_identity
)

def table(rows):
    return "<table>" + "".join("<tr>"+"".join("<td>"+str(x)+"</td>" for x in r)+"</tr>" for r in rows) + "</table>"

def jce_fixture(wins, second, venue="La Zarzuela", date="29/11/2026"):
    """Synthetic HTML using the observed JCE headings and column names."""
    html="<h2>"+venue+" "+date+"</h2>"
    programs={}
    for i,w in enumerate(wins,1):
        ids=sorted(set([1,2,3,w,second])); programs[i]=ids
        html+=f"<h4>{i}ª Carrera ({i}): Partants</h4>"+table([["Nº","Caballo","Peso","Jockey"]]+[[n,"Caballo",57,"J"] for n in ids])
    for i,w in enumerate(wins,1):
        others=[n for n in programs[i] if n!=w]
        if i==5:
            others=[second]+[n for n in others if n!=second]
        order=[w]+others
        html+=f"<h4>{i}ª Carrera (nº {i}): Resultado</h4>"+table([["Pos","Nombre","Nº","Dist."]]+[[j,"Caballo",n,"-"] for j,n in enumerate(order,1)])
    return html

def fbt_fixture(order, nonfinish, withdrawn, ordinal=2):
    html=f"<h1>{ordinal} - Carrera</h1><p>Son Pardo 12-11-2026</p>"
    rows=[["Posición","Tiempo KM","Caballos","Conductor","Premio (€)","Dorsal"]]
    rows += [["."+str(i),"-","Caballo","-","-",n] for i,n in enumerate(order,1)]
    rows += [[code,"","Caballo","-","-",n] for code,ns in nonfinish.items() for n in ns]
    rows += [["R","","Caballo retirado","-","-",n] for n in withdrawn]
    return html+table(rows)

class HipicaTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.games=json.loads(HISTORY.read_text())["games"]
        cls.cfg=json.loads(CONFIG.read_text())

    def test_jce(self):
        wins=[2,4,5,5,8]
        p,r=parse_jce(jce_fixture(wins,2),"2026-11-29","La Zarzuela")
        self.assertEqual([x["winners"][0] for x in r.values()],wins)
        self.assertEqual(r[5]["second"],[2])
        self.assertEqual(p[4],r[4]["participants"])

    def test_wrong_date(self):
        with self.assertRaises(ValueError):
            parse_jce(jce_fixture([2,4,5,5,8],2),"2026-11-28","La Zarzuela")

    def test_no_final(self):
        with self.assertRaises(ValueError):
            parse_jce(jce_fixture([2,4,5,5,8],2).split("<h4>1ª Carrera (nº")[0],"2026-11-29","La Zarzuela")

    def test_retired_vs_nonfinish(self):
        # The actual 4th SELAE race (5th at Son Pardo) had this roster.
        order=[4,2,9,7,1,6,10]
        html=fbt_fixture(order,{"A":[5,8]},[3],5)
        r=parse_fbt(html,"2026-11-12",5,list(range(1,11)))
        self.assertEqual(r["winners"],[4])
        self.assertEqual(r["participants"],[1,2,4,5,6,7,8,9,10])
        self.assertEqual(r["withdrawn"],[3])
        self.assertEqual(r["unclassified"],[5,8])

    def test_wrong_fbt_ordinal(self):
        with self.assertRaises(ValueError):
            parse_fbt(fbt_fixture([1,2],{},[],2),"2026-11-12",1,[1,2])

    def test_incomplete_fbt(self):
        with self.assertRaises(ValueError):
            parse_fbt(fbt_fixture([1,2],{},[],2),"2026-11-12",2,[1,2,3])

    def test_tie(self):
        with self.assertRaises(ValueError):
            result_rows([["1","1"],["1","2"]],0,1,{"ret"},set())

    def test_unknown_status(self):
        with self.assertRaises(ValueError):
            result_rows([["1","1"],["2","2"],["?","3"]],0,1,{"ret"},set())

    def test_duplicate(self):
        with self.assertRaises(ValueError):
            result_rows([["1","1"],["2","1"]],0,1,{"ret"},set())

    def test_historical_crosscheck(self):
        j,w,s=draw_identity(self.games,"2026-11-29")
        self.assertEqual((j,w,s),(74,[2,4,5,5,8],2))
        html=jce_fixture(w,s)
        doc=collect("2026-11-29",self.cfg["2026-11-29"],self.games,"2026-12-05",lambda url:(html,"a"*64))
        self.assertEqual(len(doc["final"]),5)

    def test_wrong_winner(self):
        html=jce_fixture([1,4,5,5,8],2)
        with self.assertRaises(ValueError):
            collect("2026-11-29",self.cfg["2026-11-29"],self.games,"2026-12-05",lambda url:(html,"a"*64))

    def test_quintuple_without_lototurf(self):
        games={**self.games,"LOTU":{}}
        day="2026-11-29"
        j,w,s=draw_identity(games,day)
        self.assertEqual((j,w,s),(74,[2,4,5,5,8],2))
        doc=collect(day,self.cfg[day],games,"2026-12-06",lambda u:(jce_fixture(w,s),"a"*64))
        self.assertEqual(set(doc["final"]),set(range(1,6)))

    def test_lototurf_without_quintuple(self):
        day="2026-11-29"
        games={**self.games,"QUPL":{}}
        j,w,s=draw_identity(games,day)
        self.assertEqual((j,w,s),(74,[None,None,None,5,None],None))
        html=jce_fixture([2,4,5,5,8],2)
        doc=collect(day,self.cfg[day],games,"2026-12-06",lambda u:(html,"a"*64))
        self.assertEqual(set(doc["final"]),{4})
        full=collect(day,self.cfg[day],self.games,"2026-12-06",lambda u:(html,"a"*64))
        from actualizar_evidencia_hipica import preserve_final
        preserve_final(json.loads(json.dumps(doc)),full)
        full["final"][4]["winners"]=[9]
        with self.assertRaises(ValueError):
            preserve_final(json.loads(json.dumps(doc)),full)

    def test_disagreeing_games(self):
        from copy import deepcopy
        games=deepcopy(self.games)
        games["LOTU"]["2026-11-29"]["result"]["complementary"]=6
        with self.assertRaises(ValueError):
            draw_identity(games,"2026-11-29")

    def test_gha_pdf_parsers(self):
        from evidencia_gha_pdf import parse_program,parse_results,discover
        date="2026-12-06"
        cfg=self.cfg[date]
        program="Gran Hipódromo de Andalucía\nParticipantes definitivos 06/12/2026\n"
        for i,ns in cfg["programs"].items():
            program+=f"{i}º CARRERA Premio prueba\nNº CABALLO\n"+"\n".join(f"{n} CABALLO" for n in ns)+"\n"
        p=parse_program(program,date)
        orders=[[1,3,4,2],[4,6,1,3,7,2],[7,4,5,1,2,6],[10,2,3,8,4,9,1,7,5,11],[3,1,6,2,5,4]]
        withdrawn={2:{5},3:{3},4:{6}}
        pages=[]
        for i,order in enumerate(orders,1):
            pages.append(f"JORNADA 06 DE DICIEMBRE DE 2026 - GRAN HIPÓDROMO DE ANDALUCÍA\n{i}ª CARRERA\nORDEN Nº CABALLO\n"+"\n".join(f"{j} {n} CABALLO" for j,n in enumerate(order,1))+"\n"+"\n".join(f"97 {n} RETIRADO" for n in withdrawn.get(i,set()))+"\nTIEMPO:")
        r=parse_results("\\f".join(pages).replace("\\f","\f"),date,p,withdrawn,cfg["withdrawals"])
        self.assertEqual([x["winners"][0] for x in r.values()],[1,4,7,10,3])
        self.assertEqual(r[4]["withdrawn"],[6])
        with self.assertRaises(ValueError):
            parse_results("\f".join(pages),date,p,{2:{5},3:{3}},cfg["withdrawals"])

    def test_discovery_only_advertised_exact_date(self):
        from actualizar_evidencia_hipica import discover_jce_link,collect_unconfigured,recent_dates
        date="2026-12-08"
        link="/datos-de-jornada/?date=20261208&amp;id=37"
        html='<a href="'+link+'">08 de diciembre – R.C. Pineda</a>'
        url=discover_jce_link(html,date)
        self.assertEqual(url,"https://jockey-club.es/datos-de-jornada/?date=20261208&id=37")
        with self.assertRaises(ValueError):discover_jce_link(html,"2026-12-09")
        with self.assertRaises(ValueError):discover_jce_link(html+'<a href="/datos-de-jornada/?date=20261208&amp;id=38">Other</a>',date)
        with self.assertRaises(ValueError):discover_jce_link('<a href="https://evil.example'+link+'">Other</a>',date)
        j,w,s=draw_identity(self.games,date)
        page=jce_fixture(w,s,"R.C. Pineda","08/12/2026")
        calls=[]
        def get(u):
            calls.append(u)
            return page,"a"*64
        result=collect_unconfigured(date,self.games,date,html,get)
        self.assertEqual(calls,[url])
        self.assertEqual(result["venue"],"Hipódromo de Pineda")
        self.assertEqual(result["jornada"],76)
        self.assertEqual(len(result["final"]),5)
        self.assertIn(date,recent_dates(self.games,{},dt.date(2026,12,9)))
        with self.assertRaises(ValueError):
            collect_unconfigured(date,self.games,date,html,lambda u:(page.replace("R.C. Pineda","Unknown"),"a"*64))

    def test_absence_selae(self):
        with self.assertRaises(ValueError):
            draw_identity(self.games,"2027-01-03")

    def test_son_pardo_mapping(self):
        j,w,s=draw_identity(self.games,"2026-11-12")
        self.assertEqual((j,w,s),(71,[4,15,10,4,7],8))
        cfg=self.cfg["2026-11-12"]
        self.assertEqual(cfg["offset"],1)
        self.assertEqual(cfg["race_ids"],[156467,156470,156469,156468,156471])


class RankGroupTests(unittest.TestCase):
    def audit(self, *args, **kwargs):
        from hipica_rank_groups import audit_race
        return audit_race(*args, **kwargs)

    def test_lower_tie_preserves_first_and_second(self):
        r=self.audit([1,2,3,4,5,6],[(1,[1]),(2,[3]),(3,[4,2]),(5,[5])],[6],[],winner=1,second=3)
        self.assertEqual(r["ties"],[{"rank":3,"dorsals":[2,4]}])
        self.assertEqual(r["winners"],[1])
        self.assertEqual(r["second"],[3])
        self.assertFalse(r["needs_rule_review"])
        self.assertFalse(r["legacy_order_lossless"])

    def test_first_and_second_ties_need_rules(self):
        for groups in ([(1,[1,2]),(3,[3])],[(1,[1]),(2,[2,3])]):
            with self.subTest(groups=groups):
                r=self.audit([1,2,3],groups,[],[],winner=1,second=2)
                self.assertTrue(r["needs_rule_review"])

    def test_invalid_ranks_or_roster(self):
        cases=[
            ([1,2,3],[(1,[1,2]),(2,[3])],[],[]),
            ([1,2,3],[(1,[1]),(2,[2])],[],[]),
            ([1,2,3],[(1,[1]),(2,[2,3])],[3],[]),
            ([1,2,3],[(1,[1]),(2,[1,2])],[3],[]),
        ]
        for args in cases:
            with self.subTest(args=args), self.assertRaises(ValueError):
                self.audit(*args)

    def test_nonfinish_is_not_withdrawal(self):
        r=self.audit([1,2,3,4],[(1,[2]),(2,[1])],[3],[4])
        self.assertEqual(r["participants"],[1,2,4])
        self.assertEqual(r["withdrawn"],[3])
        self.assertTrue(r["legacy_order_lossless"])

    def test_conflicting_official_result(self):
        with self.assertRaises(ValueError):
            self.audit([1,2,3],[(1,[1]),(2,[2]),(3,[3])],[],[],winner=2)
        with self.assertRaises(ValueError):
            self.audit([1,2,3],[(1,[1]),(2,[2]),(3,[3])],[],[],second=3)


class DiscoveryCalendarTests(unittest.TestCase):
    def test_unicode_official_paths_are_ascii_and_deduplicated(self):
        from hipica_discovery import calendar_links,program_links
        from urllib.parse import quote
        for path,fn,key in (
            ("/f/loterias/documentos/Apuestas_Hípicas/calendarios/CALENDARIO_HIPICA_2026.pdf",calendar_links,2026),
            ("/f/loterias/documentos/Quíntuple Plus/Programas de carreras/Temporada 2026/PROGRAMA_DE_CARRERAS_APUESTA_HÍPICA_08_12_26.pdf",program_links,"2026-12-08"),
        ):
            encoded=quote(path,safe="/")
            html=f'<a href="{path}">raw</a><a href="{encoded}">encoded</a>'
            self.assertEqual(fn(html)[key],"https://www.loteriasyapuestas.es"+encoded)
            self.assertTrue(fn(html)[key].isascii())

    def test_calendar_scope_seven_venues_and_mallorca_ambiguity(self):
        from hipica_discovery import route_program
        labels={"La Zarzuela":"zarzuela","San Sebastián":"lasarte","Dos Hermanas":"gha","Pineda":"pineda","Sanlúcar de Barrameda":"sanlucar","Son Pardo":"son_pardo","Manacor":"manacor"}
        for label,venue in labels.items():
            text=f"PROGRAMA DE CARRERAS\n8 de diciembre de 2026\n{label}\nLOTOTURF QUÍNTUPLE PLUS"
            self.assertEqual(route_program(text,"2026-12-08")["venue"],venue)
        with self.assertRaises(ValueError):
            route_program("PROGRAMA DE CARRERAS\n8 de diciembre de 2026\nMallorca\nLOTOTURF QUÍNTUPLE PLUS","2026-12-08")

    def test_calendar_links_year_rollover(self):
        from hipica_discovery import calendar_links
        base="/f/loterias/documentos/Apuestas_H%C3%ADpicas/calendarios/"
        html="".join(f'<a href="{base}CALENDARIO_HIPICA_{y}.pdf">Calendar</a>' for y in (2026,2027))
        html+='<a href="https://evil.example'+base+'CALENDARIO_HIPICA_2028.pdf">Fake</a>'
        self.assertEqual(set(calendar_links(html)),{2026,2027})

    def test_program_links_exact_date_and_host(self):
        from hipica_discovery import program_links
        prefix="/f/loterias/documentos/Qu%C3%ADntuple%20Plus/Programas%20de%20carreras/Temporada%202026/"
        tail="PROGRAMA_DE_CARRERAS_APUESTA_H%C3%8DPICA_08_12_26.pdf"
        html=f'<a href="{prefix}{tail}">Official</a><a href="https://evil.example{prefix}{tail.replace("08_","09_")}">Fake</a>'
        self.assertEqual(set(program_links(html)),{"2026-12-08"})
        with self.assertRaises(ValueError):
            program_links(html.replace("_12_26.pdf","_12_27.pdf",1))

    def test_calendar_rows_no_guessed_venue(self):
        from hipica_discovery import parse_calendar_rows
        title="CALENDARIO PROVISIONAL DE JORNADAS DE LA APUESTA HÍPICA: AÑO 2026\n"
        start=dt.date(2026,1,4)
        text=title+"\n".join(f"{i+1} {(start+dt.timedelta(days=i*7)):%d/%m/%Y} DOMINGO" for i in range(40))
        rows=parse_calendar_rows(text,2026)
        self.assertEqual(rows["2026-01-04"],{"jornada":1,"status":"provisional"})
        for bad in (text.replace("DOMINGO","LUNES",1),text.replace("2 11/01/2026","3 11/01/2026"),text+"\n1 04/01/2026 DOMINGO"):
            with self.assertRaises(ValueError):
                parse_calendar_rows(bad,2026)

    def test_routes_from_program(self):
        from hipica_discovery import route_program
        for venue, expected in (("Gran Hipódromo de Andalucía",["jce","gha_pdf"]),("Hipódromo de Pineda",["jce","pineda"]),("Hipódromo de Son Pardo",["fbt","son_pardo"]),("La Zarzuela",["jce","zarzuela"]),("Lasarte",["jce","lasarte"]),("San Lúcar de Barrameda",["jce","sanlucar"])):
            with self.subTest(venue=venue):
                p="PROGRAMA DE CARRERAS\n8 de diciembre de 2026\n"+venue+"\nLOTO TURF QUÍNTUPLE PLUS"
                r=route_program(p,"2026-12-08")
                self.assertEqual(r["sources"],expected)
                self.assertFalse(r["result_certified"])

    def test_route_ambiguous_or_mismatched_program(self):
        from hipica_discovery import route_program
        p="PROGRAMA DE CARRERAS\n8 de diciembre de 2026\nLOTOTURF QUÍNTUPLE PLUS\n"
        for text, day in ((p+"Pineda y La Zarzuela","2026-12-08"),(p+"Pineda","2026-12-09"),(p+"Mallorca","2026-12-08"),(p+"Hipódromo desconocido","2026-12-08")):
            with self.subTest(text=text,day=day), self.assertRaises(ValueError):
                route_program(text,day)


class HipicaQueueTests(unittest.TestCase):
    def setUp(self):
        self.date="2026-12-08"
        self.today="2026-12-09"
        self.start="2026-11-01"
        self.now="2026-12-09T10:00:00+01:00"
        self.games={"LOTU":{}, "QUPL":{}}
        self.calendar={self.date:{"jornada":76,"status":"provisional"}}
        self.program="PROGRAMA DE CARRERAS\n8 de diciembre de 2026\nHipódromo de Pineda\nLOTOTURF QUÍNTUPLE PLUS"

    def add_draw(self, game):
        self.games[game][self.date]={"draw":{"date":self.date,"game_id":game,"id_sorteo":"1331003076" if game=="LOTU" else "1331008076"},"source":{"provider":"SELAE","endpoint":"fechav3"}}

    def refresh(self, previous=None, evidence=None):
        from hipica_queue import refresh
        return refresh(previous or {},self.calendar,self.games,evidence or {},self.today,self.start)

    def test_persistent_snapshot_and_protected_filename(self):
        from hipica_queue import save,load,record_failure
        from tempfile import TemporaryDirectory
        from pathlib import Path
        q=record_failure(self.refresh(),self.date,self.now,"pending")
        with TemporaryDirectory() as tmp:
            p=Path(tmp)/"hipica-cola-sombra.json"
            self.assertEqual(load(p),{})
            save(p,q)
            self.assertEqual(load(p),q)
            with self.assertRaises(ValueError):
                save(Path(tmp)/"hipica-complementaria.json",q)

    def test_real_history_pending_pineda_and_certified_meetings(self):
        from hipica_queue import refresh,due
        from actualizar_evidencia_hipica import OUT
        games=json.loads(HISTORY.read_text())["games"]
        archive=json.loads(OUT.read_text())
        q=refresh({}, {}, games, archive, "2026-12-09", "2026-11-12")
        for d in ("2026-11-12","2026-11-29","2026-12-06"):
            self.assertEqual(q[d]["status"],"complete")
        self.assertEqual(q["2026-12-08"]["status"],"awaiting_program")
        self.assertEqual(q["2026-12-08"]["missing_races"],[1,2,3,4,5])
        self.assertIn("2026-12-08",[j["date"] for j in due(q,self.now,limit=10)])

    def test_scheduled_program_and_official_results(self):
        from hipica_queue import identify_program,due
        q=self.refresh()
        self.assertEqual(due(q,self.now)[0]["action"],"discover_program")
        q=identify_program(q,self.date,self.program)
        self.assertEqual(due(q,self.now),[])
        self.add_draw("LOTU")
        q=self.refresh(q)
        self.assertEqual(due(q,self.now),[{"date":self.date,"action":"collect_evidence","sources":["jce","pineda"],"missing_races":[4]}])

    def test_partial_evidence_then_second_game(self):
        from hipica_queue import identify_program,due
        self.add_draw("LOTU")
        q=identify_program(self.refresh(),self.date,self.program)
        e={self.date:{"date":self.date,"jornada":76,"final":{"4":{"status":"final"}}}}
        q=self.refresh(q,e)
        self.assertEqual(q[self.date]["status"],"complete")
        self.add_draw("QUPL")
        q=self.refresh(q,e)
        self.assertEqual(q[self.date]["missing_races"],[1,2,3,5])
        self.assertEqual(due(q,self.now)[0]["action"],"collect_evidence")
        e[self.date]["final"]={str(i):{"status":"final"} for i in range(1,6)}
        self.assertEqual(self.refresh(q,e)[self.date]["status"],"complete")

    def test_backoff_retains_old_meeting_across_year(self):
        from hipica_queue import record_failure,due,refresh
        self.add_draw("QUPL")
        q=self.refresh()
        q=record_failure(q,self.date,self.now,"source unavailable")
        self.assertEqual(due(q,"2026-12-09T15:59:00+01:00"),[])
        self.assertEqual(due(q,"2026-12-09T16:00:00+01:00")[0]["date"],self.date)
        q=refresh(q,{},self.games,{},"2027-01-03","2027-01-01")
        self.assertTrue(q[self.date]["calendar_missing"])
        self.assertEqual(due(q,"2027-01-03T10:00:00+01:00")[0]["date"],self.date)
        for i in range(10):
            q=record_failure(q,self.date,self.now,"pending")
        self.assertEqual(q[self.date]["next_attempt"],"2026-12-16T10:00:00+01:00")

    def test_unknown_venue_conflict_and_bad_archive(self):
        from hipica_queue import identify_program,due
        self.add_draw("QUPL")
        q=self.refresh()
        with self.assertRaises(ValueError):
            identify_program(q,self.date,self.program.replace("Pineda","Desconocido"))
        q=identify_program(q,self.date,self.program)
        q=identify_program(q,self.date,self.program.replace("Pineda","La Zarzuela"))
        self.assertEqual(q[self.date]["status"],"review")
        self.assertEqual(due(q,self.now),[])
        bad={self.date:{"date":self.date,"jornada":75,"final":{str(i):{"status":"final"} for i in range(1,6)}}}
        self.assertEqual(self.refresh(evidence=bad)[self.date]["missing_races"],[1,2,3,4,5])

    def test_fair_budget_and_future_window(self):
        from hipica_queue import record_failure,due
        self.calendar["2026-12-10"]={"jornada":77}
        self.calendar["2026-12-20"]={"jornada":78}
        q=record_failure(self.refresh(),self.date,"2026-12-08T10:00:00+01:00","pending")
        self.assertEqual([x["date"] for x in due(q,self.now,limit=1)],["2026-12-10"])
        self.assertEqual([x["date"] for x in due(q,self.now)],["2026-12-10",self.date])


class HipicaShadowCycleTests(unittest.TestCase):
    def setUp(self):
        self.date="2026-12-08"
        self.now="2026-12-09T10:00:00+01:00"
        self.start="2026-12-08"
        self.games=json.loads(HISTORY.read_text())["games"]
        self.games={g:{self.date:self.games[g][self.date]} for g in ("LOTU","QUPL")}
        self.calendar={self.date:{"jornada":76,"status":"provisional"}}
        self.program="PROGRAMA DE CARRERAS\n8 de diciembre de 2026\nHipódromo de Pineda\nLOTOTURF QUÍNTUPLE PLUS"

    def cycle(self, previous, archive, program, adapter, now=None):
        from hipica_shadow_cycle import cycle
        return cycle(previous,self.calendar,self.games,archive,now or self.now,self.start,program,adapter)

    def test_complete_cycle_synthetic_official_tables(self):
        from hipica_shadow_cycle import official_adapter
        _,w,s=draw_identity(self.games,self.date)
        html=jce_fixture(w,s,"R.C. Pineda","08/12/2026")
        index='<a href="/datos-de-jornada/?date=20261208&amp;id=37">Pineda</a>'
        def adapter(date,route,games,today):
            return official_adapter(date,route,games,today,{},index,lambda url:(html,"a"*64))
        q,e,events=self.cycle({}, {}, lambda d:self.program,adapter)
        self.assertEqual(q[self.date]["status"],"complete")
        self.assertEqual(set(e[self.date]["final"]),set(range(1,6)))
        self.assertEqual([x["status"] for x in events],["program_identified","complete"])
        q,e,events=self.cycle(q,e,lambda d:self.fail("already complete"),lambda *a:self.fail("already complete"))
        self.assertEqual(events,[])

    def test_individual_fallback_preserved(self):
        from hipica_shadow_cycle import official_adapter
        from unittest.mock import patch
        date="2026-12-06"
        cfg={date:{"venue":"Gran Hipódromo de Andalucía","kind":"jce"}}
        route={"venue":"gha","sources":["jce","gha_pdf"]}
        expected={"venue":"Gran Hipódromo de Andalucía"}
        with patch("hipica_shadow_cycle.collect_unconfigured",side_effect=ValueError("not yet indexed")), patch("hipica_shadow_cycle.collect",return_value=expected) as fallback:
            self.assertEqual(official_adapter(date,route,{},date,cfg,"index",lambda u:None),expected)
            fallback.assert_called_once()
        with patch("hipica_shadow_cycle.collect_unconfigured",side_effect=ValueError("missing")), patch("hipica_shadow_cycle.collect") as fallback:
            with self.assertRaises(ValueError):
                official_adapter(date,{"venue":"pineda","sources":["jce","pineda"]},{},date,cfg,"index",lambda u:None)
            fallback.assert_not_called()

    def test_pending_program_recovers_later(self):
        def missing(date):raise FileNotFoundError("program not available")
        q,e,events=self.cycle({}, {},missing,lambda *a:self.fail("no program"))
        self.assertEqual(events[0]["status"],"pending")
        self.assertEqual(q[self.date]["next_attempt"],"2026-12-09T16:00:00+01:00")
        q,e,events=self.cycle(q,e,lambda d:self.fail("too early"),lambda *a:self.fail("too early"),"2026-12-09T15:00:00+01:00")
        self.assertEqual(events,[])
        def unavailable(*a):raise ValueError("awaiting official act")
        q,e,events=self.cycle(q,e,lambda d:self.program,unavailable,"2026-12-09T16:00:00+01:00")
        self.assertEqual(q[self.date]["status"],"awaiting_evidence")
        self.assertEqual(q[self.date]["route"]["venue"],"pineda")
        self.assertEqual(e,{})

    def test_protected_cycle_retains_calendar_on_failure(self):
        from hipica_shadow_cycle import protected_cycle
        from hipica_documents import Documents
        calls=[]
        def deny(url):
            calls.append(url)
            return None,{"http":406}
        docs=Documents(deny,lambda raw:self.fail("blocked"))
        q,c,e,events=protected_cycle({},self.calendar,self.games,{},self.now,self.start,docs,lambda *a:self.fail("no program"),refresh_calendar=True)
        self.assertEqual(c,self.calendar)
        self.assertEqual(len(calls),1)
        self.assertEqual(events[0]["status"],"calendar_retained")
        self.assertEqual(q[self.date]["status"],"awaiting_program")
        self.assertEqual(e,{})

    def test_reject_mismatched_results(self):
        def wrong(date,route,games,today):
            return {"date":date,"jornada":76,"venue":"Hipódromo de Pineda","final":{i:{"status":"final","winners":[99]} for i in range(1,6)}}
        q,e,events=self.cycle({}, {},lambda d:self.program,wrong)
        self.assertEqual(e,{})
        self.assertEqual(events[-1]["status"],"pending")


class HipicaDocumentsTests(unittest.TestCase):
    def setUp(self):
        from hipica_discovery import HELP,PROGRAM_INDEX
        self.help=HELP
        self.index=PROGRAM_INDEX
        self.calendar="/f/loterias/documentos/Apuestas_H%C3%ADpicas/calendarios/CALENDARIO_HIPICA_2026.pdf"
        self.program="/f/loterias/documentos/Qu%C3%ADntuple%20Plus/Programas%20de%20carreras/Temporada%202026/PROGRAMA_DE_CARRERAS_APUESTA_H%C3%8DPICA_08_12_26.pdf"
        self.calls=[]
        self.title="CALENDARIO PROVISIONAL DE JORNADAS DE LA APUESTA HÍPICA: AÑO 2026\n"
        start=dt.date(2026,1,4)
        self.calendar_text=self.title+"\n".join(f"{i+1} {(start+dt.timedelta(days=i*7)):%d/%m/%Y} DOMINGO" for i in range(40))
        self.program_text="PROGRAMA DE CARRERAS\n8 de diciembre de 2026\nPineda\nLOTOTURF QUÍNTUPLE PLUS"

    def request(self,url):
        self.calls.append(url)
        if url==self.help:return f'<a href="{self.calendar}">calendar</a>'.encode(),{}
        if url==self.index:return f'<a href="{self.program}">program</a>'.encode(),{}
        if url.endswith(self.calendar):return b"%PDF-calendar",{}
        if url.endswith(self.program):return b"%PDF-program",{}
        raise AssertionError("unexpected URL")

    def extract(self,raw):
        return self.calendar_text if raw==b"%PDF-calendar" else self.program_text

    def test_budget_and_no_duplicate_requests(self):
        from hipica_documents import Documents
        d=Documents(self.request,self.extract)
        self.assertEqual(len(d.calendar(2026)),40)
        self.assertEqual(d.program("2026-12-08"),self.program_text)
        self.assertEqual(len(d.calendar(2026)),40)
        self.assertEqual(len(self.calls),4)

    def test_block_stops_entire_document_cycle(self):
        from hipica_documents import Documents
        calls=[]
        def denied(url):
            calls.append(url)
            return None,{"http":403}
        d=Documents(denied,self.extract)
        with self.assertRaises(ValueError):d.calendar(2026)
        with self.assertRaises(ValueError):d.program("2026-12-08")
        self.assertEqual(calls,[self.help])

    def test_missing_link_does_not_guess(self):
        from hipica_documents import Documents
        d=Documents(lambda url:(b"<html>not yet published</html>",{}),self.extract)
        with self.assertRaises(ValueError):d.calendar(2027)
        self.assertEqual(d.calls,[self.help])


class HipicaProtectedFetchTests(unittest.TestCase):
    def setUp(self):
        from tempfile import TemporaryDirectory
        from pathlib import Path
        from hipica_discovery import HELP
        self.tmp=TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path=Path(self.tmp.name)/"estado.json"
        self.path.write_text(json.dumps({"last":0,"until":0,"reservations_v2":[]}))
        self.t=100000.0
        self.events=[]
        self.help=HELP
        self.pdf="https://www.loteriasyapuestas.es/f/loterias/documentos/Apuestas_H%C3%ADpicas/calendarios/CALENDARIO_HIPICA_2026.pdf"
        self.responses=[(200,f'<a href="{self.pdf}">calendar</a>'.encode(),{}),(200,b"%PDF-calendar",{})]

    def sleep(self,n):self.t+=n

    def opener(self,req,timeout):
        self.events.append(("dispatch",req.full_url,self.t))
        status,body,headers=self.responses.pop(0)
        class Response:
            def __enter__(self):return self
            def __exit__(self,*args):pass
            def geturl(self):return req.full_url
            def read(self,n):return body[:n]
        r=Response();r.status=status;r.headers=headers
        return r

    def make(self,persist=None):
        from hipica_protected_fetch import ProtectedFetch
        return ProtectedFetch(self.path,lambda:self.events.append(("fresh",)),
            persist or (lambda msg:self.events.append((msg,json.loads(self.path.read_text())))),
            clock=lambda:self.t,sleep=self.sleep,opener=self.opener)

    def test_shared_budget_and_durable_reservations(self):
        f=self.make()
        with self.assertRaises(ValueError):f(self.pdf)
        self.assertEqual(self.events,[])
        self.assertEqual(f(self.help)[1]["http"],200)
        self.assertEqual(f(self.pdf)[0],b"%PDF-calendar")
        self.assertEqual([x[0] for x in self.events],["fresh","reserve horse document","dispatch","settle horse document"]*2)
        reserve=self.events[1][1]
        self.assertGreaterEqual(reserve["until"],100000+3600)
        final=json.loads(self.path.read_text())
        self.assertEqual(final["reservations_v2"],[100000,100008])
        self.assertEqual(final["until"],0)

    def test_block_applies_to_subsequent_v2_calls(self):
        from presupuesto_sondeo_v2 import SharedBudget
        self.responses=[(403,b"",{"Retry-After":"7200"})]
        f=self.make()
        self.assertIsNone(f(self.help)[0])
        self.assertEqual(f(self.help)[1]["attempts"],0)
        b=SharedBudget(self.path,lambda:self.t,self.sleep)
        self.assertEqual(b.reserve(),"circuit_open")
        self.assertEqual(b.control.state["until"],self.t+7200)

    def test_global_budget_prevents_dispatch(self):
        self.path.write_text(json.dumps({"last":99999,"until":0,"reservations_v2":list(range(99991,100000))}))
        f=self.make()
        self.assertEqual(f(self.help)[1]["state"],"global_budget_exhausted")
        self.assertEqual(self.events,[("fresh",)])

    def test_persistence_failure_prevents_network(self):
        def fail(msg):raise RuntimeError("push failed")
        f=self.make(fail)
        with self.assertRaises(RuntimeError):f(self.help)
        self.assertEqual(self.events,[("fresh",)])
        self.assertGreaterEqual(json.loads(self.path.read_text())["until"],self.t+3600)

    def test_no_external_host_or_result_endpoint(self):
        f=self.make()
        for u in ("https://evil.example/a.pdf","https://www.loteriasyapuestas.es/servicios/fechav3?game_id=LOTU","https://www.loteriasyapuestas.es:443/es/quintuple-plus/programa-favoritos-y-retirados"):
            with self.subTest(url=u),self.assertRaises(ValueError):f(u)
        self.assertEqual(self.events,[])


class JCEAuditTests(unittest.TestCase):
    def test_explicit_dead_heat_and_withdrawal(self):
        from hipica_jce_audit import parse_rank_rows
        rows=[["1","A","6","-"],["2","B","10","7"],["3 (EMP)","C","1","2"],["3 (EMP)","D","3","2"],["5","E","7","-"],["RET","F","2","-"]]
        r=parse_rank_rows(rows,[1,2,3,6,7,10])
        self.assertEqual(r["ties"],[{"rank":3,"dorsals":[1,3]}])
        self.assertEqual(r["withdrawn"],[2])
        self.assertFalse(r["needs_rule_review"])
        self.assertEqual(parse_rank_rows([*rows[:3],["3","D","3","2"],*rows[4:]],[1,2,3,6,7,10])["ties"],r["ties"])
        for bad in (rows[:3]+rows[4:], [*rows[:2],["3","C","1","2"],["3","D","3","2"],*rows[4:]]):
            with self.assertRaises(ValueError):parse_rank_rows(bad,[1,2,3,6,7,10])

    def test_historical_venue_heading_and_pending_races(self):
        from hipica_jce_audit import audit_jce
        html=jce_fixture([2,4,5,5,8],2,"San Sebastián","30/08/2026")
        self.assertEqual(len([v for v in audit_jce(html,"2026-08-30","San Sebastián").values() if v["status"]=="audited"]),5)
        with self.assertRaises(ValueError):audit_jce(html,"2026-08-30","Pineda")


class FBTVenueAuditTests(unittest.TestCase):
    def test_exact_venue_and_date_not_navigation(self):
        from hipica_fbt_audit import audit_fbt
        labels={"manacor":"Hipòdrom Manacor","mao":"Hipòdrom Municipal de Maó","torre_del_ram":"Hipòdrom Torre del Ram","sant_rafel":"Hipòdrom Sant Rafel","son_pardo":"Son Pardo"}
        for venue,label in labels.items():
            html=f"<nav>Son Pardo Manacor Maó Torre del Ram Sant Rafel</nav><p>Lista Carreras Jornada (12-11-2026) == {label} ==</p>"+fbt_fixture([1,2],{"D":[3]},[4],2)
            result=audit_fbt(html,"2026-11-12",venue,2,[1,2,3,4])
            self.assertEqual(result["status"],"roster_matched")
            self.assertEqual(result["result"]["withdrawn"],[4])
            self.assertFalse(result["certified_for_prizes"])
            self.assertEqual(audit_fbt(html,"2026-11-12",venue,2)["status"],"result_observed")
            for wrong in set(labels)-{venue}:
                with self.assertRaises(ValueError):audit_fbt(html,"2026-11-12",wrong,2)
            with self.assertRaises(ValueError):audit_fbt(html,"2026-11-13",venue,2)
            with self.assertRaises(ValueError):audit_fbt(html,"2026-11-12",venue,2,[1,2,3,4,5])


class FBTMappingTests(unittest.TestCase):
    def setUp(self):
        self.date="2026-11-12"
        self.program={i:{1:f"CABALLO A {i}",2:f"CABALLO B {i}",3:f"CABALLO C {i}"} for i in range(1,6)}
        self.rows=[{"date":self.date,"venue":"manacor","ordinal":i+2,
                    "horses":self.program[i],"result":{"participants":[1,2],"withdrawn":[3],"winners":[1],"second":[2]}} for i in range(1,6)]
    def test_exact_mapping_not_fixed_offset(self):
        from hipica_fbt_mapping import map_meeting
        r=map_meeting(self.program,list(reversed(self.rows)),self.date,"manacor",[1]*5,2)
        self.assertEqual([r[i]["ordinal"] for i in range(1,6)],[3,4,5,6,7])
    def test_reject_ambiguous_or_foreign_or_incomplete(self):
        from hipica_fbt_mapping import map_meeting
        cases=[self.rows[:-1],self.rows+[{**r,"ordinal":r["ordinal"]+10} for r in self.rows],
               [{**self.rows[0],"venue":"son_pardo"},*self.rows[1:]],
               [{**self.rows[0],"horses":{1:"Other",2:"Unknown",3:"Different"}},*self.rows[1:]]]
        for rows in cases:
            with self.subTest(rows=len(rows)),self.assertRaises(ValueError):
                map_meeting(self.program,rows,self.date,"manacor")
        with self.assertRaises(ValueError):
            map_meeting(self.program,self.rows,self.date,"manacor",[2]*5,2)
    def test_federation_identity_reader(self):
        from hipica_fbt_mapping import fbt_roster
        html=table([["Posición","Tiempo KM","Caballos","Conductor","Premio (€)","Dorsal"],[".1","-","HÉROE","-","-",1],["R","-","BRISA","-","-",2]])
        self.assertEqual(fbt_roster(html),{1:"heroe",2:"brisa"})

class FBTDiscoveryTests(unittest.TestCase):
    def setUp(self):
        self.date="2026-11-01"
        self.url="https://federaciobaleardetrot.com/verCarrera.php?idCarrera=156437&idTipo=3"
        self.html='<h2>Lista Carreras Jornada (01-11-2026)</h2> == Hipòdrom Manacor == <h1>2 - Premi EGO</h1><a href="/jornada.php?idPrograma=57507">01-11-2026</a><a href="/verCarrera.php?idCarrera=156423&amp;idTipo=1">1 Premi A 10:30 h.</a><a href="/verCarrera.php?idCarrera=156426&amp;idTipo=1">3 Premi C 11:20 h.</a>'
    def test_links_discover_nonsequential_ids(self):
        from hipica_fbt_discovery import discover_from_race
        r=discover_from_race(self.html,self.date,"manacor",self.url)
        self.assertEqual(r["meeting_id"],"57507")
        self.assertEqual(r["races"][2],self.url)
        self.assertEqual(r["races"][3],"https://federaciobaleardetrot.com/verCarrera.php?idCarrera=156426&idTipo=3")
        self.assertEqual(set(r["races"]),{1,2,3})
    def test_reject_foreign_date_venue_ambiguous_link_or_gap(self):
        from hipica_fbt_discovery import discover_from_race
        for html,date,venue in (
            (self.html,"2026-11-02","manacor"),
            (self.html,self.date,"son_pardo"),
            (self.html.replace("3 Premi C","4 Premi C"),self.date,"manacor"),
            (self.html+'<a href="/verCarrera.php?idCarrera=999&amp;idTipo=1">1 Premi A 10:30 h.</a>',self.date,"manacor"),
            (self.html.replace('href="/jornada.php','href="https://evil.example/jornada.php'),self.date,"manacor"),
        ):
            with self.subTest(date=date,venue=venue),self.assertRaises(ValueError):
                discover_from_race(html,date,venue,self.url)


class HipicaExceptionRulesTests(unittest.TestCase):
    def test_fifth_first_tie_reversible(self):
        from hipica_exception_rules import race_positions
        r=race_positions([1,2,3,4],[(1,[1,2,3]),(4,[4])],[],[],race=5,official_first=1,official_second=2)
        self.assertEqual(r["eligible_first"],[1,2,3])
        self.assertEqual(r["eligible_second"],[1,2,3])
        self.assertEqual({tuple(p) for p in r["eligible_pairs"]},{(1,2),(1,3),(2,1),(2,3),(3,1),(3,2)})
        self.assertFalse(r["certified_for_prizes"])
    def test_fifth_second_tie(self):
        from hipica_exception_rules import race_positions
        r=race_positions([1,2,3,4,5],[(1,[1]),(2,[2,3]),(4,[4])],[5],[],race=5,official_first=1,official_second=3)
        self.assertEqual(r["eligible_pairs"],[[1,2],[1,3]])
        self.assertEqual(r["withdrawn"],[5])
    def test_lototurf_and_other_races(self):
        from hipica_exception_rules import race_positions
        for game,race in (("LOTU",4),("QUPL",1)):
            r=race_positions([1,2,3,4],[(1,[2,3]),(3,[4])],[],[1],race=race,game=game,official_first=3)
            self.assertEqual(r["eligible_first"],[2,3])
            self.assertEqual(r["eligible_second"],[])
            self.assertIn(1,r["participants"])
    def test_incomplete_or_conflicting_official_result(self):
        from hipica_exception_rules import race_positions
        for groups,first,second in (
            ([(1,[1,2]),(3,[3])],1,3),
            ([(1,[1]),(2,[2]),(3,[3])],2,3),
            ([(1,[1]),(2,[2])],1,2),
        ):
            with self.assertRaises(ValueError):
                race_positions([1,2,3],groups,[],[],race=5,official_first=first,official_second=second)
    def test_suspension_requires_independent_evidence_and_never_certifies(self):
        from hipica_exception_rules import suspension_gate
        for notice,draw in ((False,False),(True,False),(False,True),(True,True)):
            r=suspension_gate(race=5,game="QUPL",official_first=1,official_second=2,notice_verified=notice,draw_verified=draw)
            self.assertEqual(r["status"],"pending_integration" if notice and draw else "pending_evidence")
            self.assertFalse(r["certified_for_prizes"])
            self.assertNotIn("participants",r)
        with self.assertRaises(ValueError):
            suspension_gate(race=5,game="QUPL",official_first=1,official_second=1)
        with self.assertRaises(ValueError):
            suspension_gate(race=4,game="LOTU",official_first=13)


class HipicaShadowPrizesTests(unittest.TestCase):
    def projection(self,race,game="QUPL",tie=False):
        from hipica_exception_rules import race_positions
        groups=[(1,[2,3]),(3,[1])] if tie else [(1,[2]),(2,[3]),(3,[1])]
        return race_positions([1,2,3,4,5],groups,[4],[5],race=race,game=game,official_first=2,official_second=3 if game=="QUPL" and race==5 else None)
    def test_quintuple_reversed_tie_and_retired(self):
        from hipica_shadow_prizes import quintuple_shadow
        records={i:self.projection(i,tie=i==5) for i in range(1,6)}
        for pair in ([2,3],[3,2],[4,2]):
            r=quintuple_shadow(records,[2,2,2,2,*pair])
            self.assertEqual(r["category_code"],2)
            self.assertFalse(r["certified_for_prizes"])
        r=quintuple_shadow(records,[2,2,2,2,2,1])
        self.assertEqual(r["category_code"],3)
    def test_disqualified_is_not_substituted_and_missing_is_pending(self):
        from hipica_shadow_prizes import quintuple_shadow,match_race
        records={i:self.projection(i) for i in range(1,6)}
        self.assertFalse(match_race(records[1],5)["first_hit"])
        self.assertEqual(match_race(records[1],4)["effective"],3)
        self.assertEqual(quintuple_shadow(records,[6,2,2,2,2,3])["state"],"review")
        self.assertEqual(quintuple_shadow({k:v for k,v in records.items() if k!=4},[2,2,2,2,2,3])["state"],"pending")
    def test_lototurf_tie_and_substitution(self):
        from hipica_shadow_prizes import lototurf_shadow
        rec=self.projection(4,game="LOTU",tie=True)
        for horse in (2,3,4):
            self.assertEqual(lototurf_shadow(rec,[1,2,3,4,5,6],[1,2,3,4,5,6],horse)["category_code"],1)
        self.assertEqual(lototurf_shadow(rec,[1,2,3,4,5,6],[1,2,3,4,5,6],5)["category_code"],2)
    def test_suspension_stays_pending(self):
        from hipica_exception_rules import suspension_gate
        from hipica_shadow_prizes import match_race
        self.assertEqual(match_race(suspension_gate(race=4,game="LOTU",official_first=2),2)["state"],"pending")


class JCEDocumentDiscoveryTests(unittest.TestCase):
    def setUp(self):
        self.date="2026-12-08"
        self.index='<a href="/jornada/jornada-pineda26/">08 de diciembre – R.C. Pineda</a><a href="/jornada/2a-jornada-otono26-gha/">13 de diciembre – G.H. Andalucía</a>'
        self.event=''.join(f'<a href="https://drive.google.com/file/d/{key}/view?usp=sharing">{label} PINEDA 08-12-2026</a>' for key,label in (("program123456","PARTICIPANTES DEFINITIVOS"),("minutes123456","ACTA COMISARIOS"),("annex12345678","ANEXO ACTA COMISARIOS")))
    def test_exact_published_event_and_documents(self):
        from hipica_jce_documents import event_link,document_links
        self.assertEqual(event_link(self.index,self.date,"pineda"),"https://jockey-club.es/jornada/jornada-pineda26/")
        d=document_links(self.event,self.date,"pineda")
        self.assertEqual(set(d),{"program","minutes","annex"})
        self.assertIn("id=minutes123456",d["minutes"])
        for date,venue in (("2026-12-09","pineda"),(self.date,"gha")):
            with self.assertRaises(ValueError):event_link(self.index,date,venue)
            with self.assertRaises(ValueError):document_links(self.event,date,venue)
    def test_reject_ambiguous_documents_and_foreign_host(self):
        from hipica_jce_documents import document_links
        duplicate='<a href="https://drive.google.com/file/d/other12345678/view">ACTA COMISARIOS PINEDA 08-12-2026</a>'
        for html in (self.event+duplicate,self.event.replace("drive.google.com","evil.example"),self.event.replace("ACTA COMISARIOS PINEDA","ACTA COMISARIOS OTRO")):
            with self.assertRaises(ValueError):document_links(html,self.date,"pineda")


class PinedaPDFTests(unittest.TestCase):
    def setUp(self):
        from pathlib import Path
        self.text=(Path(__file__).parent/"fixtures/pineda-program-20261208-layout.txt").read_text()
        self.date="2026-12-08"
        self.notice="respiratoria\" se autoriza la reürada del participante Ne7\nMUGUETAJARRA no permiüendo su parücipación en carreras"
    def test_real_program_and_notice_layout(self):
        from hipica_jce_partial_pdf import inspect_program_and_minutes
        result=inspect_program_and_minutes(self.text,self.notice,self.date,"pineda")
        self.assertEqual([len(result["program"][i]) for i in range(1,6)],[4,4,6,10,7])
        self.assertEqual(result["program"][2][2],"spirit boy")
        self.assertEqual(result["program"][5][3],"marie jane")
        self.assertEqual(result["withdrawals"],[{"race":4,"dorsal":7,"horse":"muguetajarra","status":"withdrawal_observed"}])
        self.assertFalse(result["complete"])
        self.assertFalse(result["certified_for_prizes"])
    def test_missing_or_conflicting_program_and_notice(self):
        from hipica_jce_partial_pdf import parse_program,withdrawal_observations
        p=parse_program(self.text,self.date,"pineda")
        self.assertEqual(withdrawal_observations("Se informa de una lesión.",p)["withdrawals"],[])
        self.assertFalse(withdrawal_observations("",p)["complete"])
        with self.assertRaises(ValueError):withdrawal_observations(self.notice.replace("Ne7","Ne6"),p)
        with self.assertRaises(ValueError):parse_program(self.text,self.date,"gha")
        with self.assertRaises(ValueError):parse_program(self.text,"2026-12-09","pineda")
        with self.assertRaises(ValueError):parse_program("\n".join(l for l in self.text.splitlines() if not l.startswith("7    MUGUETAJARRA")),self.date,"pineda")


class PinedaHorizontalTests(unittest.TestCase):
    def setUp(self):
        from pathlib import Path
        from hipica_jce_partial_pdf import parse_program
        root=Path(__file__).parent/"fixtures"
        self.tables=json.loads((root/"pineda-acta-tables-20261208.json").read_text())
        self.program=parse_program((root/"pineda-program-20261208-layout.txt").read_text(),"2026-12-08","pineda")
    def test_real_acta_five_tables(self):
        from hipica_jce_horizontal import parse_table
        pages=[2,3,4,5,8]
        expected=[[2,4,1,3],[3,4,1,2],[2,1,3,5,4,6],[3,2,9,5,10,1,8,4,6],[1,3,2,4,6,7,5]]
        for i,page in enumerate(pages,1):
            with self.subTest(race=i):
                r=parse_table(self.tables[str(page)],list(self.program[i]),[7] if i==4 else [],official_first=expected[i-1][0],official_second=3 if i==5 else None)
                self.assertEqual(r["order"],expected[i-1])
                self.assertEqual(r["ties"],[{"rank":3,"dorsals":[2,4]}] if i==5 else [])
                self.assertFalse(r["certified_for_prizes"])
    def test_conflicting_roster_winner_or_columns_rejected(self):
        from hipica_jce_horizontal import parse_table
        with self.assertRaises(ValueError):parse_table(self.tables["5"],list(self.program[4]),[],official_first=3)
        with self.assertRaises(ValueError):parse_table(self.tables["8"],list(self.program[5]),[],official_first=2,official_second=3)
        with self.assertRaises(ValueError):parse_table(self.tables["8"].replace("Empate",""),list(self.program[5]),[],official_first=1,official_second=3)
        with self.assertRaises(ValueError):parse_table(self.tables["2"]+"\n"+self.tables["2"],list(self.program[1]),[],official_first=2)


class PinedaPageBindingTests(unittest.TestCase):
    def setUp(self):
        from pathlib import Path
        root=Path(__file__).parent/"fixtures"
        self.program=(root/"pineda-program-20261208-layout.txt").read_text()
        self.tables=json.loads((root/"pineda-acta-tables-20261208.json").read_text())
        self.headers=["PREMIO REAL MAESTRANZA DE\nCARRERA: CABALLERIA DE SEVILLA Orden: 1e",
                      "PREMIO EXCMO. AYUNTAMIENTO DE SEVILLA",
                      "PREMIO EL CORTE INGLES",
                      "PREMIO FUNDACION CAJA RURAL\nCARRERA: DEL SUR",
                      "PREMIO CRUZCAMPO"]
        self.pages=[h+"\nPREMIOS\n"+self.tables[str(p)] for h,p in zip(self.headers,[2,3,4,5,8])]
        self.pages[3]+="\nse autoriza la reürada del participante Ne7 MUGUETAJARRA"
        self.games=json.loads(HISTORY.read_text())["games"]
    def test_bind_by_title_not_page_number_or_winner(self):
        from hipica_jce_page_binding import candidate
        pages=[self.pages[4],"control administrativo",self.pages[0],self.pages[2],self.pages[1],self.pages[3]]
        r=candidate("2026-12-08","pineda",self.program,"\f".join(pages),
                    {"annex":self.headers[3]+"\nINCIDENCIAS Y PROPUESTAS"},self.games)
        self.assertEqual({i:v["page"] for i,v in r["candidates"].items()},{1:3,2:5,3:4,4:6,5:1})
        self.assertEqual(r["candidates"][5]["ties"],[{"rank":3,"dorsals":[2,4]}])
        self.assertEqual(r["annexes"],[{"document":"annex","races":[4],"status":"review_required"}])
        self.assertNotIn("final",r)
        self.assertFalse(r["certified_for_prizes"])
    def test_duplicate_missing_or_unknown_pages_are_not_final(self):
        from hipica_jce_page_binding import bind_pages,titles,inspect_annexes
        expected=titles(self.program)
        for pages in (self.pages[:-1],self.pages+[self.pages[0]],["sin título\n"+p.split("\nPREMIOS\n")[1] for p in self.pages]):
            with self.assertRaises(ValueError):bind_pages("\f".join(pages),expected)
        with self.assertRaises(ValueError):inspect_annexes({"annex":"documento sin carrera"},expected)


    def test_document_candidate_in_cycle_never_completes_meeting(self):
        from hipica_jce_page_binding import candidate
        from hipica_shadow_cycle import cycle,official_adapter
        from copy import deepcopy
        date="2026-12-08"
        record=candidate(date,"pineda",self.program,"\f".join(self.pages),
                         {"annex":self.headers[3]},self.games)
        archive=json.loads((ROOT/"resultados/hipica-complementaria.json").read_text())
        baseline=deepcopy(archive)
        def fallback(d,v,g):
            self.assertEqual((d,v),(date,"pineda"))
            return record
        def adapter(d,route,g,t):
            return official_adapter(d,route,g,t,{},None,lambda u:None,document_candidate=fallback)
        q,e,events=cycle({}, {date:{"jornada":76,"status":"provisional"}}, self.games,archive,
                         "2026-12-09T22:00:00+01:00",date,
                         lambda d:"PROGRAMA DE CARRERAS\n8 de diciembre de 2026\nPINEDA\nLOTOTURF QUÍNTUPLE PLUS",adapter)
        self.assertEqual(q[date]["status"],"awaiting_evidence")
        self.assertEqual(q[date]["documentary_candidate"]["races"],[1,2,3,4,5])
        self.assertFalse(q[date]["documentary_candidate"]["certified_for_prizes"])
        self.assertIn("next_attempt",q[date])
        self.assertEqual(e,baseline)
        self.assertEqual(events[-1]["status"],"ocr_review_required")


    def test_missing_ocr_titles_use_only_bounded_independent_rosters(self):
        from hipica_jce_page_binding import candidate,bind_pages,titles
        from hipica_jce_partial_pdf import parse_program,withdrawal_observations
        pages=self.pages.copy()
        # Real extracted headers of race 2 and 4 were absent/truncated.
        pages[1]=pages[1].replace(self.headers[1],"")
        pages[3]=pages[3].replace(self.headers[3],"DEL SUR.")
        pages=[pages[0],pages[1],pages[2],pages[3],"incidencias sin tabla","otra declaración",pages[4]]
        text="\f".join(pages)
        r=candidate("2026-12-08","pineda",self.program,text,{"annex":self.headers[3]},self.games)
        self.assertEqual({i:v["binding"] for i,v in r["candidates"].items()},{1:"title",2:"bounded_roster_gap",3:"title",4:"bounded_roster_gap",5:"title"})
        self.assertEqual(r["candidates"][4]["page"],4)
        self.assertFalse(r["complete"])
        self.assertNotIn("final",r)
        p=parse_program(self.program,"2026-12-08","pineda")
        retired=withdrawal_observations(text,p)["withdrawals"]
        for bad in ([pages[0],pages[1],pages[1],*pages[2:]],
                    [pages[1],pages[0],*pages[2:]],
                    [pages[0],pages[1],pages[3],pages[4],pages[5],pages[6]]):
            with self.assertRaises(ValueError):
                bind_pages("\f".join(bad),titles(self.program),p,retired)


    def test_real_calendar_and_document_candidate_end_to_end(self):
        from pathlib import Path
        from hipica_discovery import parse_calendar_rows
        from hipica_jce_page_binding import candidate
        from hipica_shadow_cycle import cycle,official_adapter
        from hipica_queue import due,save,load,refresh
        from copy import deepcopy
        from tempfile import TemporaryDirectory
        dates=parse_calendar_rows((Path(__file__).parent/"fixtures/hipica-calendar-2026-reference.txt").read_text(),2026)
        self.assertEqual(len(dates),80)
        self.assertEqual(dates["2026-12-08"]["jornada"],76)
        self.assertEqual(dates["2026-12-30"]["jornada"],80)
        date="2026-12-08"
        record=candidate(date,"pineda",self.program,"\f".join(self.pages),
                         {"annex":self.headers[3]},self.games)
        archive=json.loads((ROOT/"resultados/hipica-complementaria.json").read_text())
        baseline=deepcopy(archive)
        requests=[]
        def program(d):
            requests.append(d)
            if d!=date:raise ValueError("future program not yet cached")
            return "PROGRAMA DE CARRERAS\n8 de diciembre de 2026\nHipódromo de Pineda\nLOTOTURF QUÍNTUPLE PLUS"
        def adapter(d,route,g,t):
            return official_adapter(d,route,g,t,{},None,lambda u:None,document_candidate=lambda d,v,g:record)
        q,e,events=cycle({},dates,self.games,archive,"2026-12-09T22:00:00+01:00","2026-12-06",program,adapter)
        self.assertEqual(requests,[date])
        self.assertEqual(q["2026-12-06"]["status"],"complete")
        self.assertEqual(q[date]["status"],"awaiting_evidence")
        self.assertEqual(q["2026-12-13"]["status"],"scheduled")
        self.assertEqual([d for d in q if d>date],["2026-12-13","2026-12-20","2026-12-27","2026-12-30"])
        self.assertEqual(e,baseline)
        with TemporaryDirectory() as tmp:
            file=Path(tmp)/"hipica-cola-sombra.json"
            save(file,q)
            q2=refresh(load(file),dates,self.games,archive,"2026-12-10","2026-12-06")
            jobs=due(q2,"2026-12-10T09:00:00+01:00")
            self.assertEqual([j["date"] for j in jobs],["2026-12-13",date])
            self.assertEqual(q2[date]["documentary_candidate"]["races"],[1,2,3,4,5])
            self.assertFalse(q2[date]["documentary_candidate"]["certified_for_prizes"])


class SELAERealProgramTests(unittest.TestCase):
    def setUp(self):
        # Structural regression from the actual 13 December program text:
        # graphical logos are absent and some race headings follow rows.
        table="Nº CABALLO EDAD KG JINETE CUADRA ENTRENADOR CAJÓN Ult. Actuaciones"
        self.text="PROGRAMA DE CARRERAS\n13 de diciembre de 2026\nGran Hipódromo de Andalucía\n1ª CARRERA Premio Dos Hermanas al día\n"+table+"\n"
        for i in range(2,6):
            self.text+=f"10 EJEMPLO (IRE) {i}ª CARRERA Premio Ejemplo\n{table}\n"
        self.text+="SUBDIRECCIÓN DE COMUNICACIÓN\n"
    def test_graphical_logos_and_header_only_venue(self):
        from hipica_discovery import route_program
        result=route_program(self.text.replace("Premio Ejemplo","Premio Pineda"),"2026-12-13")
        self.assertEqual(result["venue"],"gha")
        self.assertEqual(result["sources"],["jce","gha_pdf"])
        self.assertFalse(result["result_certified"])
    def test_missing_table_duplicate_race_wrong_date_or_ambiguous_venue(self):
        from hipica_discovery import route_program
        for bad in (self.text.replace("Nº CABALLO","Nº POTRO",1),
                    self.text.replace("3ª CARRERA","2ª CARRERA"),
                    self.text.replace("13 de diciembre","12 de diciembre"),
                    self.text.replace("Gran Hipódromo de Andalucía","Gran Hipódromo de Andalucía y Pineda"),
                    self.text.replace("SUBDIRECCIÓN DE COMUNICACIÓN",""),
                    "\n".join(self.text.splitlines()[:3])):
            with self.subTest(bad=bad[:100]),self.assertRaises(ValueError):
                route_program(bad,"2026-12-13")


class HipicaPilotTests(unittest.TestCase):
    def test_planner_uses_real_calendar_and_never_fetches_without_official_draw(self):
        from hipica_pilot import run,TZ
        from hipica_discovery import parse_calendar_rows
        from pathlib import Path
        calendar=parse_calendar_rows((Path(__file__).parent/"fixtures/hipica-calendar-2026-reference.txt").read_text(),2026)
        program="PROGRAMA DE CARRERAS\n13 de diciembre de 2026\nGran Hipódromo de Andalucía\nLOTOTURF QUÍNTUPLE PLUS"
        def forbidden(url):
            raise AssertionError("no fetch before official draw")
        for live in (False,True):
            q,r=run(ROOT,calendar,program,dt.datetime(2026,12,10,17,0,tzinfo=TZ),live=live,fetcher=forbidden)
            self.assertEqual(q["2026-12-13"]["route"]["venue"],"gha")
            self.assertEqual(q["2026-12-13"]["status"],"scheduled")
            self.assertEqual(r["state"],"awaiting_official_history")
            self.assertEqual(r["selae_requests"],0)
            self.assertFalse(r["results_published"])
            self.assertEqual(q["2026-12-08"]["status"],"awaiting_program")


    def test_pilot_recovery_windows(self):
        from hipica_pilot import live_window
        for stamp in ("2026-12-13T16:43:00+01:00","2026-12-13T19:37:00+01:00","2026-12-13T23:43:00+01:00","2026-12-14T08:43:00+01:00","2026-12-15T10:43:00+01:00"):
            self.assertTrue(live_window(dt.datetime.fromisoformat(stamp)),stamp)
        for stamp in ("2026-12-12T20:43:00+01:00","2026-12-13T08:43:00+01:00","2026-12-14T12:43:00+01:00","2026-12-14T00:10:00+01:00","2026-12-16T20:43:00+01:00","2027-12-13T20:43:00+01:00"):
            self.assertFalse(live_window(dt.datetime.fromisoformat(stamp)),stamp)

    def test_fingerprint_changes_with_results_and_archive(self):
        from hipica_pilot import fingerprint,TARGET
        games={"QUPL":{TARGET:{"result":{"races":[1,2,3,4,5]}}},"LOTU":{}}
        original=fingerprint(games,{})
        self.assertNotEqual(original,fingerprint(games,{"final":{"4":{"withdrawn":[7]}}}))
        games["QUPL"][TARGET]["result"]["races"][4]=6
        self.assertNotEqual(original,fingerprint(games,{}))
        self.assertEqual(fingerprint(games,{}),fingerprint({"LOTU":{},"QUPL":games["QUPL"]},{}))

if __name__=="__main__":
    unittest.main()
