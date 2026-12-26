"""JCE candidate only. No HTTP, no publication, no automatic race mapping."""
import datetime as dt
import re
from actualizar_evidencia_hipica import Tables, norm, dorsal, race_number, matching_table, draw_identity

VENUES = {
    1: "La Zarzuela", 2: "G.H. Andalucía", 3: "San Sebastián",
    6: "Pineda", 10: "Sanlúcar de Barrameda",
}

def classify(rows):
    groups, withdrawn, seen = {}, [], set()
    explicit_ties = set()
    for row in rows:
        if len(row) < 3:
            raise ValueError("short result row")
        pos, n = norm(row[0]), dorsal(row[2])
        if n in seen:
            raise ValueError("duplicate dorsal")
        seen.add(n)
        if pos == "ret":
            withdrawn.append(n)
            continue
        m = re.fullmatch(r"([1-9][0-9]?)( \(emp\))?", pos)
        if not m:
            raise ValueError("unrecognized JCE status: " + pos)
        rank = int(m[1])
        groups.setdefault(rank, []).append(n)
        if m[2]:
            explicit_ties.add((rank,n))
    next_rank = 1
    order, ranks = [], []
    for rank, ns in groups.items():
        if rank != next_rank:
            raise ValueError("nonstandard rank sequence")
        marked = {n for k,n in explicit_ties if k == rank}
        if (len(ns)>1 and marked != set(ns)) or (len(ns)==1 and marked):
            raise ValueError("unconfirmed dead heat")
        if rank <= 2 and len(ns) > 1:
            raise ValueError("winning or second-place tie requires separate prize rules")
        ranks.append({"rank":rank,"dorsals":ns})
        order.extend(ns)
        next_rank += len(ns)
    if len(order)<2:
        raise ValueError("incomplete result")
    return dict(order=order, rank_groups=ranks, participants=sorted(order),
                withdrawn=sorted(withdrawn), unclassified=[],
                winners=order[:1], second=order[1:2])

def extract(html,date,venue_id,race_map,needed=None):
    """race_map must come from independently verified SELAE program identity.
    Keys are SELAE race numbers, values are physical meeting race ordinals.
    Do not infer this mapping from chronological order or matching winners.
    """
    if venue_id not in VENUES:
        raise ValueError("unknown venue")
    if set(race_map)!=set(range(1,6)) or len(set(race_map.values()))!=5 or any(type(v) is not int or v<1 for v in race_map.values()):
        raise ValueError("five explicit physical race ordinals required")
    doc=Tables(html)
    heading=VENUES[venue_id]+" "+dt.date.fromisoformat(date).strftime("%d/%m/%Y")
    if norm(heading) not in [norm(h) for h in doc.headings]:
        raise ValueError("meeting date or venue absent")
    needed=set(race_map) if needed is None else set(needed)
    if not needed or not needed<=set(race_map):raise ValueError("invalid race coverage")
    physical=set(race_map.values())
    required={race_map[i] for i in needed}
    p,r={},{}
    for h, rows in doc.tables:
        i=race_number(h)
        if i not in physical:
            continue
        if matching_table(rows,["no","caballo","peso","jockey"]):
            if i in p:
                raise ValueError("duplicate program table")
            ids=[dorsal(row[0]) for row in rows[1:]]
            if not ids or len(ids)!=len(set(ids)):
                raise ValueError("invalid roster")
            p[i]=sorted(ids)
        if i in required and matching_table(rows,["pos","nombre","no","dist."]):
            if i in r:
                raise ValueError("duplicate result table")
            r[i]=classify(rows[1:])
    if set(p)!=physical or set(r)!=required:
        raise ValueError("incomplete mapped races")
    for i in required:
        if sorted(r[i]["participants"]+r[i]["withdrawn"])!=p[i]:
            raise ValueError("result roster differs from program")
    return {i:p[j] for i,j in race_map.items()}, {i:r[j] for i,j in race_map.items() if i in needed}

def contrast_official(date, games, records):
    jornada,winners,second=draw_identity(games,date)
    for i, win in enumerate(winners,1):
        if win is not None and records[i]["winners"]!=[win]:
            raise ValueError("SELAE winner mismatch")
    if second is not None and records[5]["second"]!=[second]:
        raise ValueError("SELAE second mismatch")
    if any(n>12 for n in records[4]["participants"]):
        raise ValueError("Lototurf field exceeds supported dorsals")
    return jornada
