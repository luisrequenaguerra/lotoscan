import datetime as dt
import unittest
from extraer_avance_jornadas import extract,reconcile_pages,parse_header,merge

def pair(a=26,b=28,start=2,end=3):
    return [f'JORNADA {j}?\n{start} - {end} de Diciembre de 2026' for j in (a,b)]

class Tests(unittest.TestCase):
    def test_actual(self):
        r=extract('/tmp/avance-15403243884.pdf');self.assertEqual(r['incidencias'],[])
        self.assertEqual([(x['game_id'],x['jornada'],x['inicio'],x['fin']) for x in r['jornadas']],[(g,j,f'2026-12-{a:02}',f'2026-12-{b:02}') for a,b,n in [(2,3,26),(5,6,27),(9,10,28),(12,13,29)] for g,j in [('LAQU',n),('QGOL',n+2)]])
    def test_antiguo(self):
        r=extract('/tmp/avance-15398794787.pdf');self.assertEqual(r['incidencias'],[])
        self.assertEqual([(x['game_id'],x['jornada'],x['inicio'],x['fin']) for x in r['jornadas']],[(g,j,f'2026-{m}-{a:02}',f'2026-{m}-{b:02}') for m,a,b,n in [('11',24,25,24),('11',28,29,25),('12',2,3,26),('12',5,6,27)] for g,j in [('LAQU',n),('QGOL',n+2)]])
    def test_blank(self):
        r=reconcile_pages([pair(),ValueError('pagina vacia')]);self.assertEqual(len(r['jornadas']),2);self.assertTrue(r['incidencias']);self.assertFalse(r['apto_para_restringir_sondeo'])
    def test_duplicate(self):self.assertEqual(len(reconcile_pages([pair(),pair()])['jornadas']),2)
    def test_invalid_date(self):
        for s in ['JORNADA 26?\n32 - 33 de Diciembre de 2026','JORNADA 26?\n2 - 3 de Diciembxe de 2026']:
            with self.assertRaises(ValueError):parse_header(s)
    def test_short(self):self.assertEqual(len(reconcile_pages([pair()])['jornadas']),2)
    def test_stale(self):
        old=reconcile_pages([pair()])['jornadas'];self.assertEqual(merge(old,reconcile_pages([pair()]),dt.date(2026,12,4)),(old,'conservar'))
    def test_changed(self):
        old=reconcile_pages([pair()])['jornadas'];self.assertEqual(merge(old,reconcile_pages([pair(start=3,end=4)]),dt.date(2026,11,30)),(old,'confirmar_modificacion'))
    def test_conflict(self):
        r=reconcile_pages([pair(),pair(start=3,end=4)]);self.assertEqual(r['jornadas'],[]);self.assertTrue(r['incidencias'])
    def test_disagree(self):
        r=reconcile_pages([[pair()[0],pair(start=3,end=4)[1]]]);self.assertEqual(r['jornadas'],[]);self.assertTrue(r['incidencias'])
    def test_ordinal(self):self.assertEqual(parse_header('JORNADA 272\n5 - 6 de Diciembre de 2026')['jornada'],27)
if __name__=='__main__':unittest.main()
