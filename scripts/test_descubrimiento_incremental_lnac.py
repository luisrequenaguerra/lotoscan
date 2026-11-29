"""Offline regression for incremental LNAC calendar discovery."""
import datetime as dt
import copy
import unittest
from descubrir_calendario_lnac import discover,discover_incremental

class IncrementalTests(unittest.TestCase):
    def setUp(self):
        self.today=dt.date(2026,11,30)
        self.items={}
        for i,day in enumerate(('2026-11-28','2026-12-03','2026-12-06','2026-12-10','2026-12-12','2026-12-17','2026-12-22','2026-12-24','2026-12-31')):
            ident=str(100000+i)
            self.items[ident]=dict(drawIdSorteo=ident,fechaSorteo=day+'T21:00:00Z',modelDraw=82 if i==2 else 88,nombreDelSorteo='Prueba',precioDecimo=15,drawIdSorteoAnterior=str(99999+i),drawIdSorteoSiguiente=str(100001+i) if i<8 else None)
        self.calls=[]
        self.registry,issues=discover({},self.request,self.today)
        self.assertFalse(issues)
        self.calls.clear()
    def request(self,endpoint):
        self.calls.append(endpoint)
        return copy.deepcopy(self.items.get('100000' if endpoint=='resultados1' else endpoint.split('=')[-1]))
    def test_reuse(self):
        result,issues=discover_incremental(self.registry,self.request,self.today)
        self.assertFalse(issues)
        self.assertEqual(result,self.registry)
        self.assertEqual(len(self.calls),3)
    def test_imminent_clock_change(self):
        self.items['100002']['fechaSorteo']='2026-12-06T12:00:00Z'
        result,issues=discover_incremental(self.registry,self.request,dt.date(2026,12,5))
        self.assertIn('horario_actualizado:100002',issues)
        self.assertEqual(result['draws']['100002']['source_time'],'2026-12-06T12:00:00Z')
        self.assertLessEqual(len(self.calls),9)
    def test_extension(self):
        self.items['100008']['drawIdSorteoSiguiente']='100009'
        self.items['100009']=dict(self.items['100008'],drawIdSorteo='100009',drawIdSorteoAnterior='100008',drawIdSorteoSiguiente=None,fechaSorteo='2027-01-02T13:00:00Z')
        result,issues=discover_incremental(self.registry,self.request,dt.date(2026,12,7))
        self.assertFalse(issues)
        self.assertIn('100009',result['draws'])
        self.assertEqual(len(self.calls),4)
    def test_unavailable(self):
        del self.items['100001']
        result,issues=discover_incremental(self.registry,self.request,self.today)
        self.assertEqual(result,self.registry)
        self.assertTrue(issues)
        self.assertEqual(len(self.calls),2)
    def test_conflicting_model(self):
        self.items['100001']['modelDraw']=999
        result,issues=discover_incremental(self.registry,self.request,self.today)
        self.assertEqual(result,self.registry)
        self.assertTrue(issues)
    def test_empty_registry(self):
        result,issues=discover_incremental({},self.request,self.today)
        self.assertEqual(result,self.registry)
        self.assertFalse(issues)
        self.assertEqual(len(self.calls),9)
    def test_changed_link_budget(self):
        self.items['100001']['drawIdSorteoSiguiente']='100003'
        self.items['100003']['drawIdSorteoAnterior']='100001'
        result,issues=discover_incremental(self.registry,self.request,self.today)
        self.assertLessEqual(len(self.calls),9)
        self.assertEqual(len(self.calls),len(set(self.calls)))
        self.assertIn('100002',result['draws'])

if __name__=='__main__':unittest.main()
