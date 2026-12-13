"""Offline contract checks for shared HTTP state and cross-process cooldown."""
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
import yaml

ROOT=Path(__file__).resolve().parents[1]
NAMES=('sondeo-nocturno-selectivo','historico-automatico-nueve-juegos','actualizar-resultados-130','actualizar-lnac-ordinaria','actualizar-lnac-navidad','actualizar-lnac-extraordinarios','publicar-lnac-extraordinarios')
STATE='datos/lotoscan/control_http/estado.json'

class GlobalControlTests(unittest.TestCase):
    def test_workflow_contracts(self):
        for name in NAMES:
            with self.subTest(workflow=name):
                doc=yaml.safe_load((ROOT/'.github/workflows'/f'{name}.yml').read_text())
                self.assertEqual(doc['env']['LOTOSCAN_HTTP_STATE'],STATE)
                self.assertIn('lotoscan-historico-oficial',doc['concurrency']['group'])
                self.assertFalse(doc['concurrency']['cancel-in-progress'])
                if name=='sondeo-nocturno-selectivo':
                    job=doc['jobs']['sondeo']
                    self.assertIn('refs/heads/main',job['if'])
                    self.assertTrue(any('produccion_sondeo_v2.py' in s.get('run','') for s in job['steps']))
                    source=(ROOT/'scripts/produccion_sondeo_v2.py').read_text()
                    self.assertIn('persist_control(root,"LotoScan V2: reserve HTTP request',source)
                    self.assertIn('git(root,"push","origin","HEAD:main")',source)
                    continue
                for job in doc['jobs'].values():
                    checkout=next(x for x in job['steps'] if x.get('uses','').startswith('actions/checkout@'))
                    self.assertIn('github.ref_name',checkout['with']['ref'])
                    # Snapshot publication can follow durable preservation.
                    preserve=[s for s in job['steps'] if 'git add -- "$LOTOSCAN_HTTP_STATE"' in s.get('run','')]
                    self.assertTrue(preserve)
                    step=preserve[-1]
                    self.assertIn('always()',step['if'])
                    self.assertIn("refs/heads/main",step['if'])
                    self.assertIn('git push origin HEAD:main',step['run'])
                    self.assertIn('git add -- "$LOTOSCAN_HTTP_STATE"',step['run'])

    def test_separate_processes(self):
        with tempfile.TemporaryDirectory() as temp:
            path=str(Path(temp)/'state.json')
            env={**os.environ,'LOTOSCAN_HTTP_STATE':path,'PYTHONPATH':str(ROOT/'scripts')}
            def run(source):
                subprocess.run([sys.executable,'-B','-c',source],env=env,check=True)
            prefix="import os; from control_peticiones_selae import Control; p=os.environ['LOTOSCAN_HTTP_STATE']; "
            for status in (403,406,429):
                Path(path).unlink(missing_ok=True)
                run(prefix+f"c=Control(p,clock=lambda:10000,sleep=lambda _:None); assert c.before(); c.after({status},'7200')")
                run(prefix+"c=Control(p,clock=lambda:13601,sleep=lambda _:None); assert not c.before(); assert c.attempts==[]")
                run(prefix+"c=Control(p,clock=lambda:17201,sleep=lambda _:None); assert c.before()")

if __name__=='__main__':unittest.main()
