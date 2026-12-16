"""Replay of two historically validated mappings with reconstructed HTML.
The raw live source bodies are not retained; this is integration, not live certification.
"""
import json
import unittest
from copy import deepcopy
from actualizar_evidencia_hipica import OUT,HISTORY,CONFIG
from hipica_cache_plan import accept_program,not_modified,plan
from hipica_universal_shadow import map_jce,map_fbt,collect,compare_revision
from test_hipica_cache_plan import FIX
from test_hipica_jce_universal import JCEUniversalTests
from test_hipica_fbt_universal import FBTUniversalTests
from test_hipica_asignacion_galope import html_fixture
from test_hipica_asignacion_programa import MEETING

GAMES=json.loads(HISTORY.read_text())["games"]
ARCHIVE=json.loads(OUT.read_text())
CONFIG_DATA=json.loads(CONFIG.read_text())

def jce_page():
    # Build complete race headers using the already validated program metadata.
    return html_fixture()+JCEUniversalTests().fixture("2026-12-13",2,{"programs":{},"final":ARCHIVE["2026-12-13"]["final"]})

def fbt_sources():
    date="2026-11-12"
    catalog={"events":[{"date":date,"venue":"Son Pardo","venue_id":1,"meeting_id":57496}],"unresolved":[]}
    html='<h2>FILTRO CARRERAS 2026 - MESES - == Hipòdrom Son Pardo ==</h2>12-11-2026<table>'
    for r in MEETING["races"]:
        html+=f'<tr><td>{r["ordinal"]} {r["time"]}h</td><td><a href="verCarrera.php?idCarrera={r["id"]}&amp;idTipo=3">{r["title"]}</a></td><td></td></tr>'
    html+="</table>"
    pages={}
    old=ARCHIVE[date]
    f=FBTUniversalTests()
    for i,ident in enumerate(CONFIG_DATA[date]["race_ids"],1):
        p=old["programs"][str(i)]
        v=old["final"][str(i)]
        rows=[["."+str(j),"-","Horse","-","-",n] for j,n in enumerate(v["order"],1)]
        rows += [["R","-","Horse","-","-",n] for n in v["withdrawn"]]
        rows += [["A","-","Horse","-","-",n] for n in v["unclassified"]]
        pages[ident]={"program":f.fixture([[n,"","","Horse"] for n in p],race=ident,ordinal=i+1),
                      "result":f.fixture(rows,3,race=ident,ordinal=i+1)}
    return catalog,html,pages

class ShadowTests(unittest.TestCase):
    def entry(self,date):
        return accept_program(None,FIX[date]["metadata"],date+"T09:00:00+01:00",etag='"test"')
    def assert_archive(self,c,date):
        self.assertEqual(c["status"],"shadow_candidate")
        self.assertFalse(c["publishable"])
        self.assertFalse(c["certified_for_prizes"])
        self.assertEqual(c["jornada"],ARCHIVE[date]["jornada"])
        for i in range(1,6):
            self.assertEqual(c["programs"][i],ARCHIVE[date]["programs"][str(i)])
            for k in ("order","participants","withdrawn","unclassified","winners","second"):
                self.assertEqual(c["results"][i][k],ARCHIVE[date]["final"][str(i)][k])
    def test_jce_complete_cycle(self):
        date="2026-12-13";now=date+"T15:00:00+01:00"
        page=jce_page();e=self.entry(date)
        self.assertEqual(plan(e,GAMES,date+"T09:05:00+01:00")["action"],"discover_mapping")
        e=map_jce(e,page)
        self.assertEqual(plan(e,GAMES,now)["action"],"refresh_program")
        e=not_modified(e,now)
        _,pending=collect(e,{},now,jce_html=page)
        self.assertEqual(pending["status"],"pending")
        finished,c=collect(e,GAMES,now,jce_html=page)
        self.assert_archive(c,date)
        self.assertEqual(plan(finished,GAMES,now)["action"],"none")
    def test_fbt_complete_cycle_and_version(self):
        date="2026-11-12";now=date+"T22:00:00+01:00"
        catalog,html,pages=fbt_sources()
        e=map_fbt(self.entry(date),catalog,html,57496)
        # 200 unchanged preserves race ids; new program version invalidates them.
        e=accept_program(e,e["metadata"],now)
        finished,c=collect(e,GAMES,now,fbt_pages=pages)
        self.assert_archive(c,date)
        self.assertEqual(finished["status"],"shadow_complete")
        new=deepcopy(e["metadata"]);new["sha256"]="a"*64
        revised=accept_program(e,new,now)
        self.assertNotIn("fbt_race_ids",revised)
        self.assertEqual(plan(revised,GAMES,now)["action"],"discover_mapping")
    def test_incomplete_and_conflicting_sources(self):
        date="2026-11-12";now=date+"T22:00:00+01:00"
        catalog,html,pages=fbt_sources()
        e=not_modified(map_fbt(self.entry(date),catalog,html,57496),now)
        ident=CONFIG_DATA[date]["race_ids"][0]
        bad=deepcopy(pages);bad.pop(ident)
        waiting,c=collect(e,GAMES,now,fbt_pages=bad)
        self.assertEqual(c["status"],"pending")
        self.assertNotIn("results",c)
        self.assertEqual(plan(waiting,GAMES,date+"T22:05:00+01:00")["action"],"none")
        bad=deepcopy(pages);bad[ident]["result"]=bad[ident]["result"].replace("idPrograma=57496","idPrograma=57497")
        _,c=collect(e,GAMES,now,fbt_pages=bad)
        self.assertEqual(c["status"],"pending")
        catalog["events"].append(dict(catalog["events"][0],meeting_id=57497))
        with self.assertRaises(ValueError):map_fbt(self.entry(date),catalog,html,57496)
    def test_revision_requires_review(self):
        date="2026-12-13";now=date+"T15:00:00+01:00"
        page=jce_page();e=not_modified(map_jce(self.entry(date),page),now)
        _,c=collect(e,GAMES,now,jce_html=page)
        self.assertEqual(compare_revision(c,deepcopy(c))["status"],"unchanged")
        changed=deepcopy(c);changed["results"][1]["withdrawn"]=[]
        self.assertEqual(compare_revision(c,changed),{"status":"review","changed":["results"],"publishable":False})

if __name__=="__main__":unittest.main()
