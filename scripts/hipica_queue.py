"""Persistent shadow work queue for horse-racing evidence.

Pure logic: no network or publication. Never restricts the existing V2.
Days with unresolved evidence are retained even after a season changes.
"""
import datetime as dt
from copy import deepcopy
from hipica_discovery import route_program

GAMES = ("LOTU", "QUPL")
def day(value):
    d = dt.date.fromisoformat(value)
    if d.isoformat() != value:
        raise ValueError("noncanonical date")
    return d

def instant(value):
    t = dt.datetime.fromisoformat(value)
    if t.tzinfo is None or t.utcoffset() is None:
        raise ValueError("timezone required")
    return t

def identity(games, date):
    result = {}
    for g in GAMES:
        entry = games.get(g, {}).get(date)
        if entry is None:
            continue
        draw = entry["draw"]
        if draw["date"] != date or draw["game_id"] != g or entry.get("source") != {"provider": "SELAE", "endpoint": "fechav3"}:
            raise ValueError("official draw mismatch")
        ident = str(draw["id_sorteo"])
        if len(ident) != 10 or not ident.isascii() or not ident.isdigit():
            raise ValueError("invalid draw identifier")
        result[g] = ident
    if len({v[-3:] for v in result.values()}) > 1:
        raise ValueError("inconsistent meeting numbers")
    return result

def refresh(previous, calendar, games, evidence, today, start_date):
    """Merge provisional calendar and official history, never erase unfinished days.

    start_date bounds initial historical import, not subsequent retries.
    A calendar omission is not proof of cancellation.
    """
    day(today)
    day(start_date)
    out = deepcopy(previous)
    dates = set(calendar) | {d for g in GAMES for d in games.get(g, {})} | set(out)
    for date in sorted(dates):
        day(date)
        if date < start_date and date not in out:
            continue
        old = out.get(date, {})
        r = deepcopy(old)
        r["date"] = date
        r["calendar"] = deepcopy(calendar.get(date))
        r["calendar_missing"] = bool(old.get("calendar") or old.get("calendar_missing")) and date not in calendar
        ids = identity(games, date)
        prior_ids = old.get("draw_ids", {})
        conflict = any(ids.get(g, ident) != ident for g, ident in prior_ids.items())
        r["draw_ids"] = {**prior_ids, **ids}
        if r["calendar"] and any(int(x[-3:]) != r["calendar"]["jornada"] for x in r["draw_ids"].values()):
            conflict = True
        r["needed"] = list(range(1,6)) if "QUPL" in r["draw_ids"] else [4] if "LOTU" in r["draw_ids"] else []
        record = evidence.get(date, {})
        # Accept only previously certified archive records with matching identity.
        # Non-final provisional records are never enough to close a task.
        valid_record = (record.get("date") == date and r["draw_ids"]
                        and all(int(x[-3:]) == record.get("jornada") for x in r["draw_ids"].values()))
        final = record.get("final", {}) if valid_record else {}
        r["missing_races"] = [i for i in r["needed"] if final.get(str(i), final.get(i, {})).get("status") != "final"]
        if conflict or old.get("status") == "review":
            r["status"] = "review"
        elif not r["needed"]:
            r["status"] = "scheduled" if date > today else "awaiting_draw"
        elif not r["missing_races"]:
            r["status"] = "complete"
        elif r.get("route"):
            r["status"] = "awaiting_evidence"
        else:
            r["status"] = "awaiting_program"
        # Reset retry timer if scope grows (e.g. Quintuple arrives after Lototurf).
        if r["needed"] != old.get("needed", []) and r["status"] not in ("complete", "review"):
            r.pop("next_attempt", None)
            r["attempts"] = 0
        out[date] = r
    return out

def identify_program(queue, date, text):
    """Attach the verified venue to a known day without certifying results."""
    out = deepcopy(queue)
    r = out[date]
    if r["status"] in ("review", "complete"):
        raise ValueError("closed or conflicted meeting")
    route = route_program(text, date)
    old = r.get("route")
    if old and old["venue"] != route["venue"]:
        r["status"] = "review"
    else:
        r["route"] = route
        if r["needed"]:
            r["status"] = "awaiting_evidence"
        r.pop("next_attempt", None)
        r["attempts"] = 0
    return out

def due(queue, now, limit=2, program_lead_days=3):
    """Bounded, fair queue; older failures cannot starve never-attempted meetings."""
    t = instant(now)
    if not 1 <= limit <= 10 or not 0 <= program_lead_days <= 7:
        raise ValueError("invalid budget")
    jobs = []
    for date, r in queue.items():
        d = day(date)
        if r["status"] in ("complete", "review"):
            continue
        if (d - t.date()).days > program_lead_days:
            continue
        if r.get("next_attempt") and instant(r["next_attempt"]) > t:
            continue
        if not r.get("route"):
            action = "discover_program"
        elif r["needed"]:
            action = "collect_evidence"
        else:
            # Official results belong to the unchanged V2; no additional SELAE polling.
            continue
        jobs.append({"date": date, "action": action, "sources": r.get("route", {}).get("sources", []),
                     "missing_races": r["missing_races"]})
    def priority(j):
        r = queue[j["date"]]
        last = r.get("last_attempt")
        return (last is not None, instant(last) if last else t, j["date"])
    return sorted(jobs, key=priority)[:limit]

def record_failure(queue, date, now, reason):
    """Back off from 6h to at most 7d, with no expiry."""
    t = instant(now)
    out = deepcopy(queue)
    r = out[date]
    if r["status"] in ("complete", "review"):
        raise ValueError("cannot retry closed meeting")
    if not isinstance(reason, str) or not reason.strip():
        raise ValueError("missing failure reason")
    n = r.get("attempts", 0) + 1
    r.update(attempts=n, last_attempt=t.isoformat(), last_error=reason[:300],
             next_attempt=(t + dt.timedelta(hours=min(168, 6 * 2 ** min(n-1, 5)))).isoformat())
    return out

def load(path):
    """Read an independent shadow snapshot, never the official results archive."""
    import json
    from pathlib import Path
    p = Path(path)
    if not p.exists():
        return {}
    raw = json.loads(p.read_text(encoding="utf-8"))
    if raw.get("version") != 1 or not isinstance(raw.get("meetings"), dict):
        raise ValueError("unknown shadow queue format")
    for date, record in raw["meetings"].items():
        day(date)
        if record.get("date") != date or record.get("status") not in (
                "scheduled", "awaiting_draw", "awaiting_program", "awaiting_evidence", "complete", "review"):
            raise ValueError("invalid shadow meeting")
    return raw["meetings"]

def save(path, queue):
    """Atomic replacement. Explicitly limited to a separately named shadow file."""
    import json
    import os
    import tempfile
    from pathlib import Path
    p = Path(path)
    if p.name != "hipica-cola-sombra.json":
        raise ValueError("only hipica-cola-sombra.json may be written")
    p.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".hipica-cola-", dir=p.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump({"version": 1, "meetings": queue}, f, ensure_ascii=False, indent=2, sort_keys=True)
            f.write("\n")
        os.replace(tmp, p)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)
