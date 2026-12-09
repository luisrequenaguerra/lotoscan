"""Independent shadow projection of certified race classifications.

SELAE rules June 2026, 10.3 and 22.3 (ties), 11 and 23 (suspension).
This module derives eligible result positions, NOT prize amounts.
Caller must provide independently verified program and official final evidence.
No network, no production archive changes.
"""
from hipica_rank_groups import audit_race

RULES_SOURCE = "https://www.loteriasyapuestas.es/f/loterias/documentos/normativa/Normativa%20de%20los%20juegos/Normas_de_las_Apuestas_Hi%CC%81picas_junio_2026.pdf"

def race_positions(program, groups, withdrawn, unclassified, *, race, official_first, official_second=None, game="QUPL"):
    if game not in ("QUPL","LOTU") or type(race) is not int or not 1<=race<=5 or game=="LOTU" and race!=4:
        raise ValueError("invalid game or race")
    max_dorsal=12 if game=="LOTU" else 20
    if any(type(n) is not int or not 1<=n<=max_dorsal for n in program):
        raise ValueError("program outside game range")
    fifth=game=="QUPL" and race==5
    if type(official_first) is not int or not 1<=official_first<=max_dorsal:
        raise ValueError("missing official first")
    if fifth:
        if type(official_second) is not int or not 1<=official_second<=20 or official_second==official_first:
            raise ValueError("missing or inconsistent official second")
    elif official_second is not None:
        raise ValueError("second position not used")
    a=audit_race(program, groups, withdrawn, unclassified, winner=official_first, second=official_second)
    first=a["winners"]
    # Physical rank 2 is absent if rank 1 is tied. Rule 10.3 makes
    # every distinct ordered pair of joint winners eligible in race 5.
    second=(first if len(first)>1 else a["second"]) if fifth else []
    if fifth and (not second or official_second not in second):
        raise ValueError("official second not supported by classification")
    pairs=[[x,y] for x in first for y in second if x!=y]
    return {"method":"race","race":race,"game":game,
            "eligible_first":first,"eligible_second":second,"eligible_pairs":pairs,
            "participants":a["participants"],"withdrawn":a["withdrawn"],
            "ties":a["ties"],"rank_groups":a["rank_groups"],
            "rules":"10.3" if game=="QUPL" else "22.3",
            "source":RULES_SOURCE,"certified_for_prizes":False}

def suspension_gate(*, race, game, official_first, official_second=None, notice_verified=False, draw_verified=False):
    """No synthetic classification, no invented replacement lottery.

    Even if an ordinary result has a winner, it cannot establish that the
    substitute draw happened. An independently verified official notice and
    draw record are necessary; this prototype deliberately leaves payout
    and validation of substitute-draw ranges to a separate integration.
    """
    if game not in ("LOTU","QUPL") or type(race) is not int or not 1<=race<=5 or game=="LOTU" and race!=4:
        raise ValueError("invalid game or race")
    limit=12 if game=="LOTU" else 20
    if type(official_first) is not int or not 1<=official_first<=limit:
        raise ValueError("invalid official result")
    fifth=game=="QUPL" and race==5
    if fifth and (type(official_second) is not int or not 1<=official_second<=20 or official_first==official_second) or not fifth and official_second is not None:
        raise ValueError("invalid official second")
    if type(notice_verified) is not bool or type(draw_verified) is not bool:
        raise ValueError("verification flags must be boolean")
    return {"method":"substitute_draw","status":"pending_evidence" if not (notice_verified and draw_verified) else "pending_integration",
            "race":race,"game":game,"official_first":official_first,"official_second":official_second,
            "rules":"11" if game=="QUPL" else "23","source":RULES_SOURCE,
            "certified_for_prizes":False}
