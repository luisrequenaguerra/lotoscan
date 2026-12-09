from pathlib import Path
import hashlib
import tempfile
import unittest
from PIL import Image
from generate_assets import generate, ROOT, IVORY, OLIVE


class AssetTests(unittest.TestCase):
    def test_artwork_and_source_preserved(self):
        source = ROOT / "icons/icon-512.png"
        before = hashlib.sha256(source.read_bytes()).digest()
        with tempfile.TemporaryDirectory() as temp:
            dest = Path(temp)
            names = generate(source, dest)
            self.assertEqual(len(names), 5)
            for name in names:
                with Image.open(dest / name) as image:
                    self.assertEqual(image.size, (2732, 2732) if name.startswith("splash") else (1024, 1024))
                    self.assertEqual(image.mode, "RGBA" if name == "icon-foreground.png" else "RGB")
                    if name.startswith("splash"):
                        self.assertEqual(image.getpixel((0, 0)), IVORY)
                        self.assertEqual(image.getpixel((1366, 1366)), Image.open(source).resize((420,420),Image.Resampling.LANCZOS).getpixel((210,210)))
                    if name == "icon-background.png":
                        self.assertEqual(image.getpixel((0, 0)), OLIVE)
                    if name == "icon-foreground.png":
                        self.assertEqual(image.getpixel((0, 0))[3], 0)
                        self.assertEqual(image.getpixel((512, 512))[3], 255)
                        self.assertEqual(image.getchannel("A").getbbox(), (212, 212, 812, 812))
            with Image.open(dest / "icon-only.png") as icon, Image.open(source) as original:
                self.assertEqual(icon.tobytes(), original.resize((1024,1024),Image.Resampling.LANCZOS).tobytes())
        self.assertEqual(before, hashlib.sha256(source.read_bytes()).digest())


if __name__ == "__main__":
    unittest.main()
