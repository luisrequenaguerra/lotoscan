"""Persistent actual-attempt ledger. Only actual HTTP attempts count.
No network or changes to production when imported.
"""
import datetime as dt
import json
from pathlib import Path
from actualizar_resultados_130 import write_json
from calendario_variable import ALL,TZ

def load_attempts(path):
    path=Path(path)
    if not path.exists():return {}
    raw=json.loads(path.read_text())
    if not isinstance(raw,dict):raise ValueError('registro invalido')
    for game,dates in raw.items():
        if game not in ALL or not isinstance(dates,dict):raise ValueError('juego invalido')
        for day,stamp in dates.items():
            dt.date.fromisoformat(day)
            if dt.datetime.fromisoformat(stamp).tzinfo is None:raise ValueError('hora sin zona')
    return raw

def record_report(path,report):
    ledger=load_attempts(path)
    for row in report.get('consultas',[]):
        game=row.get('game_id')
        if game not in ALL:continue
        day=dt.date.fromisoformat(row['fecha']).isoformat()
        attempts=row.get('intentos_http',[])
        if not attempts:continue
        stamps=[dt.datetime.fromtimestamp(float(a['started']),TZ) for a in attempts]
        latest=max(stamps)
        old=ledger.get(game,{}).get(day)
        if old is None or latest>dt.datetime.fromisoformat(old):
            ledger.setdefault(game,{})[day]=latest.isoformat()
    write_json(Path(path),ledger)
    return ledger

def run_window(now):
    """Proposed runner windows; fixed games stay in existing nightly window."""
    if now.tzinfo is None:raise ValueError('reloj sin zona')
    local=now.astimezone(TZ)
    night=20<=local.hour<23 or (local.hour==23 and local.minute<=15)
    return {'fijos':night,'variables':True,'mantenimiento':local.hour==12}
