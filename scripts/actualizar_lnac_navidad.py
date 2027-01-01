"""Consulta anual LNAC 108. Resultado completo o pendiente; sin publicación."""
import json,re,time
from datetime import datetime,timezone
from pathlib import Path
from actualizar_resultados_130 import BASE
from transporte_lnac_compartido import fetch
from normalizar_lnac_108 import normalize
from motor_navidad_108 import calculate,QUOTAS
from consultar_navidad_119 import premios_mayores
from collections import Counter
def discover(raw,year):
    rows=json.loads(raw)
    if not isinstance(rows,list):raise ValueError("Calendario inválido")
    matches=[r for r in rows if r.get("game_id")=="LNAC" and str(r.get("fecha_sorteo","")).startswith(f"{year}-12-22") and "NAVIDAD" in r.get("nombre","").upper()]
    if len(matches)!=1:raise ValueError("Sorteo no identificado unívocamente")
    draw=str(matches[0].get("id_sorteo",""))
    if not re.fullmatch(r"[0-9]+",draw):raise ValueError("Identificador inválido")
    return draw
def extract(html):
    a=html.find("startSimpleTablas");b=html.find("endSimpleTablas",a+1)
    if a<0 or b<=a:raise ValueError("Tablas no disponibles (marcadores ausentes)")
    # SELAE puede representar el décimo con un cero inicial adicional.
    entries=[(n[-5:].zfill(5),int(t),int(w)) for n,t,w in re.findall(r"\[((?:0[0-9]{5}|[0-9]{1,5}))\]\s*=\s*(\d+):(\d+)\s*;",html[a:b])]
    slots=Counter((t,w) for n,t,w in entries)
    expected=Counter({(t,w):20 for t in range(1,10) for w in range(1,11)})+Counter({(10,1):7})
    if slots!=expected or len({n for n,t,w in entries})!=1807:
        print("NAVIDAD_TABLE_DIAG",json.dumps({"records":len(entries),"unique":len({n for n,t,w in entries}),"missing_slots":{f"{t}:{w}":v for (t,w),v in (expected-slots).items()},"extra_slots":{f"{t}:{w}":v for (t,w),v in (slots-expected).items()}}),flush=True)
        raise ValueError("Tablas incompletas o distribución inesperada")
    return entries
def assess(raw,entries,year,draw):
    try:
        data=normalize(raw,entries,year,draw)
        majors=premios_mayores(raw)
        result=calculate(majors,[e["decimo"] for e in data["extraccionesDeCincoCifras"]])
        for n,parts in majors.items():
            if sum(v for c,v in result[n])!=parts[0]["prize_raw"]:raise ValueError("Importe oficial discordante")
        return {"status":"complete","data":data}
    except (ValueError,TypeError,KeyError,AttributeError) as e:
        return {"status":"pending","reason":str(e)}
def calendar_id(year,root=Path(".")):
    """Use only the uniquely identified official calendar row; otherwise discover."""
    try:
        registry=json.loads((Path(root)/"datos/lotoscan/lnac/calendario.json").read_text())
        rows=[r for r in registry["draws"].values() if r.get("date")==f"{year}-12-22"]
        if len(rows)!=1:return None
        row=rows[0];draw=str(row.get("id",""))
        if row.get("kind")!="navidad" or row.get("model")!=108 or "NAVIDAD" not in row.get("name","").upper():return None
        return draw if re.fullmatch(r"[0-9]{6,20}",draw) else None
    except (OSError,ValueError,TypeError,KeyError,AttributeError):return None

def major_ready(raw,year,draw):
    if not isinstance(raw,dict) or str(raw.get("drawIdSorteo"))!=draw or raw.get("modelDraw")!=108 or not str(raw.get("fechaSorteo","")).startswith(f"{year}-12-22") or "NAVIDAD" not in str(raw.get("nombreDelSorteo","")).upper():
        raise ValueError("Identidad del sorteo incorrecta")
    majors=premios_mayores(raw)
    if len(majors)!=13 or any(len(v)!=1 or v[0]["prize_raw"]<=0 for v in majors.values()) or Counter(v[0]["categoria"] for v in majors.values())!=QUOTAS:
        raise ValueError("Premios mayores incompletos o inválidos")

def poll(year,root=Path(".")):
    evidence=[]
    def get(url):
        raw,meta=fetch(url,retries=0)
        evidence.append({"url":url,"network":meta})
        print("NAVIDAD_SOURCE",json.dumps({"at":datetime.now(timezone.utc).isoformat(),"url":url,"http":meta.get("http"),"error":meta.get("error"),"bytes":meta.get("bytes")},ensure_ascii=False),flush=True)
        if not raw:raise ValueError("Fuente no disponible")
        return raw
    try:
        draw=calendar_id(year,root)
        if draw is None:
            draw=discover(get(BASE+f"fechav3?game_id=LNAC&fecha_sorteo={year}1222"),year)
            time.sleep(5)
        raw=json.loads(get(BASE+"resultados2?idsorteo="+draw))
        major_ready(raw,year,draw)
        print("NAVIDAD_MAJORS_READY",datetime.now(timezone.utc).isoformat(),flush=True)
        time.sleep(5)
        html=get("https://www.loteriasyapuestas.es/es/loteria-nacional/tablas-y-alambres?drawId="+draw).decode("utf-8")
        result=assess(raw,extract(html),year,draw)
    except (ValueError,TypeError,KeyError,AttributeError,OSError) as e:
        result={"status":"pending","reason":str(e)}
    print("NAVIDAD_ASSESS",json.dumps({"at":datetime.now(timezone.utc).isoformat(),"status":result["status"],"reason":result.get("reason"),"sources":len(evidence)},ensure_ascii=False),flush=True)
    return {**result,"evidence":evidence}
if __name__=="__main__":
    import argparse
    from datetime import datetime
    from zoneinfo import ZoneInfo
    p=argparse.ArgumentParser();p.add_argument("--year",type=int,default=datetime.now(ZoneInfo("Europe/Madrid")).year)
    args=p.parse_args()
    print(json.dumps(poll(args.year),ensure_ascii=False))
