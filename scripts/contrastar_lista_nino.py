"""Independent SELAE official-list proof for El Niño 2027, never a result source.
Strictly accepts a verified identity and the extraction sheet on page 2.
Unknown PDF layouts fail closed. No network here; caller uses shared budget.
"""
import re, subprocess, tempfile, hashlib, unicodedata
from pathlib import Path
from descubrir_calendario_lnac import metadata,is_nino114

URL='https://www.loteriasyapuestas.es/f/loterias/documentos/Loter%C3%ADa%20Nacional/listas%20de%20premios/SM_LISTAOFICIAL.A2027.S001.pdf'

def official_url(d):
    if not is_nino114(metadata(d)):raise ValueError('Identidad El Niño no válida')
    return URL

def normalize(s):
    return ''.join(c for c in unicodedata.normalize('NFKD',s.lower()) if not unicodedata.combining(c))

def check(ok,field):
    if not ok:raise ValueError('Lista oficial El Niño: '+field)

def parse_text(d,header,left,right):
    official_url(d)
    h=normalize(header)
    check('el nino' in h and re.search(r'6\s+de\s+enero\s+de\s+2027',h),'fecha/título')
    check('lista oficial' in h and re.search(r'37[.\s]?922',h),'identidad/distribución')
    l=normalize(left)
    r=normalize(right)
    def unique(pattern,text,field):
        found=re.findall(pattern,text,re.S)
        check(len(found)==1,field)
        return found[0]
    for key,amount in [('primerPremio','2.000.000'),('segundoPremio','750.000'),('tercerosPremios','250.000')]:
        p=d[key][0] if isinstance(d[key],list) else d[key]
        found=unique(r'\b1\s+premio\s+de\s+'+re.escape(amount)+r'\s+(?:de\s+)?euros\s+para\s+el\s+billete\s+numero[.\s]+([0-9]{5})\b',l,key)
        check(found==p['decimo'],key+' cifras')
    for key,amount in [('primerPremio','10.000'),('segundoPremio','5.000'),('tercerosPremios','3.100')]:
        p=d[key][0] if isinstance(d[key],list) else d[key]
        a,b=unique(r'\b2\s+aproximaciones\s+de\s+'+re.escape(amount)+r'\s+euros\s+cada\s+una,\s+para\s+los\s+billetes\s+numeros[.\s]+([0-9]{5})\s+y\s+([0-9]{5})\b',l,key+' aproximaciones')
        n=int(p['decimo'])
        check({int(a),int(b)}=={(n-1)%100000,(n+1)%100000},key+' aproximaciones cifras')
    anchors=[r'\b20\s+premios\s+de\s+3\.500\s+euros\s+cada\s+uno,\s+para\s+todos\s+los\s+billetes\s+terminados\s+en\s*:',
             r'\b1\.400\s+premios\s+de\s+1\.000\s+euros\s+cada\s+uno,\s+para\s+todos\s+los\s+billetes\s+terminados\s+en\s*:',
             r'\b5\.000\s+premios\s+de\s+400\s+euros\s+cada\s+uno,\s+para\s+todos\s+los\s+billetes\s+terminados\s+en\s*:',
             r'\b10\.000\s+reintegros\s+de\s+200\s+euros']
    positions=[]
    for i,pattern in enumerate(anchors):
        matches=list(re.finditer(pattern,r,re.S))
        check(len(matches)==(2 if i==3 else 1),'bloque '+str(i))
        positions.append(matches[0])
    check(all(a.end()<b.start() for a,b in zip(positions,positions[1:])),'orden de bloques')
    for i,(key,k,count) in enumerate([('extraccionesDeCuatroCifras',4,2),('extraccionesDeTresCifras',3,14),('extraccionesDeDosCifras',2,5)]):
        block=r[positions[i].end():positions[i+1].start()]
        check(bool(re.fullmatch(r'[\d\s\-–—]+',block)),key+' formato')
        values=re.findall(r'\b\d{'+str(k)+r'}\b',block)
        check(len(values)==count and sorted(values)==sorted(x['decimo'] for x in d[key]),key+' cifras')
    extras=[]
    for word in ('primera','segunda'):
        extras.append(unique(r'\b'+word+r'\s+extraccion\s+especial\s+sea[.\s]+([0-9])\b',r,word+' reintegro'))
    check(sorted(extras+[d['primerPremio']['decimo'][-1]])==sorted(x['decimo'] for x in d['reintegros']),'reintegros cifras')
    return True

def contrast_pdf(d,raw):
    official_url(d)
    check(isinstance(raw,bytes) and raw.startswith(b'%PDF-') and len(raw)<=2_000_000,'PDF no disponible')
    try:
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/'lista.pdf';p.write_bytes(raw)
            def run(args):
                return subprocess.run(args,capture_output=True,text=True,timeout=20,check=True).stdout
            info=run(['pdfinfo','-f','2','-l','2',str(p)])
            m=re.search(r'Page\s+2\s+size:\s*([\d.]+)\s+x\s+([\d.]+)\s+pts',info)
            check(m is not None,'tamaño página 2')
            w,h=map(float,m.groups());check(500<w<1500 and 300<h<1000 and w>h,'geometría')
            cmd=['pdftotext','-f','2','-l','2','-layout','-r','72']
            alltext=run(cmd+[str(p),'-'])
            split=int(w/2)
            left=run(cmd+['-x','0','-y',str(int(h*.17)),'-W',str(split),'-H',str(int(h*.595)),str(p),'-'])
            right=run(cmd+['-x',str(split),'-y',str(int(h*.17)),'-W',str(int(w)-split),'-H',str(int(h*.595)),str(p),'-'])
            parse_text(d,alltext,left,right)
    except (OSError,subprocess.SubprocessError) as exc:
        raise ValueError('Lista oficial no procesable: '+type(exc).__name__) from exc
    return {'source':'SELAE lista oficial PDF','matched':True,'sha256':hashlib.sha256(raw).hexdigest(),'url':URL}

def needed(state=Path('datos/lotoscan/lnac'),history=Path('resultados/lnac')):
    import json
    try:
        row=json.loads((state/'calendario.json').read_text())['draws']['1333909001']
        if not is_nino114(row) or row.get('status')=='publicado' or row.get('diagnostic',{}).get('status')!='validacion_motor_correcta':
            return False
        if not (state/row['id']/'consolidado.json').is_file():return False
        return not any(x['date']==row['date'] for x in json.loads((history/'manifest.json').read_text())['draws'])
    except (OSError,ValueError,TypeError,KeyError,AttributeError):return False

if __name__=='__main__':
    import sys
    sys.exit(0 if sys.argv[1:]==['--needed'] and needed() else 1)
