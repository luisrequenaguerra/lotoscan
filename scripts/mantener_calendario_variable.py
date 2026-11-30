"""Calendar maintenance with injected transport. No autonomous network execution yet."""
import datetime as dt
import json
import urllib.parse
from calendario_deportivo import confirm,reconcile
from calendario_variable import horse,merge_horse,validate
BASE='https://www.loteriasyapuestas.es/servicios/'
PDF='https://www.loteriasyapuestas.es/f/loterias/documentos/Quiniela/Calendarios/Proximas_jornadas_deportivas.pdf'
def url(endpoint,**params):return BASE+endpoint+'?'+urllib.parse.urlencode(params)
def maintain(rows,state,now,fetch,extract_pdf,budget=6):
    """Transport must honor shared HTTP state, no retries, and count actual requests.
    Fail closed on network errors. Never remove known dates or suppress sondeo."""
    validate(rows)
    if now.tzinfo is None or not 1<=budget<=6:raise ValueError('reloj o presupuesto invalido')
    rows=list(rows);state=dict(state);events=[];today=now.date();stop=False
    def request(u):
        nonlocal stop
        if stop or len(events)>=budget:return None
        raw,meta=fetch(u)
        events.append({'url':u,**meta})
        if raw is None:stop=True
        return raw
    def payload(u):
        raw=request(u)
        if raw is None:return None
        try:return json.loads(raw.decode('utf-8-sig'))
        except (ValueError,UnicodeError):return None
    def due(key,days):
        last=state.get(key)
        return not last or (today-dt.date.fromisoformat(last)).days>=days
    def mark(key):state[key]=str(today)
    if due('pdf_intento',7):
        raw=request(PDF)
        if raw is not None:
            mark('pdf_intento')
            try:
                extracted=extract_pdf(raw)
                rows,status=reconcile(rows,extracted,today)
                state['pdf_estado']=status
                if status=='candidatos':state['pdf_valido']=str(today)
            except Exception as e:
                state['pdf_estado']='rechazado:'+type(e).__name__
        elif events and events[-1].get('intentos_http'):mark('pdf_intento')
    # Confirm only near-term candidates; one date per candidate per day.
    # Do not assume the first printed day is the official draw date.
    for i,r in enumerate(rows):
        if stop or len(events)>=budget:break
        if r['estado']!='por_confirmar':continue
        start,end=map(dt.date.fromisoformat,(r['inicio'],r['fin']))
        if end<today or start>today+dt.timedelta(days=3):continue
        group=f"futbol:{r['game_id']}:{r['jornada']}:{start}"
        if not due(group+':intento',1):continue
        # Rotate dates rather than retrying the first printed day forever.
        offset=int(state.get(group+':cursor',0))%((end-start).days+1)
        for offset in [offset]:
            d=start+dt.timedelta(days=offset)
            key=group+':intento'
            data=payload(url('fechav3',game_id=r['game_id'],fecha_sorteo=d.strftime('%Y%m%d')))
            if data is not None:
                mark(key)
                state[group+':cursor']=(offset+1)%((end-start).days+1)
                try:rows[i]=confirm(r,data,str(d),now)
                except (ValueError,TypeError,KeyError,AttributeError):pass
            break
    for g in ('LOTU','QUPL'):
        if stop or len(events)>=budget:break
        future=any(r['game_id']==g and r.get('fecha_sorteo','')>=str(today) for r in rows)
        key='hipica:'+g
        if future or not due(key,1):continue
        data=payload(url('buscadorSorteos',game_id=g,celebrados='false',num=20,fechaInicioInclusiva=today.strftime('%Y%m%d'),fechaFinInclusiva=(today+dt.timedelta(days=31)).strftime('%Y%m%d')))
        if data is None:continue
        mark(key)
        if not isinstance(data,list):continue
        dates=[]
        for item in data:
            if not isinstance(item,dict) or item.get('game_id')!=g:continue
            try:d=dt.date.fromisoformat(str(item.get('fecha_sorteo',''))[:10])
            except ValueError:continue
            if today<=d<=today+dt.timedelta(days=31):dates.append(d)
        if not dates or len(events)>=budget:continue
        d=min(dates)
        official=payload(url('fechav3',game_id=g,fecha_sorteo=d.strftime('%Y%m%d')))
        if official is None:continue
        try:
            new=horse(official,g,str(d),now)
            rows,status=merge_horse(rows,new)
            state[key+':estado']=status
        except (ValueError,TypeError,KeyError):pass
    validate(rows)
    return rows,state,{'consultas':events,'detenido':stop,'apto_para_restringir_sondeo':False}
