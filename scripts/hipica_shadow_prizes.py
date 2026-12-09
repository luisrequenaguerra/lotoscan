"""Shadow-only ticket race matching, separate from the deployed prize engine.

Uses independently audited classifications. Missing/contradictory evidence
must never be converted to a negative result. No publication or payout.
"""
from hipica_exception_rules import race_positions

def predecessor(n, participants, maximum, excluded=None):
    if type(n) is not int or not 1<=n<=maximum:
        raise ValueError("invalid ticket dorsal")
    for offset in range(maximum):
        candidate=(n-1-offset)%maximum+1
        if candidate in participants and candidate!=excluded:
            return candidate
    raise ValueError("no eligible substitute")

def match_race(record, pick, second_pick=None):
    """Match one elementary pick, not the prize category.
    The input record is a shadow projection, not an archive entry.
    """
    if not record or record.get("method")!="race":
        return {"state":"pending","reason":"missing final race evidence"}
    game,race=record["game"],record["race"]
    max_dorsal=12 if game=="LOTU" else 20
    fifth=game=="QUPL" and race==5
    if type(pick) is not int or not 1<=pick<=max_dorsal or fifth and (type(second_pick) is not int or not 1<=second_pick<=max_dorsal or pick==second_pick) or not fifth and second_pick is not None:
        return {"state":"review","reason":"invalid ticket dorsal"}
    participants=set(record["participants"])
    withdrawn=set(record["withdrawn"])
    if game=="QUPL" and any(n not in participants|withdrawn for n in ([pick,second_pick] if fifth else [pick])):
        return {"state":"review","reason":"unverified programmed dorsal"}
    try:
        # Preserve the existing fifth-race predecessor rule: original second
        # pick is excluded when replacing first; effective first when replacing second.
        effective=pick if pick in participants else predecessor(pick,participants,max_dorsal,second_pick if fifth else None)
        first_hit=effective in record["eligible_first"]
        if not fifth:
            return {"state":"matched","effective":effective,"first_hit":first_hit}
        second=second_pick if second_pick in participants and second_pick!=effective else predecessor(second_pick,participants,max_dorsal,effective)
        return {"state":"matched","effective":effective,"effective_second":second,
                "first_hit":first_hit,"second_hit":second in record["eligible_second"],
                "pair_hit":[effective,second] in record["eligible_pairs"]}
    except ValueError:
        return {"state":"pending","reason":"substitution cannot be resolved"}

def quintuple_shadow(records, picks):
    if len(picks)!=6:
        return {"state":"review","reason":"six picks required"}
    result=[]
    for race in range(1,6):
        record=records.get(race)
        if record and (record.get("game")!="QUPL" or record.get("race")!=race):
            return {"state":"pending","reason":"race identity mismatch"}
        result.append(match_race(record,picks[race-1],picks[5] if race==5 else None))
    if any(r["state"]!="matched" for r in result):
        return {"state":"review" if any(r["state"]=="review" for r in result) else "pending","races":result}
    hits=sum(r["first_hit"] for r in result)
    second=result[-1]["second_hit"]
    category=2 if hits==5 and second else 3 if hits==5 else 4 if hits==4 and second else 5 if hits==4 else None
    return {"state":"candidate","category_code":category,"hits":hits,"second_hit":second,
            "races":result,"certified_for_prizes":False}

def lototurf_shadow(record, numbers, official_numbers, horse):
    if any(not isinstance(a,(list,tuple)) or len(a)!=6 or len(set(a))!=6 or any(type(n) is not int or not 1<=n<=31 for n in a) for a in (numbers,official_numbers)):
        return {"state":"review","reason":"invalid number combination"}
    if not record or record.get("game")!="LOTU" or record.get("race")!=4:
        return {"state":"pending","reason":"missing verified fourth race"}
    h=match_race(record,horse)
    if h["state"]!="matched":return h
    hits=len(set(numbers)&set(official_numbers))
    category=(6-hits)*2+(1 if h["first_hit"] else 2) if hits>=4 else 7 if hits==3 and h["first_hit"] else None
    return {"state":"candidate","category_code":category,"hits":hits,"horse_hit":h["first_hit"],
            "effective":h["effective"],"certified_for_prizes":False}
