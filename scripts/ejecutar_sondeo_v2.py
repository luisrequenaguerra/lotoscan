"""Operational rehearsal entrypoint. No live HTTP or production writes.
An explicit outside-checkout directory keeps successive simulated states.
"""
import argparse
import datetime as dt
import json
from pathlib import Path
from coordinador_sondeo_v2 import run
from pendientes_sondeo_v2 import decode
from planificador_sondeo_v2 import TZ
from actualizar_resultados_130 import write_json
from transporte_sondeo_v2 import Response

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--root",default=str(Path(__file__).resolve().parents[1]))
    parser.add_argument("--output",required=True)
    parser.add_argument("--at",required=True)
    parser.add_argument("--budget",type=int,default=9)
    parser.add_argument("--force",action="store_true")
    args=parser.parse_args()
    root=Path(args.root).resolve()
    out=Path(args.output).resolve()
    if out==root or root in out.parents:parser.error("output must be outside checkout")
    now=dt.datetime.fromisoformat(args.at)
    if now.utcoffset() is None:parser.error("timezone required")
    out.mkdir(parents=True,exist_ok=True)
    checkpoint=out/"checkpoint.json"
    previous=json.loads(checkpoint.read_text()) if checkpoint.exists() else {}
    if previous and previous["mode"]!="offline":raise ValueError("invalid checkpoint")
    clock=[now.timestamp()]
    if previous and clock[0]<previous["clock"]:raise ValueError("clock moved backwards")
    def sleep(n):clock[0]+=n
    # Empty simulated responses deliberately make no claims about real draws.
    report=run(root,now,[Response(200,b"[]")]*args.budget,lambda:clock[0],sleep,
               budget=args.budget,force=args.force,
               records=decode(previous["pending"]) if previous else None,
               http_snapshot=previous.get("http_snapshot",{"last":0,"until":0}))
    report["clock"]=clock[0]
    write_json(checkpoint,report)
    print(json.dumps({"mode":report["mode"],"state":report["state"],"real_http":report["real_http"],
                      "attempts":report["transport"]["simulated_attempts"],"targets":report["targets"]}))
    if report["published"] or report["real_http"]:raise RuntimeError("offline invariant")

if __name__=="__main__":main()
