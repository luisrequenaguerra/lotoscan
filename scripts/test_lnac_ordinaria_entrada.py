import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from zoneinfo import ZoneInfo
import actualizar_lnac_ordinaria as runner
from planificador_lnac_ordinaria_sombra import intent
from validar_orden_lnac_ordinaria_cloudflare import prepare
import yaml

ROOT=Path(__file__).resolve().parents[1]
TZ=ZoneInfo("Europe/Madrid")
AT=dt.datetime(2026,12,24,22,tzinfo=TZ)
DAY="2026-12-24"
IDENT="1332609103"
SHA="a"*40
SLOT=AT.isoformat()

class EntryTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.write("datos/lotoscan/lnac/calendario.json",{"draws":{IDENT:{"id":IDENT,"kind":"ordinario","date":DAY}}})
        self.write("resultados/lnac/manifest.json",{"draws":[]})
        self.state={"last":0,"until":0,"reservations_v2":[]}
        self.budget()
    def write(self,path,data):
        p=self.root/path;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(data))
    def budget(self):
        self.write("datos/lotoscan/control_http/estado.json",self.state)
    def gate(self,**changes):
        args=dict(root=self.root,now=AT,current=SHA,source=SHA,slot=SLOT,day=DAY,key=intent(DAY,IDENT,SLOT))
        args.update(changes)
        return prepare(**args)
    def test_gate_and_budget(self):
        self.assertEqual(self.gate(),(IDENT,"fresh_intent"))
        n=AT.timestamp()
        self.state.update(last=n-20,reservations_v2=[n-20]);self.budget()
        self.assertEqual(self.gate(),(None,"recent_shared_http"))
        self.state.update(last=n-400,reservations_v2=[n-900+i*10 for i in range(5)]+[n-400]);self.budget()
        self.assertEqual(self.gate(),(None,"http_deferred"))
    def test_changed_source_and_late(self):
        self.assertEqual(self.gate(source="b"*40),(None,"source_changed"))
        self.assertEqual(self.gate(now=AT+dt.timedelta(minutes=20)),(None,"outside_window"))
    def run_engine(self,raw,now=AT,args=None):
        calls=[]
        def fetch(url,retries=0):
            calls.append(url)
            if len(calls)>1:raise AssertionError("Unexpected additional HTTP")
            return json.dumps(raw).encode(),{"http":200}
        with patch.object(runner,"root",self.root),patch.object(runner,"fetch",side_effect=fetch),patch.object(runner,"store") as store,patch.object(runner,"datetime",wraps=dt.datetime) as clock,patch("sys.argv",["runner"]+(args if args is not None else ["--planned-at",SLOT,"--expected-id",IDENT])):
            clock.now.return_value=now
            runner.main()
            return calls,store.call_count
    def test_previous_draw_no_recovery_requests(self):
        calls,saved=self.run_engine({"fechaSorteo":"2026-12-17T21:00:00Z"})
        self.assertEqual(len(calls),1);self.assertEqual(saved,0)
    def test_wrong_identity_no_store(self):
        calls,saved=self.run_engine({"fechaSorteo":DAY+"T21:00:00Z","drawIdSorteo":"123456789"})
        self.assertEqual(len(calls),1);self.assertEqual(saved,0)
    def test_matching_identity_uses_existing_store(self):
        calls,saved=self.run_engine({"fechaSorteo":DAY+"T21:00:00Z","drawIdSorteo":IDENT,"tipoSorteoGeneral":"J","premioEspecial":None,"precioDecimo":3})
        self.assertEqual(len(calls),1);self.assertEqual(saved,1)
    def test_expired_no_http(self):
        self.assertEqual(self.run_engine({},now=AT+dt.timedelta(minutes=20)),([],0))
    def test_partial_input_no_http(self):
        with self.assertRaises(ValueError):self.run_engine({},args=["--expected-id",IDENT])
    def test_workflow_cloudflare_only_and_manual_recovery(self):
        w=yaml.safe_load((ROOT/".github/workflows/actualizar-lnac-ordinaria.yml").read_text())
        self.assertEqual(set(w[True]),{"workflow_dispatch"})
        self.assertEqual(set(w[True]["workflow_dispatch"]["inputs"]),{"fecha","solo_lectura","cloudflare_source","cloudflare_slot","cloudflare_key"})
        self.assertTrue(w[True]["workflow_dispatch"]["inputs"]["solo_lectura"]["default"])
        steps=w["jobs"]["update"]["steps"]
        self.assertTrue(any(x.get("id")=="ord_gate" for x in steps))
        self.assertTrue(any(x.get("name")=="Guardar histórico validado" and "ord_gate.outputs.allow" in x["if"] for x in steps))

if __name__=="__main__":unittest.main(verbosity=2)
