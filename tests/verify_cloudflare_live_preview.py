#!/usr/bin/env python3
"""Read-only validation of the independent, public Cloudflare preview.
Never contacts SELAE, uses credentials, or deploys.
"""
import hashlib
from pathlib import Path
import urllib.request
import urllib.error
from build_public import ROOT, inventory

ORIGIN = "https://lotoscan-web-preview.luis-requena-guerra.workers.dev/"
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

opener = urllib.request.build_opener(NoRedirect)
def fetch(path):
    request = urllib.request.Request(ORIGIN+path, headers={"Cache-Control":"no-cache","Accept-Encoding":"identity","User-Agent":"LotoScan-preview-verification/1"})
    try:
        with opener.open(request,timeout=20) as r:
            return r.status,r.headers,r.read(25*1024*1024+1)
    except urllib.error.HTTPError as e:
        return e.code,e.headers,b""

def verify():
    paths=inventory(ROOT)
    for name in paths+[""]:
        actual_path=name or "index.html"
        expected=(ROOT/actual_path).read_bytes()
        status,headers,body=fetch(name)
        if status!=200 or hashlib.sha256(body).digest()!=hashlib.sha256(expected).digest():
            raise ValueError(f"{name or '/'}: status {status}, bytes or redirect mismatch")
        if "must-revalidate" not in headers.get("Cache-Control",""):
            raise ValueError("Missing revalidation: "+name)
        if name.endswith(".json") and headers.get("Access-Control-Allow-Origin")!="*":
            raise ValueError("Missing public CORS: "+name)
    for name in ["_headers","_redirects","inventory.json","wrangler.json","scripts/produccion_sondeo_v2.py","datos/lotoscan/control_http/estado.json","notifications/staging/publisher-general-cli.mjs","missing-route"]:
        if fetch(name)[0]!=404:
            raise ValueError("Unexpected public path: "+name)
    print(f"OK: {len(paths)} files and root match exact Git bytes; public CORS, revalidation, no redirects and internal 404.")
if __name__=="__main__":
    verify()
