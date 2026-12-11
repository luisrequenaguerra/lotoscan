#!/usr/bin/env python3
"""Build a shadow plan from one immutable commit, publish locally by atomic replace.
No GitHub writes, no network, no production workflow integration.
"""
import argparse
import datetime as dt
import io
import json
import os
import subprocess
import tarfile
import tempfile
from pathlib import Path
from exportar_plan_lnac_sombra import export

PATHS = ("datos/lotoscan/lnac", "resultados/lnac")
MAX_BYTES = 32768

def git(root, *args):
    return subprocess.check_output(["git", "-C", str(root), *args])

def resolve(root, ref):
    return git(root, "rev-parse", "--verify", ref+"^{commit}").decode().strip()

def synchronize(repo, ref, destination, now):
    repo = Path(repo).resolve()
    destination = Path(destination).resolve()
    if destination.is_relative_to(repo):
        raise ValueError("destination must be outside source checkout")
    source = resolve(repo, ref)
    with tempfile.TemporaryDirectory() as tmp:
        snapshot = Path(tmp)
        data = git(repo, "archive", source, *PATHS)
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:") as archive:
            archive.extractall(snapshot, filter="data")
        plan = export(snapshot, now, source)
        encoded = (json.dumps(plan, ensure_ascii=False, separators=(",", ":"))+"\n").encode()
    if len(encoded) > MAX_BYTES:
        raise ValueError("plan exceeds maximum size")
    destination.parent.mkdir(parents=True, exist_ok=True)
    name = None
    try:
        with tempfile.NamedTemporaryFile(dir=destination.parent, delete=False) as out:
            name = out.name
            out.write(encoded)
            out.flush()
            os.fsync(out.fileno())
        if resolve(repo, ref) != source:
            raise RuntimeError("source changed during export; retry from fresh commit")
        os.replace(name, destination)
        name = None
    finally:
        if name is not None:
            Path(name).unlink(missing_ok=True)
    return plan

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, default=Path("."))
    parser.add_argument("--ref", required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--at", required=True)
    a = parser.parse_args()
    p = synchronize(a.repo, a.ref, a.output, dt.datetime.fromisoformat(a.at))
    print("SYNCHRONIZED_SHADOW", p["source"], len(p["intervals"]))

if __name__ == "__main__":
    main()
