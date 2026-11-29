"""Offline regression for selective LNAC discovery and persistent HTTP cooldown."""
import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from ciclo_lnac_extraordinarios import refresh_due
from control_peticiones_selae import Control
from descubrir_calendario_lnac import MADRID

class RefreshTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        (self.root/'ultimo-descubrimiento').write_text('2026-11-29')
        (self.root/'calendario.json').write_text(json.dumps({'draws':{'123':{'kind':'extraordinario','date':'2026-12-06','status':'programado'}}}))
    def day(self,d):
        return dt.datetime.fromisoformat(d+'T10:12:00').replace(tzinfo=MADRID)
    def test_weekly(self):
        for d in ('2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04'):
            self.assertFalse(refresh_due(self.root,self.day(d)))
        self.assertTrue(refresh_due(self.root,self.day('2026-12-06')))
    def test_day_before(self):
        self.assertTrue(refresh_due(self.root,self.day('2026-12-05')))
    def test_day_of(self):
        (self.root/'ultimo-descubrimiento').write_text('2026-12-05')
        self.assertTrue(refresh_due(self.root,self.day('2026-12-06')))
    def test_failed_attempt(self):
        (self.root/'ultimo-intento-descubrimiento').write_text('2026-12-05')
        self.assertFalse(refresh_due(self.root,self.day('2026-12-05')))
        self.assertFalse(refresh_due(self.root,self.day('2026-12-05'),True))
        self.assertTrue(refresh_due(self.root,self.day('2026-12-06')))
    def test_published(self):
        (self.root/'calendario.json').write_text(json.dumps({'draws':{'123':{'kind':'extraordinario','date':'2026-12-06','status':'publicado'}}}))
        self.assertFalse(refresh_due(self.root,self.day('2026-12-05')))
    def test_manual(self):
        self.assertTrue(refresh_due(self.root,self.day('2026-12-01'),True))
    def test_missing_state(self):
        (self.root/'ultimo-descubrimiento').unlink()
        self.assertTrue(refresh_due(self.root,self.day('2026-11-30')))
    def test_persisted_http(self):
        for status in (403,406,429):
            with self.subTest(status=status):
                p=self.root/f'http-{status}.json'
                c=Control(p,clock=lambda:10000,sleep=lambda _:None)
                self.assertTrue(c.before())
                c.after(status,'7200')
                restarted=Control(p,clock=lambda:13601,sleep=lambda _:None)
                self.assertFalse(restarted.before())
                self.assertEqual(restarted.attempts,[])
                self.assertTrue(Control(p,clock=lambda:17201,sleep=lambda _:None).before())

if __name__=='__main__':
    with patch('urllib.request.OpenerDirector.open',side_effect=AssertionError('Network forbidden')):
        unittest.main()
