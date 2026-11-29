"""Control de peticiones SELAE. El llamador debe serializar ejecuciones y persistir el estado."""
import json
import os
import time
from pathlib import Path
from email.utils import parsedate_to_datetime

class Control:
    def __init__(self, path, clock=time.time, sleep=time.sleep):
        self.path=Path(path)
        self.clock=clock
        self.sleep=sleep
        self.state=json.loads(self.path.read_text()) if self.path.exists() else {"last":0,"until":0}
        self.attempts=[]
    def save(self):
        self.path.parent.mkdir(parents=True,exist_ok=True)
        tmp=self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.state))
        os.replace(tmp,self.path)
    def before(self):
        if self.clock()<self.state["until"]:
            return False
        delay=self.state["last"]+8-self.clock()
        if delay>0:
            self.sleep(delay)
        self.state["last"]=self.clock()
        self.save()
        self.attempts.append({"started":self.clock(),"http":None})
        return True
    def after(self,status,retry_after=None):
        self.attempts[-1]["http"]=status
        if status in (403,406,429):
            delay=3600
            if retry_after:
                try:
                    seconds=int(retry_after)
                except (ValueError,TypeError):
                    try:
                        seconds=parsedate_to_datetime(retry_after).timestamp()-self.clock()
                    except (ValueError,TypeError,OverflowError,AttributeError):
                        seconds=0
                delay=max(delay,seconds)
            self.state["until"]=max(self.state["until"],self.clock()+delay)
            self.save()
    def retry_delay(self,attempt):
        self.sleep(30*(attempt+1))
