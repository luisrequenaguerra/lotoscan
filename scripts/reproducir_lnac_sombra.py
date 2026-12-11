#!/usr/bin/env python3
"""Counterfactual replay: archived inputs, never the live scheduler or transport."""
import collections
import datetime as dt
import json
import re
import subprocess
import tarfile
import tempfile
from pathlib import Path
from planificador_lnac_sombra import plan

ROOT = Path(__file__).resolve().parents[1]
FIX = ROOT / "tests/fixtures"
STATE = "datos/lotoscan/lnac"
HISTORY = "resultados/lnac"


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, stderr=subprocess.PIPE)


def replay():
    runs = json.loads((FIX / "lnac_sombra_runs_20261201_10.json").read_text())["runs"]
    logs = {x["id"]: x for x in json.loads((FIX / "lnac_sombra_logs_muestra.json").read_text())}
    counter = collections.Counter()
    details = []
    errors = []
    with tempfile.TemporaryDirectory() as tmp:
        snapshots = {}
        for run in runs:
            ident, kind = run["id"], run["kind"]
            sha = run["sha"]
            start, end = [dt.datetime.fromisoformat(run[k].replace("Z", "+00:00"))
                          for k in ("started", "updated")]
            exact = ident in logs
            actual_http = None
            if exact:
                evidence = logs[ident]
                checkout = [line.split()[-1] for line in evidence["lines"]
                            if re.fullmatch(r"\S+ [0-9a-f]{40}", line)]
                assert len(checkout) == 1, (ident, checkout)
                sha = checkout[0]
                step = ("Ejecutar ciclo selectivo sin publicación" if kind == "update"
                        else "Publicar únicamente en producción")
                span = next(s for s in evidence["steps"] if s["name"] == step)
                start = dt.datetime.fromisoformat(span["start"].replace("Z", "+00:00"))
                # The cycle records now at startup, not at each HTTP request.
                end = start + dt.timedelta(seconds=2)
                actual_http = sum(" 'intentos_http':" in l and "'http': 200" in l
                                  for l in evidence["lines"])
            try:
                key = tuple(git("rev-parse", sha + ":" + path).decode().strip()
                            for path in (STATE, HISTORY))
                if key not in snapshots:
                    dst = Path(tmp) / str(len(snapshots))
                    dst.mkdir()
                    archive = subprocess.Popen(["git", "archive", sha, STATE, HISTORY],
                                               cwd=ROOT, stdout=subprocess.PIPE)
                    with tarfile.open(fileobj=archive.stdout, mode="r|") as tar:
                        tar.extractall(dst, filter="data")
                    if archive.wait() != 0:
                        raise ValueError("archive failed")
                    snapshots[key] = dst
                dst = snapshots[key]
                # Widen metadata-only timestamp to whole run span. Keep a job if
                # any decision in the span requires it; do not claim exact checkout.
                times = [start, end]
                tick = start.replace(second=0, microsecond=0) + dt.timedelta(minutes=1)
                while tick < end:
                    times.append(tick)
                    tick += dt.timedelta(minutes=1)
                plans = [plan(dst, at) for at in times]
                uncertain = any(any(r.startswith("state_uncertain") for r in p["reasons"])
                                for p in plans)
                keep = uncertain or any(p["wake"] if kind == "update" else bool(p["certificates"])
                                        for p in plans)
                if run["event"] not in ("schedule", "workflow_run"):
                    keep = True
                reasons = sorted(set(r for p in plans for r in p["reasons"]))
                if any(p["polls"] for p in plans):
                    reasons.append("poll")
                if any(p["certificates"] for p in plans):
                    reasons.append("certificate")
            except (subprocess.CalledProcessError, OSError, ValueError, tarfile.TarError) as exc:
                uncertain, keep, reasons = True, True, ["snapshot_unavailable"]
                errors.append({"id": ident, "type": type(exc).__name__})
            counter[(kind, "keep" if keep else "skip")] += 1
            if uncertain:
                counter[(kind, "uncertain")] += 1
            if exact:
                counter[("sample", "keep" if keep else "skip")] += 1
                if actual_http:
                    counter[("sample", "http_jobs")] += 1
                    assert keep, ("missed observed HTTP", ident, reasons)
            details.append(dict(id=ident, kind=kind, exact_checkout=exact,
                                keep=keep, uncertain=uncertain, reasons=reasons,
                                successful_http_in_sample=actual_http))
    report = {"runs": len(runs), "counts": {"/".join(k): v for k,v in sorted(counter.items())},
              "sample": [d for d in details if d["exact_checkout"]],
              "kept": [d for d in details if d["keep"]],
              "snapshot_errors": errors}
    print("REPLAY_SUMMARY", json.dumps({k:v for k,v in report.items() if k != "kept"}, ensure_ascii=False))
    print("REPLAY_KEEP", json.dumps(report["kept"], ensure_ascii=False))
    assert len(runs) == 326 and len(logs) == 9
    assert not errors, errors


if __name__ == "__main__":
    replay()
