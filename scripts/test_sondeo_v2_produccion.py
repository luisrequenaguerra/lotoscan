"""Offline production integration: local temporary Git remote, fake HTTP only."""
import datetime as dt
import io
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from produccion_sondeo_v2 import make_plan,run_cycle,STATE,LEDGER,LEGACY
from planificador_sondeo_v2 import TZ
from publicacion_sondeo_v2 import HISTORY,INTERFACE,read
from transaccion_sondeo_v2 import git

ROOT=Path(__file__).resolve().parents[1]
# Use a synthetic next draw relative to the current archived data, not a
# historical date that may already have been published on main.
LATEST=max(read(ROOT/INTERFACE)["games"]["BONO"])
DAY=(dt.date.fromisoformat(LATEST)+dt.timedelta(days=1)).isoformat()
NOW=dt.datetime.combine(dt.date.fromisoformat(DAY),dt.time(22,7),TZ)

class Response:
    status=200
    headers={}
    def __init__(self,body):self.body=body
    def __enter__(self):return self
    def __exit__(self,*args):pass
    def read(self,n):return self.body[:n]

class Production(unittest.TestCase):
    def setUp(self):
        for name in ("socket.socket","socket.create_connection","socket.getaddrinfo"):
            guard=patch(name,side_effect=AssertionError("network forbidden"))
            guard.start();self.addCleanup(guard.stop)
    def test_planner(self):
        _,_,work=self.local_repo()
        p,expected,done=make_plan(work,NOW)
        self.assertIn(("BONO",DAY),p["targets"])
        self.assertTrue(done.isdisjoint(p["targets"]))
        self.assertLessEqual(len(p["targets"]),9)
        self.assertFalse(any(g in ("LAQU","QGOL","LOTU","QUPL") and d<DAY and (g,d) not in expected for g,d in p["targets"]))
        p,_,_=make_plan(work,NOW.replace(hour=12))
        # A confirmed sports recovery may be due outside the general window.
        self.assertTrue(all(g in ("LAQU","QGOL") for g,d in p["targets"]))
        self.assertEqual(p["fallback"],[])
    def local_repo(self):
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup)
        base=Path(tmp.name)
        remote=base/"remote.git";work=base/"work"
        subprocess.run(["git","clone","--quiet","--bare","--no-local",str(ROOT),str(remote)],check=True)
        git(remote,"update-ref","refs/heads/main",git(ROOT,"rev-parse","HEAD"))
        subprocess.run(["git","clone","--quiet","--branch","main",str(remote),str(work)],check=True)
        git(work,"config","user.name","Offline test")
        git(work,"config","user.email","offline@invalid.example")
        # Reset only the synthetic test's local control state and target.
        # Main may already contain a real attempt later than the fake clock.
        (work/STATE).write_text(json.dumps({"last":0,"until":0,"reservations_v2":[]}))
        ledger=read(work/LEDGER)
        ledger["records"]=[r for r in ledger["records"] if (r["game"],r["date"])!=("BONO",DAY)]
        (work/LEDGER).write_text(json.dumps(ledger,ensure_ascii=False))
        git(work,"add","--",str(STATE),str(LEDGER))
        git(work,"commit","-m","Isolate synthetic test clock and draw")
        git(work,"push","origin","HEAD:main")
        return base,remote,work
    def test_real_path_mocked(self):
        base,remote,work=self.local_repo()
        before=read(work/INTERFACE)
        item=read(work/HISTORY/"BONO"/before["games"]["BONO"][LATEST]["draw"]["id_sorteo"]/"actual.json")
        item["fecha_sorteo"]=DAY+" 21:30:00";item["id_sorteo"]="9999999900"
        calls=[]
        clock=[NOW.timestamp()]
        def opener(request,timeout):
            calls.append(request.full_url)
            durable=json.loads(git(remote,"show","main:"+str(STATE)))
            self.assertGreater(durable["until"],clock[0])
            self.assertIn("fecha_sorteo="+DAY.replace("-",""),request.full_url)
            return Response(json.dumps([item]).encode())
        def sleep(n):clock[0]+=n
        report=run_cycle(work,base/"out",at=NOW,clock=lambda:clock[0],sleep=sleep,opener=opener,limit=1)
        self.assertEqual(len(calls),1)
        self.assertTrue(report["published"])
        after=read(work/INTERFACE)
        self.assertIn(DAY,after["games"]["BONO"])
        for g,days in before["games"].items():
            for d,entry in days.items():self.assertEqual(after["games"][g][d],entry)
        self.assertEqual(git(remote,"rev-parse","main"),git(work,"rev-parse","HEAD"))
        self.assertTrue(report["draws"][0]["source"]["live_verified"])
        self.assertEqual(git(work,"status","--porcelain"),"")
    def test_settlement_timeout_retries_without_second_selae_request(self):
        from persistencia_git_v2 import push_confirmed,remote_git
        base,remote,work=self.local_repo()
        before=read(work/INTERFACE)
        item=read(work/HISTORY/"BONO"/before["games"]["BONO"][LATEST]["draw"]["id_sorteo"]/"actual.json")
        item["fecha_sorteo"]=DAY+" 21:30:00";item["id_sorteo"]="9999999900"
        calls=[];settlements=[];clock=[NOW.timestamp()]
        def opener(request,timeout):
            calls.append(request.full_url)
            durable=json.loads(git(remote,"show","main:"+str(STATE)))
            self.assertGreater(durable["until"],clock[0])
            return Response(json.dumps([item]).encode())
        def remote_run(root,*args):
            if args[0]=="push" and "settle HTTP request" in git(root,"log","-1","--format=%s"):
                settlements.append(git(root,"rev-parse","HEAD"))
                if len(settlements)==1:
                    raise subprocess.TimeoutExpired("git push",30)
            return remote_git(root,*args)
        def push(root):
            return push_confirmed(root,run=remote_run,sleep=lambda n:None)
        with patch("produccion_sondeo_v2.push_confirmed",side_effect=push):
            report=run_cycle(work,base/"out",at=NOW,clock=lambda:clock[0],sleep=lambda n:None,opener=opener,limit=1)
        self.assertEqual(len(calls),1)
        self.assertEqual(len(settlements),2)
        self.assertEqual(settlements[0],settlements[1])
        self.assertTrue(report["published"])
        self.assertTrue(report["rows"][0]["settlement_persisted"])
        self.assertNotIn("reservation_previous_until",read(work/STATE))
        self.assertEqual(read(work/STATE),json.loads(git(remote,"show","main:"+str(STATE))))

    def test_morning_sports_response_reused_without_result_publication(self):
        from calendario_deportivo_json import official_row
        from calendario_deportivo_v2 import CALENDAR
        from actualizar_resultados_130 import write_json
        from pendientes_sondeo_v2 import load,save
        from planificador_sondeo_v2 import migrate
        base,remote,work=self.local_repo()
        before=read(work/INTERFACE)
        # Independent synthetic football round beyond archived results.
        day=max(DAY,(dt.date.fromisoformat(max(before['games']['LAQU']))+dt.timedelta(days=1)).isoformat())
        morning=dt.datetime.combine(dt.date.fromisoformat(day)+dt.timedelta(days=1),dt.time(8),TZ)
        item=read(ROOT/'tests/fixtures/calendario_deportivo_fechav3_20261130.json')['responses']['LAQU'][0]
        season_year=dt.date.fromisoformat(day).year-(dt.date.fromisoformat(day).month<7)
        season=f'{season_year}-{season_year+1}'
        item.update(fecha_sorteo=day+' 00:00:00',temporada=season,jornada=90,id_sorteo='9999999988')
        for i,m in enumerate(item['partidos']):
            m['fecha']=(dt.date.fromisoformat(day)+dt.timedelta(days=1)).strftime('%Y/%m/%d')+' 21:00:00' if i else None
        # The fixture has no complete scrutiny; ensure the result stays pending.
        item['escrutinio']=[]
        body=json.dumps([item]).encode()
        old=official_row('LAQU',{'date':day,'jornada':90,'temporada':season},body,morning-dt.timedelta(days=1))
        write_json(work/CALENDAR,{'version':1,'jornadas':[old],'mantenimiento':{'modo':'json'}})
        records=load(work/LEDGER)
        k=('LAQU',day);row=migrate({'LAQU':[day]})[k]
        row.update(evidence=['observed_response'],status='incomplete',observed_id='9999999988')
        records[k]=row;save(work/LEDGER,records)
        git(work,'add','--',str(CALENDAR),str(LEDGER))
        git(work,'commit','-m','Prepare synthetic active football round')
        git(work,'push','origin','HEAD:main')
        calls=[];clock=[morning.timestamp()]
        def opener(request,timeout):
            calls.append(request.full_url);self.assertIn('game_id=LAQU',request.full_url)
            return Response(body)
        def sports_only(*args,**kw):
            p,expected,done=make_plan(*args,**kw)
            self.assertIn(k,p['targets']+p['deferred'])
            p['targets']=[k];p['fallback']=[]
            return p,expected,done
        with patch('produccion_sondeo_v2.make_plan',side_effect=sports_only):
            report=run_cycle(work,base/'shared',at=morning,clock=lambda:clock[0],
                             sleep=lambda n:None,opener=opener)
        self.assertEqual(len(calls),1)
        self.assertFalse(report['published']);self.assertTrue(report['rows'][0]['calendar_reused'])
        new=read(work/CALENDAR)['jornadas'][0]
        self.assertEqual(new['confirmado_en'],morning.isoformat())
        self.assertEqual(new['estado'],'por_confirmar')
        self.assertEqual(read(work/INTERFACE),before)
        self.assertEqual(read(work/CALENDAR),json.loads(git(remote,'show','main:'+str(CALENDAR))))
        self.assertEqual(git(work,'status','--porcelain'),'')
    def test_night_sports_fallback_corrects_provisional_date_without_extra_http(self):
        from calendario_deportivo_json import season_of,known_identity
        from calendario_deportivo_v2 import CALENDAR
        from actualizar_resultados_130 import write_json
        from pendientes_sondeo_v2 import load,save
        from planificador_sondeo_v2 import migrate
        base,remote,work=self.local_repo()
        before=read(work/INTERFACE)
        day=max(DAY,(dt.date.fromisoformat(max(before["games"]["QGOL"]))+dt.timedelta(days=1)).isoformat())
        actual=dt.date.fromisoformat(day)
        at=dt.datetime.combine(actual,dt.time(20),TZ)
        wrong=(actual+dt.timedelta(days=1)).isoformat()
        season=season_of(actual)
        item=read(ROOT/"tests/fixtures/quinigol_fechav3_20261226.json")[0]
        item.update(fecha_sorteo=day+" 00:00:00",temporada=season,jornada="90",id_sorteo="9999999989")
        for m in item["partidos"]:
            if m.get("fecha"):m["fecha"]=actual.strftime("%Y/%m/%d")+" 18:30:00"
        body=json.dumps([item]).encode()
        hint={"game_id":"QGOL","jornada":90,"temporada":season,"inicio":wrong,"fin":wrong,
              "estado":"por_confirmar","fuente":"avance_html_el_teso","apto_para_restringir_sondeo":False}
        write_json(work/CALENDAR,{"version":1,"jornadas":[hint],"mantenimiento":{"modo":"json"}})
        records=load(work/LEDGER)
        k=("QGOL",day)
        row=migrate({"QGOL":[day]})[k]
        row.update(evidence=["daily_fallback"],status="incomplete")
        records[k]=row;save(work/LEDGER,records)
        git(work,"add","--",str(CALENDAR),str(LEDGER))
        git(work,"commit","-m","Prepare synthetic provisional wrong date")
        git(work,"push","origin","HEAD:main")
        calls=[]
        def opener(request,timeout):
            calls.append(request.full_url)
            self.assertIn("game_id=QGOL&fecha_sorteo="+day.replace("-",""),request.full_url)
            return Response(body)
        def sports_only(*args,**kw):
            p,expected,done=make_plan(*args,**kw)
            self.assertIn(k,p["targets"]+p["deferred"])
            self.assertNotIn(k,expected)
            p["targets"]=[k];p["fallback"]=[k]
            return p,expected,done
        with patch("produccion_sondeo_v2.make_plan",side_effect=sports_only):
            report=run_cycle(work,base/"reconcile",at=at,clock=lambda:at.timestamp(),
                             sleep=lambda n:None,opener=opener)
        self.assertEqual(len(calls),1);self.assertEqual(report["real_http"],1)
        self.assertFalse(report["published"]);self.assertTrue(report["rows"][0]["calendar_reused"])
        new=read(work/CALENDAR)["jornadas"][0]
        self.assertTrue(known_identity(new));self.assertEqual(new["fecha_sorteo"],day)
        self.assertEqual(new["id_sorteo"],"9999999989");self.assertEqual(new["fin"],day)
        self.assertEqual(new["estado"],"por_confirmar");self.assertNotIn("consulta_desde",new)
        self.assertEqual(read(work/INTERFACE),before)
        self.assertEqual(read(work/CALENDAR),json.loads(git(remote,"show","main:"+str(CALENDAR))))
        self.assertEqual(git(work,"status","--porcelain"),"")

    def test_403_stops_and_persists(self):
        base,remote,work=self.local_repo()
        before=read(work/INTERFACE);calls=[];clock=[NOW.timestamp()]
        def opener(request,timeout):
            calls.append(request.full_url)
            raise HTTPError(request.full_url,403,"Forbidden",{"Retry-After":"7200"},io.BytesIO(b""))
        def sleep(n):clock[0]+=n
        report=run_cycle(work,base/"out",at=NOW,clock=lambda:clock[0],sleep=sleep,opener=opener)
        self.assertEqual(len(calls),1);self.assertEqual(report["state"],"access_denied")
        self.assertFalse(report["published"]);self.assertEqual(read(work/INTERFACE),before)
        self.assertGreaterEqual(read(work/STATE)["until"],clock[0]+7200)
        self.assertEqual(read(work/STATE),json.loads(git(remote,"show","main:"+str(STATE))))
        blocked=run_cycle(work,base/"out2",at=NOW+dt.timedelta(minutes=30),clock=lambda:clock[0]+1800,sleep=sleep,opener=opener,force=True)
        self.assertEqual(blocked["real_http"],0);self.assertEqual(len(calls),1)
    def test_plan_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            report=run_cycle(ROOT,Path(tmp)/"out",at=NOW,plan_only=True,
                             opener=lambda *a,**k:self.fail("unexpected HTTP"))
            self.assertEqual(report["real_http"],0)
            self.assertFalse(report["published"])

if __name__=="__main__":unittest.main()
