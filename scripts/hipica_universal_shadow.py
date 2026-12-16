"""Unified research pipeline. Pure processing, no transport, no production writes.

Inputs must come from an approved transport or test fixtures. Output is always
a shadow candidate, never a certified prize result. Do not feed it to the UI.
"""
import hashlib
import json
from copy import deepcopy
from hipica_cache_plan import plan,attach_mapping,failure,instant
from hipica_asignacion_galope import jce_program,bind_galope
from hipica_asignacion_programa import bind_program
from hipica_calendario_html import resolve_day,meeting_races
from hipica_jce_universal import extract,contrast_official
from hipica_fbt_universal import program,result

def digest(value):
    return hashlib.sha256(json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(",",":")).encode()).hexdigest()

def map_jce(entry,html):
    meta=entry["metadata"]
    if meta["provider"]!="JCE":raise ValueError("wrong adapter")
    physical=jce_program(html,meta["date"],meta["venue_id"])
    return attach_mapping(entry,bind_galope(meta,physical))

def map_fbt(entry,catalog,meeting_html,meeting_id):
    meta=entry["metadata"]
    if meta["provider"]!="FBT":raise ValueError("wrong adapter")
    route=resolve_day(catalog,meta["date"],meta["venue_id"])
    if route["status"]!="candidate_only" or route["meeting"]["meeting_id"]!=meeting_id:
        raise ValueError("meeting absent or ambiguous")
    physical=meeting_races(meeting_html,meta["date"],meta["venue_id"],meeting_id,include_titles=True)
    ref={"date":meta["date"],"provider":"FBT","venue_id":meta["venue_id"],
         "races":[dict(r,ordinal=i) for i,r in sorted(physical.items())]}
    mapping=bind_program(meta,ref)["mapping"]
    out=attach_mapping(entry,{i:r["ordinal"] for i,r in mapping.items()})
    out["fbt_meeting_id"]=meeting_id
    out["fbt_race_ids"]={str(i):r["id"] for i,r in mapping.items()}
    out["fbt_physical_ids"]={str(i):r["id"] for i,r in physical.items()}
    return out

def collect(entry,games,now,*,jce_html=None,fbt_pages=None):
    task=plan(entry,games,now)
    if task["action"]!="collect_html":
        return deepcopy(entry),{"status":"pending","publishable":False,"decision":task}
    meta=entry["metadata"];date=meta["date"];venue=meta["venue_id"]
    mapping={int(k):v for k,v in entry["mapping"].items()}
    try:
        if meta["provider"]=="JCE":
            if not isinstance(jce_html,str):raise ValueError("missing JCE source")
            # Verify that the program still maps to the same race ordinals.
            if bind_galope(meta,jce_program(jce_html,date,venue))!=mapping:
                raise ValueError("JCE mapping changed")
            p,r=extract(jce_html,date,venue,mapping)
        else:
            p={};r={}
            ids=entry.get("fbt_race_ids",{})
            physical=entry.get("fbt_physical_ids",{})
            if not isinstance(fbt_pages,dict) or set(ids)!=set(str(i) for i in range(1,6)):
                raise ValueError("missing FBT source or race identifiers")
            for i,ordinal in mapping.items():
                ident=ids[str(i)]
                if physical.get(str(ordinal))!=ident:raise ValueError("FBT mapping changed")
                pages=fbt_pages.get(ident,{})
                if not all(isinstance(pages.get(k),str) for k in ("program","result")):raise ValueError("missing race pages")
                a,p[i]=program(pages["program"],date,venue,ident)
                b,r[i]=result(pages["result"],date,venue,ident,p[i])
                for observed in (a,b):
                    if observed["meeting_id"]!=entry.get("fbt_meeting_id") or observed["ordinal"]!=ordinal or {str(k):v["id"] for k,v in observed["races"].items()}!=physical:
                        raise ValueError("FBT meeting or mapping changed")
        jornada=contrast_official(date,games,r)
        payload={"date":date,"jornada":jornada,"provider":meta["provider"],"venue_id":venue,
                 "program_digest":meta["sha256"],"mapping":entry["mapping"],"programs":p,"results":r}
        out=deepcopy(entry)
        out.update(status="shadow_complete",result_digest=digest(payload),result_checked_at=instant(now).isoformat())
        out.pop("result_retry_at",None)
        return out,dict(payload,status="shadow_candidate",publishable=False,certified_for_prizes=False)
    except (ValueError,KeyError,TypeError) as e:
        out=failure(entry,now,"results")
        return out,{"status":"pending","publishable":False,"reason":str(e)}

def compare_revision(previous,candidate):
    """Separate review; never overwrite a prior candidate automatically."""
    if any(x.get("status")!="shadow_candidate" or x.get("publishable") is not False for x in (previous,candidate)):
        raise ValueError("complete shadow candidates required")
    if (previous["date"],previous["jornada"])!=(candidate["date"],candidate["jornada"]):
        raise ValueError("different draw identities")
    changed=sorted(k for k in ("program_digest","mapping","programs","results","provider","venue_id") if digest(previous[k])!=digest(candidate[k]))
    return {"status":"review" if changed else "unchanged","changed":changed,"publishable":False}
