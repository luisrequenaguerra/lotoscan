"""Discover official dated JCE event documents as an alternative to result tables.

Only published event URLs and public Drive file IDs; no enumeration.
This module identifies sources, not final results. Caller owns transport.
"""
import datetime as dt
import re
from urllib.parse import urlsplit,urljoin
from actualizar_evidencia_hipica import JCE_INDEX,JornadaLinks
from hipica_discovery import MONTHS,normalized

LABELS={
    "pineda":("r.c. pineda","real club pineda","pineda"),
    "gha":("g.h. andalucia","gran hipodromo de andalucia"),
    "zarzuela":("la zarzuela","hipodromo de la zarzuela"),
    "lasarte":("san sebastian","lasarte"),
    "sanlucar":("sanlucar de barrameda","sanlucar"),
}
DOC_KINDS={"participantes definitivos":"program","acta comisarios":"minutes",
           "anexo acta comisarios":"annex"}
def event_link(index_html,date,venue):
    day=dt.date.fromisoformat(date)
    if venue not in LABELS:raise ValueError("unknown JCE venue")
    date_label=f"{day.day} de {MONTHS[day.month-1]}"
    found=set()
    for href,label in JornadaLinks(index_html).links:
        u=urlsplit(urljoin(JCE_INDEX,href))
        if u.scheme!="https" or u.netloc!="jockey-club.es" or not re.fullmatch(r"/jornada/[a-z0-9-]+/",u.path) or u.query or u.fragment:
            continue
        if any(re.fullmatch(r"0?"+re.escape(date_label)+r"\s*[–—-]\s*"+re.escape(v),normalized(label)) for v in LABELS[venue]):
            found.add(u.geturl())
    if len(found)!=1:raise ValueError("official event missing or ambiguous")
    return found.pop()

def document_links(event_html,date,venue):
    day=dt.date.fromisoformat(date)
    if venue not in LABELS:raise ValueError("unknown JCE venue")
    stamp=day.strftime("%d-%m-%Y")
    found={}
    for href,label in JornadaLinks(event_html).links:
        label=normalized(label)
        kind=None
        for prefix,key in DOC_KINDS.items():
            if any(label==f"{prefix} {v} {stamp}" for v in LABELS[venue]):
                kind=key
                break
        if not kind:continue
        u=urlsplit(href)
        m=re.fullmatch(r"/file/d/([A-Za-z0-9_-]{10,100})/view",u.path)
        if u.scheme!="https" or u.netloc!="drive.google.com" or u.fragment or not m:
            continue
        # The link may contain a Drive sharing parameter. Only the exact
        # public document identifier is used; never follow arbitrary URLs.
        found.setdefault(kind,set()).add(m[1])
    if any(len(ids)!=1 for ids in found.values()):
        raise ValueError("ambiguous official event documents")
    if not {"program","minutes"}<=set(found):
        raise ValueError("dated program or stewards minutes not advertised")
    return {kind:"https://drive.usercontent.google.com/download?id="+next(iter(ids))+"&export=download&confirm=t"
            for kind,ids in sorted(found.items())}
