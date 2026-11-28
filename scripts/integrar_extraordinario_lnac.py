"""Offline integration; never writes production manifest or claims official completeness."""
import json
import tempfile
from pathlib import Path
from copy import deepcopy
from actualizar_resultados_130 import write_json
from descubrir_calendario_lnac import metadata
from sondeo_lnac_extraordinarios import capture
from consolidar_extraordinario_lnac import merge
from validar_extraordinario_lnac import validate

def process(row,snapshots,root):
    merged=None
    conflicts=set()
    for raw in snapshots:
        capture(row,raw,root/'raw')
        d=json.loads(raw)
        if merged is None:merged=d
        else:
            merged,issues=merge(merged,d)
            conflicts.update(issues)
    if merged is None:return {'status':'pendiente'}
    path=root/'consolidado.json'
    write_json(path,merged)
    if conflicts:return {'status':'conflicto','fields':sorted(conflicts)}
    try: result=validate(path)
    except Exception as exc:return {'status':'parcial','reason':str(exc)}
    return {'status':'validacion_motor_correcta','validation':result,'publication_allowed':False}

def self_test():
    count=0
    for path in sorted(Path('resultados/lnac').glob('extra*.json')):
        d=json.loads(path.read_text())
        if d['modelDraw']==108:continue
        row=metadata(d)
        partial=deepcopy(d)
        partial['primerPremio']=None
        partial['reintegros']=[]
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            assert process(row,[json.dumps(partial)],root)['status']=='parcial'
            result=process(row,[json.dumps(partial),json.dumps(d),json.dumps(partial)],root)
            assert result['status']=='validacion_motor_correcta' and not result['publication_allowed'],(path,result)
            conflict=deepcopy(d)
            conflict['primerPremio']['decimo']='00000' if d['primerPremio']['decimo']!='00000' else '00001'
            assert process(row,[json.dumps(d),json.dumps(conflict)],root)['status']=='conflicto'
            assert json.loads((root/'consolidado.json').read_text())==d
        print(path.name,'parcial, recuperación, regresión y conflicto: OK',flush=True)
        count+=1
    assert count>=7
    print(count,'sorteos integrados sin publicación')

if __name__=='__main__':self_test()
