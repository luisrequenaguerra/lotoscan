#!/usr/bin/env python3
"""Configure the generated Capacitor platforms without editing the shared PWA."""
import argparse
from pathlib import Path
import plistlib
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
ANDROID = "{http://schemas.android.com/apk/res/android}"
CAMERA = "android.permission.CAMERA"
DESCRIPTION = "LotoScan utiliza la cámara para leer y comprobar tus boletos. No graba audio."


def android(path, check=False):
    ET.register_namespace("android", ANDROID[1:-1])
    tree = ET.parse(path)
    root = tree.getroot()
    assert root.tag == "manifest", "Unexpected Android manifest"
    permissions = root.findall("uses-permission")
    camera = [p for p in permissions if p.get(ANDROID + "name") == CAMERA]
    features = [f for f in root.findall("uses-feature")
                if f.get(ANDROID + "name") == "android.hardware.camera"]
    if not check:
        if not camera:
            root.append(ET.Element("uses-permission", {ANDROID + "name": CAMERA}))
        if not features:
            root.append(ET.Element("uses-feature", {
                ANDROID + "name": "android.hardware.camera",
                ANDROID + "required": "false"}))
        # Explicitly avoid Play filtering devices without a rear camera or autofocus.
        for feature in ("android.hardware.camera", "android.hardware.camera.autofocus"):
            entries = [f for f in root.findall("uses-feature") if f.get(ANDROID + "name") == feature]
            if not entries:
                entries = [ET.SubElement(root, "uses-feature", {ANDROID + "name": feature})]
            for entry in entries:
                entry.set(ANDROID + "required", "false")
        ET.indent(tree, space="    ")
        tree.write(path, encoding="utf-8", xml_declaration=True)
        return android(path, check=True)
    names = [p.get(ANDROID + "name") for p in permissions]
    assert names.count(CAMERA) == 1, "Camera permission missing or duplicated"
    assert not ({"android.permission.RECORD_AUDIO", "android.permission.READ_EXTERNAL_STORAGE",
                 "android.permission.WRITE_EXTERNAL_STORAGE", "android.permission.READ_MEDIA_IMAGES",
                 "android.permission.READ_MEDIA_VIDEO", "android.permission.ACCESS_FINE_LOCATION",
                 "android.permission.ACCESS_COARSE_LOCATION"} & set(names)), "Unexpected sensitive permission"
    for feature in ("android.hardware.camera", "android.hardware.camera.autofocus"):
        assert any(f.get(ANDROID + "name") == feature and f.get(ANDROID + "required") == "false"
                   for f in root.findall("uses-feature")), f"Feature must be optional: {feature}"


def ios(path, check=False):
    with path.open("rb") as file:
        data = plistlib.load(file)
    if not check:
        data["NSCameraUsageDescription"] = DESCRIPTION
        with path.open("wb") as file:
            plistlib.dump(data, file, sort_keys=False)
        return ios(path, check=True)
    assert data.get("NSCameraUsageDescription") == DESCRIPTION, "Missing camera purpose"
    for key in ("NSMicrophoneUsageDescription", "NSLocationWhenInUseUsageDescription",
                "NSLocationAlwaysAndWhenInUseUsageDescription", "NSPhotoLibraryAddUsageDescription",
                "NSPhotoLibraryUsageDescription"):
        assert key not in data, f"Unexpected sensitive usage: {key}"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("platform", choices=("android", "ios"))
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--file", type=Path, help="Override file for compiled iOS plist verification")
    args = parser.parse_args()
    default = {"android": ROOT / "android/app/src/main/AndroidManifest.xml",
               "ios": ROOT / "ios/App/App/Info.plist"}
    {"android": android, "ios": ios}[args.platform](args.file or default[args.platform], args.check)
    print(f"OK {args.platform}: camera purpose, no unnecessary sensitive permissions")
