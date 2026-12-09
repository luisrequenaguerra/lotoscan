"""Read-only JCE classification audit with explicit dead heats.
Never publishes prizes or certifies SELAE draw identity.
"""
import re
from actualizar_evidencia_hipica import Tables, norm, dorsal, race_number, matching_table
from hipica_rank_groups import audit_race

def parse_rank_rows(rows, program):
    groups=[]; withdrawn=[]
    for row in rows:
        if len(row)<4:raise ValueError("short result row")
        pos,n=norm(row[0]),dorsal(row[2])
        if pos=="ret":
            withdrawn.append(n)
            continue
        m=re.fullmatch(r"([1-9]\d?)(?:\s*(\(emp\)))?",pos)
        if not m:raise ValueError("unrecognized rank: "+pos)
        rank=int(m[1]);tied=bool(m[2])
        if groups and rank==groups[-1][0]:
            if not tied or not groups[-1][2]:raise ValueError("unmarked tie")
            groups[-1][1].append(n)
        else:
            groups.append((rank,[n],tied))
    if any(tied != (len(ids)>1) for _,ids,tied in groups):
        raise ValueError("incomplete tie marker")
    return audit_race(program,[(rank,ids) for rank,ids,_ in groups],withdrawn,[])

def audit_jce(html,date,venue):
    from datetime import date as Date
    doc=Tables(html)
    stamp=Date.fromisoformat(date).strftime("%d/%m/%Y")
    if norm(venue+" "+stamp) not in [norm(x) for x in doc.headings]:
        raise ValueError("venue/date mismatch")
    programs={}; results={}
    for heading,rows in doc.tables:
        n=race_number(heading)
        if n is None:continue
        if matching_table(rows,["no","caballo","peso","jockey"]):
            if n in programs:raise ValueError("duplicate program")
            programs[n]=[dorsal(row[0]) for row in rows[1:]]
        if matching_table(rows,["pos","nombre","no","dist."]):
            if n in results:raise ValueError("duplicate result")
            results[n]=rows[1:]
    out={}
    for n in sorted(set(programs)|set(results)):
        try:
            if n not in programs or n not in results:raise ValueError("missing program or result")
            out[n]={"status":"audited",**parse_rank_rows(results[n],programs[n])}
        except ValueError as exc:
            out[n]={"status":"pending","reason":str(exc)}
    if not out:raise ValueError("no recognized race tables")
    return out
