#!/usr/bin/env python3
"""Stage a static-only Cloudflare preview locally. Never deploy or use credentials."""
import argparse
import json
from pathlib import Path
import tempfile
from build_public import ROOT, build
from cloudflare_watch_paths import validate as validate_watch_paths

CONFIG = {
    "name": "lotoscan-web-preview",
    "compatibility_date": "2026-12-15",
    "workers_dev": True,
    "assets": {
        "directory": "./public",
        "html_handling": "none",
        "not_found_handling": "none"
    }
}
# Public results are intentionally readable cross-origin by native clients.
# No private wallet or notifications data is staged. No credentialed CORS.
HEADERS = """/*
  X-Robots-Tag: noindex
  X-Content-Type-Options: nosniff
  Cache-Control: public, max-age=0, must-revalidate
  Access-Control-Allow-Origin: *
"""
# Explicit internal rewrite, not a redirect: the service worker caches index.html.
REDIRECTS = "/ /index.html 200\n"
MAX_BYTES = 25 * 1024 * 1024
MAX_FILES = 20000

def prepare(root, destination):
    destination = destination.absolute()
    if destination.exists() or destination.is_symlink() or not destination.parent.is_dir():
        raise ValueError("Use a new preview directory under an existing parent")
    # Fail before staging if a required public input is not watched by our policy.
    validate_watch_paths(root)
    with tempfile.TemporaryDirectory(prefix=".cf-preview-", dir=destination.parent) as temp:
        stage = Path(temp) / "preview"
        stage.mkdir()
        public = stage / "public"
        records = build(root, public)
        if len(records) > MAX_FILES or any(x["bytes"] > MAX_BYTES for x in records):
            raise ValueError("Static asset size/count limit exceeded")
        (public / "_headers").write_text(HEADERS, encoding="utf-8")
        (public / "_redirects").write_text(REDIRECTS, encoding="utf-8")
        (stage / "wrangler.json").write_text(json.dumps(CONFIG, indent=2) + "\n", encoding="utf-8")
        report = {"files": records, "count": len(records),
                  "bytes": sum(x["bytes"] for x in records),
                  "largest_bytes": max(x["bytes"] for x in records),
                  "deployed": False, "preview_only": True}
        (stage / "inventory.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        stage.rename(destination)
    return report

if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--output", type=Path, required=True)
    args = p.parse_args()
    report = prepare(ROOT, args.output)
    print(json.dumps({k:v for k,v in report.items() if k != "files"}))
