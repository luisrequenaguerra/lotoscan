"""Generate native artwork from the approved PWA icon. Never modify the PWA."""
from pathlib import Path
import argparse
import json
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
NATIVE = ROOT / "native"
IVORY = (245, 243, 237)
OLIVE = (101, 113, 92)


def load_icon(path):
    with Image.open(path) as image:
        if image.size != (512, 512) or image.mode != "RGB":
            raise ValueError("Expected the approved 512px opaque RGB icon")
        return image.copy()


def artwork(icon):
    master = icon.resize((1024, 1024), Image.Resampling.LANCZOS)
    # Full-bleed icon for iOS and legacy Android. The source is not redrawn.
    # Adaptive Android: pad within the central safe region so the system
    # can mask the icon without cutting off the lottery drum.
    foreground = Image.new("RGBA", (1024, 1024))
    inner = icon.resize((600, 600), Image.Resampling.LANCZOS).convert("RGBA")
    mask = Image.new("L", inner.size)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, 599, 599), radius=112, fill=255)
    foreground.paste(inner, (212, 212), mask)
    background = Image.new("RGB", (1024, 1024), OLIVE)
    splash = Image.new("RGB", (2732, 2732), IVORY)
    logo = icon.resize((420, 420), Image.Resampling.LANCZOS)
    mask = Image.new("L", logo.size)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, 419, 419), radius=82, fill=255)
    splash.paste(logo, (1156, 1156), mask)
    return {
        "icon-only.png": master,
        "icon-foreground.png": foreground,
        "icon-background.png": background,
        "splash.png": splash,
        "splash-dark.png": splash.copy(),
    }


def generate(source, dest):
    images = artwork(load_icon(source))
    dest.mkdir(parents=True, exist_ok=True)
    for name, image in images.items():
        image.save(dest / name, format="PNG", optimize=True)
    return sorted(images)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=ROOT / "icons/icon-512.png")
    parser.add_argument("--output", type=Path, default=NATIVE / "assets")
    args = parser.parse_args()
    print(json.dumps(generate(args.source, args.output)))
