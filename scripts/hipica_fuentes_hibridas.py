"""Hybrid evidence routing and candidate assembly.
All future race assignments require independently identified official program.
No network here and no production publication. Certified configured collector
remains primary; unknown dates are no longer tied to a weekly manual config.
"""
from hipica_calendario_coordinado import program_schedule
from hipica_asignacion_galope import jce_program,bind_galope
from hipica_asignacion_programa import bind_program,title_key
from hipica_jce_universal import extract
from hipica_fbt_universal import program,result
from actualizar_evidencia_hipica import draw_identity,wanted_races,preserve_final
from hipica_calendario_html import fbt_catalog,resolve_day,meeting_races

def route(meta,day,config,games,archive):
    schedule=program_schedule(meta,day)
    needed=wanted_races(games,day)
    existing={int(k) for k in archive.get(day,{}).get("final",{})}
    missing=needed-existing
    if not missing:return {"action":"none","reason":"awaiting_results" if not needed else "already_certified","missing":[]}
    draw_identity(games,day)
    venue=schedule["venue"]
    if day in config:
        # Keep the existing certified pathway, even if an experimental
        # alternative appears to be cheaper. A conflict is never a fallback.
        cfg=config[day]
        if cfg.get("kind")!=meta["provider"].lower():raise ValueError("configured provider conflict")
        if cfg.get("kind")=="jce" and cfg.get("id")!=meta["venue_id"]:raise ValueError("configured venue conflict")
        if cfg.get("kind")=="fbt" and cfg.get("venue")!={1:"Hipódromo de Son Pardo",2:"Hipódromo de Manacor"}[meta["venue_id"]]:raise ValueError("configured venue conflict")
        return {"action":"existing_collector","missing":sorted(missing)}
    if venue=="dos_hermanas":
        return {"action":"discover_official_GHA_event","fallback":"jce_candidate","missing":sorted(missing)}
    if meta["provider"]=="JCE":
        return {"action":"jce_candidate","venue_id":meta["venue_id"],
                "fallback":"zarzuela_candidate" if venue=="madrid" else None,"missing":sorted(missing)}
    return {"action":"fbt_candidate","venue_id":meta["venue_id"],"missing":sorted(missing)}

def verify(day,programs,results,games,archive):
    jornada,winners,second=draw_identity(games,day)
    needed=wanted_races(games,day)
    if not needed<=set(results) or not needed<=set(programs):raise ValueError("missing official race")
    final={}
    for i in sorted(needed):
        r=results[i]
        if sorted(r["participants"]+r["withdrawn"])!=programs[i]:raise ValueError("program and result roster differ")
        if r["winners"]!=[winners[i-1]] or i==5 and r["second"]!=[second]:raise ValueError("SELAE result conflict")
        if i==4 and any(n>12 for n in r["participants"]):raise ValueError("Lototurf field exceeds supported dorsals")
        final[i]=r
    preserve_final(archive.get(day,{}),{"final":final})
    return {"date":day,"jornada":jornada,"programs":programs,"final":final,
            "status":"candidate_match","publishable":False,"certified_for_prizes":False}

def jce_candidate(meta,day,html,games,archive):
    program_schedule(meta,day)
    if meta["provider"]!="JCE":raise ValueError("provider mismatch")
    physical=jce_program(html,day,meta["venue_id"])
    mapping=bind_galope(meta,physical)
    programs,results=extract(html,day,meta["venue_id"],mapping,wanted_races(games,day))
    return {**verify(day,programs,results,games,archive),"mapping":mapping}

def fbt_mapping(meta,day,calendar_html,meeting_html,meeting_id):
    program_schedule(meta,day)
    if meta["provider"]!="FBT":raise ValueError("provider mismatch")
    catalog=fbt_catalog(calendar_html,int(day[:4]))
    resolved=resolve_day(catalog,day,meta["venue_id"])
    if resolved["status"]!="candidate_only" or resolved["meeting"]["meeting_id"]!=meeting_id:
        raise ValueError("meeting not uniquely advertised")
    physical=meeting_races(meeting_html,day,meta["venue_id"],meeting_id,include_titles=True)
    ref={"date":day,"venue_id":meta["venue_id"],"provider":"FBT",
         "races":[dict(r,ordinal=i) for i,r in sorted(physical.items())]}
    return bind_program(meta,ref)


def fbt_candidate(meta,day,mapping,program_pages,result_pages,games,archive):
    """Use only the mapped races needed by the already published games.
    The caller obtains both pages via bounded, independently advertised links.
    """
    program_schedule(meta,day)
    if meta["provider"]!="FBT" or mapping["date"]!=day or mapping["venue_id"]!=meta["venue_id"] or mapping["official_program_source"]!=meta["source"] or mapping["status"]!="candidate_mapping":
        raise ValueError("unverified mapping")
    rows=mapping["mapping"]
    if set(rows)!=set(range(1,6)) or len({r["id"] for r in rows.values()})!=5:
        raise ValueError("incomplete or duplicate mapping")
    needed=wanted_races(games,day)
    if not needed or set(program_pages)!=needed or set(result_pages)!=needed:
        raise ValueError("unexpected evidence coverage")
    programs,results={},{}
    meeting_id=None
    for i in sorted(needed):
        item=rows[i];rid=item["id"]
        mp,p=program(program_pages[i],day,meta["venue_id"],rid)
        mr,r=result(result_pages[i],day,meta["venue_id"],rid,p)
        ids={n:x["id"] for n,x in mp["races"].items()}
        if (mp["ordinal"]!=item["ordinal"] or mr["ordinal"]!=item["ordinal"] or mp["meeting_id"]!=mr["meeting_id"]
            or ids!={n:x["id"] for n,x in mr["races"].items()}
            or any(ids.get(x["ordinal"])!=x["id"] for x in rows.values())
            or title_key(mp["races"][item["ordinal"]]["title"])!=title_key(meta["races"][i-1]["title"])
            or title_key(mr["races"][item["ordinal"]]["title"])!=title_key(meta["races"][i-1]["title"])):
            raise ValueError("mapped race identity changed")
        if meeting_id is None:meeting_id=mp["meeting_id"]
        elif meeting_id!=mp["meeting_id"]:raise ValueError("different meetings")
        programs[i]=p;results[i]=r
    return {**verify(day,programs,results,games,archive),"mapping":mapping,"meeting_id":meeting_id}
