"""Conservative V2 structural publication gate; no HTTP or file writes."""
import re
from datetime import date
from decimal import Decimal
from normalizar_resultados_selae import parse
from validar_bonoloto_recuperacion import validate_bono
from validar_resultado_variable import valid as variable_valid

COUNTS={"BONO":6,"LAPR":7,"EMIL":13,"EDMS":6,"ELGR":9,"LAQU":6,"QGOL":5,"LOTU":8,"QUPL":5}
LABELS={"EMIL":["5+2","5+1","5+0","4+2","4+1","3+2","4+0","2+2","3+1","3+0","1+2","2+1","2+0"],
        "EDMS":["6+1","6+0","5+0/1","4+0/1","3+0/1","2+0/1"]}
EXTRAS={"LAPR":("JOKER",7,"joker","LAJO"),"EMIL":("EL_MILLON",1,"millon","LAMI"),"LAQU":("ELIGE8",1,"elige8","ELG8")}

def integer(x,lo,hi):
    return type(x) is int and lo<=x<=hi

def numbers(xs,n,hi):
    return len(xs)==n and len(set(xs))==n and all(integer(x,1,hi) for x in xs)

def identifier(x):
    return bool(re.fullmatch(r"[0-9]{6,20}",str(x)))

def count(x):
    return bool(re.fullmatch(r"[0-9]+|[0-9]{1,3}(?:\.[0-9]{3})+",str(x)))

def money(x):
    # Validate raw syntax before existing normalizer strips thousands dots.
    if not re.fullmatch(r"(?:[0-9]+|[0-9]{1,3}(?:\.[0-9]{3})+)(?:,[0-9]{1,2})?",str(x)):
        return False
    return True

def table_errors(rows,product,n):
    errors=[]
    if len(rows)!=n:return [product+":category_count"]
    if product in LABELS:
        labels=[]
        for p in rows:
            m=re.fullmatch(r"(\d+)ª\s+(.+)",str(p["category_label"]).strip())
            labels.append((int(m[1]),re.sub(r"\s+","",m[2])) if m else None)
        if set(labels)!=set(enumerate(LABELS[product],1)):errors.append(product+":category_identity")
    elif {str(p["category_code"]) for p in rows}!={str(i) for i in range(1,n+1)}:
        errors.append(product+":category_identity")
    for p in rows:
        try:
            a=Decimal(p["amount_eur"])
            if not money(p["raw_amount"]) or not a.is_finite() or a<0 or not count(p["winners"]):
                errors.append(product+":invalid_prize")
            if product in LABELS and (not count(p["winners_europe"]) or int(str(p["winners_europe"]).replace(".",""))<int(str(p["winners"]).replace(".",""))):
                errors.append(product+":invalid_europe_winners")
        except (ValueError,TypeError,ArithmeticError):
            errors.append(product+":invalid_prize")
    return errors

def validate(item,game,day,expected_id=None):
    """Return explicit rejection reasons; empty means structural pass only."""
    errors=[]
    try:
        if game not in COUNTS:return ["unsupported_game"]
        day=date.fromisoformat(day).isoformat()
        if item.get("game_id")!=game or str(item.get("fecha_sorteo",""))[:10]!=day:
            return ["identity_mismatch"]
        ident=str(item.get("id_sorteo"))
        if not identifier(ident) or (expected_id is not None and ident!=str(expected_id)):
            return ["draw_id_mismatch"]
        n=parse(item);r=n["result"]
        errors.extend(x for x in n["issues"] if x!="lototurf_C_R_semantics_pending_validation")
        allowed={game}
        if game in EXTRAS:allowed.add(EXTRAS[game][0])
        if any(p["product"] not in allowed for p in n["prizes"]):errors.append("unsupported_extra_product")
        for field in ("escrutinio","escrutinio_joker","escrutinio_millon","escrutinioElige8","escrutinio_lluvia"):
            raw=item.get(field)
            if raw is not None and (not isinstance(raw,list) or any(not isinstance(p,dict) for p in raw)):
                errors.append(field+":invalid_raw_table")
        errors+=table_errors([p for p in n["prizes"] if p["product"]==game],game,COUNTS[game])
        if game=="BONO":errors+=validate_bono(n)
        if game=="LAPR":
            if not numbers(r["numbers"],6,49) or not integer(r["complementary"],1,49) or r["complementary"] in r["numbers"] or not integer(r["reintegro"],0,9):
                errors.append("invalid_combination")
        if game=="EMIL" and not (numbers(r["numbers"],5,50) and numbers(r["stars"],2,12)):errors.append("invalid_combination")
        if game=="EDMS" and not (numbers(r["numbers"],6,40) and integer(r["dream"],1,5)):errors.append("invalid_combination")
        if game=="ELGR" and not (numbers(r["numbers"],5,54) and integer(r["key_number"],0,9)):errors.append("invalid_combination")
        if game in ("LAQU","QGOL","LOTU","QUPL") and not variable_valid(item,game):errors.append("variable_validation_failed")
        if game in EXTRAS:
            product,size,field,code=EXTRAS[game]
            extra=r[field]
            if not isinstance(extra,dict) or str(extra.get("activo"))!="1" or extra.get("gameid")!=code or not identifier(extra.get("relsorteoid_asociado")):
                errors.append(product+":missing_identity")
            else:
                if game=="LAPR" and not re.fullmatch(r"[0-9]{7}",str(extra.get("combinacion",""))):errors.append("JOKER:invalid_code")
                if game=="EMIL" and not re.fullmatch(r"[A-Z]{3}[0-9]{5}",str(extra.get("combinacion",""))):errors.append("EL_MILLON:invalid_code")
                if game=="EMIL" and extra.get("importe")!=1000000:errors.append("EL_MILLON:unexpected_amount")
            errors+=table_errors([p for p in n["prizes"] if p["product"]==product],product,size)
        if game=="EMIL" and r.get("lluvia"):errors.append("unverified_special_promotion")
    except (ValueError,TypeError,KeyError,AttributeError,ArithmeticError):
        errors.append("invalid_payload")
    return sorted(set(errors))

def response_candidates(payload,game,day,expected_id=None):
    """An empty or mismatched response is not proof of no draw."""
    if not isinstance(payload,list):return None,["invalid_response"]
    matches=[p for p in payload if isinstance(p,dict) and p.get("game_id")==game and str(p.get("fecha_sorteo",""))[:10]==day]
    if len(matches)!=1:return None,["ambiguous_draw" if matches else "draw_not_confirmed"]
    errors=validate(matches[0],game,day,expected_id)
    return (matches[0] if not errors else None),errors
