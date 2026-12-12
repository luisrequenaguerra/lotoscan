import json
from pathlib import Path
from validar_extraordinario_lnac import validate
from actualizar_resultados_130 import write_json
import hashlib
import argparse

def audit(root):
    manifest=json.loads((root/'resultados/lnac/manifest.json').read_text())
    records={}
    for entry in manifest['draws']:
        p=root/entry['file'].removeprefix('./')
        d=json.loads(p.read_text())
        model=d.get('modelDraw')
        if model not in (82,101,105,112,113,114):continue
        ident=str(d['drawIdSorteo'])
        assert ident not in records
        assert d['fechaSorteo'][:10]==entry['date']
        try:
            v=validate(p)
            base=v['totalBaseCents']
            extra={82:14870000,105:19800000}.get(model,0)
            expected=int(d['precioDecimo']*7000000)
            assert base+extra==expected,(base,extra,expected)
            records[ident]={'date':entry['date'],'model':model,'file':entry['file'],'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'motor_validated':True,'economic_consistency':True,'official_independent_verified':False}
        except Exception as e:
            records[ident]={'date':entry['date'],'model':model,'motor_validated':False,'reason':str(e)}
    return records

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--output',required=True)
    args=parser.parse_args()
    records=audit(Path('.'))
    write_json(Path(args.output),records)
    print(json.dumps(records,indent=2,ensure_ascii=False))
    assert len(records)>=7 and all(x['motor_validated'] for x in records.values())
