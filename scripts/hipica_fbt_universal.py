"""FBT candidate parser. Pure HTML extraction; no HTTP and no publication."""
import datetime as dt
import re
from urllib.parse import parse_qs
from actualizar_evidencia_hipica import Tables,norm,dorsal,matching_table
from investigar_fbt_universal import Navigation

VENUES={1:"Son Pardo",2:"Manacor"}

def identity(html,date,venue_id,race_id):
    if venue_id not in VENUES or type(race_id) is not int or race_id<1:
        raise ValueError("unrecognized venue or race")
    stamp=dt.date.fromisoformat(date).strftime("%d-%m-%Y")
    url=f"https://federaciobaleardetrot.com/verCarrera.php?idCarrera={race_id}&idTipo=1"
    doc=Tables(html)
    nav=Navigation(html,url)
    if norm("Lista Carreras Jornada ("+stamp+")") not in [norm(h) for h in doc.headings]:
        raise ValueError("meeting date missing")
    meetings=set()
    venues=set()
    others={}
    for link in nav.links:
        q=parse_qs(link.get("query",""))
        label=link.get("label","")
        if link.get("path")=="/jornada.php" and label==stamp and set(q)=={"idPrograma"} and len(q["idPrograma"])==1 and q["idPrograma"][0].isdigit():
            meetings.add(int(q["idPrograma"][0]))
        if link.get("path")=="/calendarioCarreras.php" and set(q)=={"anyo","idHipodromo"} and q["anyo"]==[date[:4]]:
            for ident,name in VENUES.items():
                if q["idHipodromo"]==[str(ident)] and norm(label)==norm(name):
                    venues.add(ident)
        if link.get("path")=="/verCarrera.php" and set(q)=={"idCarrera","idTipo"} and q["idTipo"]==["1"] and len(q["idCarrera"])==1 and q["idCarrera"][0].isdigit():
            m=re.fullmatch(r"(\d+) (.+) (\d{2}:\d{2}) h\.",label)
            if m:
                ordinal=int(m[1]); rid=int(q["idCarrera"][0])
                dt.time.fromisoformat(m[3])
                item={"id":rid,"title":m[2],"time":m[3]}
                if ordinal in others and others[ordinal]!=item:
                    raise ValueError("ambiguous ordinal")
                others[ordinal]=item
    own=[re.fullmatch(r"(\d+) - (.+)",h) for h in doc.headings]
    own=[m for m in own if m]
    if len(meetings)!=1 or venues!={venue_id} or len(own)!=1:
        raise ValueError("meeting venue or race identity ambiguous")
    # Require a same-race navigation tab with the requested identifier.
    if not any(x.get("path")=="/verCarrera.php" and parse_qs(x.get("query","")).get("idCarrera")==[str(race_id)] and x.get("label") in ("Resultados","Participantes","Origenes","Lista sanciones") for x in nav.links):
        raise ValueError("requested race identity missing")
    ordinal=int(own[0][1])
    if ordinal in others:
        raise ValueError("current race duplicates linked race")
    others[ordinal]={"id":race_id,"title":own[0][2],"time":None}
    if sorted(others)!=list(range(1,len(others)+1)) or len({v["id"] for v in others.values()})!=len(others):
        raise ValueError("incomplete or duplicate meeting race links")
    return doc,{"date":date,"venue_id":venue_id,"meeting_id":next(iter(meetings)),"ordinal":ordinal,"races":others}

def program(html,date,venue_id,race_id):
    doc,meta=identity(html,date,venue_id,race_id)
    tables=[r for _,r in doc.tables if matching_table(r,["dorsal","colores","%","caballos"])]
    if len(tables)!=1:
        raise ValueError("program missing")
    rows=tables[0][1:]
    ids=[dorsal(row[0]) for row in rows]
    if not ids or len(ids)!=len(set(ids)):
        raise ValueError("invalid program roster")
    return meta,sorted(ids)

def result(html,date,venue_id,race_id,expected):
    doc,meta=identity(html,date,venue_id,race_id)
    tables=[r for _,r in doc.tables if matching_table(r,["posición","tiempo km","caballos","conductor","premio (€)","dorsal"])]
    if len(tables)!=1:
        raise ValueError("result missing")
    groups={};withdrawn=[];nonfinish={};seen=set()
    for row in tables[0][1:]:
        if len(row)<6:
            raise ValueError("short result row")
        pos,n=norm(row[0]),dorsal(row[5])
        if n in seen:
            raise ValueError("duplicate dorsal")
        seen.add(n)
        if pos=="r":
            withdrawn.append(n)
        elif pos in ("a","d"):
            nonfinish[n]="abandoned" if pos=="a" else "disqualified"
        elif re.fullmatch(r"\.?[1-9][0-9]?",pos):
            rank=int(pos.lstrip("."))
            if rank in groups:
                raise ValueError("tie requires explicit interpretation")
            groups[rank]=n
        else:
            raise ValueError("unknown result status: "+pos)
    if sorted(groups)!=list(range(1,len(groups)+1)) or len(groups)<2 or sorted(seen)!=expected:
        raise ValueError("incomplete result or roster mismatch")
    order=[groups[k] for k in sorted(groups)]
    return meta,dict(order=order,participants=sorted(order+list(nonfinish)),
        withdrawn=sorted(withdrawn),unclassified=sorted(nonfinish),
        nonfinish_status=nonfinish,winners=order[:1],second=order[1:2])

def select_mapping(meta,ordinals):
    """Ordinals must be independently sourced from the SELAE program."""
    if len(ordinals)!=5 or len(set(ordinals))!=5 or any(type(i) is not int or i not in meta["races"] for i in ordinals):
        raise ValueError("five explicit physical race ordinals required")
    return {i:meta["races"][o]["id"] for i,o in enumerate(ordinals,1)}
