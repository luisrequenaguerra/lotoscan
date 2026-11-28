"""Conservative merge: preserve multiplicities and quarantine contradictory snapshots."""
from collections import Counter
import json
from copy import deepcopy

ARRAYS=('tercerosPremios','cuartosPremios','quintosPremios','extraccionesDeCincoCifras','extraccionesDeCuatroCifras','extraccionesDeTresCifras','extraccionesDeDosCifras','reintegros')
SCALARS=('primerPremio','segundoPremio','premioEspecial')
IDENTITY=('drawIdSorteo','fechaSorteo','modelDraw','precioDecimo')
def empty(x):return x is None or x=={} or x==[]
def counts(x):return Counter(json.dumps(v,sort_keys=True,ensure_ascii=False) for v in x)
def merge(old,new):
    result=deepcopy(old)
    for k in IDENTITY:
        if k not in old or k not in new or old[k]!=new[k]:raise ValueError('Identidad incompatible: '+k)
    conflicts=[]
    for k in SCALARS:
        a,b=old.get(k),new.get(k)
        if empty(a) and not empty(b):result[k]=deepcopy(b)
        elif not empty(a) and not empty(b) and a!=b:conflicts.append(k)
    for k in ARRAYS:
        a,b=old.get(k),new.get(k)
        if b is None:continue
        if not isinstance(b,list) or (a is not None and not isinstance(a,list)):
            conflicts.append(k);continue
        if a is None:result[k]=deepcopy(b);continue
        ca,cb=counts(a),counts(b)
        if ca<=cb:result[k]=deepcopy(b)
        elif not cb<=ca:conflicts.append(k)
    # Never infer completeness from a merged record. Conflicts block publication.
    return result,conflicts

def self_test():
    base=dict(drawIdSorteo='123456',fechaSorteo='2026-12-06',modelDraw=82,precioDecimo=15)
    a=dict(base,extraccionesDeDosCifras=[{'decimo':'12','prize':3000}])
    b=dict(base,extraccionesDeDosCifras=a['extraccionesDeDosCifras']*2)
    assert merge(a,b)==(b,[])
    assert merge(b,a)==(b,[])
    assert merge(b,b)==(b,[])
    c=dict(base,extraccionesDeDosCifras=[{'decimo':'13','prize':3000}])
    assert merge(b,c)==(b,['extraccionesDeDosCifras'])
    assert merge(a,dict(base,primerPremio={'decimo':'12345'}))[0]['primerPremio']['decimo']=='12345'
    assert merge(dict(base,primerPremio={'decimo':'12345'}),dict(base,primerPremio={'decimo':'54321'}))[1]==['primerPremio']
    try:merge(a,dict(b,modelDraw=105))
    except ValueError:pass
    else:raise AssertionError('Identidad incompatible aceptada')
    print('7 pruebas de consolidación conservadora correctas')
if __name__=='__main__':self_test()
