"""Install the approved launcher artwork and matching static launch frame.

Operates exclusively on generated native platforms, after cap sync. The
first web frame and system splash are derived from the same geometry.
"""
import argparse
import io
import json
from pathlib import Path
import re
import subprocess
import xml.etree.ElementTree as ET
from PIL import Image, ImageDraw

NATIVE = Path(__file__).resolve().parents[1]
ANDROID = "{http://schemas.android.com/apk/res/android}"
BG = "#f5f3ed"
INK = "#495738"
OLIVE = "#65715c"
RESAMPLE = Image.Resampling.LANCZOS


def art():
    payload = json.loads(subprocess.check_output(
        ["node", str(NATIVE / "design/export-mark.mjs")], text=True))
    if payload["colors"] != {"background": BG, "olive": INK}:
        raise ValueError("Launch palette drifted")
    icon = Image.open(NATIVE.parent / "icons/icon-512.png")
    if icon.size != (512, 512) or icon.mode != "RGB":
        raise ValueError("Unexpected approved icon")
    mark = Image.new("RGBA", (2048, 2048))
    draw = ImageDraw.Draw(mark)
    for path in payload["paths"]:
        for polygon in re.findall(r"M([^Z]+)Z", path):
            points = [tuple(float(n) * 4 for n in pair.split(",")) for pair in polygon.split("L")]
            draw.polygon(points, fill=INK)
    if mark.getbbox() is None:
        raise ValueError("Empty launch mark")
    return icon.copy(), mark, payload["paths"]


def put_image(path, image, check):
    if check:
        with Image.open(path) as old:
            if old.mode != image.mode or old.size != image.size or old.tobytes() != image.tobytes():
                raise ValueError(f"Native artwork mismatch: {path.name}")
    else:
        path.parent.mkdir(parents=True, exist_ok=True)
        image.save(path, format="PNG", optimize=True)


def xml_write(path, root):
    ET.register_namespace("android", ANDROID[1:-1])
    ET.indent(root, space="    ")
    ET.ElementTree(root).write(path, encoding="utf-8", xml_declaration=True)


def item(root, name, value, check):
    matches = [e for e in root.findall("item") if e.get("name") == name]
    if len(matches) > 1:
        raise ValueError(f"Duplicate style: {name}")
    if check:
        if not matches or matches[0].text != value:
            raise ValueError(f"Missing native color/icon: {name}")
    else:
        node = matches[0] if matches else ET.SubElement(root, "item", {"name": name})
        node.text = value


def android(icon, mark, paths, check):
    res = NATIVE / "android/app/src/main/res"
    if not (res / "values/styles.xml").is_file():
        raise ValueError("Generate Android before installing artwork")
    for density, factor in (("mdpi", 1), ("hdpi", 1.5), ("xhdpi", 2),
                            ("xxhdpi", 3), ("xxxhdpi", 4)):
        directory = res / f"mipmap-{density}"
        legacy = icon.resize((int(48*factor),)*2, RESAMPLE)
        put_image(directory / "ic_launcher.png", legacy, check)
        put_image(directory / "ic_launcher_round.png", legacy, check)
        size = int(108*factor)
        foreground = Image.new("RGBA", (1024, 1024))
        foreground.paste(icon.resize((600, 600), RESAMPLE).convert("RGBA"), (212, 212))
        put_image(directory / "ic_launcher_foreground.png",
                  foreground.resize((size, size), RESAMPLE), check)
    color_file = res / "values/ic_launcher_background.xml"
    root = ET.parse(color_file).getroot()
    color = root.find("./color[@name='ic_launcher_background']")
    if color is None:
        raise ValueError("Missing adaptive background")
    if check:
        if color.text != OLIVE:
            raise ValueError("Adaptive background mismatch")
    else:
        color.text = OLIVE
        xml_write(color_file, root)
    vector = ET.Element("vector", {ANDROID+"width": "240dp", ANDROID+"height": "240dp",
                                   ANDROID+"viewportWidth": "512", ANDROID+"viewportHeight": "512"})
    for d in paths:
        ET.SubElement(vector, "path", {ANDROID+"fillColor": INK, ANDROID+"pathData": d})
    vector_file = res / "drawable/lotoscan_launch_mark.xml"
    if check:
        existing = ET.parse(vector_file).getroot()
        if existing.attrib != vector.attrib or [x.attrib for x in existing] != [x.attrib for x in vector]:
            raise ValueError("Android launch vector mismatch")
    else:
        xml_write(vector_file, vector)
    styles_file = res / "values/styles.xml"
    styles = ET.parse(styles_file).getroot()
    launch = styles.find("./style[@name='AppTheme.NoActionBarLaunch']")
    normal = styles.find("./style[@name='AppTheme.NoActionBar']")
    if launch is None or normal is None or launch.get("parent") != "Theme.SplashScreen":
        raise ValueError("Unexpected Capacitor launch template")
    for name, value in (("windowSplashScreenBackground", BG),
                        ("windowSplashScreenAnimatedIcon", "@drawable/lotoscan_launch_mark"),
                        ("postSplashScreenTheme", "@style/AppTheme.NoActionBar"),
                        ("android:background", BG)):
        item(launch, name, value, check)
    item(normal, "android:windowBackground", BG, check)
    if not check:
        xml_write(styles_file, styles)
    # Pre-Android 12 drawable fallback. Preserve template dimensions.
    fallback = list(res.glob("drawable*/splash.png"))
    if not fallback:
        raise ValueError("Missing Android splash fallback")
    for path in fallback:
        with Image.open(path) as old:
            width, height = old.size
        screen = Image.new("RGB", (width, height), BG)
        size = max(1, round(min(width, height)*.37))
        small = mark.resize((size, size), RESAMPLE)
        screen.paste(small, ((width-size)//2, (height-size)//2), small)
        put_image(path, screen, check)


def ios(icon, mark, check):
    app = NATIVE / "ios/App/App"
    assets = app / "Assets.xcassets"
    appicon = assets / "AppIcon.appiconset"
    entries = json.loads((appicon / "Contents.json").read_text())["images"]
    for row in entries:
        name = row["filename"]
        size = int(float(row["size"].split("x")[0]) * int(row.get("scale", "1x")[0]))
        put_image(appicon / name, icon.resize((size, size), RESAMPLE), check)
    splash = assets / "Splash.imageset"
    # Match the WebView's 37vw logo canvas (about 150pt on iPhone 11),
    # and keep the native background independent of the screen aspect ratio.
    for row in json.loads((splash / "Contents.json").read_text())["images"]:
        size = 150*int(row["scale"][0])
        put_image(splash / row["filename"], mark.resize((size, size), RESAMPLE), check)
    path = app / "Base.lproj/LaunchScreen.storyboard"
    tree = ET.parse(path)
    root = tree.getroot()
    controller = root.find(".//viewController")
    old = next((e for e in controller if e.get("key") == "view"), None)
    if check:
        if old is None or old.tag != "view" or old.get("id") != "lotoscan-launch-view":
            raise ValueError("Missing branded storyboard")
        image = old.find("./subviews/imageView")
        if image is None or image.get("image") != "Splash":
            raise ValueError("Missing launch mark")
        color = old.find("./color[@key='backgroundColor']")
        if color is None or color.get("red") != str(245/255):
            raise ValueError("Launch background mismatch")
        if len(old.findall("./constraints/constraint")) != 2 or len(image.findall("./constraints/constraint")) != 2:
            raise ValueError("Launch centering constraints missing")
        return
    if old is None or old.tag not in ("imageView", "view"):
        raise ValueError("Unexpected storyboard template")
    controller.remove(old)
    view = ET.SubElement(controller, "view", {"key":"view", "contentMode":"scaleToFill", "id":"lotoscan-launch-view"})
    ET.SubElement(view,"rect",{"key":"frame","x":"0","y":"0","width":"375","height":"667"})
    ET.SubElement(view,"autoresizingMask",{"key":"autoresizingMask","widthSizable":"YES","heightSizable":"YES"})
    sub = ET.SubElement(view,"subviews")
    iv = ET.SubElement(sub,"imageView",{"image":"Splash","contentMode":"scaleAspectFit","userInteractionEnabled":"NO",
                                      "translatesAutoresizingMaskIntoConstraints":"NO","id":"lotoscan-launch-image"})
    ET.SubElement(iv,"rect",{"key":"frame","x":"112.5","y":"258.5","width":"150","height":"150"})
    cs = ET.SubElement(iv,"constraints")
    for attr in ("width","height"):
        ET.SubElement(cs,"constraint",{"firstAttribute":attr,"constant":"150","id":"lotoscan-"+attr})
    ET.SubElement(view,"color",{"key":"backgroundColor","red":str(245/255),"green":str(243/255),
                               "blue":str(237/255),"alpha":"1","colorSpace":"custom","customColorSpace":"sRGB"})
    cs = ET.SubElement(view,"constraints")
    for attr in ("centerX","centerY"):
        ET.SubElement(cs,"constraint",{"firstItem":"lotoscan-launch-image","firstAttribute":attr,
                                      "secondItem":"lotoscan-launch-view","secondAttribute":attr,"id":"lotoscan-"+attr})
    for image in root.findall("./resources/image"):
        if image.get("name") == "Splash":
            image.set("width","150");image.set("height","150")
    xml_write(path, root)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("platform", choices=("android","ios"))
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    icon, mark, paths = art()
    if args.platform == "android":
        android(icon, mark, paths, args.check)
    else:
        ios(icon, mark, args.check)
    print(f"OK {args.platform}: approved icon and static launch resources")
