"""Certification and staging; no writes to the live manifest."""
import json,hashlib,tempfile
from pathlib import Path
from copy import deepcopy
from contrastar_extraordinario_lnac import contrast
from preparar_publicacion_extraordinario_lnac import stage
from descubrir_calendario_lnac import metadata
from actualizar_resultados_130 import write_json

def certify(row,source,official,root,destination,official_pdf=None):
    raw=source.read_bytes()
    d=json.loads(raw)
    m=metadata(d)
    if any(row.get(k)!=m[k] for k in ('id','date','model','price','name')):
        raise ValueError('Identidad del calendario discordante')
    if row.get('diagnostic',{}).get('status')!='validacion_motor_correcta':
        raise ValueError('Consolidación no validada')
    proof=contrast(d,official)
    if m['model']==114:
        from contrastar_lista_nino import contrast_pdf
        proof['officialList']=contrast_pdf(d,official_pdf)
    entry=stage(source,root,destination)
    target=destination/Path(entry['file']).name
    data=json.loads(target.read_text())
    data['lotoscan'].update(complete=True,publicationBlocked=False,officialContrast=proof,sourceSha256=hashlib.sha256(raw).hexdigest())
    write_json(target,data)
    return entry

def self_test():
    from shutil import copytree
    root=Path('resultados/lnac')
    original=(root/'manifest.json').read_bytes()
    with tempfile.TemporaryDirectory() as tmp:
        tmp=Path(tmp)
        history=tmp/'history'
        copytree(root,history)
        p=history/'extra82_2026-10-12.json'
        d=json.loads(p.read_text())
        row=metadata(d)
        row['diagnostic']={'status':'validacion_motor_correcta'}
        m=json.loads(original)
        m['draws']=[x for x in m['draws'] if Path(x['file']).name!=p.name]
        write_json(history/'manifest.json',m)
        source=tmp/p.name
        p.rename(source)
        official=json.loads(Path('tests/lnac/fecha2_hispanidad_2026.json').read_text())
        for label,badrow,bad in [('identity',dict(row,model=999),official),('partial',dict(row,diagnostic={'status':'parcial'}),official),('contrast',row,[])]:
            dest=tmp/label
            try:certify(badrow,source,bad,history,dest)
            except ValueError:pass
            else:raise AssertionError(label)
            assert not dest.exists()
        dest=tmp/'certified'
        entry=certify(row,source,official,history,dest)
        result=json.loads((dest/source.name).read_text())
        assert result['lotoscan']['complete'] is True
        assert result['lotoscan']['officialContrast']['matched'] is True
        assert json.loads((dest/'manifest.json').read_text())==json.loads(original)
        for p in history.glob('*.json'):
            if p.name!='manifest.json':assert p.read_bytes()==(dest/p.name).read_bytes()
        assert (root/'manifest.json').read_bytes()==original
        print('Certificación, tres bloqueos y conservación del histórico: OK')
if __name__=='__main__':self_test()
