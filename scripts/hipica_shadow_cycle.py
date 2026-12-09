"""Shadow orchestration: connect calendar, queue, official programs and adapters.

The caller supplies documents from a shared protected transport or cache.
No additional SELAE network requests, no changes to production, no V2 polling.
"""
import json
from pathlib import Path
from zoneinfo import ZoneInfo
from hipica_discovery import parse_calendar_rows, route_program, VENUES
from hipica_queue import refresh, identify_program, due, record_failure, load, save, instant
from actualizar_evidencia_hipica import collect, collect_unconfigured, wanted_races, preserve_final, draw_identity

TZ = ZoneInfo("Europe/Madrid")
ROUTES = {route[0]: route for route in VENUES.values()}
VENUE_IDS = {
    "Hipódromo de La Zarzuela": "zarzuela",
    "Gran Hipódromo de Andalucía": "gha",
    "Hipódromo de Pineda": "pineda",
    "Hipódromo de Lasarte": "lasarte",
    "Sanlúcar de Barrameda": "sanlucar",
    "Hipódromo de Son Pardo": "son_pardo",
}

def official_adapter(date, route, games, today, config, index_html, fetcher):
    """Existing individually certified adapters remain available.
    Unknown venues and missing links stay pending, never guessed.
    """
    venue = route["venue"]
    if venue not in ROUTES:
        raise ValueError("unrecognized route")
    central, fallback = route["sources"]
    errors = []
    if central == "jce" and index_html is not None:
        try:
            record = collect_unconfigured(date, games, today, index_html, fetcher)
            if VENUE_IDS.get(record["venue"]) != venue:
                raise ValueError("central result venue disagrees with official program")
            return record
        except Exception as e:
            errors.append("central: " + str(e))
    cfg = config.get(date)
    if cfg and VENUE_IDS.get(cfg["venue"]) == venue:
        try:
            return collect(date, cfg, games, today, fetcher)
        except Exception as e:
            errors.append("individual: " + str(e))
    raise ValueError("; ".join(errors) or "official adapter or advertised event unavailable")

def cycle(previous, calendar, games, archive, now, start, program_text, adapter, limit=2):
    """Run a bounded shadow cycle. Callbacks return verified source documents
    or raise; no arbitrary URLs or result publication in this orchestrator.
    """
    t = instant(now).astimezone(TZ)
    today = t.date().isoformat()
    now = t.isoformat()
    q = refresh(previous, calendar, games, archive, today, start)
    evidence = dict(archive)
    events = []
    for job in due(q, now, limit=limit):
        date = job["date"]
        try:
            if job["action"] == "discover_program":
                q = identify_program(q, date, program_text(date))
                if q[date]["status"] == "review":
                    events.append({"date": date, "status": "review"})
                    continue
                events.append({"date": date, "status": "program_identified", "venue": q[date]["route"]["venue"]})
                if not q[date]["needed"]:
                    continue
            record = adapter(date, q[date]["route"], games, today)
            required = wanted_races(games, date)
            jornada, winners, second = draw_identity(games, date)
            if record["date"] != date or record["jornada"] != jornada or VENUE_IDS.get(record["venue"]) != q[date]["route"]["venue"]:
                raise ValueError("evidence identity mismatch")
            final = {int(k):v for k,v in record.get("final",{}).items()}
            if not required <= set(final) or any(final[i].get("status") != "final" or final[i].get("winners") != [winners[i-1]] or (i == 5 and final[i].get("second") != [second]) for i in required):
                raise ValueError("evidence incomplete or official winner mismatch")
            preserve_final(evidence.get(date, {}), record)
            evidence[date] = record
            q = refresh(q, calendar, games, evidence, today, start)
            events.append({"date":date,"status":q[date]["status"],"races":sorted(required)})
        except Exception as e:
            q = record_failure(q,date,now,str(e) or type(e).__name__)
            events.append({"date":date,"status":"pending","reason":q[date]["last_error"]})
    return q, evidence, events

def cached_cycle(root, cache, output, now, start, adapter, limit=2):
    """Read cached official documents and existing history. Persist queue only.

    Shadow results are returned, never saved to the official archive. To avoid
    falsely closing work across executions, only published evidence marks a
    meeting permanently complete; candidate evidence remains eligible to retry.
    """
    root,cache,output=map(Path,(root,cache,output))
    games=json.loads((root/"resultados/selae-interfaz.json").read_text())["games"]
    archive=json.loads((root/"resultados/hipica-complementaria.json").read_text())
    calendar={}
    for p in sorted(cache.glob("calendar-20??.txt")):
        year=int(p.stem.split("-")[-1])
        calendar.update(parse_calendar_rows(p.read_text(encoding="utf-8"),year))
    def program(date):
        return (cache/("program-"+date+".txt")).read_text(encoding="utf-8")
    q,evidence,events=cycle(load(output),calendar,games,archive,now,start,program,adapter,limit)
    save(output,q)
    return events
