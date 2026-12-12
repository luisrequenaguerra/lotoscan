import json
import subprocess
from pathlib import Path
from lnac_modelo112_experimental import motor

def validate(path):
    d=json.loads(path.read_text())
    model=d['modelDraw']
    if model==114:
        try:
            result=subprocess.run(['node',str(Path(__file__).with_name('lnac_modelo114.js')),'--validate',str(path)],capture_output=True,text=True,check=True)
            return json.loads(result.stdout)
        except subprocess.CalledProcessError as exc:
            raise ValueError('Motor 114: '+exc.stderr.strip()) from exc
    if model==112:
        calc=motor(d)
        values=[calc(f'{i:05d}') for i in range(100000)]
        if min(values)<0:raise ValueError('Importe negativo')
        for p in [d['primerPremio'],d['segundoPremio'],*d['tercerosPremios']]:
            if calc(p['decimo'])!=p['prize']:raise ValueError('Importe principal incoherente')
        return dict(model=model,totalBaseCents=sum(values))
    if model not in (82,101,105,113):raise ValueError('Modelo no admitido')
    result=subprocess.run(['node',str(Path(__file__).with_suffix('.js')),str(path)],capture_output=True,text=True,check=True)
    return json.loads(result.stdout)

if __name__=='__main__':
    files=sorted(Path('resultados/lnac').glob('extra*.json'))
    count=0
    for p in files:
        d=json.loads(p.read_text())
        if d['modelDraw']==108:
            print(p.name,'delegado a Navidad');continue
        print(p.name,validate(p),flush=True)
        count+=1
    assert count>=7
