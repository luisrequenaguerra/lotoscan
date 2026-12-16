"""Registro experimental. No cambia el sondeo de produccion ni consulta la red."""
import datetime as dt
import re
from zoneinfo import ZoneInfo
TZ=ZoneInfo('Europe/Madrid')
GAMES={'LAQU':15,'QGOL':6}

def candidate(row):
    g=row['game_id']
    if g not in GAMES or not 1<=row['jornada']<=99:raise ValueError('jornada invalida')
    start,end=map(dt.date.fromisoformat,(row['inicio'],row['fin']))
    if not 0<=(end-start).days<=6:raise ValueError('intervalo invalido')
    return {**row,'estado':'por_confirmar','fuente':'avance_pdf','apto_para_restringir_sondeo':False}

def ordered_teams(matches, game):
    """Preserve provider order; never reconstruct teams from scores or dates."""
    if game not in GAMES or not isinstance(matches,list) or len(matches)!=GAMES[game]:
        raise ValueError('partidos incompletos')
    teams=[];seen=set()
    for m in matches:
        if not isinstance(m,dict):raise ValueError('partido invalido')
        pair=(m.get('local'),m.get('visitante'))
        if not all(isinstance(n,str) and n.strip() and len(n)<=120 for n in pair) or pair[0]==pair[1] or pair in seen:
            raise ValueError('equipos invalidos')
        seen.add(pair);teams.append({'local':pair[0],'visitante':pair[1]})
    return teams

def confirm(row,payload,requested_date,observed_at):
    """Match game, season, jornada, exact requested date and complete match schedule."""
    g=row['game_id']; day=dt.date.fromisoformat(requested_date)
    if not dt.date.fromisoformat(row['inicio'])<=day<=dt.date.fromisoformat(row['fin']):raise ValueError('fecha fuera de intervalo')
    if not isinstance(payload,list):raise ValueError('respuesta no lista')
    expected=[x for x in payload if isinstance(x,dict) and x.get('game_id')==g and str(x.get('jornada'))==str(row['jornada']) and str(x.get('fecha_sorteo',''))[:10]==requested_date]
    if len(expected)!=1:raise ValueError('jornada no identificada univocamente')
    item=expected[0]; ident=str(item.get('id_sorteo',''))
    if not re.fullmatch(r'\d{6,20}',ident):raise ValueError('identificador invalido')
    season=item.get('temporada')
    if not re.fullmatch(r'20\d{2}-20\d{2}',str(season)):raise ValueError('temporada no identificada')
    y,z=map(int,season.split('-'))
    if z!=y+1 or day.year not in (y,z):raise ValueError('temporada incompatible')
    if row.get('temporada') and season!=row['temporada']:raise ValueError('temporada distinta')
    if row.get('id_sorteo') and ident!=row['id_sorteo']:raise ValueError('identificador modificado')
    matches=item.get('partidos')
    if not isinstance(matches,list) or len(matches)!=GAMES[g]:raise ValueError('partidos incompletos')
    times=[]; pairs=set()
    for m in matches:
        pair=(m.get('local'),m.get('visitante'))
        if not all(isinstance(n,str) and n.strip() for n in pair) or pair in pairs:raise ValueError('partido invalido')
        pairs.add(pair)
        t=dt.datetime.strptime(m['fecha'].replace('\\/','/'),'%Y/%m/%d %H:%M:%S').replace(tzinfo=TZ)
        times.append(t)
    latest=max(times)
    # A match may be earlier than the printed interval; trust official kickoff.
    # This is an estimate, never a statement that the match has finished.
    earliest=latest+dt.timedelta(minutes=150)
    if observed_at.tzinfo is None:raise ValueError('observacion sin zona horaria')
    return {**row,'temporada':season,'fecha_sorteo':requested_date,'id_sorteo':ident,
            'partidos':len(matches),'equipos':ordered_teams(matches,g),'ultimo_inicio':latest.isoformat(),'consulta_desde':earliest.isoformat(),
            'confirmado_en':observed_at.isoformat(),'estado':'horarios_confirmados',
            'fuente_confirmacion':'fechav3','apto_para_restringir_sondeo':False}

def reconcile(existing,extracted,today):
    """Keep prior rows on OCR error, stale input, conflict or unconfirmed change."""
    old=list(existing)
    if extracted['incidencias'] or not any(r['fin']>=str(today) for r in extracted['jornadas']):return old,'conservar'
    result=list(old)
    for r in extracted['jornadas']:
        new=candidate(r)
        same=[x for x in result if x['game_id']==r['game_id'] and x['jornada']==r['jornada'] and abs((dt.date.fromisoformat(x['inicio'])-dt.date.fromisoformat(r['inicio'])).days)<180]
        if len(same)>1 or (same and any(same[0][k]!=r[k] for k in ('inicio','fin'))):return old,'confirmar_modificacion'
        if not same:result.append(new)
    return sorted(result,key=lambda x:(x['inicio'],x['game_id'])),'candidatos'

def due(rows,now,history):
    """Only proposes additional due dates; does not suppress existing recovery."""
    if now.tzinfo is None:raise ValueError('reloj sin zona horaria')
    out=[]
    for r in rows:
        if r.get('estado')!='horarios_confirmados':continue
        if now<dt.datetime.fromisoformat(r['consulta_desde']):continue
        if r['fecha_sorteo'] in history.get(r['game_id'],{}):continue
        out.append((r['game_id'],r['fecha_sorteo']))
    return sorted(set(out))
