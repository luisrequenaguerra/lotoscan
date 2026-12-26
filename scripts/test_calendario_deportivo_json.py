import datetime as dt
import copy
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from calendario_deportivo_json import parse_hints, official_row, source_url, STATE, known_identity, reuse_morning_observation, publish_hints, reconcile_provisional_observation, reuse_sports_observation
from calendario_deportivo_v2 import maintenance, CALENDAR, suppress_fallback
from calendario_deportivo import TZ
from preparar_calendario_inicial import seed
from actualizar_resultados_130 import write_json

ROOT=Path(__file__).resolve().parents[1]
FIX=json.loads((ROOT/'tests/fixtures/calendario_deportivo_fechav3_20261130.json').read_text())
AT=dt.datetime(2026,12,1,11,0,tzinfo=TZ)
def hint(game,day='2026-12-02',n=None):
    return {'date':day,'temporada':'2026-2027','jornada':n if n else (26 if game=='LAQU' else 28)}
def payload(game):
    return copy.deepcopy(FIX['responses'][game])
def raw(game):return json.dumps(payload(game)).encode()
def html(game):
    first=26 if game=='LAQU' else 28
    return ('<table><tr><th>Jornada</th><th>Fecha</th><th>Día</th><th>Competición</th></tr>'+
        ''.join(f'<tr><td><strong>{first+i}</strong></td><td>{day}/12/2026</td><td>X</td><td>Liga</td></tr>' for i,day in enumerate(('02','06','09','13','16','20','27')))+'</table>').encode()
class JSONCalendar(unittest.TestCase):
    def test_html_hints_and_season(self):
        rows=parse_hints(html('LAQU'),'2026-2027')
        self.assertEqual(len(rows),7)
        self.assertEqual(parse_hints(html('LAQU').decode().encode('cp1252'),'2026-2027'),rows)
        self.assertEqual(rows[0],hint('LAQU'))
        self.assertIn('calendario-quiniela-2026-2027.htm',source_url('LAQU','2026-2027'))
        with self.assertRaises(ValueError):parse_hints(html('LAQU'),'2027-2028')
        with self.assertRaises(ValueError):parse_hints(html('LAQU').replace(b'>27<',b'>26<',1),'2026-2027')
        with self.assertRaises(ValueError):parse_hints(b'<html>Access denied</html>','2026-2027')
    def test_complete_real_fixture(self):
        for game in ('LAQU','QGOL'):
            r=official_row(game,hint(game),raw(game),AT)
            self.assertTrue(known_identity(r))
            self.assertEqual(r['estado'],'horarios_confirmados')
            self.assertEqual(r['equipos'],[{'local':x['local'],'visitante':x['visitante']} for x in payload(game)[0]['partidos']])
            self.assertFalse(r['apto_para_restringir_sondeo'])
        self.assertEqual(official_row('LAQU',hint('LAQU'),raw('LAQU'),AT)['consulta_desde'],'2026-12-03T23:30:00+01:00')
    def test_partial_and_changed_identity(self):
        data=payload('LAQU');del data[0]['partidos'][0]['fecha']
        r=official_row('LAQU',hint('LAQU'),json.dumps(data).encode(),AT)
        self.assertTrue(known_identity(r));self.assertEqual(r['estado'],'por_confirmar');self.assertNotIn('consulta_desde',r)
        self.assertEqual(r['horarios_informados'],14)
        full=official_row('LAQU',hint('LAQU'),raw('LAQU'),AT)
        self.assertEqual(official_row('LAQU',hint('LAQU'),json.dumps(data).encode(),AT,full),full)
        data[0]['id_sorteo']='1330406999'
        with self.assertRaises(ValueError):official_row('LAQU',hint('LAQU'),json.dumps(data).encode(),AT,r)
    def test_shared_morning_observation_avoids_two_requests(self):
        morning=dt.datetime(2026,12,3,8,0,tzinfo=TZ)
        rows=[]
        for game in ('LAQU','QGOL'):
            item=payload(game)
            del item[0]['partidos'][0]['fecha']
            r=official_row(game,hint(game),json.dumps(item).encode(),AT)
            r['fin']='2026-12-03'
            rows.append(r)
        data={'version':1,'jornadas':rows,'mantenimiento':{'modo':'json'}}
        before=copy.deepcopy(data)
        for game in ('LAQU','QGOL'):
            item=payload(game);del item[0]['partidos'][0]['fecha']
            data=reuse_morning_observation(data,game,'2026-12-02',json.dumps(item).encode(),morning)
            self.assertIsNotNone(data)
        self.assertEqual(before['jornadas'],rows)
        self.assertTrue(all(r['confirmado_en'].startswith('2026-12-03') for r in data['jornadas']))
        self.assertTrue(all(r['estado']=='por_confirmar' and not r['apto_para_restringir_sondeo'] for r in data['jornadas']))
        with tempfile.TemporaryDirectory() as tmp,patch('produccion_sondeo_v2.persist_control'):
            root=Path(tmp);write_json(root/CALENDAR,data)
            calls=[]
            def fetch(endpoint,intent):
                intent();calls.append(endpoint)
                return b'"No hay registros"',{'http':200,'attempts':1}
            maintenance(root,morning+dt.timedelta(minutes=15),fetch,lambda g,s:(html(g),{'http':200,'attempts':1}))
            self.assertEqual(len(calls),4)  # available budget redirected to future rounds
            self.assertTrue(all(not x.endswith('20261202') for x in calls))
    def test_reuse_rejects_bad_identity_time_or_inactive_round(self):
        morning=dt.datetime(2026,12,3,8,0,tzinfo=TZ)
        item=payload('LAQU');del item[0]['partidos'][0]['fecha']
        body=json.dumps(item).encode()
        old=official_row('LAQU',hint('LAQU'),body,AT)
        old['fin']='2026-12-03'
        data={'version':1,'jornadas':[old],'mantenimiento':{'modo':'json'}}
        before=copy.deepcopy(data)
        for t in (morning.replace(hour=7),morning.replace(hour=11),morning+dt.timedelta(days=1)):
            self.assertIsNone(reuse_morning_observation(data,'LAQU','2026-12-02',body,t))
        for bad in (b'[]',raw('QGOL'),b'not json'):
            self.assertIsNone(reuse_morning_observation(data,'LAQU','2026-12-02',bad,morning))
        item[0]['id_sorteo']='1330406999'
        self.assertIsNone(reuse_morning_observation(data,'LAQU','2026-12-02',json.dumps(item).encode(),morning))
        self.assertEqual(data,before)
        new=reuse_morning_observation(data,'LAQU','2026-12-02',body,morning)
        self.assertIsNone(reuse_morning_observation(new,'LAQU','2026-12-02',body,morning+dt.timedelta(minutes=5)))
    def provisional(self,game,day,n,season="2026-2027"):
        return {"game_id":game,"jornada":n,"temporada":season,"inicio":day,"fin":day,
                "estado":"por_confirmar","fuente":"avance_html_el_teso","apto_para_restringir_sondeo":False}

    def test_reconcile_real_quinigol_j34_at_night(self):
        from hashlib import sha256
        body=(ROOT/"tests/fixtures/quinigol_fechav3_20261226.json").read_bytes()
        self.assertEqual(sha256(body).hexdigest(),"aaee98e5bce413778eaaa72ae511ebc4d7f7011884b77dfb40a073e66f3ae7a8")
        old=self.provisional("QGOL","2026-12-27",34)
        other=self.provisional("LAQU","2026-12-27",32)
        data={"version":1,"jornadas":[old,other],"mantenimiento":{"modo":"json"}}
        before=copy.deepcopy(data)
        at=dt.datetime(2026,12,26,20,0,42,tzinfo=TZ)
        new=reuse_sports_observation(data,"QGOL","2026-12-26",body,at)
        self.assertIsNotNone(new);self.assertEqual(data,before)
        self.assertIn(other,new["jornadas"])
        row=next(r for r in new["jornadas"] if r["game_id"]=="QGOL")
        self.assertTrue(known_identity(row));self.assertEqual(row["id_sorteo"],"1332807087")
        self.assertEqual((row["inicio"],row["fin"],row["fecha_sorteo"]),("2026-12-26",)*3)
        self.assertEqual(row["horarios_informados"],1);self.assertEqual(len(row["equipos"]),6)
        self.assertEqual(row["estado"],"por_confirmar");self.assertNotIn("consulta_desde",row)
        self.assertFalse(row["apto_para_restringir_sondeo"])
        hints=[hint("QGOL","2026-12-27",34),hint("QGOL","2027-01-03",35)]
        after=publish_hints(new["jornadas"],"QGOL",hints,at,set())
        self.assertEqual([r for r in after if r["game_id"]=="QGOL" and r["jornada"]==34],[row])
        self.assertIsNone(reuse_sports_observation(new,"QGOL","2026-12-26",body,at))

    def test_reconcile_both_games_same_or_changed_date(self):
        for game in ("LAQU","QGOL"):
            n=hint(game)["jornada"]
            for provisional_day in ("2026-12-02","2026-12-03","2026-12-01"):
                with self.subTest(game=game,provisional_day=provisional_day):
                    old=self.provisional(game,provisional_day,n)
                    data={"version":1,"jornadas":[old],"mantenimiento":{"modo":"json"}}
                    new=reconcile_provisional_observation(data,game,"2026-12-02",raw(game),AT)
                    self.assertIsNotNone(new)
                    self.assertEqual(new["jornadas"],[official_row(game,hint(game),raw(game),AT)])
                    self.assertEqual(data["jornadas"],[old])

    def test_reconcile_rejects_conflicting_or_unverified_identity(self):
        game="LAQU";day="2026-12-02";n=hint(game)["jornada"]
        old=self.provisional(game,"2026-12-03",n)
        data={"version":1,"jornadas":[old],"mantenimiento":{"modo":"json"}}
        official=official_row(game,hint(game),raw(game),AT)
        conflicts=[
            [],[old,copy.deepcopy(old)],[official],[old,official],
            [old,self.provisional(game,day,n+1)],
            [old,{**self.provisional(game,"2026-12-04",n),"temporada":None}],
            [{**old,"id_sorteo":"1330406999"}],
            [{**old,"fuente":"avance_pdf"}],
            [{**old,"temporada":"2025-2026"}],
        ]
        for rows in conflicts:
            self.assertIsNone(reconcile_provisional_observation({**data,"jornadas":rows},game,day,raw(game),AT))
        for field,value in (("jornada","99"),("jornada",True),("fecha_sorteo","2026-12-03"),
                            ("temporada","2025-2026"),("id_sorteo","bad"),("game_id","QGOL"),("partidos",[])):
            x=payload(game);x[0][field]=value
            self.assertIsNone(reconcile_provisional_observation(data,game,day,json.dumps(x).encode(),AT))
        for body in (b'[]',b'{}',b'not json',json.dumps(payload(game)*2).encode()):
            self.assertIsNone(reconcile_provisional_observation(data,game,day,body,AT))
        self.assertIsNone(reconcile_provisional_observation({**data,"mantenimiento":{"modo":"pdf"}},game,day,raw(game),AT))
        self.assertIsNone(reconcile_provisional_observation(data,game,day,raw(game),AT.replace(tzinfo=None)))
        self.assertEqual(data["jornadas"],[old])

    def test_bad_payloads(self):
        for x in ([],[payload('LAQU')[0]]*2,'No hay registros',payload('QGOL')):
            with self.assertRaises(ValueError):official_row('LAQU',hint('LAQU'),json.dumps(x).encode(),AT)
        for field,value in (('jornada','99'),('fecha_sorteo','2026-12-03'),('temporada','2025-2026')):
            x=payload('LAQU');x[0][field]=value
            with self.assertRaises(ValueError):official_row('LAQU',hint('LAQU'),json.dumps(x).encode(),AT)
        x=payload('LAQU');x[0]['partidos'].pop()
        with self.assertRaises(ValueError):official_row('LAQU',hint('LAQU'),json.dumps(x).encode(),AT)
    def test_cycle_caps_intent_and_preservation(self):
        with tempfile.TemporaryDirectory() as tmp,patch('produccion_sondeo_v2.persist_control'):
            root=Path(tmp);data={'version':1,'jornadas':[],'mantenimiento':{}}
            write_json(root/CALENDAR,data)
            calls=[];sources=[]
            def discover(game,season):
                sources.append(game)
                state=json.loads((root/STATE).read_text());self.assertEqual(state['sources'][game]['attempt'],'2026-12-01')
                return html(game),{'http':200,'attempts':1}
            def fetch(endpoint,intent):
                self.assertIn('/servicios/fechav3?',endpoint);intent()
                game='LAQU' if 'LAQU' in endpoint else 'QGOL'
                day=endpoint[-8:];key=game+':'+day[:4]+'-'+day[4:6]+'-'+day[6:]
                self.assertEqual(json.loads((root/STATE).read_text())['attempts'][key],'2026-12-01')
                calls.append(key)
                return (raw(game) if day=='20261202' else b'"No hay registros"'),{'http':200,'attempts':1}
            events=maintenance(root,AT,fetch,discover)
            self.assertEqual(len(calls),4);self.assertEqual(len(sources),2)
            result=json.loads((root/CALENDAR).read_text())
            self.assertEqual(len(result['jornadas']),6)
            self.assertEqual(sum(known_identity(r) for r in result['jornadas']),2)
            self.assertEqual(sum(r.get('fuente')=='avance_html_el_teso' for r in result['jornadas']),4)
            self.assertFalse(suppress_fallback(result,'LAQU','2026-12-02'))
            self.assertEqual(maintenance(root,AT+dt.timedelta(hours=1),fetch,discover),[])
            self.assertEqual(len(calls),4);self.assertEqual(len(sources),2)
            self.assertEqual(result,json.loads((root/CALENDAR).read_text()))
    def test_access_denied_stops_all_official_requests(self):
        with tempfile.TemporaryDirectory() as tmp,patch('produccion_sondeo_v2.persist_control'):
            root=Path(tmp);write_json(root/CALENDAR,{'version':1,'jornadas':[],'mantenimiento':{}})
            calls=[]
            def fetch(endpoint,intent):
                intent();calls.append(endpoint);return None,{'http':403,'attempts':1}
            maintenance(root,AT,fetch,lambda g,s:(html(g),{'http':200,'attempts':1}))
            self.assertEqual(len(calls),1)
            rows=json.loads((root/CALENDAR).read_text())['jornadas']
            self.assertEqual(len(rows),3)
            self.assertTrue(all(r['estado']=='por_confirmar' and not known_identity(r) and not r['apto_para_restringir_sondeo'] for r in rows))
    def test_provisional_rounds_roll_forward_without_authorizing_queries(self):
        from calendario_variable import due_all
        from planificador_sondeo_v2 import plan
        official=official_row('LAQU',hint('LAQU'),raw('LAQU'),AT)
        hints=parse_hints(html('LAQU'),'2026-2027')
        rows=publish_hints([official],'LAQU',hints,AT,set())
        self.assertEqual(len(rows),3)
        self.assertIn(official,rows)
        pending=[r for r in rows if r.get('fuente')=='avance_html_el_teso']
        self.assertEqual([r['jornada'] for r in pending],[27,28])
        for r in pending:
            self.assertFalse(known_identity(r))
            self.assertFalse(r['apto_para_restringir_sondeo'])
            self.assertNotIn('id_sorteo',r)
            self.assertNotIn('equipos',r)
            self.assertNotIn('consulta_desde',r)
        self.assertEqual(due_all(pending,AT+dt.timedelta(days=12),{}),[])
        self.assertEqual(publish_hints(rows,'LAQU',hints,AT,set()),rows)
        later=publish_hints(rows,'LAQU',hints,AT+dt.timedelta(days=8),{('LAQU','2026-2027',28)})
        self.assertIn(official,later)
        self.assertEqual([r['jornada'] for r in later if r.get('fuente')=='avance_html_el_teso'],[29,30])
        # Exact identity replaces the provisional hint without leaving duplicates.
        just_hint=publish_hints([],'LAQU',hints,AT,set())[0]
        self.assertEqual(official_row('LAQU',hint('LAQU'),raw('LAQU'),AT,just_hint),official)

    def test_bad_hint_never_calls_selae(self):
        with tempfile.TemporaryDirectory() as tmp,patch('produccion_sondeo_v2.persist_control'):
            root=Path(tmp);write_json(root/CALENDAR,{'version':1,'jornadas':[],'mantenimiento':{}})
            events=maintenance(root,AT,lambda *a:self.fail('unexpected official call'),lambda g,s:(b'<html>error</html>',{'http':200,'attempts':1}))
            self.assertEqual([x['state'] for x in events],['invalid_hints','invalid_hints'])
    def test_existing_pilot_is_not_repeated(self):
        with tempfile.TemporaryDirectory() as tmp,patch('produccion_sondeo_v2.persist_control'):
            root=Path(tmp)
            data={'version':1,'jornadas':[],'mantenimiento':{'json_diagnostico':{'run_id':49770676371,'fecha':'2026-12-16'}}}
            write_json(root/CALENDAR,data)
            maintenance(root,dt.datetime(2026,12,16,12,tzinfo=TZ),lambda *a:self.fail('repeat of pilot'),lambda g,s:(html(g),{'http':200,'attempts':1}))
            self.assertEqual(len(json.loads((root/STATE).read_text())['attempts']),6)
if __name__=='__main__':unittest.main()
