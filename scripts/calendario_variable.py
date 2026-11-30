"""Experimental persistent calendar for four variable games; offline only."""
import datetime as dt
import json
import os
import re
from pathlib import Path
from calendario_deportivo import candidate,confirm,reconcile,due,TZ

HORSES={'LOTU','QUPL'}
ALL=HORSES|{'LAQU','QGOL'}

def horse(payload,game,day,observed_at):
    if game not in HORSES or observed_at.tzinfo is None:raise ValueError('juego o reloj invalido')
    d=dt.date.fromisoformat(day)
    if not isinstance(payload,list):raise ValueError('respuesta no lista')
    rows=[r for r in payload if isinstance(r,dict) and r.get('game_id')==game and str(r.get('fecha_sorteo',''))[:10]==day]
    if len(rows)!=1:raise ValueError('sorteo no identificado univocamente')
    raw=rows[0]; ident=str(raw.get('id_sorteo',''))
    if not re.fullmatch(r'\d{6,20}',ident):raise ValueError('identificador invalido')
    # No infer race times from midnight placeholder. Provisional conservative slot.
    slot=dt.datetime.combine(d,dt.time(20),TZ)
    return {'game_id':game,'fecha_sorteo':day,'id_sorteo':ident,'inicio':day,'fin':day,
            'estado':'fecha_confirmada','fuente_confirmacion':'fechav3',
            'confirmado_en':observed_at.isoformat(),'consulta_desde':slot.isoformat(),
            'horario_provisional':True,'apto_para_restringir_sondeo':False}

def merge_horse(rows,new):
    old=list(rows)
    for r in old:
        if r['game_id']!=new['game_id']:continue
        if r.get('id_sorteo')==new['id_sorteo'] and r.get('fecha_sorteo')!=new['fecha_sorteo']:return old,'confirmar_modificacion'
        if r.get('fecha_sorteo')==new['fecha_sorteo'] and r.get('id_sorteo')!=new['id_sorteo']:return old,'confirmar_modificacion'
    return sorted([r for r in old if (r['game_id'],r.get('id_sorteo'))!=(new['game_id'],new['id_sorteo'])]+[new],key=lambda r:(r['inicio'],r['game_id'])),'candidatos'

def validate(rows):
    if not isinstance(rows,list):raise ValueError('registro no lista')
    seen=set()
    for r in rows:
        g=r['game_id']
        if g not in ALL or r.get('apto_para_restringir_sondeo') is not False:raise ValueError('registro invalido')
        a,b=map(dt.date.fromisoformat,(r['inicio'],r['fin']))
        if not 0<=(b-a).days<=6:raise ValueError('intervalo invalido')
        status=r['estado']
        allowed={'fecha_confirmada'} if g in HORSES else {'por_confirmar','horarios_confirmados'}
        if status not in allowed:raise ValueError('estado invalido')
        if status!='por_confirmar':
            d=dt.date.fromisoformat(r['fecha_sorteo'])
            if not a<=d<=b or not re.fullmatch(r'\d{6,20}',str(r['id_sorteo'])):raise ValueError('confirmacion invalida')
            for k in ('consulta_desde','confirmado_en'):
                if dt.datetime.fromisoformat(r[k]).tzinfo is None:raise ValueError('fecha sin zona')
        key=(g,r.get('id_sorteo') or (r.get('jornada'),r['inicio']))
        if key in seen:raise ValueError('duplicado')
        seen.add(key)
    return rows

def save(path,rows):
    path=Path(path);validate(rows);path.parent.mkdir(parents=True,exist_ok=True)
    tmp=path.with_suffix('.tmp')
    tmp.write_text(json.dumps({'version':1,'jornadas':rows},ensure_ascii=False,indent=2,sort_keys=True)+'\n')
    os.replace(tmp,path)

def load(path):
    path=Path(path)
    if not path.exists():return []
    raw=json.loads(path.read_text())
    if raw.get('version')!=1:raise ValueError('version desconocida')
    return validate(raw['jornadas'])

def due_all(rows,now,history):
    validate(rows)
    result=set(due([r for r in rows if r['game_id'] not in HORSES],now,history))
    for r in rows:
        if r['game_id'] not in HORSES:continue
        if now>=dt.datetime.fromisoformat(r['consulta_desde']) and r['fecha_sorteo'] not in history.get(r['game_id'],{}):
            result.add((r['game_id'],r['fecha_sorteo']))
    return sorted(result)
