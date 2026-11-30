"""Operational candidate, never scheduled here. Explicit transport injection for tests."""
import datetime as dt
import hashlib
import json
import tempfile
import urllib.request
import urllib.error
from pathlib import Path
from actualizar_resultados_130 import open_once,HEADERS,write_json
from control_peticiones_selae import Control
from mantener_calendario_variable import maintain,PDF,BASE
from calendario_variable import validate,TZ

class OfficialTransport:
    def __init__(self,state_path,opener=open_once,clock=None,sleep=None):
        opts={}
        if clock is not None:opts['clock']=clock
        if sleep is not None:opts['sleep']=sleep
        self.control=Control(state_path,**opts);self.opener=opener
    def __call__(self,url):
        if not (url==PDF or url.startswith(BASE+'fechav3?') or url.startswith(BASE+'buscadorSorteos?')):
            raise ValueError('fuente no autorizada')
        if not self.control.before():return None,{'http':None,'error':'circuito_abierto','intentos_http':[]}
        headers=dict(HEADERS)
        if url==PDF:headers['Accept']='application/pdf'
        limit=8_000_000 if url==PDF else 2_000_000
        try:
            with self.opener(urllib.request.Request(url,headers=headers),timeout=22) as response:
                self.control.after(response.status)
                data=response.read(limit+1)
                meta={'http':response.status,'intentos_http':[dict(self.control.attempts[-1])]}
                if response.status!=200 or len(data)>limit:return None,{**meta,'error':'respuesta_no_admitida'}
                if url==PDF and not data.startswith(b'%PDF-'):return None,{**meta,'error':'no_pdf'}
                return data,{**meta,'sha256':hashlib.sha256(data).hexdigest()}
        except urllib.error.HTTPError as e:
            self.control.after(e.code,e.headers.get('Retry-After') if e.headers else None)
            return None,{'http':e.code,'intentos_http':[dict(self.control.attempts[-1])],'error':'HTTP_'+str(e.code)}
        except (OSError,TimeoutError) as e:
            return None,{'http':None,'intentos_http':[dict(self.control.attempts[-1])],'error':type(e).__name__}

def extract_bytes(raw):
    from extraer_avance_jornadas import extract
    with tempfile.TemporaryDirectory() as d:
        path=Path(d)/'avance.pdf';path.write_bytes(raw)
        return extract(path)

def load_state(path):
    path=Path(path)
    if not path.exists():return [],{}
    raw=json.loads(path.read_text())
    if raw.get('version')!=1 or not isinstance(raw.get('mantenimiento'),dict):raise ValueError('estado invalido')
    return validate(raw['jornadas']),raw['mantenimiento']

def cycle(path,now,transport,extractor=extract_bytes,budget=6):
    # One atomic file for calendar + maintenance dates; HTTP state is
    # independently persisted by the common controller before/after requests.
    rows,state=load_state(path)
    new,newstate,report=maintain(rows,state,now,transport,extractor,budget)
    write_json(Path(path),{'version':1,'jornadas':validate(new),'mantenimiento':newstate})
    return report
