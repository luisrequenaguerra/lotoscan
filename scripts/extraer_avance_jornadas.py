"""Experimental offline extractor. Never treats OCR dates as certified draw dates."""
import argparse
import datetime as dt
import hashlib
import json
import re
import subprocess
import unicodedata
from pathlib import Path
import fitz
import numpy as np
from PIL import Image
from io import BytesIO

MONTHS = dict(zip('enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(), range(1,13)))

def parse_header(text):
    text = ''.join(c for c in unicodedata.normalize('NFKD',text.lower()) if not unicodedata.combining(c))
    j = re.findall(r'(?m)^\s*jornada\s+([0-9]{1,2})(?:[?*ao°º2])?\s*$',text)
    dates = re.findall(r'(?m)^\s*(\d{1,2})\s*[-–]\s*(\d{1,2})\s+de\s+([a-z]+)\s+de\s+(20\d{2})\s*$',text)
    if len(j)!=1 or len(dates)!=1: raise ValueError('encabezado ambiguo')
    a,b,m,y=dates[0]
    if m not in MONTHS or not 1<=int(j[0])<=99: raise ValueError('jornada o mes invalido')
    start,end=dt.date(int(y),MONTHS[m],int(a)),dt.date(int(y),MONTHS[m],int(b))
    if not 0<=(end-start).days<=6: raise ValueError('intervalo invalido')
    return {'jornada':int(j[0]),'inicio':str(start),'fin':str(end)}

def headers(page):
    pix=page.get_pixmap(matrix=fitz.Matrix(2,2),alpha=False)
    a=np.frombuffer(pix.samples,dtype=np.uint8).reshape(pix.height,pix.width,3)
    r,g,b=a.astype('int16').transpose(2,0,1)
    mask=(b-r>18)&(g-r>8)&(r>120)&(b>175)&(g>150)
    counts=mask.sum(1); ix=np.where(counts>pix.width*.20)[0]
    groups=[x for x in np.split(ix,np.where(np.diff(ix)>4)[0]+1) if len(x)>10]
    if len(groups)!=2: raise ValueError(f'numero de encabezados: {len(groups)}')
    widths=[max(counts[x])/pix.width for x in groups]
    if not (widths[0]>.60 and .30<widths[1]<widths[0]-.06):raise ValueError('geometria no reconocida')
    result=[]
    for group in groups:
        image=Image.fromarray(a[max(0,group[0]-8):group[-1]+9]); buf=BytesIO();image.save(buf,format='PNG')
        proc=subprocess.run(['tesseract','stdin','stdout','--psm','6','-l','eng'],input=buf.getvalue(),capture_output=True,check=True,timeout=20)
        result.append(proc.stdout.decode())
    return result

def reconcile_pages(pages):
    records={};issues=[];conflicts=set()
    for i, pair in enumerate(pages,1):
        if isinstance(pair,Exception):issues.append(f'pagina {i}: {pair}');continue
        try:
            if len(pair)!=2:raise ValueError('faltan encabezados')
            parsed=[parse_header(t) for t in pair]
            if [(p['inicio'],p['fin']) for p in parsed][0]!=[(p['inicio'],p['fin']) for p in parsed][1]:raise ValueError('fechas de tablas no coinciden')
        except ValueError as e:issues.append(f'pagina {i}: {e}');continue
        for code,p in zip(('LAQU','QGOL'),parsed):
            key=code,p['jornada']
            row={'game_id':code,**p}
            if key in conflicts:continue
            if key in records and records[key]!=row:
                issues.append(f'conflicto {key}');conflicts.add(key);records.pop(key);continue
            records[key]=row
    return {'jornadas':sorted(records.values(),key=lambda x:(x['inicio'],x['game_id'])), 'incidencias':issues,'apto_para_restringir_sondeo':False}

def extract(path):
    raw=Path(path).read_bytes();pages=[]
    with fitz.open(stream=raw,filetype='pdf') as doc:
        if not 1<=len(doc)<=32:raise ValueError('numero de paginas fuera de limite')
        for page in doc:
            try:pages.append(headers(page))
            except (ValueError,subprocess.SubprocessError) as e:pages.append(e)
    return {'sha256':hashlib.sha256(raw).hexdigest(),'paginas':len(pages),**reconcile_pages(pages)}

def merge(previous,new,today):
    """Never delete previous dates or activate suppression based on OCR alone."""
    if new['incidencias'] or not any(r['fin']>=str(today) for r in new['jornadas']):return previous, 'conservar'
    old={(r['game_id'],r['jornada']):r for r in previous}; result=dict(old)
    for r in new['jornadas']:
        key=r['game_id'],r['jornada']
        if key in old and old[key]!=r:return previous,'confirmar_modificacion'
        result[key]=r
    return sorted(result.values(),key=lambda x:(x['inicio'],x['game_id'])),'candidatos'

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('pdf');a=p.parse_args();print(json.dumps(extract(a.pdf),ensure_ascii=False,indent=2))
