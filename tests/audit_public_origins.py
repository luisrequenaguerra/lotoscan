"""Read-only public hosting audit. Never contacts SELAE or uses credentials."""
import hashlib
import json
from pathlib import Path
import urllib.request
import urllib.error
import concurrent.futures

ROOT=Path(__file__).resolve().parents[1]
ORIGINS={
 "cloudflare":"https://lotoscan-web-preview.luis-requena-guerra.workers.dev/",
 "github_pages":"https://luisrequenaguerra.github.io/lotoscan/",
}
PATHS=["datos/lotoscan/hipica/calendario.json","datos/lotoscan/calendario_variable.json","datos/lotoscan/lnac/calendario.json","resultados/lnac/manifest.json","resultados/selae-interfaz.json","index.html","sw.js"]
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args,**kwargs): return None
def digest(b):return hashlib.sha256(b).hexdigest()
def describe(path,raw):
 if not path.endswith(".json"):return {}
 data=json.loads(raw)
 if path.endswith("hipica/calendario.json"):
  return {"dec27":[x for x in data["jornadas"] if x.get("fecha")=="2026-12-27"],"count":len(data["jornadas"])}
 if path.endswith("calendario_variable.json"):
  return {"dec27":[{k:x.get(k) for k in ("game_id","jornada","estado","fuente")} for x in data["jornadas"] if x.get("fin")=="2026-12-27"]}
 if path.endswith("manifest.json"):return {"latest":data["draws"][:2]}
 if path.endswith("selae-interfaz.json"):return {"latest":{k:max(v,default=None) for k,v in data["games"].items()}}
 return {"count":len(data.get("draws",{}))}
def probe(item):
 name,origin,path=item
 expected=(ROOT/path).read_bytes()
 row={"origin":name,"path":path,"expected_sha256":digest(expected)}
 try:
  req=urllib.request.Request(origin+path,headers={"Cache-Control":"no-cache","Accept-Encoding":"identity","User-Agent":"LotoScan-public-parity-audit/1"})
  with urllib.request.build_opener(NoRedirect).open(req,timeout=20) as res:
   raw=res.read(25*1024*1024+1)
   row.update(status=res.status,sha256=digest(raw),same_bytes=raw==expected,
    cache_control=res.headers.get("Cache-Control"),etag=res.headers.get("ETag"),cf_cache_status=res.headers.get("CF-Cache-Status"),age=res.headers.get("Age"))
   row.update(describe(path,raw))
 except Exception as exc:
  row.update(status=getattr(exc,"code",None),error=str(exc))
 return row
if __name__=="__main__":
 print("EXPECTED_HORSE",json.dumps(describe(PATHS[0],(ROOT/PATHS[0]).read_bytes())))
 with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
  for row in pool.map(probe,[(n,o,p) for n,o in ORIGINS.items() for p in PATHS]):
   print("PUBLIC_PARITY",json.dumps(row,ensure_ascii=False),flush=True)
