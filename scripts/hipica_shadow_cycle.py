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

def official_adapter(date, route, games, today, config, index_html, fetcher, document_candidate=None):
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
    if central == "jce" and document_candidate is not None:
        try:
            return document_candidate(date, venue, games)
        except Exception as e:
            errors.append("documents: " + str(e))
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
            if record.get("status") == "ocr_review_required":
                if record.get("date") != date or record.get("jornada") != jornada or record.get("venue") != q[date]["route"]["venue"] or "final" in record or record.get("certified_for_prizes") is not False or record.get("complete") is not False:
                    raise ValueError("invalid documentary shadow candidate")
                candidates = record.get("candidates", {})
                if not required <= set(candidates) or any(candidates[i].get("status") != "ocr_candidate" or winners[i-1] not in candidates[i].get("winners",[]) or i==5 and second not in (candidates[i].get("winners",[]) if len(candidates[i].get("winners",[]))>1 else candidates[i].get("second",[])) for i in required):
                    raise ValueError("documentary candidate conflicts with official result")
                q = record_failure(q,date,now,"OCR and annex review required; no publication")
                q[date]["documentary_candidate"] = {"races":sorted(required),"annexes":record.get("annexes",[]),"certified_for_prizes":False}
                events.append({"date":date,"status":"ocr_review_required","races":sorted(required),"annexes":record.get("annexes",[])})
                continue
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

def protected_cycle(previous, calendar, games, archive, now, start, documents, adapter, refresh_calendar=False, limit=2):
    """Single integration entry point for a caller with shared transport.

    Retain the last accepted calendar if the new annual PDF is unavailable.
    A successful annual replacement may omit a date; refresh retains its queue
    record and does not infer a cancellation.
    """
    t = instant(now).astimezone(TZ)
    calendar = dict(calendar)
    calendar_events = []
    if refresh_calendar:
        year = t.year
        try:
            replacement = documents.calendar(year)
            calendar = {d:v for d,v in calendar.items() if not d.startswith(str(year)+"-")}
            calendar.update(replacement)
            calendar_events.append({"year":year,"status":"calendar_refreshed","meetings":len(replacement)})
        except Exception as e:
            calendar_events.append({"year":year,"status":"calendar_retained","reason":str(e)})
    q,evidence,events=cycle(previous,calendar,games,archive,now,start,documents.program,adapter,limit)
    return q,calendar,evidence,calendar_events+events
