"""Single-request diagnostic coordinated through the production Git state.
Only run under the shared workflow concurrency group. Fail closed on any
non-fast-forward push. No automatic retries or result publication.
"""
import argparse
import json
import subprocess
import time
from pathlib import Path
from diagnostico_real_sondeo_v2 import probe
from presupuesto_sondeo_v2 import SharedBudget

STATE=Path("datos/lotoscan/control_http/estado.json")

def git(root,*args):
    return subprocess.check_output(["git","-C",str(root),*args],text=True).strip()

def persist(root, message):
    git(root,"add","--",str(STATE))
    if git(root,"diff","--cached","--name-only")!=str(STATE):
        raise RuntimeError("expected only shared HTTP state change")
    git(root,"commit","-m",message)
    git(root,"push","origin","HEAD:main")

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--production",required=True)
    parser.add_argument("--provider-permission",action="store_true")
    args=parser.parse_args()
    root=Path(args.production).resolve()
    if not args.provider_permission:
        print(json.dumps({"state":"provider_permission_unconfirmed","attempts":0}));return
    if git(root,"status","--porcelain"):raise RuntimeError("production checkout dirty")
    if git(root,"rev-parse","HEAD")!=git(root,"ls-remote","origin","refs/heads/main").split()[0]:
        raise RuntimeError("production state stale")
    path=root/STATE
    if not path.is_file():raise RuntimeError("missing shared state")
    # Persist the reservation before any outbound request, not just at job end.
    original=SharedBudget.reserve
    def reserve(self):
        outcome=original(self)
        if outcome=="reserved":persist(root,"LotoScan: reserve single diagnostic HTTP attempt")
        return outcome
    SharedBudget.reserve=reserve
    try:
        report=probe("BONO","2026-11-30",path,provider_permission=True,shared_state_ready=True)
    finally:
        SharedBudget.reserve=original
        if git(root,"status","--porcelain"):
            persist(root,"LotoScan: settle diagnostic HTTP protection")
    print(json.dumps(report,ensure_ascii=False))

if __name__=="__main__":main()
