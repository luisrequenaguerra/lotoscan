"""Federation trotting result audit across venues; no prize certification.

A result roster alone is not independent proof of completeness. The caller
must supply a separately verified official program to certify a full record.
"""
import re
from actualizar_evidencia_hipica import Tables, norm, matching_table, result_rows
from hipica_discovery import normalized

VENUES={
    "son_pardo":("son pardo",),
    "manacor":("hipodrom manacor","hipodrom de manacor"),
    "mao":("hipodrom municipal de mao","hipodrom de mao"),
    "torre_del_ram":("hipodrom torre del ram","hipodrom de torre del ram"),
    "sant_rafel":("hipodrom sant rafel","hipodrom de sant rafel"),
}
def audit_fbt(html,date,venue,ordinal,expected=None):
    from datetime import date as Date
    stamp=Date.fromisoformat(date).strftime("%d-%m-%Y")
    if venue not in VENUES:raise ValueError("unknown trotting venue")
    doc=Tables(html)
    words=normalized(" ".join(doc.words))
    labels=VENUES[venue]
    if not any(re.search(r"lista carreras jornada\s*\(\s*"+re.escape(stamp)+r"\s*\)\s*==\s*"+re.escape(label)+r"\s*==",words) for label in labels):
        raise ValueError("meeting date or venue absent")
    if not any(re.match(r"^"+str(ordinal)+r"\s*-\s+",h) for h in doc.headings):
        raise ValueError("race ordinal absent")
    tables=[rows for _,rows in doc.tables if matching_table(rows,["posición","tiempo km","caballos","conductor","premio (€)","dorsal"])]
    if len(tables)!=1:raise ValueError("missing or ambiguous result table")
    result=result_rows(tables[0][1:],0,5,{"r"},{"a","d"})
    roster=sorted(result["participants"]+result["withdrawn"])
    if expected is not None and (len(expected)!=len(set(expected)) or roster!=sorted(expected)):
        raise ValueError("program and result roster differ")
    return {"status":"roster_matched" if expected is not None else "result_observed",
            "venue":venue,"date":date,"ordinal":ordinal,"roster":roster,
            "result":result,"certified_for_prizes":False}
