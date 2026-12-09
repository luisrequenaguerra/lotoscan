"""Bind scanned JCE race pages to independent program titles.

Use explicit program titles first. If an OCR title is missing, permit a
single bounded gap between two identified races only when exactly one page
contains a structurally valid classification covering the independent roster.
Never identify pages by matching SELAE winners or field size alone.
Annexes and OCR classifications remain shadow evidence.
"""
import re
from hipica_discovery import normalized
from hipica_jce_partial_pdf import parse_program,withdrawal_observations
from hipica_jce_horizontal import parse_table
from actualizar_evidencia_hipica import draw_identity

STOP={"premio","real","de","del","la","el","los","las","excmo","excma","y","carrera"}
def words(s):
    return set(re.findall(r"[a-z0-9]+",normalized(s)))-STOP

def titles(program_text):
    result={}
    for line in program_text.splitlines():
        m=re.match(r"^([1-5])[ao°]\s+carrera\s+(.+)$",normalized(line))
        if not m:continue
        n=int(m[1])
        title=words(m[2].split("(",1)[0])
        if n in result or not title:raise ValueError("ambiguous program title")
        result[n]=title
    if set(result)!=set(range(1,6)) or any(a<=b for i,a in result.items() for j,b in result.items() if i!=j):
        raise ValueError("five distinguishable program titles required")
    return result

def page_identity(page,expected):
    # Limit matching to header, not later narrative or biological samples.
    header=[]
    for line in page.splitlines()[:8]:
        if re.search(r"\bpremios\b|\bcondiciones carrera\b",normalized(line)):break
        header.append(line)
    candidates=words(" ".join(header))
    matches=[n for n,title in expected.items() if title<=candidates]
    if len(matches)>1:raise ValueError("page contains conflicting race titles")
    return matches[0] if matches else None

def bind_pages(minutes_text,expected,program=None,withdrawals=()):
    found={}
    pages={i:p for i,p in enumerate(minutes_text.split("\f"),1) if p.strip()}
    for page_number,page in pages.items():
        race=page_identity(page,expected)
        if race is None:continue
        if race in found:raise ValueError("duplicate race title in minutes")
        found[race]=(page_number,page)
    missing=set(expected)-set(found)
    if missing and program is not None:
        # Fallback is deliberately limited to an interior one-race gap
        # bracketed by explicit titles in increasing race/page order.
        anchors=sorted((race,p[0]) for race,p in found.items())
        if any(b[1]<=a[1] for a,b in zip(anchors,anchors[1:])):
            raise ValueError("nonsequential explicit titles; no gap inference")
        used={p[0] for p in found.values()}
        for race in sorted(missing):
            if race-1 not in found or race+1 not in found or race-1 in missing or race+1 in missing:
                continue
            lo,hi=found[race-1][0],found[race+1][0]
            retired=[r["dorsal"] for r in withdrawals if r["race"]==race]
            choices=[]
            for n,page in pages.items():
                if not lo<n<hi or n in used:continue
                try:
                    # No official winner or second supplied: independent
                    # structural evidence only, with all programmed dorsals.
                    parse_table(page,list(program[race]),retired,official_first=None)
                except ValueError:
                    continue
                choices.append((n,page))
            if len(choices)==1:
                found[race]=choices[0]
                used.add(choices[0][0])
    if set(found)!=set(expected):
        raise ValueError("unbound race pages: "+str(sorted(set(expected)-set(found))))
    return found

def inspect_annexes(annex_texts,expected):
    out=[]
    for name,text in annex_texts.items():
        if not text.strip():raise ValueError("empty annex")
        races=[]
        for page in text.split("\f"):
            if not page.strip():continue
            race=page_identity(page,expected)
            if race is None:raise ValueError("unbound annex page")
            races.append(race)
        out.append({"document":name,"races":sorted(set(races)),"status":"review_required"})
    return out

def candidate(date,venue,program_text,minutes_text,annex_texts,games):
    program=parse_program(program_text,date,venue)
    expected=titles(program_text)
    observations=withdrawal_observations(minutes_text,program)["withdrawals"]
    explicit={i for i in expected if any(page_identity(p,expected)==i for p in minutes_text.split("\f"))}
    pages=bind_pages(minutes_text,expected,program,observations)
    annexes=inspect_annexes(annex_texts,expected)
    jornada,winners,second=draw_identity(games,date)
    records={}
    for race,(page_number,page) in pages.items():
        if winners[race-1] is None:continue
        retired=[r["dorsal"] for r in observations if r["race"]==race]
        records[race]={"page":page_number,"binding":"title" if race in explicit else "bounded_roster_gap",**parse_table(page,list(program[race]),retired,
                      official_first=winners[race-1],official_second=second if race==5 else None)}
    # OCR and any annex interpretation are not equivalent to final evidence.
    # Deliberately omit the "final" key consumed by production.
    return {"date":date,"venue":venue,"jornada":jornada,"program":program,
            "withdrawals":observations,"candidates":records,"annexes":annexes,
            "status":"ocr_review_required","certified_for_prizes":False,
            "complete":False}
