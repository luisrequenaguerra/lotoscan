"""Entry point for the explicitly enabled production candidate."""
import argparse
import datetime as dt
import os
from pathlib import Path
from actualizar_resultados_130 import write_json
from calendario_variable import TZ
from ciclo_calendario_variable import OfficialTransport
from orquestar_calendario_variable import run
from preparar_calendario_inicial import seed

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--live',action='store_true')
    a=p.parse_args()
    if not a.live or os.environ.get('LOTOSCAN_VARIABLES_ACTIVOS')!='true':
        raise SystemExit('Ejecucion real no autorizada')
    root=Path(__file__).resolve().parents[1]
    base=root/'datos/lotoscan'
    calendar=base/'calendario_variable.json'
    attempts=base/'intentos_variables.json'
    http=base/'control_http/estado.json'
    # Never silently start without the common HTTP state in production.
    if not http.exists():raise SystemExit('Falta estado HTTP compartido')
    now=dt.datetime.now(TZ)
    if not calendar.exists():write_json(calendar,seed())
    report=run(root,calendar,attempts,now,OfficialTransport(http))
    write_json(root/'salida_ciclo_variable/informe.json',report)
    print('CICLO VARIABLE',report['estado'],'consultas',len(report['consultas']))
if __name__=='__main__':main()
