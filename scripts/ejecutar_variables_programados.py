"""Candidate executor. Explicit injected transport, validator and publisher.
No CLI, network or production activation at import. Existing nightly fallback remains.
"""
import datetime as dt
import json
from pathlib import Path
from actualizar_resultados_130 import candidates
from calendario_variable import load,TZ
from planificador_variable_simulado import proposal
from integracion_calendario_sombra import read_attempts
from registro_intentos_variable import record_report
from mantener_calendario_variable import url

def execute(calendar,attempts_path,now,transport,is_published,validate_result,publish,budget=3):
    if now.tzinfo is None or not 1<=budget<=3:raise ValueError('reloj o presupuesto invalido')
    if not Path(calendar).exists():return {'consultas':[],'estado':'sin_calendario'}
    rows=load(calendar)
    attempts=read_attempts(attempts_path)
    confirmed=[r for r in rows if r['estado']!='por_confirmar']
    bykey={}
    for r in confirmed:
        key=r['game_id'],r['fecha_sorteo']
        if key in bykey:raise ValueError('fecha ambigua')
        bykey[key]=r
    completed={key for key,r in bykey.items() if is_published(r)}
    planned=proposal(rows,now,completed,attempts)
    report={'consultas':[],'diferidos':[k for k,s in planned[budget:]],'estado':'ok'}
    for (g,date),slot in planned[:budget]:
        r=bykey[g,date]
        day=dt.date.fromisoformat(date)
        if day>now.astimezone(TZ).date():continue
        raw,meta=transport(url('fechav3',game_id=g,fecha_sorteo=day.strftime('%Y%m%d')))
        entry={'game_id':g,'fecha':date,**meta,'estado':'pendiente'}
        report['consultas'].append(entry)
        # Persist immediately even if validation/publication subsequently fails.
        record_report(attempts_path,{'consultas':[entry]})
        if raw is None:
            entry['estado']='error_red';report['estado']='detenido';break
        found,status=candidates(raw,g,day)
        if len(found)!=1 or str(found[0]['id_sorteo'])!=r['id_sorteo']:
            entry['estado']='identidad_no_confirmada';continue
        item=found[0]
        if not validate_result(item,g):
            entry['estado']='incompleto';continue
        publish(item,g)
        entry['estado']='publicado' if is_published(r) else 'pendiente_publicacion'
    return report
