"""Synthetic future draw: no result or PDF fixture may be published to production."""
import datetime as dt,json,tempfile
from pathlib import Path
from descubrir_calendario_lnac import metadata,MADRID
from ciclo_lnac_extraordinarios import cycle
from publicar_extraordinarios_certificados import publish
from contrastar_lista_nino import parse_text,official_url,contrast_pdf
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
assert allowed(official_url(d)) and not allowed(official_url(d).replace('S001','S002'))
# Synthetic extraction text with the historical layout, future programme and
# historical numbers reused only as a counterfactual. NOT an official document.
header='SORTEO EXTRAORDINARIO DE "EL NINO" 6 DE ENERO DE 2027 LISTA OFICIAL 37.922'
left='\n'.join(f'1 Premio de {p}{" de" if p=="2.000.000" else ""} euros para el billete numero................ {n}\n2 Aproximaciones de {a} euros cada una,\npara los billetes numeros... {int(n)-1:05d} y {int(n)+1:05d}' for p,n,a in [('2.000.000','06703','10.000'),('750.000','45875','5.000'),('250.000','32615','3.100')])
right='20 Premios de 3.500 euros cada uno, para todos los billetes terminados en:\n1829 3682\n1.400 Premios de 1.000 euros cada uno, para todos los billetes terminados en:\n058 156 248 325 367\n392 400 457 510 511\n640 643 861 887 -\n5.000 Premios de 400 euros cada uno, para todos los billetes terminados en:\n27 37 44 54 94\n10.000 Reintegros de 200 euros cada uno, para los billetes cuya ultima cifra\nobtenida en la primera extraccion especial sea........ 1\n10.000 Reintegros de 200 euros cada uno, para los billetes cuya ultima cifra\nobtenida en la segunda extraccion especial sea........ 0'
assert parse_text(d,header,left,right)
for h,l,r in [(header.replace('2027','2026'),left,right),(header,left.replace('06703','06704'),right),(header,left.replace('3.100','6.100'),right),(header,left,right.replace('1829','1828')),(header,left,right.replace('sea........ 1','sea........ 2'))]:
    try:parse_text(d,h,l,r)
    except ValueError:pass
    else:raise AssertionError('Contraste incorrecto aceptado')
# Build a minimal two-page PDF in memory with standard PDF syntax.
# No PDF generation library, no network, no official result masquerade.
def make_pdf(h,l,r):
    def text(x,y,s):
        return f'BT /F1 8 Tf {x} {y} Td ({s}) Tj ET\n'
    page=text(25,570,'SYNTHETIC TEST ONLY')+text(25,550,h)
    for x,body in ((25,l),(425,r)):
        for i,line in enumerate(body.splitlines()):
            page+=text(x,475-i*16,line)
    data=page.encode('ascii')
    objs=[b'<< /Type /Catalog /Pages 2 0 R >>',b'<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
          b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>',
          b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>',
          b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
          b'<< /Length 0 >>\nstream\n\nendstream',
          b'<< /Length '+str(len(data)).encode()+b' >>\nstream\n'+data+b'endstream']
    pdf=b'%PDF-1.4\n';offsets=[]
    for i,obj in enumerate(objs,1):
        offsets.append(len(pdf));pdf+=str(i).encode()+b' 0 obj\n'+obj+b'\nendobj\n'
    xref=len(pdf);pdf+=b'xref\n0 8\n0000000000 65535 f \n'
    for o in offsets:pdf+=f'{o:010d} 00000 n \n'.encode()
    return pdf+b'trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n'+str(xref).encode()+b'\n%%EOF\n'
pdf=make_pdf(header,left,right)
assert contrast_pdf(d,pdf)['matched']
import copy
repeat=copy.deepcopy(d)
repeat['extraccionesDeCuatroCifras'][1]=copy.deepcopy(repeat['extraccionesDeCuatroCifras'][0])
repeat_pdf=make_pdf(header,left,right.replace('1829 3682','1829 1829'))
assert contrast_pdf(repeat,repeat_pdf)['matched']
try:contrast_pdf(d,repeat_pdf)
except ValueError:pass
else:raise AssertionError('Multiplicidad incorrecta aceptada')
bad_pdf=make_pdf(header,left,right.replace('1829','1828'))
try:contrast_pdf(d,bad_pdf)
except ValueError:pass
else:raise AssertionError('PDF contradictorio aceptado')
f=dict(id_sorteo=row['id'],game_id='LNAC',fecha_sorteo='2027-01-06 12:00:00',nombre=row['name'],tenthPrice=20,combinacion={'primer_premio':'06703','Segundo_premio':'45875','Tercer_premio':'32615'},reintegros=['0','1','3'],serie=None,fraccion=None,escrutinio=[{'tipo':f'Extracción de {k} cifras','premio':str(x['prize']/100)} for k,key in [(4,'extraccionesDeCuatroCifras'),(3,'extraccionesDeTresCifras'),(2,'extraccionesDeDosCifras')] for x in d[key]])
with tempfile.TemporaryDirectory() as tmp:
    root=Path(tmp);state=root/'state';state.mkdir();history=root/'history';history.mkdir()
    (history/'manifest.json').write_text('{"draws":[]}')
    row.update(kind='desconocido',status='programado',attempts={},attempt_reference=row['source_time'])
    (state/'calendario.json').write_text(json.dumps({'version':1,'draws':{row['id']:row}}))
    start=dt.datetime(2027,1,6,12,tzinfo=MADRID)
    calls=[];responses=[dict(d,primerPremio=None),d]
    def request(endpoint):
        calls.append(endpoint)
        assert endpoint=='resultados2?idsorteo='+row['id']
        return json.dumps(responses.pop(0)).encode()
    def run(m):
        return cycle({},state,request,start+dt.timedelta(minutes=m),False,True)['draws'][row['id']]
    assert not run(59)['attempts']
    assert run(60)['diagnostic']['status']=='parcial'
    assert run(65)['diagnostic']['status']=='parcial' and len(calls)==1
    assert run(90)['diagnostic']['status']=='validacion_motor_correcta'
    assert len(calls)==2
    def sources(endpoint):
        if endpoint.startswith('fecha2?'):return json.dumps([f]).encode()
        assert endpoint==official_url(d)
        return bad_pdf
    assert publish(state,history,sources)==[]
    assert not (history/'extra114_2027-01-06.json').exists()
    def good_sources(endpoint):
        return json.dumps([f]).encode() if endpoint.startswith('fecha2?') else pdf
    entries=publish(state,history,good_sources)
    assert len(entries)==1
    saved=json.loads((history/'extra114_2027-01-06.json').read_text())
    assert saved['lotoscan']['complete'] and saved['lotoscan']['officialContrast']['officialList']['matched']
    assert publish(state,history,lambda _: (_ for _ in ()).throw(AssertionError('duplicate HTTP')))==[]
print('MODEL_114_INTEGRATED_OFFLINE_OK: migration, partial, deduplication, full, blocked PDF, certified synthetic sandbox, no duplicate')
