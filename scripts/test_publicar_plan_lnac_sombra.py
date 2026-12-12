#!/usr/bin/env python3
"""Exercise automatic side-branch refresh using a disposable local Git remote."""
import datetime as dt
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import publicar_plan_lnac_sombra as publisher
from sondeo_lnac_extraordinarios import MADRID

def git(root,*args):
    return subprocess.check_output(["git","-C",str(root),*args],stderr=subprocess.DEVNULL).decode().strip()

class SyncTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)/"checkout"
        state=self.root/"datos/lotoscan/lnac"
        history=self.root/"resultados/lnac"
        state.mkdir(parents=True)
        history.mkdir(parents=True)
        (self.root/"scripts").mkdir()
        (self.root/"scripts/planner.py").write_text("# simulated planner\n")
        row=dict(id="100000",date="2026-10-12",model=82,kind="extraordinario",
                 source_time="2026-10-12T21:00:00Z",attempt_reference="2026-10-12T21:00:00Z",
                 status="programado",attempts={})
        (state/"calendario.json").write_text(json.dumps({"draws":{"100000":row}}))
        (history/"manifest.json").write_text('{"draws":[]}')
        for name in ("ultimo-descubrimiento","ultimo-intento-descubrimiento"):
            (state/name).write_text("2026-10-12")
        self.remote=Path(self.temp.name)/"remote.git"
        self.remote.mkdir()
        git(self.remote,"init","--bare","--initial-branch=main")
        git(self.root,"init","--initial-branch=main")
        git(self.root,"config","user.name","Offline test")
        git(self.root,"config","user.email","test@example.invalid")
        git(self.root,"remote","add","origin",self.remote.as_uri())
        self.commit("initial")
        self.at=dt.datetime(2026,10,12,22,tzinfo=MADRID)

    def commit(self,message):
        git(self.root,"add",".")
        git(self.root,"commit","-m",message)
        git(self.root,"push","origin","HEAD:refs/heads/main")
        return git(self.root,"rev-parse","HEAD")

    def main_head(self):
        return git(self.remote,"rev-parse",publisher.MAIN)

    def side(self):
        return git(self.remote,"rev-parse",publisher.SIDE)

    def test_create_reuse_and_refresh(self):
        main=self.main_head()
        first=publisher.publish(self.root,self.at)
        self.assertEqual(first["action"],"published")
        self.assertEqual(main,self.main_head())
        self.assertEqual(git(self.remote,"ls-tree","--name-only",self.side()),"plan.json")
        p=json.loads(git(self.remote,"show",self.side()+":plan.json"))
        self.assertEqual(p["source"],main)
        self.assertEqual(publisher.publish(self.root,self.at+dt.timedelta(minutes=30))["action"],"reused")
        self.assertEqual(first["commit"],self.side())
        next=publisher.publish(self.root,self.at+dt.timedelta(hours=12))
        self.assertEqual(next["action"],"published")
        self.assertNotEqual(first["commit"],next["commit"])
        self.assertEqual(git(self.remote,"rev-parse",next["commit"]+"^"),first["commit"])
        self.assertEqual(main,self.main_head())

    def test_main_change_and_race(self):
        first=publisher.publish(self.root,self.at)
        (self.root/"note.txt").write_text("unrelated change")
        main=self.commit("change main")
        second=publisher.publish(self.root,self.at+dt.timedelta(minutes=30))
        self.assertEqual(second["source"],first["source"])
        self.assertEqual(second["observed_source"],main)
        self.assertEqual(first["commit"],second["commit"])
        self.assertEqual(second["action"],"reused")
        (self.root/"scripts/planner.py").write_text("# changed planner\n")
        main=self.commit("change planner code")
        second=publisher.publish(self.root,self.at+dt.timedelta(minutes=35))
        self.assertEqual(second["source"],main)
        self.assertNotEqual(first["commit"],second["commit"])
        original=publisher.synchronize
        def race(*args):
            result=original(*args)
            (self.root/"note.txt").write_text("new concurrent change")
            self.commit("concurrent change")
            return result
        with patch.object(publisher,"synchronize",side_effect=race):
            with self.assertRaises(RuntimeError):
                publisher.publish(self.root,self.at+dt.timedelta(hours=13))
        self.assertEqual(self.side(),second["commit"])

    def test_relevant_state_and_history(self):
        first=publisher.publish(self.root,self.at)
        state=self.root/"datos/lotoscan/lnac"
        (state/"ultimo-intento-descubrimiento").write_text("2026-10-11")
        main=self.commit("change LNAC state")
        second=publisher.publish(self.root,self.at+dt.timedelta(minutes=5))
        self.assertEqual(second["source"],main)
        self.assertNotEqual(first["commit"],second["commit"])
        (self.root/"resultados/lnac/manifest.json").write_text('{"draws":[]}\n')
        main=self.commit("change LNAC history")
        third=publisher.publish(self.root,self.at+dt.timedelta(minutes=10))
        self.assertEqual(third["source"],main)
        self.assertNotEqual(third["commit"],second["commit"])
        self.assertEqual(len(json.loads(git(self.remote,"show",third["commit"]+":plan.json"))["basis"]),3)

    def test_invalid_cached_plan(self):
        p=publisher.publish(self.root,self.at)
        plan=json.loads(git(self.remote,"show",p["commit"]+":plan.json"))
        t=int(self.at.timestamp())
        self.assertTrue(publisher.reusable(plan,p["source"],t))
        plan["intervals"]=[{"start":plan["starts"],"end":plan["starts"]+300,"reasons":["planner"],"keys":[]}]
        self.assertFalse(publisher.reusable(plan,p["source"],t))
        self.assertFalse(publisher.reusable(None,p["source"],t))

if __name__=="__main__":
    unittest.main(verbosity=2)
