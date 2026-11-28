import datetime as dt
import json
import tempfile
from pathlib import Path
from ciclo_lnac_extraordinarios import cycle
from descubrir_calendario_lnac import metadata,MADRID

full=json.loads(Path('resultados/lnac/extra82_2026-10-12.json').read_text())
full['drawIdSorteo']='9999999999'
full['fechaSorteo']='2026-12-06T21:00:00Z'
row=metadata(full)
row['status']='programado'
partial=dict(full,primerPremio=None)
calls=[]
responses=[partial,full]
def request(endpoint):
    assert endpoint=='resultados2?idsorteo='+row['id']
    calls.append(endpoint)
    return json.dumps(responses.pop(0)).encode()
with tempfile.TemporaryDirectory() as tmp:
    root=Path(tmp)
    path=root/'calendario.json'
    path.write_text(json.dumps({'version':1,'draws':{row['id']:row}}))
    start=dt.datetime(2026,12,6,21,tzinfo=MADRID)
    def run(minutes):
        return cycle({},root,request,start+dt.timedelta(minutes=minutes),False,True)['draws'][row['id']]
    assert not run(59)['attempts']
    assert run(60)['diagnostic']['status']=='parcial'
    run(65)
    assert len(calls)==1
    result=run(90)
    assert result['diagnostic']['status']=='validacion_motor_correcta',result
    assert result['diagnostic']['publication_allowed'] is False
    assert len(result['snapshot_order'])==2
    reg=json.loads(path.read_text())
    reg['draws'][row['id']]['source_time']='2026-12-06T23:00:00Z'
    path.write_text(json.dumps(reg))
    changed=run(100)
    assert changed['attempts']=={}
    assert len(changed['attempt_history'])==1
    assert len(changed['snapshot_order'])==2
    assert len(calls)==2
print('Ciclo integrado: parcial, completo, deduplicación, cambio horario y bloqueo de publicación correctos')

with tempfile.TemporaryDirectory() as tmp:
    root=Path(tmp)
    now=dt.datetime(2026,11,28,10,tzinfo=MADRID)
    marker=root/'ultimo-descubrimiento'
    for invalid in (None,b'not json',b'{}'):
        cycle({},root,lambda _:invalid,now,True,False)
        assert not marker.exists()
    valid=dict(full,drawIdSorteoSiguiente=None)
    cycle({},root,lambda _:json.dumps(valid).encode(),now,True,False)
    assert marker.read_text().strip()==now.date().isoformat()
    before=(root/'calendario.json').read_bytes()
    cycle({},root,lambda _:None,now+dt.timedelta(days=1),True,False)
    assert marker.read_text().strip()==now.date().isoformat()
    assert (root/'calendario.json').read_bytes()==before
print('Descubrimiento: errores de red, JSON inválido, metadatos inválidos, recuperación y conservación correctos')
