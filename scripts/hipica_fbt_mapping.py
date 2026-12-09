"""Independent trotting meeting matching; no network or publication.

SELAE race numbering can differ from the track's race numbering.
Require exact horse identity (dorsal + name) and a unique chronological
mapping rather than assuming a fixed offset or relying on winners alone.
"""
from hipica_discovery import normalized
from actualizar_evidencia_hipica import Tables, matching_table, dorsal

def roster(entries):
    if not isinstance(entries,(dict,list)):
        raise ValueError("invalid roster")
    rows=list(entries.items()) if isinstance(entries,dict) else entries
    result={}
    for n,name in rows:
        n=dorsal(str(n))
        if not isinstance(name,str) or not normalized(name) or n in result:
            raise ValueError("invalid or duplicate horse identity")
        result[n]=normalized(name)
    if len(result)<2 or len(set(result.values()))!=len(result):
        raise ValueError("incomplete or ambiguous horse identities")
    return result

def fbt_roster(html):
    tables=[rows for _,rows in Tables(html).tables if matching_table(rows,
                ["posición","tiempo km","caballos","conductor","premio (€)","dorsal"])]
    if len(tables)!=1:
        raise ValueError("missing or ambiguous FBT result table")
    return roster([(row[5],row[2]) for row in tables[0][1:] if len(row)>=6])

def map_meeting(program,candidates,date,venue,winners=None,second=None):
    """Match five independently established SELAE race rosters to FBT races.
    Require all candidates to be for the same verified date and venue.
    Do not guess missing names or alter the ordering of the source.
    """
    if set(program)!=set(range(1,6)):
        raise ValueError("five independent program races required")
    expected={i:roster(program[i]) for i in range(1,6)}
    by_ordinal={}
    for c in candidates:
        n=c["ordinal"]
        if c["date"]!=date or c["venue"]!=venue or type(n)is not int or n<1 or n in by_ordinal:
            raise ValueError("ambiguous or foreign federation race")
        names=roster(c["horses"])
        r=c["result"]
        participants=r["participants"]
        withdrawn=r["withdrawn"]
        if (len(participants)!=len(set(participants)) or len(withdrawn)!=len(set(withdrawn))
            or set(participants)&set(withdrawn) or set(participants+withdrawn)!=set(names)):
            raise ValueError("result roster differs from horse identities")
        by_ordinal[n]=(c,names)
    possible=[]
    for start in sorted(by_ordinal):
        # The five support races are consecutive in this candidate model;
        # unusual schedules remain pending rather than matching by guess.
        if all(start+i-1 in by_ordinal and by_ordinal[start+i-1][1]==expected[i] for i in range(1,6)):
            possible.append(start)
    if len(possible)!=1:
        raise ValueError("no unique five-race mapping")
    matched={i:by_ordinal[possible[0]+i-1][0] for i in range(1,6)}
    for i,c in matched.items():
        if winners is not None and winners[i-1] is not None and c["result"]["winners"]!=[winners[i-1]]:
            raise ValueError("federation winner differs from SELAE")
        if i==5 and second is not None and c["result"]["second"]!=[second]:
            raise ValueError("federation runner-up differs from SELAE")
    return matched
