#!/usr/bin/env python3
"""Stage only the files needed by the production PWA and its public data API.
Never deploy the repository root. No network access or changes to V2.
"""
import argparse
import datetime as dt
import hashlib
import json
from pathlib import Path
import re
import shutil
import tempfile

ROOT = Path(__file__).resolve().parents[2]
SHELL = (
    "index.html", "sw.js", "manifest.webmanifest", "arcade/index.html",
    "integration/app-shell.js", "integration/game-selector-colors.css",
    "integration/wallet-v1.js", "integration/wallet-service.js",
    "integration/prize-engine.js",
    "icons/apple-touch-icon.png", "icons/icon-192.png", "icons/icon-512.png",
    "notifications/client/personal-consent.mjs",
    "notifications/client/personal-journal.mjs",
    "notifications/client/personal-sync.mjs",
    "notifications/client/policy.mjs",
    "notifications/client/receipt-projection.mjs",
    "notifications/client/transport.mjs",
    "notifications/client/wallet-notifications.mjs",
    "notifications/client/push-enrollment.mjs",
    "notifications/client/settings-bridge.mjs",
)
HORSE_CALENDAR = "datos/lotoscan/hipica/calendario.json"
DATA = (
    "datos/lotoscan/calendario_variable.json",
    "datos/lotoscan/lnac/calendario.json",
    "resultados/selae-interfaz.json",
    "resultados/hipica-complementaria.json",
    HORSE_CALENDAR,
    "resultados/lnac/manifest.json",
)
GAMES = {"BONO", "EDMS", "ELGR", "EMIL", "LAPR", "LAQU", "LOTU", "QGOL", "QUPL"}
LN_PATH = re.compile(r"\./(resultados/lnac/[A-Za-z0-9_-]+\.json)\Z")


def source(root, name):
    """No globbing or symlinks, including symlinked parent directories."""
    current = root
    for part in name.split("/"):
        if part in ("", ".", ".."):
            raise ValueError(f"Invalid source path: {name}")
        current = current / part
        if current.is_symlink():
            raise ValueError(f"Symlink not allowed: {name}")
    if not current.is_file():
        raise ValueError(f"Required file missing: {name}")
    return current


def read_json(root, name):
    return json.loads(source(root, name).read_bytes())


def inventory(root):
    root = root.resolve()
    manifest = read_json(root, DATA[-1])
    draws = manifest.get("draws")
    if not isinstance(draws, list) or not draws:
        raise ValueError("Empty or invalid LN manifest")
    paths, dates = set(), set()
    for draw in draws:
        match = LN_PATH.fullmatch(draw.get("file", ""))
        date = draw.get("date", "")
        if (not match or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date)
                or date in dates or match[1] in paths or match[1] in DATA):
            raise ValueError("Invalid or duplicated LN manifest entry")
        dates.add(date)
        paths.add(match[1])
    history = read_json(root, DATA[2])
    if not isinstance(history.get("games"), dict) or not GAMES <= history["games"].keys():
        raise ValueError("Public results are missing a game")
    if not all(isinstance(history["games"][key], dict) for key in GAMES):
        raise ValueError("Invalid public results")
    if not isinstance(read_json(root, DATA[0]).get("jornadas"), list):
        raise ValueError("Invalid variable calendar")
    if not isinstance(read_json(root, DATA[1]).get("draws"), dict):
        raise ValueError("Invalid LN calendar")
    if not isinstance(read_json(root, DATA[3]), dict):
        raise ValueError("Invalid horse-racing archive")
    horse=read_json(root,HORSE_CALENDAR)
    rows=horse.get("jornadas")
    if horse.get("version")!=1 or not isinstance(rows,list) or not rows:
        raise ValueError("Invalid annual horse calendar")
    days=[r.get("fecha") for r in rows]
    if days!=sorted(set(days)) or any(not isinstance(d,str) or dt.date.fromisoformat(d).isoformat()!=d for d in days) or any(r.get("estado")!="programada_anual" or r.get("sede") not in {"madrid","dos_hermanas","san_sebastian","trote_balear","sanlucar","pineda"} for r in rows):
        raise ValueError("Invalid annual horse dates")
    for path in paths:
        if not isinstance(read_json(root, path), dict):
            raise ValueError(f"Invalid LN result: {path}")
    names = sorted((*SHELL, *DATA, *paths))
    for name in names:
        source(root, name)
    return names


def build(root, destination):
    root = root.resolve()
    destination = destination.absolute()
    if destination.exists() or destination.is_symlink():
        raise ValueError("Destination must not exist; use a new directory")
    if not destination.parent.is_dir():
        raise ValueError("Destination parent must exist")
    names = inventory(root)
    with tempfile.TemporaryDirectory(prefix=".lotoscan-staging-", dir=destination.parent) as temp:
        stage = Path(temp) / "bundle"
        stage.mkdir()
        records = []
        for name in names:
            data = source(root, name).read_bytes()
            target = stage / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
            records.append({"path": name, "bytes": len(data),
                            "sha256": hashlib.sha256(data).hexdigest()})
        # Validate the staged copy independently: a missing reference or malformed
        # JSON must not leave a partial distributable directory.
        if inventory(stage) != names:
            raise ValueError("Input changed while staging")
        actual = sorted(p.relative_to(stage).as_posix() for p in stage.rglob("*") if p.is_file())
        if actual != names:
            raise ValueError("Unexpected file in public bundle")
        stage.rename(destination)
    return records


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--report", type=Path, help="Optional hash report outside the public directory")
    args = parser.parse_args()
    if args.report and args.report.resolve().is_relative_to(args.output.resolve()):
        parser.error("Hash report must be outside the public directory")
    records = build(ROOT, args.output)
    if args.report:
        args.report.write_text(json.dumps({"files": records}, indent=2) + "\n", encoding="utf-8")
    print(f"OK: {len(records)} explicitly selected public files, {sum(x['bytes'] for x in records):,} bytes")
