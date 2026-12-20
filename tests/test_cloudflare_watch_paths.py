"""Offline regression for selective publication configuration."""
import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"distribution/scripts"))
from cloudflare_watch_paths import matches, validate, INCLUDES, EXCLUDES

class WatchTests(unittest.TestCase):
    def test_complete_real_inventory(self):
        self.assertGreaterEqual(validate(),61)
    def test_future_ln_draw(self):
        self.assertTrue(matches("resultados/lnac/extra114_2027-01-06.json"))
    def test_other_public_results_and_calendars(self):
        for p in ("resultados/selae-interfaz.json","resultados/hipica-complementaria.json",
                  "datos/lotoscan/calendario_variable.json","datos/lotoscan/lnac/calendario.json"):
            self.assertTrue(matches(p),p)
    def test_shell_assets_and_build_configuration(self):
        for p in ("index.html","sw.js","manifest.webmanifest","arcade/index.html","integration/app-shell.js",
                  "icons/icon-512.png","distribution/scripts/prepare_cloudflare_preview.py"):
            self.assertTrue(matches(p),p)
    def test_internal_changes_do_not_build(self):
        for p in ("datos/lotoscan/control_http/estado.json","datos/lotoscan/sondeo_pendientes.json",
                  "datos/lotoscan/intentos_variables.json","datos/lotoscan/historico_oficial/BONO.json",
                  "datos/lotoscan/lnac/intentos.json","scripts/produccion_sondeo_v2.py",
                  "notifications/staging/publisher-general-cli.mjs",".github/workflows/sondeo-nocturno-selectivo.yml",
                  "distribution/cloudflare-preview.md","tests/test_cloudflare_watch_paths.py"):
            self.assertFalse(matches(p),p)
    def test_no_broad_exclusion_or_default_wildcard(self):
        self.assertNotIn("*",INCLUDES)
        self.assertEqual(EXCLUDES,())
if __name__=="__main__":
    unittest.main()
