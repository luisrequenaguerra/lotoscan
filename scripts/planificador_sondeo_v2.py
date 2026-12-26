"""Offline V2 planner. No transport, no production writes."""
from datetime import date, datetime, timedelta, time
from zoneinfo import ZoneInfo
from calendario_variable import validate
from planificador_variable_simulado import proposal
from hipica_horario_sorteo import pilot_lotu_too_early

TZ = ZoneInfo("Europe/Madrid")
FIXED = {"BONO": set(range(7)), "LAPR": {0,3,5}, "EMIL": {1,4},
         "EDMS": {0,3}, "ELGR": {6}}
VARIABLE = {"LAQU","QGOL","LOTU","QUPL"}
SPORTS = {"LAQU","QGOL"}
GAMES = set(FIXED) | VARIABLE

# Provisional earliest same-day checks, Madrid time, NOT publication promises.
# SELAE's usual live schedule (reviewed 2026-12-13):
# https://www.loteriasyapuestas.es/es/sorteos-en-directo
# BONO and EMIL broadcast 21:30; LAPR, EDMS and ELGR 21:40.
# BONO real pilot at 21:40 returned incomplete. Use a 20-minute initial
# margin for fixed games, then learn from actual valid scrutiny observations.
FIXED_FIRST_CHECK = {"BONO": time(21,50), "EMIL": time(21,50),
                     "LAPR": time(22), "EDMS": time(22), "ELGR": time(22)}


def key(game, day):
    if game not in GAMES:
        raise ValueError("juego desconocido")
    return game, date.fromisoformat(day).isoformat()

def local(now):
    if now.utcoffset() is None:
        raise ValueError("reloj sin zona")
    return now.astimezone(TZ)

def window(now):
    """Madrid local windows; midnight belongs to the previous draw day."""
    now = local(now)
    t = now.time()
    if t >= time(20) or t <= time(0,30):
        return "night"
    if time(8) <= t <= time(10,30):
        return "morning"
    return "closed"

def draw_day(now):
    now = local(now)
    if now.time() <= time(0,30):
        return now.date()-timedelta(days=1)
    return now.date()

def migrate(legacy):
    """Preserve every legacy date; variable dates alone are not evidence."""
    records = {}
    for game, dates in legacy.items():
        for day in dates:
            k = key(game, day)
            records[k] = {"evidence": ["legacy"], "status": "unverified",
                          "last_attempt": None, "http_attempts": 0}
    return records

def plan(now, records, calendar, completed, historical, blocked_until=None,
         budget=9, lookback=7, force=False):
    """Pure proposal; completed must come from strict publication validation.
    historical maps (game,date) to known draw ID, not merely a pending date.
    Calendar confirmation is evidence, not permission for real HTTP.
    """
    now = local(now)
    if type(budget) is not int or not 0 <= budget <= 9:
        raise ValueError("presupuesto invalido")
    validate(calendar)
    if blocked_until is not None:
        blocked_until = local(blocked_until)
    state = {key(*k): {**v, "evidence": list(v["evidence"])}
             for k,v in records.items()}
    def add(k, evidence):
        k = key(*k)
        row = state.setdefault(k, {"evidence": [], "status": "unverified",
                                   "last_attempt": None, "http_attempts": 0})
        if evidence not in row["evidence"]:
            row["evidence"].append(evidence)
        if row["status"] == "unverified":
            row["status"] = "pending"
    # If the scheduler itself was down, the rolling window alone misses
    # dates never added to the ledger. Rebuild fixed-calendar gaps since
    # the last archived draw (or the oldest tracked date without archives).
    # Existing ledger entries remain intact, including older pending dates.
    today = draw_day(now)
    floor = today-timedelta(days=lookback)
    for g, weekdays in FIXED.items():
        archived = [date.fromisoformat(d) for game,d in historical
                    if game == g and d <= today.isoformat()]
        tracked = [date.fromisoformat(d) for game,d in state
                   if game == g and d <= today.isoformat()]
        anchor = max(archived) if archived else min(tracked, default=floor)
        day = min(floor, anchor)
        while day <= today:
            if day.weekday() in weekdays:
                add((g,day.isoformat()), "fixed_calendar")
            day += timedelta(days=1)
    for k in historical:
        add(k, "historical_identity")
    for r in calendar:
        if r["estado"] != "por_confirmar":
            add((r["game_id"],r["fecha_sorteo"]), "confirmed_calendar")
    for k,row in state.items():
        if k in completed:
            row["status"] = "published_complete"
        elif row["status"] == "published_complete":
            row["status"] = "pending"
        g,d = k
        if g in FIXED and date.fromisoformat(d).weekday() in FIXED[g]:
            add(k, "fixed_calendar")
    attempts = {k: local(datetime.fromisoformat(r["last_attempt"]))
                for k,r in state.items() if r["last_attempt"]}
    scheduled = {k for k,_ in proposal(calendar,now,completed,attempts,blocked_until)}
    period = window(now)
    night = period == "night"
    morning = period == "morning"
    due, held = [], {}
    sport_confirmed = {(r["game_id"],r["fecha_sorteo"]) for r in calendar if r["game_id"] in SPORTS and r["estado"]=="horarios_confirmados"}
    for k,row in state.items():
        g,d = k
        if row["status"] == "published_complete":
            continue
        if d > today.isoformat():
            held[k] = "future"
        elif not set(row["evidence"]) - {"legacy","daily_fallback"}:
            held[k] = "existence_unverified"
        elif not force and pilot_lotu_too_early(now,g,d):
            held[k] = "before_lototurf_ball_draw_margin"
        elif blocked_until is not None and now < blocked_until:
            held[k] = "circuit_open"
        elif not (night or morning or force or k in sport_confirmed and k in scheduled):
            held[k] = "outside_window"
        elif morning and d >= now.date().isoformat() and k not in sport_confirmed:
            held[k] = "morning_recovery_only"
        elif morning and k in attempts and attempts[k].date() == now.date() and attempts[k].time() >= time(8):
            held[k] = "morning_already_attempted"
        elif k in attempts and now.timestamp()-attempts[k].timestamp() < 1800:
            held[k] = "cooldown"
        elif not force and g in FIXED_FIRST_CHECK and d == now.date().isoformat() and now.time() < FIXED_FIRST_CHECK[g]:
            held[k] = "before_first_check"
        elif g in VARIABLE and "confirmed_calendar" in row["evidence"] and k not in scheduled:
            held[k] = "calendar_slot_not_due"
        else:
            due.append(k)
    # Reserve alternating capacity for current and recovery dates; within each
    # class prefer least recently attempted. Round-robin by game per round.
    def fair(items):
        groups = {}
        for k in sorted(items,key=lambda k:(attempts[k].timestamp() if k in attempts else float("-inf"),k[1],k[0])):
            groups.setdefault(k[0],[]).append(k)
        out = []
        while groups:
            order = sorted(groups,key=lambda g:(attempts[groups[g][0]].timestamp() if groups[g][0] in attempts else float("-inf"),groups[g][0][1],g))
            for g in order:
                out.append(groups[g].pop(0))
                if not groups[g]:
                    del groups[g]
        return out
    recent = fair([k for k in due if k[1]==today.isoformat()])
    old = fair([k for k in due if k[1]!=today.isoformat()])
    ordered = []
    while recent or old:
        if recent: ordered.append(recent.pop(0))
        if old: ordered.append(old.pop(0))
    return {"records":state,"targets":ordered[:budget],"deferred":ordered[budget:],
            "held":held,"real_http":0,"mode":"offline_proposal"}

def record_attempt(records, target, now, count, outcome):
    """Only transport-confirmed attempts count; closure requires publication."""
    if type(count) is not int or count < 0:
        raise ValueError("contador invalido")
    if outcome == "published_complete":
        raise ValueError("closure requires separate publication verification")
    row = records[target]
    if count:
        row["last_attempt"] = local(now).isoformat()
        row["http_attempts"] += count
        row["status"] = outcome
