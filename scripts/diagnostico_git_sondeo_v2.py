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
    parser.add_argument("--operator-authorized",action="store_true")
    parser.add_argument("--provider-authorized-20261202",action="store_true",help="Operator attests new SELAE permission on 2026-12-02; one separate diagnostic only")
    args=parser.parse_args()
    root=Path(args.production).resolve()
    if not args.operator_authorized:
        print(json.dumps({"state":"operator_authorization_missing","attempts":0}));return
    if git(root,"status","--porcelain"):raise RuntimeError("production checkout dirty")
    if git(root,"rev-parse","HEAD")!=git(root,"ls-remote","origin","refs/heads/main").split()[0]:
        raise RuntimeError("production state stale")
    path=root/STATE
    if not path.is_file():raise RuntimeError("missing shared state")
    # Preserve the original diagnostic reservation. The newly authorized diagnostic
    # has its own durable one-use marker and shares all HTTP limits and cooldowns.
    marker=("diagnostic_bono_20261130_v2_authorized_20261202_reserved"
            if args.provider_authorized_20261202 else "diagnostic_bono_20261130_v2_reserved")
    if json.loads(path.read_text()).get(marker):
        print(json.dumps({"state":"already_attempted_or_reserved","attempts":0}));return
    # Persist the reservation before any outbound request, not just at job end.
    original=SharedBudget.reserve
    def reserve(self):
        outcome=original(self)
        if outcome=="reserved":
            self.control.state[marker]=True
            self.control.save()
            persist(root,"LotoScan: reserve single diagnostic HTTP attempt")
        return outcome
    SharedBudget.reserve=reserve
    try:
        report=probe("BONO","2026-11-30",path,operator_authorized=True,provider_permission=args.provider_authorized_20261202,shared_state_ready=True)
    finally:
        SharedBudget.reserve=original
        if git(root,"status","--porcelain"):
            persist(root,"LotoScan: settle diagnostic HTTP protection")
    report["provider_permission"]="operator_attested_20261202" if args.provider_authorized_20261202 else "unconfirmed"
    print(json.dumps(report,ensure_ascii=False))

if __name__=="__main__":main()
