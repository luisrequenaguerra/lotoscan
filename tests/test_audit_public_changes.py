"""Offline regression for public deployment fingerprint; never deploys."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"distribution/scripts"))
from audit_public_changes import audit, snapshot
from build_public import SHELL, DATA, inventory

class AuditTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.git("init","-q")
        self.git("config","user.name","Offline test")
        self.git("config","user.email","offline@example.invalid")
        for path in (*SHELL,*DATA,"resultados/lnac/draw-a.json"):
            self.write(path,"{}")
        self.write(DATA[-1],json.dumps({"draws":[{"date":"2026-12-10","file":"./resultados/lnac/draw-a.json"}]}))
        self.base=self.commit("base")

    def git(self,*args):
        return subprocess.check_output(["git","-C",str(self.root),*args],stderr=subprocess.STDOUT).decode().strip()

    def write(self,path,value):
        f=self.root/path
        f.parent.mkdir(parents=True,exist_ok=True)
        f.write_text(value)

    def commit(self,msg):
        self.git("add","-A")
        self.git("commit","-qm",msg)
        return self.git("rev-parse","HEAD")

    def test_internal_changes_do_not_change_package(self):
        self.write("datos/lotoscan/control_http/estado.json","{}")
        self.write("scripts/diagnostic.py","pass")
        head=self.commit("internal")
        result=audit(self.root,self.base,head)
        self.assertEqual(result["unchanged_public"],1)
        self.assertEqual(result["rows"][0]["changed_files"],[])

    def test_public_result_and_shell_changes_detected(self):
        self.write(DATA[2],"new result")
        self.write(SHELL[0],"new shell")
        head=self.commit("public")
        result=audit(self.root,self.base,head)
        self.assertEqual(result["changed_public"],1)
        self.assertEqual(result["rows"][0]["changed_files"],sorted([DATA[2],SHELL[0]]))

    def test_manifest_tracks_added_and_removed_results(self):
        self.write("resultados/lnac/draw-b.json","new draw")
        self.write(DATA[-1],json.dumps({"draws":[{"date":"2026-12-12","file":"./resultados/lnac/draw-b.json"}]}))
        head=self.commit("replace draw")
        files=audit(self.root,self.base,head)["rows"][0]["changed_files"]
        self.assertEqual(files,sorted([DATA[-1],"resultados/lnac/draw-a.json","resultados/lnac/draw-b.json"]))

    def test_missing_and_symlink_fail_closed(self):
        (self.root/SHELL[0]).unlink()
        missing=self.commit("missing")
        with self.assertRaises(ValueError):
            snapshot(self.root,missing)
        (self.root/SHELL[0]).symlink_to("sw.js")
        linked=self.commit("symlink")
        with self.assertRaises(ValueError):
            snapshot(self.root,linked)

    def test_manifest_escape_rejected(self):
        self.write(DATA[-1],json.dumps({"draws":[{"date":"2026-12-10","file":"./resultados/lnac/../../secret.json"}]}))
        with self.assertRaises(ValueError):
            snapshot(self.root,self.commit("invalid"))

    def test_base_head_and_bad_reference(self):
        self.assertEqual(audit(self.root,self.base,self.base)["commits"],0)
        with self.assertRaises(ValueError):
            snapshot(self.root,"--help")

    def test_real_checkout_matches_bundle_inventory(self):
        head=subprocess.check_output(["git","-C",str(ROOT),"rev-parse","HEAD"]).decode().strip()
        _,files=snapshot(ROOT,head)
        self.assertEqual(sorted(files),inventory(ROOT))

if __name__=="__main__":
    unittest.main()
