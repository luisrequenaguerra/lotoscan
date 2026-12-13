import datetime as dt
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import publicar_plan_v2_sombra as pub
from exportar_plan_v2_sombra import export
ROOT=Path(__file__).resolve().parents[1]
def git(root,*args):
    return subprocess.check_output(['git','-C',str(root),*args],stderr=subprocess.DEVNULL).decode().strip()

class SyncTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)/'checkout';self.root.mkdir()
        self.remote=Path(tmp.name)/'remote';self.remote.mkdir()
        git(self.remote,'init','--bare','--initial-branch=main')
        git(self.root,'init','--initial-branch=main')
        git(self.root,'config','user.name','Offline test')
        git(self.root,'config','user.email','test@example.invalid')
        git(self.root,'remote','add','origin',self.remote.as_uri())
        for path in pub.BASIS.values():
            p=self.root/path
            if p.suffix!='.json':p=p/'fixture.txt'
            p.parent.mkdir(parents=True,exist_ok=True)
            p.write_text('{}')
        self.commit('initial')
        self.at=dt.datetime(2026,12,13,10,41,tzinfo=dt.timezone.utc)
        self.actual=export(ROOT,self.at,'a'*40)
        self.mock=patch.object(pub,'export',side_effect=lambda r,n,s:{**self.actual,'source':s,'generated':int(n.timestamp()),'starts':int(n.timestamp())//300*300,'expires':int(n.timestamp())//300*300+26*3600,'intervals':[]})
        self.mock.start();self.addCleanup(self.mock.stop)
    def commit(self,msg):
        git(self.root,'add','.')
        git(self.root,'commit','-m',msg)
        git(self.root,'push','origin','HEAD:main')
        return git(self.root,'rev-parse','HEAD')
    def test_create_reuse_and_relevant_changes(self):
        head=git(self.root,'rev-parse','HEAD')
        a=pub.publish(self.root,self.at)
        self.assertEqual(a['action'],'published')
        self.assertEqual(git(self.remote,'rev-parse','main'),head)
        self.assertEqual(pub.publish(self.root,self.at)['action'],'reused')
        (self.root/'note.txt').write_text('unrelated')
        self.commit('unrelated')
        self.assertEqual(pub.publish(self.root,self.at)['commit'],a['commit'])
        for label in ('calendar','http','pending','interface'):
            (self.root/pub.BASIS[label]).write_text('{"changed":true}')
            self.commit(label)
            b=pub.publish(self.root,self.at)
            self.assertEqual(b['action'],'published')
            self.assertNotEqual(b['commit'],a['commit'])
            a=b
        self.assertEqual(pub.publish(self.root,self.at+dt.timedelta(hours=6))['action'],'published')
    def test_dirty_and_race(self):
        a=pub.publish(self.root,self.at)
        (self.root/'note.txt').write_text('dirty')
        with self.assertRaises(RuntimeError):pub.publish(self.root,self.at)
        (self.root/'note.txt').unlink()
        def race(r,n,s):
            (self.root/'note.txt').write_text('race')
            self.commit('race')
            return {**self.actual,'source':s,'generated':int(n.timestamp()),'starts':int(n.timestamp())//300*300,'expires':int(n.timestamp())//300*300+26*3600,'intervals':[]}
        with patch.object(pub,'export',side_effect=race):
            with self.assertRaises(RuntimeError):pub.publish(self.root,self.at+dt.timedelta(hours=6))
        self.assertEqual(git(self.remote,'rev-parse',pub.SIDE),a['commit'])
    def test_real_snapshot(self):
        source=git(ROOT,'rev-parse','HEAD')
        p=export(ROOT,self.at,source);p['basis']=pub.basis(ROOT,source)
        self.assertTrue(pub.reusable(p,p['basis'],int(self.at.timestamp())))
        self.assertLess(len(json.dumps(p).encode()),pub.MAX_BYTES)
        print('V2_REAL_SNAPSHOT_OK',len(p['intervals']),len(json.dumps(p).encode()))
        p['dispatch']=True
        self.assertFalse(pub.reusable(p,p['basis'],int(self.at.timestamp())))

if __name__=='__main__':unittest.main(verbosity=2)
