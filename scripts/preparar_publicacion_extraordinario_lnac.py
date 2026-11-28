"""Staging only. No production writes, no automatic approval."""
import json, tempfile, shutil
from pathlib import Path
from copy import deepcopy
from descubrir_calendario_lnac import metadata
from validar_extraordinario_lnac import validate
from actualizar_resultados_130 import write_json

def stage(source,root,destination):
    if destination.exists():raise ValueError('Destino debe ser nuevo')
    if destination.resolve().is_relative_to(root.resolve()):raise ValueError('Destino fuera del repositorio requerido')
    d=json.loads(source.read_text())
    m=metadata(d)
    if m['kind']!='extraordinario':raise ValueError('Modelo excluido')
    v=validate(source)
    extra={82:14870000,105:19800000}.get(m['model'],0)
    if v['totalBaseCents']+extra!=int(m['price']*7000000):raise ValueError('Distribución incompatible')
    manifest=json.loads((root/'manifest.json').read_text())
    name=f"extra{m['model']}_{m['date']}.json"
    entry={'date':m['date'],'file':'./resultados/lnac/'+name}
    for old in manifest['draws']:
        p=root/Path(old['file']).name
        previous=json.loads(p.read_text())
        if old['date']==m['date'] or str(previous.get('drawIdSorteo'))==m['id']:
            raise ValueError('Sorteo existente: requiere revisión de actualización')
    if (root/name).exists():raise ValueError('Archivo existente')
    shutil.copytree(root,destination)
    d['lotoscan']={**(d.get('lotoscan') or {}),'complete':False,'motorValidated':True,'economicConsistency':True,'publicationBlocked':True}
    write_json(destination/name,d)
    manifest['draws'].append(entry)
    manifest['draws'].sort(key=lambda x:x['date'],reverse=True)
    write_json(destination/'manifest.json',manifest)
    return entry

def self_test():
    root=Path('resultados/lnac')
    original=json.loads((root/'manifest.json').read_text())
    with tempfile.TemporaryDirectory() as tmp:
        tmp=Path(tmp)
        copy=tmp/'source'
        shutil.copytree(root,copy)
        entry=next(x for x in original['draws'] if 'extra82_' in x['file'])
        source=copy/Path(entry['file']).name
        try:stage(source,copy,tmp/'duplicate')
        except ValueError:pass
        else:raise AssertionError('Duplicado admitido')
        manifest=deepcopy(original)
        manifest['draws'].remove(entry)
        write_json(copy/'manifest.json',manifest)
        candidate=tmp/source.name
        shutil.move(source,candidate)
        dest=tmp/'staging'
        assert stage(candidate,copy,dest)==entry
        assert json.loads((dest/'manifest.json').read_text())==original
        assert json.loads((dest/candidate.name).read_text())['lotoscan']['complete'] is False
        for p in copy.glob('*.json'):
            if p.name!='manifest.json':assert p.read_bytes()==(dest/p.name).read_bytes()
        assert json.loads((root/'manifest.json').read_text())==original
    print('Publicación simulada: duplicados rechazados, manifiesto preservado, publicación bloqueada')
if __name__=='__main__':self_test()
