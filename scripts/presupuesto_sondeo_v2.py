"""Persistent global reservation policy, offline research only.
A shared serialized caller must persist reservations BEFORE external dispatch.
No network implementation; legacy state alone cannot establish global accounting.
"""
import math
from pathlib import Path
from control_peticiones_selae import Control

class SharedBudget:
    def __init__(self,path,clock,sleep,limit=9,window=3600):
        if type(limit) is not int or not 1<=limit<=9 or type(window) is not int or window<3600:
            raise ValueError("invalid limits")
        self.control=Control(Path(path),clock=clock,sleep=sleep)
        self.clock=clock
        self.limit=limit
        self.window=window
        self.active=False
        s=self.control.state
        def stamp(v):
            return type(v) in (int,float) and math.isfinite(v) and v>=0
        if not all(stamp(s[k]) for k in ("last","until")):raise ValueError("invalid HTTP state")
        self.legacy="reservations_v2" not in s
        ledger=s.get("reservations_v2",[])
        if not isinstance(ledger,list) or not all(stamp(v) for v in ledger) or ledger!=sorted(ledger):
            raise ValueError("invalid reservation ledger")
        if ledger and ledger[-1]>s["last"]:raise ValueError("inconsistent reservation ledger")
        self.ledger=ledger
    def reserve(self):
        if self.active:raise ValueError("previous reservation not settled")
        now=self.clock()
        s=self.control.state
        if now<s["until"]:return "circuit_open"
        if now<s["last"]:return "clock_regression"
        # A legacy attempt may have happened without budget accounting.
        # Start conservatively after one full window; never erase its block.
        if self.legacy and s["last"] and now-s["last"]<self.window:
            return "legacy_accounting_unknown"
        if not self.legacy and s["last"]>(self.ledger[-1] if self.ledger else 0) and now-s["last"]<self.window:
            return "unaccounted_legacy_attempt"
        recent=[t for t in self.ledger if now-t<self.window]
        if len(recent)>=self.limit:return "global_budget_exhausted"
        # Reserve in the same atomic state write as the spacing timestamp.
        delay=max(0,s["last"]+8-now)
        if delay:self.control.sleep(delay)
        now=self.clock()
        if now<s["until"] or now<s["last"]+8:return "not_ready"
        recent=[t for t in self.ledger if now-t<self.window]
        s["last"]=now
        self.ledger=recent+[now]
        s["reservations_v2"]=self.ledger
        # An interrupted request leaves a conservative hold until settlement.
        s["reservation_previous_until"]=s["until"]
        s["until"]=max(s["until"],now+self.window)
        self.control.save()
        self.control.attempts.append({"started":now,"http":None})
        self.active=True
        self.legacy=False
        return "reserved"
    def settle(self,status,retry_after=None):
        if not self.active:raise ValueError("no reservation")
        s=self.control.state
        s["until"]=s.pop("reservation_previous_until")
        self.control.after(status,retry_after)
        self.control.save()
        self.active=False
