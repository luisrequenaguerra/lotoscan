"""Read-only scope for scheduled Monday horse-racing retries."""
import datetime as dt
from actualizar_evidencia_hipica import wanted_races
MONDAY="30 9,11 * * 1"

def recovery(today,schedule,explicit,cfg,games,archive):
    retry=""
    if schedule==MONDAY:
        # A late GitHub dispatch must not accidentally address a different day.
        if today.weekday()!=0 or explicit:
            return dict(enabled=False,needs_pdf=False,retry_date="")
        retry=(today-dt.timedelta(days=1)).isoformat()
        dates=[retry] if retry in cfg else []
    elif explicit:
        dates=[explicit] if explicit in cfg and dt.date.fromisoformat(explicit)<=today else []
    else:
        dates=[d for d in cfg if 0<=(today-dt.date.fromisoformat(d)).days<=2]
    pending=[]
    for date in dates:
        required=wanted_races(games,date)
        known={int(i) for i in archive.get(date,{}).get("final",{})}
        if required-known:pending.append(date)
    # Preserve ordinary/manual semantics, including explicit errors from collector.
    enabled=bool(pending) if schedule==MONDAY else True
    needs_pdf=any(cfg[d].get("venue")=="Gran Hipódromo de Andalucía" for d in pending)
    return dict(enabled=enabled,needs_pdf=needs_pdf,retry_date=retry if enabled else "")
