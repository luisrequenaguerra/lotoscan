#!/usr/bin/env python3
"""Regenerate the read-only LNAC pilot snapshot in an existing GitHub job.

Only Git transport to origin; no SELAE requests and no writes to main.
A normal fast-forward push protects against concurrent snapshot writers.
"""
import argparse
import datetime as dt
import json
import subprocess
import tempfile
from pathlib import Path
from sincronizar_plan_lnac_sombra import synchronize, resolve, relevant_basis

MAIN = "refs/heads/main"
SIDE = "refs/heads/lotoscan-plan-lnac-sombra"
REFRESH_AGE = 12 * 3600
MAX_BYTES = 32768

def git(repo, *args, data=None):
    return subprocess.check_output(["git", "-C", str(repo), *args], input=data)

def remote_head(repo, ref):
    raw = git(repo, "ls-remote", "--refs", "origin", ref).decode().splitlines()
    if not raw:
        return None
    if len(raw) != 1:
        raise ValueError("ambiguous remote ref")
    sha, actual = raw[0].split("\t")
    if actual != ref or len(sha) != 40 or any(c not in "0123456789abcdef" for c in sha):
        raise ValueError("invalid remote ref")
    return sha

def fetch_ref(repo, ref):
    git(repo, "fetch", "--no-tags", "--depth=1", "origin", ref)
    return resolve(repo, "FETCH_HEAD")

def reusable(p, source, now, basis=None):
    if not isinstance(p, dict):
        return False
    if p.get("schema") != 1 or p.get("mode") != "shadow_only" or p.get("scope") != "lnac_extraordinarios":
        return False
    if not isinstance(p.get("source"),str) or len(p["source"])!=40 or any(c not in "0123456789abcdef" for c in p["source"]):
        return False
    if basis is None:
        if p["source"]!=source:return False
    elif p.get("basis")!=basis:
        return False
    generated, starts, expires = (p.get(k) for k in ("generated","starts","expires"))
    if any(type(x) is not int for x in (generated,starts,expires)):
        return False
    valid = (p.get("step") == 300 and starts % 300 == 0 and
            starts <= generated < starts+300 and expires == starts+26*3600 and
            0 <= now-generated < REFRESH_AGE and now < expires and
            isinstance(p.get("intervals"), list))
    if not valid or len(p["intervals"]) > 312:
        return False
    previous=starts
    allowed={"planner","recover","uncertain","unsupported_near","recovery_review"}
    for i in p["intervals"]:
        if not isinstance(i,dict):return False
        a,b=i.get("start"),i.get("end")
        reasons,keys=i.get("reasons"),i.get("keys")
        if type(a) is not int or type(b) is not int or a%300 or b%300 or not previous<=a<b<=expires:
            return False
        if not isinstance(reasons,list) or not reasons or any(not isinstance(v,str) or v not in allowed for v in reasons) or len(set(reasons))!=len(reasons):
            return False
        if not isinstance(keys,list) or len(keys)>32 or any(not isinstance(k,str) or len(k)!=64 or any(c not in "0123456789abcdef" for c in k) for k in keys) or len(set(keys))!=len(keys):
            return False
        if not keys and set(reasons)<={"planner","recover"}:return False
        previous=b
    return True

def publish(repo, now):
    repo=Path(repo).resolve()
    if now.utcoffset() is None:
        raise ValueError("timezone required")
    ts=int(now.timestamp())
    source=fetch_ref(repo,MAIN)
    basis=relevant_basis(repo,source)
    old=remote_head(repo,SIDE)
    if old:
        if fetch_ref(repo,SIDE)!=old:
            raise RuntimeError("side branch changed")
        # Never overwrite an unexpected branch with unrelated content.
        if git(repo,"ls-tree","--name-only",old).decode().splitlines()!=["plan.json"]:
            raise ValueError("unexpected pilot branch content")
        raw=git(repo,"show",old+":plan.json")
        try:
            previous=json.loads(raw) if len(raw)<=MAX_BYTES else None
        except (ValueError,UnicodeError):
            previous=None
        if reusable(previous,source,ts,basis):
            if remote_head(repo,MAIN)!=source or remote_head(repo,SIDE)!=old:
                raise RuntimeError("ref changed before reuse")
            return dict(action="reused",source=previous["source"],observed_source=source,commit=old)
    with tempfile.TemporaryDirectory() as tmp:
        target=Path(tmp)/"plan.json"
        synchronize(repo,source,target,now)
        raw=target.read_bytes()
        if len(raw)>MAX_BYTES:
            raise ValueError("oversized snapshot")
    blob=git(repo,"hash-object","-w","--stdin",data=raw).decode().strip()
    tree=git(repo,"mktree",data=f"100644 blob {blob}\tplan.json\n".encode()).decode().strip()
    args=["commit-tree",tree]
    if old:args.extend(["-p",old])
    args.extend(["-m","LNAC shadow snapshot from "+source])
    commit=git(repo,*args).decode().strip()
    if remote_head(repo,MAIN)!=source or remote_head(repo,SIDE)!=old:
        raise RuntimeError("ref changed during generation; keep previous plan")
    git(repo,"push","origin",commit+":"+SIDE)
    return dict(action="published",source=source,commit=commit,bytes=len(raw))

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo",type=Path,default=Path("."))
    args=parser.parse_args()
    print("SHADOW_SYNC",json.dumps(publish(args.repo,dt.datetime.now(dt.timezone.utc))))

if __name__=="__main__":
    main()
