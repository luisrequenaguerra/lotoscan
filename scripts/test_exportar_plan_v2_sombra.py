"""Compare exact V2 decisions against the pre-refactor production planner."""
import datetime as dt
import importlib.util
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from copy import deepcopy
from produccion_sondeo_v2 import load_plan_inputs,make_plan_from_inputs,make_plan
from exportar_plan_v2_sombra import export,observation,STEP,HORIZON
from planificador_sondeo_v2 import window

ROOT=Path(__file__).resolve().parents[1]
BASE='2e9ce31f285648967d70091e7c5da6a6d5d292d6'

class ShadowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory()
        path=Path(cls.tmp.name)/'original.py'
        path.write_bytes(subprocess.check_output(['git','show',BASE+':scripts/produccion_sondeo_v2.py'],cwd=ROOT))
        spec=importlib.util.spec_from_file_location('original_v2',path)
        cls.original=importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.original)
        cls.inputs=load_plan_inputs(ROOT)
    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_exact_parity_winter_and_summer(self):
        for day in ('2026-12-13','2026-07-12'):
            for hour in ('00:00','00:30','00:31','08:00','10:30','10:31','14:00','19:59','20:00','22:30','23:59'):
                at=dt.datetime.fromisoformat(day+'T'+hour+':00+00:00')
                for sports in (False,True):
                    with self.subTest(at=at,sports=sports):
                        expected=self.original.make_plan(ROOT,at,sports_only=sports)
                        actual=make_plan_from_inputs(self.inputs,at,sports_only=sports)
                        self.assertEqual(expected,actual)
    def test_no_mutation_and_compressed_intervals(self):
        before=deepcopy(self.inputs)
        at=dt.datetime.fromisoformat('2026-12-13T10:41:17+01:00')
        p=export(ROOT,at,'a'*40)
        self.assertEqual(p['real_http'],0)
        self.assertFalse(p['dispatch'])
        self.assertEqual(p['expires']-p['starts'],HORIZON)
        for t in range(p['starts'],p['expires'],STEP):
            actual=observation(self.inputs,dt.datetime.fromtimestamp(max(t,p['generated']),dt.timezone.utc))
            match=next((x for x in p['intervals'] if x['start']<=t<x['end']),None)
            if actual['targets']:
                self.assertIsNotNone(match)
                self.assertEqual({k:match[k] for k in actual},actual)
            else:self.assertIsNone(match)
        self.assertEqual(before,self.inputs)
        self.assertLessEqual(len(json.dumps(p).encode()),131072)
        print('V2_SHADOW_OK',json.dumps({'intervals':len(p['intervals']),'slots':HORIZON//STEP,'http':0,'dispatch':False}))

if __name__=='__main__':unittest.main(verbosity=2)
