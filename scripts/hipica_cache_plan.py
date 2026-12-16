"""Shared cache and retry policy for independently obtained racing programs.

Pure planner: consumes the existing V2 history, never polls SELAE results,
never publishes prizes, and never treats a PDF hash alone as freshness.
"""
from copy import deepcopy
from datetime import datetime,timedelta
from zoneinfo import ZoneInfo
import re
from hipica_asignacion_programa import official_program_source
from hipica_jce_universal import VENUES as JCE
from hipica_fbt_universal import VENUES as FBT
from actualizar_evidencia_hipica import draw_identity

TZ=ZoneInfo("Europe/Madrid")

def instant(s):
    t=datetime.fromisoformat(s)
    if t.utcoffset() is None:raise ValueError("timezone required")
    return t.astimezone(TZ)

def fingerprint(s):
    if not isinstance(s,str) or not re.fullmatch(r"[a-f0-9]{64}",s):raise ValueError("invalid digest")
    return s

def validate_metadata(meta):
    official_program_source(meta["source"],meta["date"])
    fingerprint(meta["sha256"])
    if meta.get("parser_version")!=1 or meta.get("status")!="program_metadata_candidate" or meta.get("publishable") is not False:
        raise ValueError("unverified program metadata")
    venues={"JCE":JCE,"FBT":FBT}.get(meta.get("provider"),{})
    if meta.get("venue_id") not in venues:raise ValueError("unrecognized venue")
    races=meta["races"]
    if [r["ordinal"] for r in races]!=list(range(1,6)):
        raise ValueError("five ordered races required")
    times=[]
    for r in races:
        if not isinstance(r["title"],str) or not r["title"].strip():raise ValueError("missing title")
        if not re.fullmatch(r"\d{2}:\d{2}",r["time"]):raise ValueError("invalid time")
        times.append(datetime.fromisoformat(meta["date"]+"T"+r["time"]).replace(tzinfo=TZ))
    if times!=sorted(set(times)):raise ValueError("invalid schedule")
    return times

def accept_program(previous,meta,checked_at,etag=None,last_modified=None):
    """Call only after an approved successful fetch and parser validation."""
    validate_metadata(meta)
    checked=instant(checked_at)
    old=previous or {}
    if old and (old["metadata"]["date"]!=meta["date"] or old["metadata"]["source"]!=meta["source"]):
        raise ValueError("program identity mismatch")
    if old and checked<instant(old["checked_at"]):raise ValueError("out-of-order response")
    changed=bool(old and old["metadata"]["sha256"]!=meta["sha256"])
    if old and not changed and old["metadata"]!=meta:raise ValueError("metadata differs for identical PDF digest")
    out={"metadata":deepcopy(meta),"checked_at":checked.isoformat(),"etag":etag,"last_modified":last_modified,
         "status":"pending_mapping","publishable":False,"attempts":0}
    if old and not changed:
        for k in ("mapping","mapping_digest","status","result_checked_at","result_digest","result_attempts","result_retry_at","fbt_meeting_id","fbt_race_ids","fbt_physical_ids"):
            if k in old:out[k]=deepcopy(old[k])
    if changed:
        out["revision_from"]=old["metadata"]["sha256"]
    return out

def not_modified(previous,checked_at):
    """Only for an actual 304 from the same approved conditional request."""
    if not previous or not (previous.get("etag") or previous.get("last_modified")):
        raise ValueError("304 without cached validator")
    out=deepcopy(previous)
    if instant(checked_at)<instant(out["checked_at"]):raise ValueError("out-of-order response")
    out.update(checked_at=instant(checked_at).isoformat(),attempts=0)
    out.pop("retry_at",None)
    return out

def attach_mapping(entry,mapping):
    """Mapping keys are SELAE race numbers. Physical ordinals are independent."""
    validate_metadata(entry["metadata"])
    if set(mapping)!=set(range(1,6)) or any(type(v) is not int or v<1 for v in mapping.values()) or list(mapping[i] for i in range(1,6))!=sorted(set(mapping.values())):
        raise ValueError("invalid mapping")
    out=deepcopy(entry)
    out.update(mapping={str(k):v for k,v in mapping.items()},mapping_digest=entry["metadata"]["sha256"],status="awaiting_results")
    for k in ("result_checked_at","result_digest","result_retry_at","result_attempts","fbt_meeting_id","fbt_race_ids","fbt_physical_ids"):out.pop(k,None)
    return out

def failure(entry,now,kind):
    if kind not in ("program","results"):raise ValueError("unknown retry type")
    out=deepcopy(entry)
    nkey,rkey=("attempts","retry_at") if kind=="program" else ("result_attempts","result_retry_at")
    n=out.get(nkey,0)+1
    out[nkey]=n
    out[rkey]=(instant(now)+timedelta(minutes=min(360,15*2**min(n-1,5)))).isoformat()
    return out

def plan(entry,games,now):
    """Proposed schedule, not a production cron. A missing official result
    triggers no additional request; V2 remains its sole source.
    """
    t=instant(now)
    meta=entry["metadata"]
    times=validate_metadata(meta)
    last=times[-1]
    checked=instant(entry["checked_at"])
    if checked>t:raise ValueError("future cache check")
    if entry.get("status")=="shadow_complete":
        return {"action":"none","reason":"historical shadow complete; revisions need separate review"}
    # Refresh no more often than needed, but confirm the program version
    # after the last scheduled race before accepting candidate results.
    if t<times[0]-timedelta(hours=2):
        freshness=timedelta(hours=24)
    else:
        freshness=timedelta(hours=2)
    needs_refresh=(t-checked>=freshness or (t>=last+timedelta(minutes=10) and checked<last))
    if needs_refresh:
        if entry.get("retry_at") and t<instant(entry["retry_at"]):return {"action":"none","reason":"program retry backoff"}
        headers={}
        if entry.get("etag"):headers["If-None-Match"]=entry["etag"]
        if entry.get("last_modified"):headers["If-Modified-Since"]=entry["last_modified"]
        return {"action":"refresh_program","conditional_headers":headers}
    if entry.get("mapping_digest")!=meta["sha256"]:
        return {"action":"discover_mapping"}
    if t<last+timedelta(minutes=10):
        return {"action":"none","reason":"races not expected complete"}
    # Existing official draw history only. Wait for both games for this
    # full-meeting shadow candidate; production partial prizes are untouched.
    date=meta["date"]
    if any(date not in games.get(g,{}) for g in ("LOTU","QUPL")):
        return {"action":"none","reason":"awaiting existing V2 results"}
    jornada,winners,second=draw_identity(games,date)
    if any(x is None for x in winners) or second is None:
        return {"action":"none","reason":"incomplete V2 results"}
    if entry.get("result_retry_at") and t<instant(entry["result_retry_at"]):
        return {"action":"none","reason":"results retry backoff"}
    return {"action":"collect_html","provider":meta["provider"],"venue_id":meta["venue_id"],"jornada":jornada,
            "races":[1,2,3,4,5],"mapping":deepcopy(entry["mapping"])}
