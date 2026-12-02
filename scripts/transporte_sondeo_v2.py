"""V2 offline transport: scripted responses only, no network implementation."""
from dataclasses import dataclass
from email.utils import parsedate_to_datetime
from pathlib import Path
import math
import json
from presupuesto_sondeo_v2 import SharedBudget
from actualizar_resultados_130 import write_json

BLOCKS={403,406,429}

@dataclass(frozen=True)
class Response:
    status: int
    body: bytes=b""
    retry_after: str|None=None

class Simulation:
    def __init__(self,responses):
        self.responses=list(responses)
        self.calls=[]
    def request(self,target):
        self.calls.append(target)
        if not self.responses:
            raise AssertionError("missing simulated response")
        response=self.responses.pop(0)
        if isinstance(response,OSError):
            raise response
        if not isinstance(response,Response):
            raise TypeError("invalid simulated response")
        return response

def retry_seconds(value,now):
    if not value:return 0
    try:
        seconds=int(value)
    except (ValueError,TypeError):
        try:
            stamp=parsedate_to_datetime(value)
            if stamp.utcoffset() is None:return 0
            seconds=stamp.timestamp()-now
        except (ValueError,TypeError,OverflowError,AttributeError):
            return 0
    return max(0,seconds)

class OfflineTransport:
    """Single serialized run; persistent state must live in a sandbox copy.
    No redirects, retries or real requests. Budget counts dispatch attempts,
    including failures with no HTTP response. Existing Control handles spacing.
    """
    def __init__(self,path,simulation,clock,sleep,budget=9):
        if type(simulation) is not Simulation:
            raise TypeError("simulation required")
        if type(budget) is not int or not 0<=budget<=9:
            raise ValueError("invalid budget")
        self.path=Path(path)
        self.shared=SharedBudget(self.path,clock,sleep)
        self.control=self.shared.control
        for k in ("last","until"):
            v=self.control.state[k]
            if type(v) not in (int,float) or not math.isfinite(v) or v<0:
                raise ValueError("invalid HTTP state")
        self.simulation=simulation
        self.budget=budget
        self.stopped=False
        self.rows=[]
    def request(self,target):
        def finish(state,http=None,body=None,attempts=0):
            row={"target":target,"state":state,"http":http,
                 "attempts":attempts,"simulated":True}
            self.rows.append(row)
            return body,row
        if self.stopped:return finish("stopped")
        if self.control.clock()<self.control.state["until"]:
            self.stopped=True
            return finish("circuit_open")
        if len(self.control.attempts)>=self.budget:
            return finish("budget_exhausted")
        reservation=self.shared.reserve()
        if reservation!="reserved":
            self.stopped=True
            return finish(reservation)
        try:
            response=self.simulation.request(target)
        except OSError:
            self.shared.settle(None)
            self.stopped=True
            return finish("temporary_error",attempts=1)
        status=response.status
        self.shared.settle(status,response.retry_after)
        delay=retry_seconds(response.retry_after,self.control.clock())
        if delay and status!=200:
            self.control.state["until"]=max(self.control.state["until"],self.control.clock()+delay)
            self.control.save()
        if status in BLOCKS:
            self.stopped=True
            return finish("access_denied",status,attempts=1)
        if status!=200:
            self.stopped=True
            return finish("redirect_refused" if 300<=status<400 else "http_error",status,attempts=1)
        if len(response.body)>2_000_000:
            self.stopped=True
            return finish("response_too_large",status,attempts=1)
        return finish("response_received",status,response.body,1)
    def report(self):
        return {"real_http":0,"simulated_attempts":len(self.control.attempts),
                "blocked_until":self.control.state["until"],"stopped":self.stopped,
                "rows":self.rows}
