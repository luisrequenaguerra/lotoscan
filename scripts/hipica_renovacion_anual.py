"""Year-independent annual horse calendar discovery. No SELAE calls or writes to main."""
import calendar
import datetime as dt
import hashlib
import re
import unicodedata
from collections import Counter
from html.parser import HTMLParser
from urllib.parse import urljoin,urlsplit,unquote

HOME="https://www.hipodromos.org/"
MONTHS="ENERO FEBRERO MARZO ABRIL MAYO JUNIO JULIO AGOSTO SEPTIEMBRE OCTUBRE NOVIEMBRE DICIEMBRE".split()
VENUES={"madrid":"madrid","san sebastian":"san_sebastian","dos hermanas":"dos_hermanas",
        "son pardo":"trote_balear","sanlucar":"sanlucar","pineda":"pineda"}
COLORS={"green":"madrid","gray":"san_sebastian","red":"dos_hermanas",
        "blue":"trote_balear","yellow":"sanlucar","magenta":"pineda"}

def norm(s):
    return " ".join("".join(c for c in unicodedata.normalize("NFKD",s) if not unicodedata.combining(c)).casefold().split())

class Page(HTMLParser):
    def __init__(self,html):
        super().__init__(convert_charrefs=True)
        self.links=[];self.words=[]
        self.feed(html);self.close()
    def handle_starttag(self,tag,attrs):
        if tag=="a":self.links.append(dict(attrs).get("href",""))
    def handle_data(self,data):self.words.append(data)

def official(url):
    p=urlsplit(url)
    return p.scheme=="https" and p.netloc=="www.hipodromos.org" and not p.query and not p.fragment

def article_url(url,year):
    pattern=r"/calendario-definitivo-selae-"+str(year)+r"(?:-asociacion-de-hipodromos)?/?"
    return isinstance(url,str) and official(url) and bool(re.fullmatch(pattern,urlsplit(url).path,re.I))

def article_links(html,year):
    return sorted({u.rstrip("/") for h in Page(html).links if article_url(u:=urljoin(HOME,h),year)})

def pdf_link(html,article,year):
    pattern=r"/wp-content/uploads/\d{4}/(?:0[1-9]|1[0-2])/calendario-definitivo-selae-"+str(year)+r"\.pdf"
    links={u for h in Page(html).links if official(u:=urljoin(article,h)) and re.fullmatch(pattern,unquote(urlsplit(u).path),re.I)}
    if len(links)!=1:raise ValueError("dated definitive calendar PDF absent or ambiguous")
    return links.pop()

def announcement(html,year):
    s=norm(" ".join(Page(html).words))
    if f"calendario definitivo selae {year}" not in s or f"31 de diciembre de {year}" not in s:
        raise ValueError("definitive season identity absent")
    m=re.findall(r"total de (\d+) jornadas,? de las cuales (\d+) seran de trote y (\d+) de galope",s)
    if len(m)!=1:raise ValueError("annual totals absent or ambiguous")
    total,trot,gallop=map(int,m[0])
    patterns={"madrid":r"hipodromo de la zarzuela","san_sebastian":r"hipodromo de san sebastian",
      "dos_hermanas":r"gran hipodromo de andalucia","trote_balear":r"son pardo y manacor",
      "sanlucar":r"real sociedad de carreras de caballos de sanlucar de barrameda","pineda":r"real club pineda de sevilla"}
    counts={}
    for v,p in patterns.items():
        matches=re.findall(p+r"\s*\((\d+)\)",s)
        if len(matches)!=1:raise ValueError("unrecognized venue count: "+v)
        counts[v]=int(matches[0])
    if not 1<=total<=366 or sum(counts.values())!=total or trot!=counts["trote_balear"] or trot+gallop!=total:
        raise ValueError("conflicting announcement totals")
    return counts

def validate_document(doc):
    year=doc["temporada"];rows=doc["jornadas"];counts=doc["totales"]
    if doc.get("version")!=1 or type(year)!=int or not 2026<=year<=2100 or set(counts)!=set(VENUES.values()):
        raise ValueError("invalid annual schema")
    if any(type(n)!=int or n<0 for n in counts.values()):raise ValueError("invalid totals")
    days=[r["fecha"] for r in rows]
    if not 1<=len(days)<=366 or days!=sorted(set(days)) or any(dt.date.fromisoformat(d).year!=year for d in days):
        raise ValueError("invalid annual dates")
    if any(r["estado"]!="programada_anual" or r["sede"] not in counts for r in rows):
        raise ValueError("invalid annual entry")
    if {v:sum(r["sede"]==v for r in rows) for v in counts}!=counts:
        raise ValueError("venue counts differ")
    return rows

def color(rgb):
    r,g,b=rgb
    if max(rgb)-min(rgb)<25:
        if min(rgb)>238:return "white"
        if min(rgb)>95:return "gray"
        return "ink"
    if r>155 and g>120 and b<100 and abs(r-g)<125:return "yellow"
    if r>160 and b>130 and g<130:return "magenta"
    if r>160 and g<100 and b<100:return "red"
    if b>145 and b>r+45 and b>g+25:return "blue"
    if g>115 and g>r+15 and g>b+20:return "green"
    return "unknown"

def extract_calendar(raw,year,counts):
    """Read searchable PDF glyph coordinates and cell backgrounds, never OCR.
    Reject a changed layout, a missing day, unexpected color or totals mismatch.
    """
    import fitz
    if not isinstance(raw,bytes) or not raw.startswith(b"%PDF-") or len(raw)>8_000_000:raise ValueError("invalid PDF")
    with fitz.open(stream=raw,filetype="pdf") as doc:
        if len(doc)!=1:raise ValueError("unexpected page count")
        p=doc[0]
        if p.rotation!=0 or not 200<p.rect.width<1500 or not 200<p.rect.height<2000:raise ValueError("unexpected page geometry")
        words=p.get_text("words")
        plain=norm(p.get_text())
        if f"calendario definitivo selae {year}" not in plain:raise ValueError("PDF season identity absent")
        def center(w):return ((w[0]+w[2])/2,(w[1]+w[3])/2)
        heads=[]
        for m in MONTHS:
            hits=[w for w in words if norm(w[4])==m.lower()]
            if len(hits)!=1:raise ValueError("month heading absent or ambiguous: "+m)
            heads.append(center(hits[0]))
        # The published document is a 3-column, 4-row grid. Derive positions,
        # not fixed pixel coordinates or a hard-coded year's dates.
        xs=[heads[i][0] for i in range(3)]
        ys=[heads[i][1] for i in (0,3,6,9)]
        if xs!=sorted(xs) or ys!=sorted(ys) or min(xs[1]-xs[0],xs[2]-xs[1])<40 or min(b-a for a,b in zip(ys,ys[1:]))<40:
            raise ValueError("unexpected month grid")
        if any(abs(x-xs[i%3])>30 or abs(y-ys[i//3])>10 for i,(x,y) in enumerate(heads)):
            raise ValueError("misaligned month grid")
        legend=[w for w in words if norm(w[4])=="madrid" and center(w)[1]>ys[-1]]
        if len(legend)!=1:raise ValueError("legend missing")
        bottom=center(legend[0])[1]-8
        edges=[0,(xs[0]+xs[1])/2,(xs[1]+xs[2])/2,p.rect.width]
        pix=p.get_pixmap(matrix=fitz.Matrix(2,2),colorspace=fitz.csRGB,alpha=False)
        data=pix.samples
        def background(w):
            # Sample around the printed digit, not its black glyph. Majority
            # over the glyph box avoids depending on font or antialiasing.
            x0,y0,x1,y1=w[:4]
            values=Counter()
            for y in range(max(0,int(y0*2)),min(pix.height,int(y1*2)+1)):
                for x in range(max(0,int(x0*2)-2),min(pix.width,int(x1*2)+3)):
                    i=(y*pix.width+x)*3
                    c=color(data[i:i+3])
                    if c!="ink":values[c]+=1
            if not values:raise ValueError("unreadable cell")
            top,n=values.most_common(1)[0]
            if top=="unknown" or n<sum(values.values())*.55:raise ValueError("ambiguous cell color")
            return top
        out=[]
        for i in range(12):
            month=i+1;row,col=divmod(i,3)
            upper=ys[row];lower=ys[row+1] if row<3 else bottom
            found={}
            for w in words:
                x,y=center(w)
                if edges[col]<x<edges[col+1] and upper<y<lower and re.fullmatch(r"[1-9]|[12]\d|3[01]",w[4]):
                    n=int(w[4])
                    if n in found:raise ValueError("duplicate day")
                    found[n]=w
            days=calendar.monthrange(year,month)[1]
            if set(found)!=set(range(1,days+1)):raise ValueError("missing or extra day: "+str(month))
            coords=[center(found[n]) for n in range(1,days+1)]
            for n in range(1,days):
                x,y=coords[n-1];xx,yy=coords[n]
                if dt.date(year,month,n).weekday()==6:
                    if yy<=y+3 or xx>=x-10:raise ValueError("invalid week transition")
                elif xx<=x+3 or abs(yy-y)>4:raise ValueError("invalid day order")
            for n,w in found.items():
                c=background(w)
                if c=="white":continue
                if c not in COLORS:raise ValueError("unrecognized date color")
                out.append({"fecha":dt.date(year,month,n).isoformat(),"sede":COLORS[c],"estado":"programada_anual"})
    candidate={"version":1,"temporada":year,"totales":counts,"jornadas":sorted(out,key=lambda r:r["fecha"])}
    validate_document(candidate)
    return candidate

def due(last,now):
    if last is None:return True
    days=7 if now.month in (11,12) else 30
    return (now-last).days>=days

def reconcile(previous,candidate):
    """Do not silently remove or move previously published dates.
    A first season can be added; changes are recorded for review."""
    validate_document(candidate)
    if previous is None:return candidate,{"status":"new_season"}
    validate_document(previous)
    if previous["temporada"]!=candidate["temporada"]:raise ValueError("season mismatch")
    old={(r["fecha"],r["sede"]) for r in previous["jornadas"]}
    new={(r["fecha"],r["sede"]) for r in candidate["jornadas"]}
    if old==new:
        # Keep the original transcription and enrich its provenance with
        # the independently matched PDF hash, if supplied by extraction.
        source=candidate.get("fuente",{})
        if source.get("metodo")=="coordenadas_y_color_pdf" and re.fullmatch(r"[a-f0-9]{64}",source.get("sha256","")):
            return {**previous,"fuente":{**previous.get("fuente",{}),**source}},{"status":"unchanged"}
        return previous,{"status":"unchanged"}
    return previous,{"status":"review","added":sorted(new-old),"removed":sorted(old-new)}

def discover_year(index,year,fetch,known_article=None):
    """Injected bounded transport; article and PDF must be publicly advertised."""
    links=article_links(index,year)
    # Revisit a previously identified official article if it has dropped off
    # the home page. Never synthesize an unadvertised URL for a new season.
    if not links and article_url(known_article,year):
        links=[known_article.rstrip("/")]
    if not links:return None,{"status":"not_advertised","year":year}
    if len(links)!=1:raise ValueError("ambiguous article")
    article=links[0]
    html=fetch(article).decode("utf-8")
    counts=announcement(html,year)
    url=pdf_link(html,article,year)
    raw=fetch(url)
    doc=extract_calendar(raw,year,counts)
    doc["fuente"]={"tipo":"calendario_anual_asociacion_hipodromos","url":article,"documento":url,
                   "sha256":hashlib.sha256(raw).hexdigest(),"metodo":"coordenadas_y_color_pdf"}
    return doc,{"status":"extracted","year":year}
