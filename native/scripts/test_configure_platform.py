import importlib.util
import plistlib
from pathlib import Path
import tempfile
import unittest
import xml.etree.ElementTree as ET

spec = importlib.util.spec_from_file_location("permissions", Path(__file__).with_name("configure_platform.py"))
permissions = importlib.util.module_from_spec(spec)
spec.loader.exec_module(permissions)


class PermissionTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)

    def test_android_is_idempotent(self):
        path = self.root / "AndroidManifest.xml"
        path.write_text('<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:label="LotoScan"/><uses-permission android:name="android.permission.INTERNET"/></manifest>')
        permissions.android(path)
        first = path.read_bytes()
        permissions.android(path)
        self.assertEqual(first, path.read_bytes())
        permissions.android(path, check=True)
        root = ET.parse(path).getroot()
        self.assertEqual(root.find("application").get(permissions.ANDROID + "label"), "LotoScan")

    def test_android_rejects_audio(self):
        path = self.root / "AndroidManifest.xml"
        path.write_text('<manifest xmlns:android="http://schemas.android.com/apk/res/android"><uses-permission android:name="android.permission.RECORD_AUDIO"/></manifest>')
        with self.assertRaises(AssertionError):
            permissions.android(path)

    def test_ios_preserves_config(self):
        path = self.root / "Info.plist"
        path.write_bytes(plistlib.dumps({"CFBundleDisplayName": "LotoScan"}))
        permissions.ios(path)
        first = path.read_bytes()
        permissions.ios(path)
        self.assertEqual(first, path.read_bytes())
        self.assertEqual(plistlib.loads(first)["CFBundleDisplayName"], "LotoScan")
        permissions.ios(path, check=True)

    def test_ios_rejects_unneeded_permissions(self):
        path = self.root / "Info.plist"
        path.write_bytes(plistlib.dumps({"NSMicrophoneUsageDescription": "audio"}))
        with self.assertRaises(AssertionError):
            permissions.ios(path)


if __name__ == "__main__":
    unittest.main()
