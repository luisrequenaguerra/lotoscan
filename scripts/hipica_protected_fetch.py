"""Production-compatible horse document transport, NOT scheduled or enabled.

The caller must hold the same serialized workflow lock as V2 and use a
fresh main checkout. Real dispatch requires durable reservation and settlement
using the existing V2 control file; no separate HTTP counter or retries.
"""
import re
import time
from pathlib import Path
from hashlib import sha256
from urllib.parse import urlsplit, unquote
from urllib.request import Request
from urllib.error import HTTPError
from actualizar_resultados_130 import open_once, HEADERS
from presupuesto_sondeo_v2 import SharedBudget
from transporte_sondeo_v2 import retry_seconds
from hipica_discovery import HELP, PROGRAM_INDEX, HOST, calendar_links, program_links

MAX_BYTES = 2_000_000

def allowed(url):
    if url in (HELP, PROGRAM_INDEX):
        return "html"
    u = urlsplit(url)
    if u.scheme != "https" or u.netloc != HOST or u.query or u.fragment:
        raise ValueError("unapproved horse document URL")
    # Use the same strict path validation as advertised link discovery.
    # Exact URL must also have been advertised by an index fetched this run.
    if re.fullmatch(r"/f/loterias/documentos/Apuestas_Hípicas/calendarios/CALENDARIO_HIPICA_20\d{2}\.pdf", unquote(u.path), re.I):
        return "pdf"
    if re.fullmatch(r"/f/loterias/documentos/Quíntuple Plus/Programas de carreras/Temporada 20\d{2}/PROGRAMA_DE_CARRERAS_APUESTA_HÍPICA_\d{2}_\d{2}_\d{2}\.pdf", unquote(u.path), re.I):
        return "pdf"
    raise ValueError("unapproved horse document URL")

class ProtectedFetch:
    def __init__(self, state_path, ensure_fresh, persist, *, clock=time.time,
                 sleep=time.sleep, opener=open_once, limit=4):
        if type(limit) is not int or not 1<=limit<=4:
            raise ValueError("invalid horse document budget")
        self.path=Path(state_path)
        self.ensure_fresh=ensure_fresh
        self.persist=persist
        self.clock=clock
        self.sleep=sleep
        self.opener=opener
        self.limit=limit
        self.attempts=0
        self.stopped=False
        self.advertised=set()

    def __call__(self,url):
        kind=allowed(url)
        if kind=="pdf" and url not in self.advertised:
            raise ValueError("PDF not advertised by official index in this cycle")
        if self.stopped or self.attempts>=self.limit:
            return None,{"state":"stopped_or_local_budget","attempts":0}
        self.ensure_fresh()
        if not self.path.is_file():
            raise ValueError("shared V2 HTTP state missing")
        budget=SharedBudget(self.path,self.clock,self.sleep)
        reserved=budget.reserve()
        if reserved!="reserved":
            self.stopped=True
            return None,{"state":reserved,"attempts":0}
        # If durable persistence fails, no network dispatch occurs.
        self.persist("reserve horse document")
        self.attempts+=1
        status=None;retry=None;raw=None
        try:
            headers=dict(HEADERS)
            headers["Accept"]="application/pdf" if kind=="pdf" else "text/html"
            try:
                with self.opener(Request(url,headers=headers),timeout=22) as response:
                    status=response.status
                    retry=response.headers.get("Retry-After")
                    if status==200 and response.geturl()==url:
                        raw=response.read(MAX_BYTES+1)
            except HTTPError as exc:
                status=exc.code
                retry=exc.headers.get("Retry-After") if exc.headers else None
                exc.close()
            except OSError:
                pass
            if raw is not None and (len(raw)>MAX_BYTES or kind=="pdf" and not raw.startswith(b"%PDF-")):
                raw=None
        finally:
            budget.settle(status,retry)
            delay=retry_seconds(retry,self.clock())
            if delay and status!=200:
                budget.control.state["until"]=max(budget.control.state["until"],self.clock()+delay)
                budget.control.save()
            self.persist("settle horse document")
        if raw is None:
            self.stopped=True
        elif kind=="html":
            try:
                text=raw.decode("utf-8-sig")
                links=calendar_links(text) if url==HELP else program_links(text)
                self.advertised.update(links.values())
            except Exception:
                self.stopped=True
                raw=None
        return raw,{"http":status,"attempts":1,"sha256":sha256(raw).hexdigest() if raw else None}

def production_fetch(root):
    """Factory only. Use exclusively within the existing serialized V2 lock.

    No CLI/cron is installed here. Caller must arrange the maintenance window
    and avoid competing with results and football calendar requests.
    """
    from produccion_sondeo_v2 import fresh, persist_control, STATE
    root=Path(root)
    return ProtectedFetch(root/STATE,lambda:fresh(root),
                          lambda msg:persist_control(root,"LotoScan V2: "+msg,(STATE,)))
