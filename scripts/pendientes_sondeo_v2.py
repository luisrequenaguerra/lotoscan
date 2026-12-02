"""Persistent V2 pending ledger. Offline, explicit destination only."""
import json
import os
import re
import tempfile
from pathlib import Path
from datetime import datetime
from planificador_sondeo_v2 import key, migrate

EVIDENCE = {"legacy","fixed_calendar","historical_identity","confirmed_calendar","daily_fallback","observed_response"}
STATUSES = {"unverified","pending","published_complete","incomplete","access_denied","temporary_error","identity_error","publication_pending","no_draw_unconfirmed"}

def decode(raw):
    if raw.get("version") != 2 or not isinstance(raw.get("records"),list):
        raise ValueError("version o registros invalidos")
    out = {}
    for entry in raw["records"]:
        k = key(entry["game"],entry["date"])
        row = {name:entry[name] for name in ("evidence","status","last_attempt","http_attempts")}
        if k in out or not isinstance(row["evidence"],list) or not row["evidence"] or not set(row["evidence"]) <= EVIDENCE:
            raise ValueError("registro duplicado o evidencia invalida")
        if row["status"] not in STATUSES or type(row["http_attempts"]) is not int or row["http_attempts"] < 0:
            raise ValueError("estado invalido")
        stamp = row["last_attempt"]
        if (stamp is None) != (row["http_attempts"] == 0):
            raise ValueError("intentos inconsistentes")
        if stamp is not None and datetime.fromisoformat(stamp).utcoffset() is None:
            raise ValueError("hora sin zona")
        if "observed_id" in entry:
            if not re.fullmatch(r"[0-9]{6,20}",str(entry["observed_id"])):
                raise ValueError("identificador observado invalido")
            row["observed_id"] = str(entry["observed_id"])
        out[k] = row
    return out

def encode(records):
    raw = {"version":2,"records":[{**row,"game":g,"date":day} for (g,day),row in sorted(records.items())]}
    decode(raw)
    return raw

def load(path):
    return decode(json.loads(Path(path).read_text(encoding="utf-8")))

def save(path,records):
    path = Path(path)
    raw = encode(records)
    path.parent.mkdir(parents=True,exist_ok=True)
    fd,tmp = tempfile.mkstemp(dir=path.parent,prefix=".pendientes-v2-")
    try:
        with os.fdopen(fd,"w",encoding="utf-8") as f:
            json.dump(raw,f,ensure_ascii=False,indent=2)
            f.write("\n")
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp,path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)

def merge_legacy(records,legacy):
    result = {k:{**v,"evidence":list(v["evidence"])} for k,v in records.items()}
    for k,row in migrate(legacy).items():
        if k not in result:
            result[k] = row
        elif "legacy" not in result[k]["evidence"]:
            result[k]["evidence"].append("legacy")
    return result
