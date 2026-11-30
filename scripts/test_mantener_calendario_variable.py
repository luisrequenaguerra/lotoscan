import datetime as dt
import json
import unittest
from urllib.parse import urlsplit,parse_qs
from mantener_calendario_variable import maintain,PDF
from test_calendario_variable import allrows,FIX as HORSE
from test_calendario_deportivo import FIX as FOOT,row,TZ
from calendario_deportivo import candidate

TODAY=dt.datetime(2026,11,30,12,tzinfo=TZ)
def extract(raw):
    return {'jornadas':[row('LAQU'),row('QGOL')],'incidencias':[]}
def transport(u):
    if u==PDF:return b'pdf fixture',{'http':200}
    p=parse_qs(urlsplit(u).query);g=p['game_id'][0]
    return json.dumps((FOOT if g in ('LAQU','QGOL') else HORSE)['responses'][g]).encode(),{'http':200}
class Tests(unittest.TestCase):
    def test_initial_budget(self):
        rows,state,report=maintain([],{},TODAY,transport,extract)
        self.assertEqual(len(report['consultas']),6)
        self.assertEqual(len(rows),3)
        self.assertEqual(state['pdf_valido'],'2026-11-30')
    def test_existing(self):
        rows,state,report=maintain(allrows(),{'pdf_intento':'2026-11-30'},TODAY,transport,extract)
        self.assertEqual(rows,allrows());self.assertEqual(report['consultas'],[])
    def test_weekly(self):
        rows,state,report=maintain(allrows(),{'pdf_intento':'2026-11-24'},TODAY,transport,extract)
        self.assertEqual(report['consultas'],[])
    def test_pdf_due(self):
        rows,state,report=maintain(allrows(),{'pdf_intento':'2026-11-23'},TODAY,transport,extract)
        self.assertEqual([x['url'] for x in report['consultas']],[PDF])
    def test_block(self):
        rows,state,report=maintain(allrows(),{},TODAY,lambda u:(None,{'http':429,'intentos_http':[{}]}),extract)
        self.assertEqual(rows,allrows());self.assertTrue(report['detenido']);self.assertEqual(len(report['consultas']),1)
    def test_block_before_request(self):
        rows,state,report=maintain([],{},TODAY,lambda u:(None,{'http':None,'intentos_http':[]}),extract)
        self.assertNotIn('pdf_intento',state);self.assertEqual(len(report['consultas']),1)
    def test_corrupt_pdf(self):
        rows,state,report=maintain(allrows(),{},TODAY,transport,lambda raw:(_ for _ in ()).throw(ValueError('pdf')))
        self.assertEqual(rows,allrows());self.assertNotIn('pdf_valido',state)
    def test_changed_pdf(self):
        def changed(raw):
            x=row('LAQU');x['fin']='2026-12-04';return {'jornadas':[x],'incidencias':[]}
        rows,state,report=maintain(allrows(),{},TODAY,transport,changed)
        self.assertEqual(rows,allrows());self.assertEqual(state['pdf_estado'],'confirmar_modificacion')
    def test_rotation(self):
        initial=[candidate(row('LAQU'))]+allrows()[2:]
        def empty(u):return b'[]',{'http':200}
        rows,state,report=maintain(initial,{'pdf_intento':'2026-11-30'},TODAY,empty,extract)
        self.assertIn('20261202',report['consultas'][0]['url'])
        rows,state,report=maintain(rows,state,TODAY,empty,extract)
        self.assertEqual(report['consultas'],[])
        rows,state,report=maintain(rows,state,TODAY+dt.timedelta(days=1),empty,extract)
        self.assertIn('20261203',report['consultas'][0]['url'])
    def test_budget_one(self):
        rows,state,report=maintain([],{},TODAY,transport,extract,budget=1)
        self.assertEqual(len(report['consultas']),1);self.assertEqual(len(rows),2)
    def test_no_suppression(self):
        rows,state,report=maintain(allrows(),{},TODAY,transport,extract)
        self.assertFalse(report['apto_para_restringir_sondeo'])
if __name__=='__main__':unittest.main()
