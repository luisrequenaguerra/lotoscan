import tempfile
from pathlib import Path
from unittest.mock import patch, MagicMock
from urllib.error import HTTPError
from email.message import Message
from email.utils import formatdate
import actualizar_resultados_130 as transport
from control_peticiones_selae import Control

class Clock:
    def __init__(self): self.t=1800000000
    def now(self): return self.t
    def sleep(self,n): self.t+=n

def error(code, retry=None):
    headers=Message()
    if retry is not None: headers["Retry-After"]=retry
    return HTTPError("https://example.invalid",code,"test",headers,None)

def response():
    r=MagicMock()
    r.__enter__.return_value.status=200
    r.__enter__.return_value.read.return_value=b"[]"
    return r

def run():
    with tempfile.TemporaryDirectory() as tmp:
        for code in (403,406,429):
            clock=Clock()
            control=Control(Path(tmp)/str(code),clock.now,clock.sleep)
            transport._control=control
            with patch.object(transport,"open_once",side_effect=error(code,"7200")) as net:
                raw,meta=transport.fetch("https://example.invalid")
                assert raw is None and len(meta["intentos_http"])==1
                assert meta["http"]==code
                raw,meta=transport.fetch("https://example.invalid")
                assert meta["error"]=="circuito_abierto" and not meta["intentos_http"]
                assert net.call_count==1
                assert control.state["until"]==clock.t+7200
            print("PASS bloqueo",code)
        clock=Clock()
        control=Control(Path(tmp)/"retry",clock.now,clock.sleep)
        transport._control=control
        with patch.object(transport,"open_once",side_effect=[error(503),error(502),response(),response()]) as net:
            raw,meta=transport.fetch("https://example.invalid")
            assert raw==b"[]" and [x["http"] for x in meta["intentos_http"]]==[503,502,200]
            times=[x["started"] for x in meta["intentos_http"]]
            assert times[1]-times[0]==30 and times[2]-times[1]==60
            transport.fetch("https://example.invalid")
            assert control.attempts[-1]["started"]-times[-1]>=8
            assert net.call_count==4
        print("PASS reintentos y separación")
        clock=Clock()
        control=Control(Path(tmp)/"date",clock.now,clock.sleep)
        assert control.before()
        control.after(429,formatdate(clock.t+5400,usegmt=True))
        assert control.state["until"]==clock.t+5400
        assert not control.before()
        clock.sleep(5400)
        assert control.before()
        print("PASS Retry-After fecha y reapertura")
        clock=Clock()
        control=Control(Path(tmp)/"redirect",clock.now,clock.sleep)
        transport._control=control
        redirect=error(302)
        redirect.headers["Location"]="/servicios/resultados1"
        with patch.object(transport,"open_once",side_effect=[redirect,response()]) as net:
            raw,meta=transport.fetch("https://www.loteriasyapuestas.es/servicios/fecha2")
            assert raw==b"[]" and net.call_count==2
            assert meta["redirecciones_http"]==1
            assert control.attempts[1]["started"]-control.attempts[0]["started"]>=8
            assert transport.http_summary([meta])=={"consultas_solicitadas":1,"intentos_http":2,"reintentos_http":0,"consultas_evitadas":0}
        redirect.headers.replace_header("Location","https://example.invalid/")
        with patch.object(transport,"open_once",side_effect=redirect) as net:
            raw,meta=transport.fetch("https://www.loteriasyapuestas.es/servicios/fecha2")
            assert raw is None and meta["error"]=="redireccion_no_admitida" and net.call_count==1
        print("PASS redirecciones y contadores")
        transport._control=None

if __name__=="__main__": run()
