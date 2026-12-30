"""Independent official La Zarzuela HTML adapter. Candidate only.

Use exact linked physical race IDs, never guess IDs or assume the first five
physical races are SELAE's five races. Compare against an independently mapped
official program roster; incomplete or ambiguous evidence cannot be published.
"""
import datetime as dt
import re
from html.parser import HTMLParser
from urllib.parse import urljoin,urlsplit
from actualizar_evidencia_hipica import Tables,norm,result_rows

HOST="https://www.hipodromodelazarzuela.es"
WEEKDAYS=("lunes","martes","miércoles","jueves","viernes","sábado","domingo")
MONTHS=("enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre")
HEADER=["posición","caballo","peso","edad","dist.","mant.","divid."]

def display(day):
    d=dt.date.fromisoformat(day)
    return f"{WEEKDAYS[d.weekday()]}, {d.day} de {MONTHS[d.month-1]} de {d.year}"

def race_url(url,day):
    u=urlsplit(url)
    m=re.fullmatch(r"/carreras/carrera/([1-9]\d{0,8})/"+day.replace("-",""),u.path)
    if (u.scheme,u.netloc,u.query,u.fragment)!=("https","www.hipodromodelazarzuela.es","","") or not m:
        raise ValueError("unexpected race link")
    return int(m[1])

class Rows(HTMLParser):
    def __init__(self,html):
        super().__init__(convert_charrefs=True)
        self.rows=[];self.row=None;self.cell=None;self.feed(html);self.close()
    def handle_starttag(self,tag,attrs):
        if tag=="tr":self.row=[]
        elif tag in ("td","th") and self.row is not None:self.cell={"text":[],"links":[]}
        elif tag=="a" and self.cell is not None:self.cell["links"].append(dict(attrs).get("href",""))
    def handle_data(self,data):
        if self.cell is not None:self.cell["text"].append(data)
    def handle_endtag(self,tag):
        if tag in ("td","th") and self.cell is not None:
            self.cell["text"]=" ".join(" ".join(self.cell["text"]).split())
            self.row.append(self.cell);self.cell=None
        elif tag=="tr" and self.row is not None:
            self.rows.append(self.row);self.row=None

def meeting(html,day):
    doc=Tables(html)
    if not any(norm(h)==display(day) for h in doc.headings):
        raise ValueError("meeting date missing")
    out={}
    for row in Rows(html).rows:
        if len(row)<7:continue
        ordinal=norm(row[6]["text"])
        m=re.fullmatch(r"(?:carrera:\s*)?([1-9]\d?)",ordinal)
        if not m:continue
        n=int(m[1])
        urls=set()
        for href in row[0]["links"]:
            u=urljoin(HOST+"/",href)
            try:race_url(u,day)
            except ValueError:continue
            urls.add(u)
        if len(urls)!=1 or n in out:raise ValueError("ambiguous physical race")
        title=row[0]["text"]
        tm=re.fullmatch(r"(?:hora:\s*)?(\d{2}:\d{2})",norm(row[5]["text"]))
        distance=re.fullmatch(r"(?:dist\.:\s*)?([0-9.]+)",norm(row[1]["text"]))
        if not title or not tm or not distance:raise ValueError("missing race identity")
        dt.time.fromisoformat(tm[1])
        out[n]={"ordinal":n,"title":title,"time":tm[1],"distance":int(distance[1].replace(".","")),"url":urls.pop()}
    if not out or sorted(out)!=list(range(1,len(out)+1)) or len({v["url"] for v in out.values()})!=len(out):
        raise ValueError("incomplete meeting")
    return out

def race(html,day,physical,url,roster):
    race_url(url,day)
    doc=Tables(html)
    text=norm(" ".join(doc.words))
    if display(day) not in text:raise ValueError("race date missing")
    # Selected race is plain text; the page also has navigation links for
    # every other race. Bind identity to its title and exact advertised URL.
    if not any(norm(h)==norm(physical["title"]) for h in doc.headings):
        raise ValueError("race title mismatch")
    if physical["url"]!=url:raise ValueError("race URL mismatch")
    tables=[rows for _,rows in doc.tables if rows and [norm(x) for x in rows[0][:7]]==HEADER]
    if len(tables)!=1:raise ValueError("missing or ambiguous result table")
    rows=tables[0][1:]
    # 97 = withdrawn; 95 = stopped after starting, never a withdrawal.
    # Other exceptional finishing statuses still require separate review.
    if any(norm(r[0]) in {"93","94","96","98","99"} for r in rows):
        raise ValueError("exceptional finishing status requires review")
    if "97 - retirado" not in text:raise ValueError("withdrawal legend missing")
    if any(norm(r[0])=="95" for r in rows) and "95 - parado" not in text:raise ValueError("nonfinish legend missing")
    result=result_rows(rows,0,5,{"97"},{"95"})
    if sorted(result["participants"]+result["withdrawn"])!=sorted(roster):
        raise ValueError("independent program roster mismatch")
    return result
