"""Offline comparison, using the exact frozen production plan() and complete().
Synthetic publication times, no HTTP calls. Counts logical requests, not redirects.
"""
import ast
import datetime as dt
import json
import tempfile
from pathlib import Path
from test_calendario_variable import allrows
from planificador_variable_simulado import proposal,record,TZ

ROOT=Path(__file__).resolve().parents[1]
src=ast.parse((ROOT/'tests/fixtures/sondeo_produccion_20261130.py').read_text())
names={'FIXED','VARIABLE','GAMES','LOOKBACK','MAX_REQUESTS'}
nodes=[n for n in src.body if (isinstance(n,ast.FunctionDef) and n.name in {'plan','complete','set_pending'}) or (isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id in names for t in n.targets))]
ns={'dt':dt,'json':json}
exec(compile(ast.Module(body=nodes,type_ignores=[]),'production-plan','exec'),ns)
plan,complete,set_pending=ns['plan'],ns['complete'],ns['set_pending']
FIXED,VARIABLE=ns['FIXED'],ns['VARIABLE']
START=dt.date(2026,12,1)
DAYS=7
def stamp(day,h,m=0):return dt.datetime.combine(day,dt.time(h,m),TZ)

def scenario(unexpected=False,late=False):
    rows=allrows()
    # First four confirmed games only; later OCR candidates deliberately
    # excluded from savings because their schedules are not confirmed.
    releases={(r['game_id'],dt.date.fromisoformat(r['fecha_sorteo'])):dt.datetime.fromisoformat(r['consulta_desde'])+dt.timedelta(minutes=60 if not late else 180) for r in rows}
    if unexpected:releases[('LOTU',START+dt.timedelta(days=3))]=stamp(START+dt.timedelta(days=3),20,20)
    for i in range(-7,DAYS):
        day=START+dt.timedelta(days=i)
        for g,weekdays in FIXED.items():
            if day.weekday() in weekdays:releases[g,day]=stamp(day,21,0)
    def publish(history,g,day):
        p=history/g/day.isoformat()/'actual.json';p.parent.mkdir(parents=True,exist_ok=True)
        p.write_text(json.dumps({'fecha_sorteo':str(day),'combinacion':'simulada','escrutinio':[{}],'escrutinioElige8':[{}]}))
    report={}
    for mode in ('actual','propuesto'):
        with tempfile.TemporaryDirectory() as d:
            history=Path(d);pending={};attempts={};completed=set();daily={};published={};counts={'fijos':0,'variables':0,'calendario':0}
            for (g,day),when in releases.items():
                if day<START:publish(history,g,day)
            for i in range(DAYS):
                day=START+dt.timedelta(days=i);daily[str(day)]=0
                for minute in range(7,1440,30):
                    now=stamp(day,minute//60,minute%60)
                    night=20<=now.hour<23 or (now.hour==23 and now.minute<=15)
                    base=plan(history,day,pending) if night else []
                    if mode=='actual':
                        targets=base[:ns['MAX_REQUESTS']]
                    else:
                        # Conservative fallback: one daily check per variable
                        # game for dates not confirmed by the calendar.
                        # Pending identified draws always retain recovery.
                        known={(r['game_id'],dt.date.fromisoformat(r['fecha_sorteo'])) for r in rows}
                        scheduled={(g,dt.date.fromisoformat(s)) for (g,s),slot in proposal(rows,now,completed,attempts)}
                        fallback={(g,d) for g,d in base if g in VARIABLE and (g,d) not in known and (d<day or now.hour==20 and now.minute==7 or str(d) in pending.get(g,[]))}
                        fixed={(g,d) for g,d in base if g in FIXED}
                        targets=sorted(fixed|fallback|scheduled,key=lambda x:(x[1]==day,x[1],x[0]))[:ns['MAX_REQUESTS']]
                    for g,date in targets:
                        key=g,date;when=releases.get(key)
                        counts['variables' if g in VARIABLE else 'fijos']+=1;daily[str(day)]+=1
                        if when is not None and now>=when:
                            publish(history,g,date);published[key]=now
                            set_pending(pending,g,date,False)
                            if mode=='propuesto':record((g,str(date)),now,'published_complete',attempts,completed)
                        elif when is not None:
                            set_pending(pending,g,date,True)
                            if mode=='propuesto':record((g,str(date)),now,'partial',attempts,completed)
                        else:
                            set_pending(pending,g,date,False)
            # One weekly PDF, four football confirmations (two rounds),
            # two horse discovery calls and two horse confirmations.
            if mode=='propuesto':counts['calendario']=9
            missed=[f'{g}:{day}' for (g,day),when in releases.items() if day>=START and when<stamp(START+dt.timedelta(days=DAYS),0) and (g,day) not in published]
            report[mode]={'consultas':counts,'total':sum(counts.values()),'diarias_resultados':daily,'no_recuperados':sorted(missed)}
    return report

if __name__=='__main__':
    results={name:scenario(**args) for name,args in [('normal',{}),('retrasado',{'late':True}),('inesperado',{'unexpected':True})]}
    for name,r in results.items():
        a,b=r['actual'],r['propuesto']
        r['ahorro_semanal']=a['total']-b['total']
        r['ahorro_pct']=round(100*(a['total']-b['total'])/a['total'],1)
        r['proyeccion_30_dias']={m:round(r[m]['total']*30/7,1) for m in ('actual','propuesto')}
        # No regression permitted against actual baseline.
        assert set(b['no_recuperados'])<=set(a['no_recuperados']), (name,r)
    print(json.dumps(results,ensure_ascii=False,indent=2))
