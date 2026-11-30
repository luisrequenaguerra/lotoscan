import copy
import json
import os
import unittest
from pathlib import Path
from validar_resultado_variable import valid,published,EXPECTED

ROOT=Path(os.environ.get('LOTOSCAN_TEST_ROOT',Path(__file__).resolve().parents[1]))
HISTORY=ROOT/'datos/lotoscan/historico_oficial'
INTERFACE=json.loads((ROOT/'resultados/selae-interfaz.json').read_text())
def records():
    for g in EXPECTED:
        for p in sorted((HISTORY/g).glob('*/actual.json')):
            yield g,json.loads(p.read_text())
class Tests(unittest.TestCase):
    def test_all_exported_historical(self):
        counts={g:0 for g in EXPECTED}
        for g,item in records():
            date=str(item['fecha_sorteo'])[:10]
            if date not in INTERFACE['games'][g]:continue
            with self.subTest(game=g,date=date):
                self.assertTrue(valid(item,g))
                self.assertTrue(published(ROOT,{'game_id':g,'id_sorteo':str(item['id_sorteo']),'fecha_sorteo':date}))
                counts[g]+=1
        self.assertTrue(all(counts.values()))
        print('HISTORICOS_VERIFICADOS',json.dumps(counts))
    def test_missing_category(self):
        for g,item in records():
            if not valid(item,g):continue
            new=copy.deepcopy(item);new['escrutinio'].pop()
            self.assertFalse(valid(new,g),g)
    def test_duplicate_category(self):
        for g,item in records():
            if not valid(item,g):continue
            new=copy.deepcopy(item);new['escrutinio'][-1]=new['escrutinio'][0]
            self.assertFalse(valid(new,g),g)
    def test_missing_amount(self):
        for g,item in records():
            if not valid(item,g):continue
            new=copy.deepcopy(item);new['escrutinio'][0].pop('premio',None)
            self.assertFalse(valid(new,g),g)
    def test_missing_winners(self):
        for g,item in records():
            if not valid(item,g):continue
            new=copy.deepcopy(item);new['escrutinio'][0].pop('ganadores',None)
            self.assertFalse(valid(new,g),g)
    def test_missing_elige8(self):
        for g,item in records():
            if g!='LAQU':continue
            new=copy.deepcopy(item);new.pop('escrutinioElige8',None)
            self.assertFalse(valid(new,g))
    def test_bad_combination(self):
        for g,item in records():
            new=copy.deepcopy(item);new['combinacion']='99'
            self.assertFalse(valid(new,g),g)
    def test_wrong_game(self):
        for g,item in records():self.assertFalse(valid(item,'EMIL'))
    def test_zero_prizes(self):
        count=0
        for g,item in records():
            if any(str(p.get('premio'))=='0' for p in item.get('escrutinio',[])) and valid(item,g):count+=1
        self.assertGreater(count,0)
    def test_wrong_published_id(self):
        for g,item in records():
            self.assertFalse(published(ROOT,{'game_id':g,'id_sorteo':'9999999999','fecha_sorteo':str(item['fecha_sorteo'])[:10]}))
if __name__=='__main__':unittest.main()
