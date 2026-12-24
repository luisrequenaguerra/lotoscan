"""Annual horse calendar publication. Separate from V2 and prize data."""
import argparse
import datetime as dt
import json
from pathlib import Path
from zoneinfo import ZoneInfo
from hipica_estado_anual import run,validate_state
from hipica_calendario_coordinado import annual_rows
from validar_renovacion_hipica import Transport

STATE=Path("datos/lotoscan/hipica/estado_anual.json")
PUBLIC=Path("datos/lotoscan/hipica/calendario.json")
BASELINE=Path("datos/lotoscan/hipica/calendario_2027_candidato.json")

def project(state, configured=None):
    validate_state(state)
    rows=[]
    for year,doc in sorted(state["temporadas"].items()):
        for r in annual_rows(doc):
            rows.append({"fecha":r["fecha"],"sede":r["sede"],"estado":"programada_anual"})
    dates=[r["fecha"] for r in rows]
    if dates!=sorted(set(dates)):raise ValueError("duplicate public date")
    # Include independently configured meetings using the same venue mapping as operations.
    from hipica_calendario_operativo import CONFIG_VENUES,START
    by_date={r["fecha"]:r for r in rows}
    for day,cfg in (configured or {}).items():
        if dt.date.fromisoformat(day)<START:continue
        venue=CONFIG_VENUES.get(cfg.get("venue"))
        if not venue:continue
        if day in by_date and by_date[day]["sede"]!=venue:
            raise ValueError("configured venue conflicts with annual calendar")
        by_date[day]={"fecha":day,"sede":venue,"estado":"programada_anual"}
    return {"version":1,"jornadas":[by_date[d] for d in sorted(by_date)]}

def publish(root,now,fetch,fresh,persist):
    """Persist only these two exact paths; the reservation must reach main
    before transport. Scheduler uses the existing historical concurrency group."""
    root=Path(root)
    fresh(root)
    baseline=json.loads((root/BASELINE).read_text(encoding="utf-8"))
    from hipica_calendario_operativo import CONFIG,read
    configured=read(root/CONFIG,{})
    def durable(phase,state):
        if phase=="reservation":
            persist(root,"LotoScan: reserve annual horse calendar check",(STATE,))
        else:
            from actualizar_resultados_130 import write_json
            write_json(root/PUBLIC,project(state,configured))
            persist(root,"LotoScan: maintain annual horse calendar",(STATE,PUBLIC))
    state,report=run(root/STATE,baseline,now,fetch,persist=durable)
    return report

def main():
    from produccion_sondeo_v2 import fresh,persist_control
    p=argparse.ArgumentParser()
    p.add_argument("--root",type=Path,default=Path(__file__).resolve().parents[1])
    args=p.parse_args()
    transport=Transport()
    report=publish(args.root,dt.datetime.now(ZoneInfo("Europe/Madrid")).date(),transport,fresh,persist_control)
    print("HIPICA_ANUAL",json.dumps({**report,"requests":transport.events,"selae_requests":0},ensure_ascii=False))
    if report["status"]=="source_unavailable" or any(r["status"]=="review" for r in report.get("reports",[])):
        raise SystemExit(2)

if __name__=="__main__":main()
