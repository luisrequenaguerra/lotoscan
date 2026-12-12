"""Synthetic future draw: JSON-only production path; no network or publication outside sandbox."""
import datetime as dt,json,tempfile
from pathlib import Path
from copy import deepcopy
from descubrir_calendario_lnac import metadata,MADRID
from ciclo_lnac_extraordinarios import cycle
from publicar_extraordinarios_certificados import publish
from sondeo_lnac_extraordinarios import due
from transporte_lnac_compartido import allowed

d=json.loads(Path('resultados/lnac/extra113_2026-01-06.json').read_text())
d.update(modelDraw=114,drawIdSorteo='1333909001',fechaSorteo='2027-01-06T12:00:00.000Z')
d.pop('urlListadoOficial',None)
d.pop('lotoscan',None)
row=metadata(d)
assert row['kind']=='extraordinario'
assert metadata(dict(d,drawIdSorteo='9999999999'))['kind']=='desconocido'
assert not due(dict(row,id='9999999999'),dt.datetime(2027,1,6,13,tzinfo=MADRID),{},True)
assert not allowed('https://www.loteriasyapuestas.es/f/loterias/documentos/Loter%C3%ADa%20Nacional/listas%20de%20premios/SM_LISTAOFICIAL.A2027.S001.pdf')
f=dict(id_sorteo=row['id'],game_id='LNAC',fecha_sorteo='2027-01-06 12:00:00',nombre=row['name'],tenthPrice=20,combinacion={'primer_premio':'06703','Segundo_premio':'45875','Tercer_premio':'32615'},reintegros=['0','1','3'],serie=None,fraccion=None,
       escrutinio=[{'tipo':k,'premio':str(v)} for k,v in [('Primer Premio',200000),('Segundo Premio',75000),('Tercer Premio',25000),('Reintegro',20)]]+
       [{'tipo':f'Extracción de {k} cifras','premio':str(x['prize']/100)} for k,key in [(4,'extraccionesDeCuatroCifras'),(3,'extraccionesDeTresCifras'),(2,'extraccionesDeDosCifras')] for x in d[key]])
with tempfile.TemporaryDirectory() as tmp:
    root=Path(tmp);state=root/'state';state.mkdir();history=root/'history';history.mkdir()
    manifest=history/'manifest.json'
    manifest.write_text('{"draws":[]}')
    row.update(kind='desconocido',status='programado',attempts={},attempt_reference=row['source_time'])
    (state/'calendario.json').write_text(json.dumps({'version':1,'draws':{row['id']:row}}))
    start=dt.datetime(2027,1,6,12,tzinfo=MADRID)
    calls=[];responses=[dict(d,primerPremio=None),d]
    endpoint='resultados2?idsorteo='+row['id']
    def request(url):
        calls.append(url)
        assert url==endpoint
        return json.dumps(responses.pop(0)).encode()
    def run(m):
        return cycle({},state,request,start+dt.timedelta(minutes=m),False,True)['draws'][row['id']]
    assert not run(59)['attempts']
    assert run(60)['diagnostic']['status']=='parcial'
    assert publish(state,history,lambda _: (_ for _ in ()).throw(AssertionError('premature certification HTTP')))==[]
    assert run(65)['diagnostic']['status']=='parcial' and len(calls)==1
    assert run(90)['diagnostic']['status']=='validacion_motor_correcta'
    assert calls==[endpoint,endpoint]
    expected='fecha2?game_id=LNAC&fecha_sorteo=20270106'
    def sources(response):
        def get(url):
            calls.append(url)
            assert url==expected,'unexpected request (PDF or other source)'
            return json.dumps(response).encode() if response is not None else None
        return get
    bad_id=dict(f,id_sorteo='9999999999')
    bad_major=deepcopy(f);bad_major['combinacion']['Tercer_premio']='99999'
    bad_amount=deepcopy(f);bad_amount['escrutinio'][2]['premio']='25001'
    bad_extraction=deepcopy(f);bad_extraction['escrutinio'].pop()
    bad_reintegro=dict(f,reintegros=['0','1','2'])
    for response in [None,[],[bad_id],[bad_major],[bad_amount],[bad_extraction],[bad_reintegro]]:
        assert publish(state,history,sources(response))==[]
        assert json.loads(manifest.read_text())=={'draws':[]}
        assert not (history/'extra114_2027-01-06.json').exists()
    # A previously validated diagnostic does not authorize an altered or partial candidate.
    source=state/row['id']/'consolidado.json'
    original=source.read_bytes()
    source.write_text(json.dumps(dict(d,extraccionesDeCuatroCifras=[])))
    assert publish(state,history,sources([f]))==[]
    assert json.loads(manifest.read_text())=={'draws':[]}
    source.write_bytes(original)
    before=len(calls)
    entries=publish(state,history,sources([f]))
    assert len(entries)==1 and calls[before:]==[expected]
    saved=json.loads((history/'extra114_2027-01-06.json').read_text())
    proof=saved['lotoscan']['officialContrast']
    assert saved['lotoscan']['complete'] and not saved['lotoscan']['publicationBlocked']
    assert proof['matched'] and proof['policy']=='lnac114_json_v1'
    assert proof['extractionCountsAndAmountsCrossChecked'] and not proof['extractionDigitsCrossChecked']
    assert proof['extractionDigitsSource']=='resultados2'
    assert 'officialList' not in proof
    assert publish(state,history,lambda _: (_ for _ in ()).throw(AssertionError('duplicate HTTP')))==[]
    assert set(calls)=={endpoint,expected}
print('MODEL_114_JSON_ONLY_OK: partial, mismatches, missing source, invalid candidate, publication, deduplication; no PDF or other endpoint')
