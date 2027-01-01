"""Lototurf C/R official format and historical parity; no network."""
import copy
import json
import unittest
from pathlib import Path
from normalizar_resultados_selae import parse,lototurf_combination
from exportar_resultados_interfaz import build
from validar_resultado_variable import valid

ROOT=Path(__file__).resolve().parents[1]
HISTORY=ROOT/"datos/lotoscan/historico_oficial/LOTU"
OLD_FLAG="lototurf_C_R_semantics_pending_validation"

class LototurfCR(unittest.TestCase):
    def test_real_archives_and_cross_game_confirmation(self):
        old=json.loads((ROOT/"resultados/selae-interfaz.json").read_text())
        new=build(ROOT)
        count=0
        for path in sorted(HISTORY.glob("*/actual.json")):
            item=json.loads(path.read_text())
            n=parse(item)
            day=n["draw"]["date"]
            self.assertTrue(valid(item,"LOTU"),day)
            self.assertEqual(n["issues"],[])
            result=n["result"]
            self.assertEqual(result["complementary"],new["games"]["QUPL"][day]["result"]["races"][3],day)
            self.assertEqual(len(result["numbers"]),6)
            self.assertEqual(len(n["prizes"]),8)
            count+=1
        self.assertGreaterEqual(count,11)
        # Re-export must change no official draw, prize or other game's data.
        for row in old["games"]["LOTU"].values():
            row["issues"]=[x for x in row["issues"] if x!=OLD_FLAG]
        self.assertEqual(new,old)
        print("LOTU_HISTORICAL_CR",count)

    def test_official_example_and_limits(self):
        self.assertEqual(lototurf_combination("2 - 8 - 16 - 26 - 28 - 31 C(6) R(5)"),([2,8,16,26,28,31],6,5))
        self.assertEqual(lototurf_combination("1 - 2 - 3 - 4 - 5 - 6 C(12) R(0)"),([1,2,3,4,5,6],12,0))

    def test_bad_cr_never_published(self):
        example=json.loads(next(HISTORY.glob("*/actual.json")).read_text())
        base="1 - 2 - 3 - 4 - 5 - 6"
        for raw in (base+" C(13) R(5)",base+" C(0) R(5)",base+" C(1) R(10)",
                    base+" C(1)",base+" R(5)",base+" C(1) C(2) R(5)",
                    base+" C(1) R(5) R(6)",base+" R(5) C(1)",base+" C(1) R(5) extra",
                    base.replace("6","5")+" C(1) R(5)",base.replace("6","32")+" C(1) R(5)",
                    base.replace("6","0")+" C(1) R(5)",base+" C(1) R(-1)"):
            with self.subTest(raw=raw):
                item=copy.deepcopy(example);item["combinacion"]=raw
                n=parse(item)
                self.assertIn("lototurf_invalid_combination",n["issues"])
                self.assertEqual(n["result"]["numbers"],[])
                self.assertFalse(valid(item,"LOTU"))

    def test_missing_scrutiny_stays_pending(self):
        item=json.loads(next(HISTORY.glob("*/actual.json")).read_text())
        item["escrutinio"]=[]
        self.assertIn("scrutiny_pending",parse(item)["issues"])
        self.assertFalse(valid(item,"LOTU"))

if __name__=="__main__":unittest.main(verbosity=2)
