"""Read-only integration with real historical files and shared HTTP state.
Never makes network requests or changes production planning.
"""
import datetime as dt
import json
from pathlib import Path
from calendario_variable import load, TZ
from planificador_variable_simulado import proposal
from sondeo_nocturno_selectivo import plan,complete,VARIABLE,MAX_REQUESTS

def read_attempts(path):
    raw=json.loads(Path(path).read_text()) if Path(path).exists() else {}
    result={}
    for g,dates in raw.items():
        if g not in VARIABLE:raise ValueError('juego invalido')
        for d,t in dates.items():
            dt.date.fromisoformat(d)
            stamp=dt.datetime.fromisoformat(t)
            if stamp.tzinfo is None:raise ValueError('intento sin zona')
            result[g,d]=stamp
    return result

def historical_state(history):
    grouped={};invalid=set()
    for g in VARIABLE:
        for p in (history/g).glob('*/actual.json'):
            try:
                x=json.loads(p.read_text());d=str(x['fecha_sorteo'])[:10]
                dt.date.fromisoformat(d)
                grouped.setdefault((g,d),[]).append(x)
            except (OSError,ValueError,TypeError,KeyError):
                invalid.add(g)
    completed={k for k,items in grouped.items() if len(items)==1 and complete(items[0],k[0]) and k[0] not in invalid}
    incomplete=set(grouped)-completed
    return completed,incomplete,invalid

def shadow(history,calendar,pending_path,http_path,attempts_path,now):
    history=Path(history)
    pending=json.loads(Path(pending_path).read_text()) if Path(pending_path).exists() else {}
    night=20<=now.hour<23 or (now.hour==23 and now.minute<=15)
    baseline={(g,str(d)) for g,d in plan(history,now.date(),pending)} if night else set()
    report={'fecha':now.isoformat(),'produccion':sorted(baseline),'ejecucion_real':False,'incidencias':[]}
    try:
        if not Path(calendar).exists():raise ValueError('calendario ausente')
        rows=load(calendar);attempts=read_attempts(attempts_path)
        http=json.loads(Path(http_path).read_text()) if Path(http_path).exists() else {}
        blocked=dt.datetime.fromtimestamp(float(http.get('until',0)),TZ)
        completed,incomplete,invalid=historical_state(history)
        confirmed={(r['game_id'],r['fecha_sorteo']) for r in rows if r['estado']!='por_confirmar'}
        protected=incomplete|{(g,d) for g,dates in pending.items() if g in VARIABLE for d in dates}
        protected-=completed
        # An unknown date can return no draw early and publish later.
        # Maintain the current checks until a separate coverage proof exists.
        unknown={k for k in baseline if k[0] in VARIABLE and (k not in confirmed or k[0] in invalid)}
        fixed={k for k in baseline if k[0] not in VARIABLE}
        scheduled={k for k,s in proposal(rows,now,completed,attempts,blocked)}
        # Keep protected dates in baseline; add confirmed due dates outside night.
        candidate=fixed|unknown|(protected&baseline)|scheduled
        if now<blocked:candidate=set()
        ordered=sorted(candidate,key=lambda k:(k[1]==str(now.date()),k[1],k[0]))
        report.update(simulado=ordered[:MAX_REQUESTS],diferidos=ordered[MAX_REQUESTS:],
                      protegidos=sorted(protected),sin_cobertura=sorted(unknown),
                      bloqueo_hasta=blocked.isoformat(),bloqueado=now<blocked,
                      omitiria=sorted(baseline-candidate),anadiria=sorted(candidate-baseline))
    except (OSError,ValueError,TypeError,KeyError,OverflowError) as e:
        report.update(simulado=sorted(baseline),incidencias=[str(e)],omitiria=[],anadiria=[])
    return report
