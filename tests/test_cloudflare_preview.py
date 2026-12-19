"""Offline contract checks for isolated Cloudflare preview staging."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"distribution/scripts"))
from build_public import inventory
from prepare_cloudflare_preview import prepare, MAX_BYTES

class PreviewTests(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dest=Path(temp.name)/"preview"

    def test_exact_package_and_static_configuration(self):
        report=prepare(ROOT,self.dest)
        names=inventory(ROOT)
        public=self.dest/"public"
        self.assertEqual(sorted(p.relative_to(public).as_posix() for p in public.rglob("*") if p.is_file()),sorted(names+["_headers","_redirects"]))
        self.assertEqual(report["count"],len(names))
        for row in report["files"]:
            content=(public/row["path"]).read_bytes()
            self.assertEqual(content,(ROOT/row["path"]).read_bytes())
            self.assertEqual(hashlib.sha256(content).hexdigest(),row["sha256"])
        config=json.loads((self.dest/"wrangler.json").read_text())
        self.assertEqual(set(config),{"name","compatibility_date","workers_dev","assets"})
        self.assertEqual(config["name"],"lotoscan-web-preview")
        self.assertEqual(config["assets"]["directory"],"./public")
        self.assertEqual(config["assets"]["not_found_handling"],"none")
        self.assertEqual(config["assets"]["html_handling"],"none")
        self.assertEqual((public/"_redirects").read_text(),"/ /index.html 200\n")
        self.assertNotIn("main",config)
        self.assertFalse(report["deployed"])
        self.assertFalse((public/"inventory.json").exists())
        self.assertFalse((public/"wrangler.json").exists())
        self.assertFalse((public/"datos/lotoscan/control_http").exists())
        self.assertFalse((public/"notifications/server").exists())
        self.assertFalse((public/"notifications/staging").exists())
        self.assertEqual(sorted(p.relative_to(public).as_posix() for p in (public/"notifications").rglob("*") if p.is_file()),sorted(n for n in names if n.startswith("notifications/client/")))
        self.assertFalse(any(p.name.endswith(".test.mjs") for p in (public/"notifications").rglob("*")))

    def test_headers_public_not_credentialed_and_revalidate(self):
        prepare(ROOT,self.dest)
        headers=(self.dest/"public/_headers").read_text()
        self.assertIn("X-Robots-Tag: noindex",headers)
        self.assertIn("Cache-Control: public, max-age=0, must-revalidate",headers)
        self.assertIn("Access-Control-Allow-Origin: *",headers)
        self.assertNotIn("Access-Control-Allow-Credentials",headers)

    def test_size_guard_fails_without_partial_output(self):
        with patch("prepare_cloudflare_preview.MAX_BYTES",1):
            with self.assertRaises(ValueError):
                prepare(ROOT,self.dest)
        self.assertFalse(self.dest.exists())

    def test_missing_watch_coverage_blocks_staging(self):
        with patch("prepare_cloudflare_preview.validate_watch_paths", side_effect=ValueError("Unwatched public inputs")):
            with self.assertRaisesRegex(ValueError, "Unwatched public inputs"):
                prepare(ROOT,self.dest)
        self.assertFalse(self.dest.exists())

    def test_existing_directory_unchanged(self):
        self.dest.mkdir()
        marker=self.dest/"marker"
        marker.write_text("keep")
        with self.assertRaises(ValueError):
            prepare(ROOT,self.dest)
        self.assertEqual(marker.read_text(),"keep")

if __name__=="__main__":
    unittest.main()
