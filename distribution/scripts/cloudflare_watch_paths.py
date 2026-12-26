#!/usr/bin/env python3
"""Cloudflare Workers Builds watch-path policy, with no deploy or network calls."""
import fnmatch
from build_public import SHELL, DATA, ROOT, inventory

# Cloudflare * matches zero or more characters, including path separators.
# Include LNAC children, not just current manifest entries, to catch future draws.
INCLUDES = (
    "index.html",
    "sw.js",
    "manifest.webmanifest",
    "arcade/index.html",
    "integration/*",
    "notifications/client/personal-consent.mjs",
    "notifications/client/personal-journal.mjs",
    "notifications/client/personal-sync.mjs",
    "notifications/client/policy.mjs",
    "notifications/client/receipt-projection.mjs",
    "notifications/client/transport.mjs",
    "notifications/client/wallet-notifications.mjs",
    "notifications/client/push-enrollment.mjs",
    "notifications/client/settings-bridge.mjs",
    "icons/*",
    "resultados/selae-interfaz.json",
    "resultados/hipica-complementaria.json",
    "resultados/lnac/*",
    "datos/lotoscan/calendario_variable.json",
    "datos/lotoscan/hipica/calendario.json",
    "datos/lotoscan/lnac/calendario.json",
    "distribution/scripts/*",
)
EXCLUDES = ()

def matches(path):
    return not any(fnmatch.fnmatchcase(path,p) for p in EXCLUDES) and any(
        fnmatch.fnmatchcase(path,p) for p in INCLUDES
    )

def validate(root=ROOT):
    required=set(inventory(root))|set(SHELL)|set(DATA)|{
        "distribution/scripts/build_public.py",
        "distribution/scripts/prepare_cloudflare_preview.py",
    }
    missing=sorted(p for p in required if not matches(p))
    if missing:
        raise ValueError("Unwatched public inputs: "+", ".join(missing))
    return len(required)

if __name__=="__main__":
    print("Validated watched inputs:",validate())
    print("\n".join(INCLUDES))
