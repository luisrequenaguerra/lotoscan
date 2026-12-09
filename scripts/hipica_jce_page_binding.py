"""Bind scanned JCE race pages to independent program titles.

Never determine a page's race from its winner, position in the PDF, or
field size. Annexe pages and OCR classifications remain shadow evidence.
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

def bind_pages(minutes_text,expected):
    found={}
    for page_number,page in enumerate(minutes_text.split("\f"),1):
        if not page.strip():continue
        race=page_identity(page,expected)
        if race is None:continue
        if race in found:raise ValueError("duplicate race title in minutes")
        found[race]=(page_number,page)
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
    pages=bind_pages(minutes_text,expected)
    annexes=inspect_annexes(annex_texts,expected)
    observations=withdrawal_observations(minutes_text,program)["withdrawals"]
    jornada,winners,second=draw_identity(games,date)
    records={}
    for race,(page_number,page) in pages.items():
        if winners[race-1] is None:continue
        retired=[r["dorsal"] for r in observations if r["race"]==race]
        records[race]={"page":page_number,**parse_table(page,list(program[race]),retired,
                      official_first=winners[race-1],official_second=second if race==5 else None)}
    # OCR and any annex interpretation are not equivalent to final evidence.
    # Deliberately omit the "final" key consumed by production.
    return {"date":date,"venue":venue,"jornada":jornada,"program":program,
            "withdrawals":observations,"candidates":records,"annexes":annexes,
            "status":"ocr_review_required","certified_for_prizes":False,
            "complete":False}
