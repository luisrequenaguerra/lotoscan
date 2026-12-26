import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from validar_respaldo_navidad_cloudflare import gate,SLOTS,DRAW,DAY

class Pilot(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.slot=SLOTS[0]
        self.now=dt.datetime.fromisoformat(self.slot.replace("Z","+00:00"))
        self.write("resultados/lnac/manifest.json",{"draws":[]})
        self.write("datos/lotoscan/lnac/calendario.json",{"draws":{DRAW:{"id":DRAW,"date":DAY,"kind":"navidad","model":108,"status":"programado"}}})
        self.state={"last":0,"until":0,"reservations_v2":[]}
        self.budget()
    def write(self,path,value):
        p=self.root/path;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(value))
    def budget(self):
        self.write("datos/lotoscan/control_http/estado.json",self.state)
    def test_exact_slots_and_expiry(self):
        self.assertEqual(SLOTS, tuple(f"{DAY}T{t}:00Z" for t in
            "12:20 12:50 13:20 13:50 14:20 14:50 15:20 15:50 16:20 16:50 17:00".split()))
        self.assertEqual(gate(self.root, f"{DAY}T17:20:00Z", self.now), "invalid_slot")
        for slot in SLOTS:
            now=dt.datetime.fromisoformat(slot.replace("Z","+00:00"))
            self.assertEqual(gate(self.root,slot,now),"allow")
            self.assertEqual(gate(self.root,slot,now+dt.timedelta(seconds=599)),"allow")
            self.assertEqual(gate(self.root,slot,now+dt.timedelta(seconds=600)),"expired_slot")
            self.assertEqual(gate(self.root,slot,now-dt.timedelta(seconds=1)),"expired_slot")
        self.assertEqual(gate(self.root,"2027-12-22T12:20:00Z",self.now),"invalid_slot")
    def test_no_repeat_on_publication(self):
        self.write("resultados/lnac/manifest.json",{"draws":[{"date":DAY,"file":"unexpected"}]})
        self.assertEqual(gate(self.root,self.slot,self.now),"existing_publication")
    def test_identity_and_missing_state(self):
        self.write("datos/lotoscan/lnac/calendario.json",{"draws":{}})
        self.assertEqual(gate(self.root,self.slot,self.now),"review_identity")
        (self.root/"datos/lotoscan/lnac/calendario.json").unlink()
        self.assertEqual(gate(self.root,self.slot,self.now),"review_state")
    def test_global_protection(self):
        n=self.now.timestamp()
        self.state.update(last=n-20,reservations_v2=[n-20]);self.budget()
        self.assertEqual(gate(self.root,self.slot,self.now),"recent_shared_http")
        self.state.update(last=n-400,reservations_v2=[n-900+i*10 for i in range(6)]+[n-400]);self.budget()
        self.assertEqual(gate(self.root,self.slot,self.now),"insufficient_budget")
        self.state.update(until=n+10);self.budget()
        self.assertEqual(gate(self.root,self.slot,self.now),"circuit_open")
    def test_orphan(self):
        self.write(f"resultados/lnac/extra108_{DAY}.json",{})
        self.assertEqual(gate(self.root,self.slot,self.now),"review_orphan")

if __name__=="__main__":unittest.main(verbosity=2)
