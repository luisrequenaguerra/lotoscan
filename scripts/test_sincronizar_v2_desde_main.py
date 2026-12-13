"""Offline local Git tests for cross-workflow snapshot refresh."""
import json
import subprocess
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path
from sincronizar_v2_desde_main import refresh
from publicar_plan_lnac_sombra import git
ROOT=Path(__file__).resolve().parents[1]
NAMES=('sondeo-nocturno-selectivo','resultados-deportivos-v2','calendario-deportivo-v2','actualizar-lnac-extraordinarios','actualizar-lnac-ordinaria','actualizar-lnac-navidad','publicar-lnac-extraordinarios','historico-automatico-nueve-juegos','actualizar-resultados-130')
FIXTURE="""from pathlib import Path
import subprocess
assert Path('data.txt').read_text()=='committed-new'
assert not subprocess.check_output(['git','status','--porcelain'])
assert subprocess.check_output(['git','rev-parse','HEAD'])==subprocess.check_output(['git','ls-remote','origin','refs/heads/main']).split()[0]+b'\\n'
print('COMMITTED_ONLY_OK')
"""
class CommittedRefreshTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup)
        base=Path(tmp.name)
        self.remote=base/'remote.git';self.work=base/'work';self.other=base/'other'
        git(base,'init','--bare','--initial-branch=main',str(self.remote))
        git(base,'clone',str(self.remote),str(self.work))
        self.config(self.work)
        (self.work/'scripts').mkdir()
        (self.work/'scripts/publicar_plan_v2_sombra.py').write_text(FIXTURE)
        (self.work/'data.txt').write_text('committed-old')
        self.commit(self.work)
        git(base,'clone',str(self.remote),str(self.other))
        self.config(self.other)
        (self.other/'data.txt').write_text('committed-new')
        self.commit(self.other)
        (self.work/'data.txt').write_text('uncommitted-local')
        (self.work/'diagnostic.tmp').write_text('uncommitted')
    def config(self,repo):
        git(repo,'config','user.name','Offline test')
        git(repo,'config','user.email','test@example.invalid')
    def commit(self,repo):
        git(repo,'add','.')
        git(repo,'commit','-m','test fixture')
        git(repo,'push','origin','HEAD:main')
    def state(self):
        return (git(self.work,'rev-parse','HEAD'),git(self.work,'status','--porcelain'),git(self.remote,'rev-parse','main'),git(self.work,'worktree','list','--porcelain'))
    def test_committed_only_even_if_checkout_is_dirty_or_behind(self):
        before=self.state();refresh(self.work)
        self.assertEqual(self.state(),before)
        self.assertEqual((self.work/'data.txt').read_text(),'uncommitted-local')
    def test_clean_current_fast_path(self):
        with patch('sincronizar_v2_desde_main.fetch_ref',side_effect=AssertionError('unnecessary fetch')):
            refresh(self.other)
        self.assertFalse(git(self.other,'status','--porcelain'))
    def test_failure_does_not_change_main_or_leave_worktree(self):
        (self.other/'scripts/publicar_plan_v2_sombra.py').write_text('raise RuntimeError("simulated failure")')
        self.commit(self.other)
        before=self.state()
        with self.assertRaises(subprocess.CalledProcessError):refresh(self.work)
        self.assertEqual(self.state(),before)
    def test_workflow_placement_and_no_new_schedule(self):
        for name in NAMES:
            with self.subTest(workflow=name):
                doc=(ROOT/'.github/workflows'/f'{name}.yml').read_text()
                self.assertEqual(doc.count('run: python3 -B scripts/sincronizar_v2_desde_main.py'),1)
                pos=doc.index('      - name: Sincronizar V2 desde main confirmado')
                block=doc[pos:doc.index('run: python3 -B scripts/sincronizar_v2_desde_main.py',pos)]
                self.assertIn('!cancelled()',block)
                self.assertIn("refs/heads/main",block)
                self.assertIn('continue-on-error: true',block)
                self.assertIn('timeout-minutes: 2',block)
                self.assertIn('lotoscan-historico-oficial',doc)
                self.assertGreater(pos,doc.rfind('git add -- "$LOTOSCAN_HTTP_STATE"'))
if __name__=='__main__':unittest.main(verbosity=2)
