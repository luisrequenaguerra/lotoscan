#!/usr/bin/env python3
"""Sondeo nocturno selectivo SELAE, 20:00-23:00 Europe/Madrid.
Juegos de calendario variable: sondeo ligero diario hasta disponer de calendario oficial.
"""
import argparse
import datetime as dt
import json
import os
import time
import urllib.parse
from pathlib import Path
from zoneinfo import ZoneInfo
from actualizar_resultados_130 import http_summary, BASE, fetch, candidates, quality, update, write_json

TZ=ZoneInfo("Europe/Madrid")
# weekday: Monday=0. Bonoloto todos los días.
FIXED={"EMIL":{1,4},"LAPR":{0,3,5},"BONO":set(range(7)),
       "ELGR":{6},"EDMS":{0,3}}
# Los juegos variables NO se restringen a domingos: hay jornadas extraordinarias.
VARIABLE={"LAQU","QGOL","LOTU","QUPL"}
GAMES=FIXED.keys() | VARIABLE

def complete(item,code):
    if not item.get("combinacion"): return False
    if not isinstance(item.get("escrutinio"),list) or not item["escrutinio"]: return False
    if code=="LAQU":
        # Elige8 puede publicarse posteriormente; no detener el sondeo antes.
        if not isinstance(item.get("escrutinioElige8"),list) or not item["escrutinioElige8"]:
            return False
    return True

# Recuperar ausencias recientes de calendario fijo; para fechas variables,
# recordar solamente sorteos identificados o consultas interrumpidas.
LOOKBACK=7
MAX_REQUESTS=9
def plan(history,today,pending):
    known={}
    for code in sorted(GAMES):
        for path in (history/code).glob("*/actual.json"):
            try:
                item=json.loads(path.read_text(encoding="utf-8"))
                day=dt.date.fromisoformat(str(item.get("fecha_sorteo",""))[:10])
                known.setdefault((code,day),[]).append(item)
            except (OSError,ValueError,TypeError):
                continue
    targets={(code,today) for code in GAMES if code in VARIABLE or today.weekday() in FIXED[code]}
    for offset in range(1,LOOKBACK+1):
        day=today-dt.timedelta(days=offset)
        for code,weekdays in FIXED.items():
            if day.weekday() in weekdays:targets.add((code,day))
    for (code,day),items in known.items():
        if 0<=(today-day).days<=LOOKBACK and not all(complete(x,code) for x in items):
            targets.add((code,day))
    for code,dates in pending.items():
        if code not in GAMES:continue
        for date in dates:
            day=dt.date.fromisoformat(date)
            if 0<=(today-day).days<=LOOKBACK:targets.add((code,day))
    # Una jornada antigua tiene prioridad sobre el nuevo sondeo del mismo juego.
    return sorted(((code,day) for code,day in targets if not (
        known.get((code,day)) and all(complete(x,code) for x in known[(code,day)]))), key=lambda x:(x[1]==today,x[1],x[0]))

def set_pending(pending,code,day,keep):
    dates=set(pending.get(code,[]))
    if keep:dates.add(str(day))
    else:dates.discard(str(day))
    pending[code]=sorted(dates)

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--forzar",action="store_true",help="Prueba manual fuera de la franja")
    p.add_argument("--solo-lectura",action="store_true")
    p.add_argument("--historico",default="datos/lotoscan/historico_oficial")
    p.add_argument("--salida",default="salida_sondeo_nocturno")
    args=p.parse_args()
    now=dt.datetime.now(TZ)
    report={"fecha_local":now.isoformat(),"consultas":[],"sorteos":[],
            "modo":"sondeo_selectivo","premios_validados":False}
    out=Path(args.salida)
    if not args.forzar and not (20<=now.hour<23 or (now.hour==23 and now.minute<=15)):
        report["estado"]="fuera_de_franja"
        write_json(out/"informe.json",report)
        print("Fuera de la franja 20:00-23:00 Europe/Madrid")
        return
    today=now.date()
    history=Path(args.historico)
    state=Path(os.environ.get("LOTOSCAN_PENDING_STATE","datos/lotoscan/sondeo_pendientes.json"))
    pending=json.loads(state.read_text()) if state.exists() else {}
    for code in list(pending):
        pending[code]=[d for d in pending[code] if 0<=(today-dt.date.fromisoformat(d)).days<=LOOKBACK]
    targets=plan(history,today,pending)
    active=set(targets)
    for code,dates in pending.items():
        pending[code]=[d for d in dates if (code,dt.date.fromisoformat(d)) in active]
    # Las fechas variables interrumpidas se conservan; no se exploran fechas
    # históricas al azar ni se vuelve a consultar un sorteo completo.
    for code,day in targets:
        set_pending(pending,code,day,True)
    report["juegos_seleccionados"]=sorted({code for code,day in targets})
    report["objetivos"]=[{"game_id":code,"fecha":str(day)} for code,day in targets]
    if not args.solo_lectura:write_json(state,pending)
    for code,day in targets[:MAX_REQUESTS]:
        url=BASE+"fechav3?"+urllib.parse.urlencode({"game_id":code,"fecha_sorteo":day.strftime("%Y%m%d")})
        raw,net=fetch(url,retries=0)
        row={"game_id":code,"fecha":str(day),**net}
        if raw is None: row["estado"]="error_red"
        else:
            found,state=candidates(raw,code,day)
            row["estado"]=state
            row["encontrados"]=len(found)
            for item in found:
                if not complete(item,code):
                    row["estado"]="resultado_incompleto"
                    continue
                before_path=history/code/str(item["id_sorteo"])/"actual.json"
                before=None
                if before_path.exists():
                    try: before=json.loads(before_path.read_text(encoding="utf-8"))
                    except (OSError,ValueError,TypeError): pass
                if args.solo_lectura:
                    action="candidato"
                else:
                    action,_=update(history,code,item)
                effective=before if action=="protegido" else item
                report["sorteos"].append({"game_id":code,"id_sorteo":str(item["id_sorteo"]),
                    "fecha":str(day),"accion":action,
                    "completo_antes":complete(before,code) if isinstance(before,dict) else None,
                    "completo_despues":complete(effective,code),
                    "transicion_a_completo":bool(isinstance(before,dict) and not complete(before,code) and complete(effective,code)),
                    "incidencias":quality(item,code)})
        # No borrar una jornada identificada como incompleta; tampoco asumir
        # que una fecha sin coincidencias de hoy nunca tendrá sorteo.
        if raw is not None and row["estado"]=="coincidencias" and found and not args.solo_lectura:
            set_pending(pending,code,day,not all(complete(x,code) for x in found))
        elif raw is not None and row["estado"]=="sin_sorteo_para_fecha" and code in VARIABLE and day<today:
            # Mantener pendientes de fútbol (jornadas de varios días); las fechas
            # hípicas sin coincidencia del día anterior no se vuelven a sondear.
            if code in {"LOTU","QUPL"} and not args.solo_lectura:
                set_pending(pending,code,day,False)
        if raw is not None and row["estado"]=="sin_sorteo_para_fecha" and day==today and code in VARIABLE and not args.solo_lectura:
            # No guardar como pendiente una fecha sin sorteo identificado;
            # el sondeo de hoy volverá a comprobarla en la siguiente franja.
            set_pending(pending,code,day,False)
        if not args.solo_lectura:write_json(state,pending)
        report["consultas"].append(row)
        print(code,row["estado"],row.get("http"),flush=True)
        if raw is None:break
        time.sleep(1.2)
    report["resumen"]={"consultas_http":sum(len(r.get("intentos_http",[])) for r in report["consultas"]),
        "omitidos_completos":sum(r["estado"]=="ya_completo" for r in report["consultas"]),
        "errores":sum(r["estado"]=="error_red" for r in report["consultas"]),
        "sorteos":len(report["sorteos"]),
        "nuevos":sum(x["accion"]=="nuevo" for x in report["sorteos"]),
        "revisados":sum(x["accion"]=="revisado" for x in report["sorteos"]),
        "protegidos":sum(x["accion"]=="protegido" for x in report["sorteos"]),
        "transiciones_a_completo":sum(x["transicion_a_completo"] for x in report["sorteos"])}
    report['resumen'].update(http_summary(report['consultas']))
    write_json(out/"informe.json",report)
    print("RESUMEN",json.dumps(report["resumen"],ensure_ascii=False))

def _is_complete_for_day(path,code,day):
    try:
        item=json.loads(path.read_text(encoding="utf-8"))
        return str(item.get("fecha_sorteo",""))[:10]==day.isoformat() and complete(item,code)
    except (OSError,ValueError,TypeError):
        return False

if __name__=="__main__": main()
