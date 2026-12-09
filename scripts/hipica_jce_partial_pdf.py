"""Conservative reader for the JCE definitive program and withdrawal notices.

Pineda 2026-12-08 is the first real fixture. OCR text alone is never a
complete result: a recognized withdrawal is a partial observation only.
The caller must first verify the advertised document identity and hashes.
"""
import datetime as dt
import re
from hipica_discovery import normalized
from actualizar_evidencia_hipica import dorsal

VENUE_LABELS={
    "pineda":"hipodromo de pineda",
    "gha":"gran hipodromo de andalucia",
    "zarzuela":"hipodromo de la zarzuela",
    "lasarte":"hipodromo de lasarte",
    "sanlucar":"sanlucar de barrameda",
}

def horse_name(value):
    # Equipment codes and claiming price are not part of horse identity.
    value=re.sub(r"\s*\(\d{1,3}(?:\.\d{3})+\)\s*$","",value)
    value=re.sub(r"\s*\([A-Z]{2,3}\)\s*$","",value,flags=re.I)
    return normalized(value)

def parse_program(text,date,venue):
    stamp=dt.date.fromisoformat(date).strftime("%d/%m/%Y")
    header=normalized("\n".join(text.splitlines()[:5]))
    if venue not in VENUE_LABELS or VENUE_LABELS[venue] not in header or "participantes definitivos "+stamp not in header:
        raise ValueError("definitive program identity mismatch")
    races={};race=None;active=False;headers=set()
    for line in text.splitlines():
        norm=normalized(line)
        title=re.match(r"^([1-5])(?:a|o|°)\s+carrera\b",norm)
        if title:
            race=int(title[1])
            if race in races:raise ValueError("duplicate race")
            races[race]={};active=False;continue
        if re.match(r"^no\s+caballo\s+edad\s+kg\b",norm):
            if race is None or race in headers:raise ValueError("unexpected program table")
            headers.add(race);active=True;continue
        if not active:continue
        if not norm:
            if races[race]:active=False
            continue
        row=re.match(r"^\s*(\d{1,2})\s+(.+?)\s{2,}(?:(?:\(\d+\)\s*)+\s+)?(\d{1,2})\s+(\d{2}(?:[,.]\d)?)\s{2,}\S",line)
        if not row:
            if races[race] and re.match(r"^\(\d+\)\s+",norm):
                active=False
                continue
            raise ValueError("unrecognized program row")
        n=dorsal(row[1]);name=horse_name(row[2])
        if n in races[race] or not name or not re.search(r"[a-z]",name):
            raise ValueError("invalid horse identity")
        races[race][n]=name
    if set(races)!=set(range(1,6)) or headers!=set(races):
        raise ValueError("five definitive tables required")
    # This layout uses sequential dorsals. Do not silently accept omitted rows.
    for roster in races.values():
        if len(roster)<2 or sorted(roster)!=list(range(1,len(roster)+1)) or len(set(roster.values()))!=len(roster):
            raise ValueError("incomplete or ambiguous roster")
    return races

def withdrawal_observations(text,program):
    """Recognize only explicit authorization, matched by both number and name.

    The OCR spelling 'reürada' is observed in the real acta. An absent notice
    is not proof that no horse was withdrawn. Never infer from historical form,
    injury reports, or a number without a unique horse identity.
    """
    s=normalized(text)
    found={}
    for m in re.finditer(r"\bse autoriza la (?:retirada|reurada) del participante\s+n(?:o|e|°)?\s*(\d{1,2})\s+",s):
        n=dorsal(m[1])
        following=s[m.end():]
        hits=[(i,name) for i,roster in program.items() if (name:=roster.get(n)) and re.match(re.escape(name)+r"(?![\w'-])",following)]
        if len(hits)!=1:
            raise ValueError("withdrawal cannot be matched uniquely")
        i,name=hits[0]
        found[(i,n)]={"race":i,"dorsal":n,"horse":name,"status":"withdrawal_observed"}
    return {"withdrawals":[found[k] for k in sorted(found)],"complete":False,"certified_for_prizes":False}

def inspect_program_and_minutes(program_text,minutes_text,date,venue):
    p=parse_program(program_text,date,venue)
    obs=withdrawal_observations(minutes_text,p)
    return {"date":date,"venue":venue,"program":p,**obs}
