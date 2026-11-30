"""Integrated candidate. Offline by default: caller must supply transport.
Do not reduce current nightly coverage until independently certified.
"""
import datetime as dt
import json
from pathlib import Path
from actualizar_resultados_130 import update,write_json
from ciclo_calendario_variable import cycle,load_state
from ejecutar_variables_programados import execute
from validar_resultado_variable import valid,published
from exportar_resultados_interfaz import build
from registro_intentos_variable import run_window
from calendario_variable import TZ

def run(root,calendar,attempts,now,transport,extractor=None):
    root=Path(root);now=now.astimezone(TZ)
    # Existing nightly workflow remains the sole results runner during its
    # window. Additional runner only handles confirmed dates outside it.
    windows=run_window(now)
    if windows['fijos']:return {'estado':'ceder_sondeo_nocturno','consultas':[]}
    if not Path(calendar).exists():return {'estado':'sin_calendario','consultas':[]}
    report={'estado':'ok','consultas':[]}
    if windows['mantenimiento']:
        kw={} if extractor is None else {'extractor':extractor}
        maintenance=cycle(calendar,now,transport,**kw)
        report['consultas']=maintenance['consultas']
        report['mantenimiento']=maintenance
        if maintenance['detenido']:return report
    def publish(item,g):
        update(root/'datos/lotoscan/historico_oficial',g,item)
        write_json(root/'resultados/selae-interfaz.json',build(root))
    result=execute(calendar,attempts,now,transport,lambda r:published(root,r),valid,publish)
    report['resultados']=result
    report['consultas']+=result['consultas']
    return report
