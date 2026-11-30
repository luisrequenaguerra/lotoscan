import unittest,json,copy
from pathlib import Path
from validar_bonoloto_recuperacion import validate_bono
class Tests(unittest.TestCase):
    def setUp(self):
        self.rows=json.loads(Path('resultados/selae-interfaz.json').read_text())['games']['BONO']
        self.good=copy.deepcopy(self.rows['2026-11-28'])
    def test_all_archived(self):
        for day,row in self.rows.items():
            with self.subTest(day=day):self.assertEqual(validate_bono(row),[])
        print('Bonoloto historicos validados:',len(self.rows))
    def test_missing_refund(self):
        self.good['prizes'].pop()
        self.assertIn('categorias_incompletas_o_duplicadas',validate_bono(self.good))
    def test_duplicate(self):
        self.good['prizes'][-1]=self.good['prizes'][0]
        self.assertTrue(validate_bono(self.good))
    def test_invalid_money(self):
        for val in (None,'NaN','Infinity','-1'):
            self.good['prizes'][0]['amount_eur']=val
            self.assertTrue(validate_bono(self.good))
    def test_invalid_numbers(self):
        self.good['result']['numbers'][0]=50
        self.assertTrue(validate_bono(self.good))
    def test_invalid_complement(self):
        self.good['result']['complementary']=self.good['result']['numbers'][0]
        self.assertTrue(validate_bono(self.good))
    def test_invalid_refund(self):
        self.good['result']['reintegro']=10
        self.assertTrue(validate_bono(self.good))
    def test_invalid_winners(self):
        self.good['prizes'][0]['winners']='?'
        self.assertTrue(validate_bono(self.good))
if __name__=='__main__':unittest.main()
