import importlib.util
import json
from pathlib import Path
import shutil
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("public_bundle", ROOT / "distribution/scripts/build_public.py")
bundle = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bundle)


class BundleTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.root = self.base / "source"
        self.root.mkdir()
        for name in bundle.inventory(ROOT):
            dest = self.root / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, dest)
        self.output = self.base / "public"
        self.manifest = self.root / "resultados/lnac/manifest.json"

    def test_exact_allowlist_and_equal_bytes(self):
        for name in ("scripts/private.py", ".github/workflows/private.yml",
                     "datos/lotoscan/control_http/private.json", "resultados/private.json",
                     "resultados/lnac/unreferenced.json", "native/secret.txt",
                     "integration/unlisted.js", "notifications/server/private.mjs",
                     "notifications/client/unlisted.test.mjs", "notifications/staging/private.mjs", ".env"):
            file = self.root / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text("must not be copied")
        names = bundle.inventory(self.root)
        self.assertIn('arcade/index.html', names)
        records = bundle.build(self.root, self.output)
        self.assertEqual([x["path"] for x in records], names)
        self.assertEqual(sorted(p.relative_to(self.output).as_posix()
                                for p in self.output.rglob("*") if p.is_file()), names)
        for name in names:
            self.assertEqual((self.root / name).read_bytes(), (self.output / name).read_bytes())

    def test_missing_result_fails_closed(self):
        draw = json.loads(self.manifest.read_text())["draws"][0]
        (self.root / draw["file"]).unlink()
        with self.assertRaises(ValueError):
            bundle.build(self.root, self.output)
        self.assertFalse(self.output.exists())

    def test_manifest_escape_fails_closed(self):
        data = json.loads(self.manifest.read_text())
        data["draws"][0]["file"] = "./resultados/lnac/../../private.json"
        self.manifest.write_text(json.dumps(data))
        with self.assertRaises(ValueError):
            bundle.build(self.root, self.output)
        self.assertFalse(self.output.exists())

    def test_symlink_fails_closed(self):
        icon = self.root / "icons/icon-512.png"
        icon.unlink()
        icon.symlink_to(ROOT / "icons/icon-512.png")
        with self.assertRaises(ValueError):
            bundle.build(self.root, self.output)
        self.assertFalse(self.output.exists())

    def test_existing_destination_not_overwritten(self):
        self.output.mkdir()
        sentinel = self.output / "keep.txt"
        sentinel.write_text("keep")
        with self.assertRaises(ValueError):
            bundle.build(self.root, self.output)
        self.assertEqual(sentinel.read_text(), "keep")

    def test_invalid_calendar_fails_closed(self):
        (self.root / bundle.DATA[0]).write_text("{}")
        with self.assertRaises(ValueError):
            bundle.build(self.root, self.output)
        self.assertFalse(self.output.exists())


if __name__ == "__main__":
    unittest.main()
