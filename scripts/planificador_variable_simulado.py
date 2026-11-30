"""Offline shadow planner. No HTTP, no publication and no production changes."""
import datetime as dt
from calendario_variable import validate,TZ

OFFSETS=(0,30,60,90,150,510,870,1230)
BLOCKS={403,406,429}

def slots(row):
    start=dt.datetime.fromisoformat(row['consulta_desde']).astimezone(TZ)
    # First five relative slots; recovery at 08:00, 14:00, 20:00
    # on the following local day, or later if necessary.
    times=[start+dt.timedelta(minutes=m) for m in OFFSETS[:5]]
    day=start.date()
    for hour in (8,14,20):
        t=dt.datetime.combine(day,dt.time(hour),TZ)
        if t<=times[-1]:t+=dt.timedelta(days=1)
        times.append(t)
    return sorted(set(times))

def proposal(rows,now,completed,attempts,blocked_until=None):
    """Return one due slot per draw. Missed slots coalesce, never burst."""
    validate(rows)
    if now.tzinfo is None:raise ValueError('reloj sin zona')
    if blocked_until is not None and now<blocked_until:return []
    out=[]
    for r in rows:
        if r['estado']=='por_confirmar':continue
        key=(r['game_id'],r['fecha_sorteo'])
        if key in completed:continue
        prev=attempts.get(key)
        if prev is not None and prev.tzinfo is None:raise ValueError('intento sin zona')
        if prev is not None and now-prev<dt.timedelta(minutes=30):continue
        available=[s for s in slots(r) if s<=now and (prev is None or s>prev)]
        if available:
            out.append((key,available[-1]))
        elif now>=slots(r)[-1]+dt.timedelta(hours=24) and (prev is None or now-prev>=dt.timedelta(hours=24)):
            out.append((key,now))
    return sorted(out,key=lambda x:(x[1],x[0]))

def record(key,now,outcome,attempts,completed,blocked_until=None,retry_after_seconds=0):
    """Simulation state; completed means validated and actually published."""
    if outcome=='blocked_before_request':return blocked_until
    attempts[key]=now
    if outcome=='published_complete':completed.add(key)
    if outcome in BLOCKS:
        until=now+dt.timedelta(seconds=max(3600,retry_after_seconds))
        return max(until,blocked_until) if blocked_until else until
    return blocked_until

def compare(baseline,proposals,protected):
    """Hypothetical reduction only; protected recovery is never removed.
    Caller must provide actual current-plan targets and protected pending dates.
    This function does not authorize or execute suppression.
    """
    base=set(baseline); desired={key for key,slot in proposals}
    protected=set(protected)
    fixed={k for k in base if k[0] not in {'LAQU','QGOL','LOTU','QUPL'}}
    shadow=fixed|protected|desired
    return {'actual':sorted(base),'simulado':sorted(shadow),
            'omitiria':sorted(base-shadow),'anadiria':sorted(shadow-base),
            'produccion':sorted(base),'ahorro_hipotetico':len(base)-len(shadow)}
