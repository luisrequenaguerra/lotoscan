"""Generate initial calendar exclusively from archived official confirmations and OCR rows."""
import json
import datetime as dt
from pathlib import Path
from calendario_deportivo import candidate,confirm
from calendario_variable import horse,validate
from actualizar_resultados_130 import write_json
ROOT=Path(__file__).resolve().parents[1]
def seed(root=ROOT):
    fixtures=ROOT/'tests/fixtures'
    foot=json.loads((fixtures/'calendario_deportivo_fechav3_20261130.json').read_text())
    horses=json.loads((fixtures/'calendario_hipico_fechav3_20261130.json').read_text())
    rows=[]
    for i,(start,end) in enumerate([('2026-12-02','2026-12-03'),('2026-12-05','2026-12-06'),('2026-12-09','2026-12-10'),('2026-12-12','2026-12-13')]):
        for g,j in [('LAQU',26+i),('QGOL',28+i)]:
            row=candidate({'game_id':g,'jornada':j,'inicio':start,'fin':end})
            if i==0:row=confirm(row,foot['responses'][g],start,dt.datetime.fromisoformat(foot['observed_at']))
            rows.append(row)
    for g in ('LOTU','QUPL'):
        rows.append(horse(horses['responses'][g],g,'2026-12-06',dt.datetime.fromisoformat(horses['observed_at'])))
    return {'version':1,'jornadas':validate(rows),'mantenimiento':{'pdf_intento':'2026-11-30','pdf_valido':'2026-11-30','pdf_estado':'candidatos'}}
if __name__=='__main__':
    import argparse
    p=argparse.ArgumentParser();p.add_argument('output');a=p.parse_args()
    target=Path(a.output)
    if target.exists():raise SystemExit('No sobrescribir calendario existente')
    write_json(target,seed())
