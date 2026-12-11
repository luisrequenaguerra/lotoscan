#!/usr/bin/env python3
"""Integrated shadow runner. Only simulated transport, only a sandbox checkout.

External intents and independent fallback use the same fresh selection.
No real dispatch, no network, no production publication.
"""
import hashlib
import json
import tempfile
from pathlib import Path
from actualizar_resultados_130 import write_json
from certificar_extraordinario_lnac import certify
from exportar_plan_lnac_sombra import intent
from integrar_extraordinario_lnac import process
from planificador_lnac_respaldo import fallback
from transporte_sondeo_v2 import OfflineTransport

def key_for(root, task):
    if task["kind"] == "poll":
        return intent("poll",task["id"],task["reference"],task["slot"])
    if task["kind"] == "certificate":
        path=root/"datos/lotoscan/lnac"/task["id"]/"consolidado.json"
        return intent("certificate",task["id"],hashlib.sha256(path.read_bytes()).hexdigest())
    if task["kind"] == "calendar_refresh":
        return intent("calendar_refresh",task["date"])
    raise ValueError("unsupported task")

def revalidate(root, now, source, reservation=None):
    root=Path(root)
    def out(action,reason,**kw):
        return dict(action=action,reason=reason,dispatch=False,real_http=0,**kw)
    if not isinstance(source,str) or len(source)!=40 or any(c not in "0123456789abcdef" for c in source):
        return out("review","invalid_source")
    if reservation is not None and (reservation.get("source")!=source or
            not isinstance(reservation.get("keys"),list)):
        return out("review","stale_or_invalid_reservation")
    p=fallback(root,now)
    if p["decision"]!="candidate":
        return out(p["decision"],p.get("reason","no_remote_work"))
    task=p["task"]
    key=key_for(root,task)
    if reservation is not None and key not in reservation["keys"]:
        return out("review","intent_changed")
    if task["kind"] not in ("poll","certificate"):
        return out("review","refresh_executor_pending")
    return out("ready","fresh_state",task=task,key=key,source=source)

def run_one(root,now,source,transport,reservation=None):
    root=Path(root).resolve()
    checkout=Path(__file__).resolve().parents[1]
    if root.is_relative_to(checkout) or checkout.is_relative_to(root):
        raise ValueError("sandbox outside checkout required")
    if type(transport) is not OfflineTransport or transport.path.resolve() != (root/"datos/lotoscan/control_http/estado.json").resolve():
        raise ValueError("simulated transport for this sandbox required")
    p=revalidate(root,now,source,reservation)
    if p["action"]!="ready":
        return p
    task=p["task"]
    ident=task["id"]
    state=root/"datos/lotoscan/lnac"
    hist=root/"resultados/lnac"
    path=state/"calendario.json"
    registry=json.loads(path.read_text())
    row=registry["draws"][ident]
    folder=state/ident
    endpoint=("resultados2?idsorteo="+ident if task["kind"]=="poll" else
              "fecha2?game_id=LNAC&fecha_sorteo="+task["date"].replace("-",""))
    raw,meta=transport.request(endpoint)
    result=dict(p,action="review",reason="no_confirmed_receipt",completedKeys=[],simulated_attempts=meta["attempts"])
    if raw is None:
        # A failed or blocked request is never a successful receipt.
        if task["kind"]=="poll" and meta["attempts"]:
            row["attempts"][str(task["slot"])]=dict(time=now.isoformat(),status="unavailable")
            write_json(path,registry)
        return result
    try:
        if task["kind"]=="poll":
            snapshots=folder/"snapshots"
            snapshots.mkdir(parents=True,exist_ok=True)
            digest=hashlib.sha256(raw).hexdigest()
            snapshot=snapshots/(digest+".json")
            if not snapshot.exists():snapshot.write_bytes(raw)
            order=row.setdefault("snapshot_order",[])
            if digest not in order:order.append(digest)
            diag=process(row,[(snapshots/(h+".json")).read_bytes() for h in order],folder)
            row["diagnostic"]=diag
            row["attempts"][str(task["slot"])]=dict(time=now.isoformat(),status=diag["status"])
            write_json(path,registry)
            if diag["status"] not in ("parcial","validacion_motor_correcta"):
                return dict(result,reason="diagnostic_conflict")
            result["outcome"]=diag["status"]
        else:
            with tempfile.TemporaryDirectory() as tmp:
                dest=Path(tmp)/"certified"
                entry=certify(row,folder/"consolidado.json",json.loads(raw),hist,dest)
                filename=Path(entry["file"]).name
                if (hist/filename).exists():raise ValueError("existing result")
                data=json.loads((dest/filename).read_text())
                if data.get("lotoscan",{}).get("complete") is not True:
                    raise ValueError("incomplete certificate")
                write_json(hist/filename,data)
                write_json(hist/"manifest.json",json.loads((dest/"manifest.json").read_text()))
            result["outcome"]="certified_in_sandbox"
        remaining = [k for k in reservation["keys"] if k != p["key"]] if reservation else []
        return dict(result,action="completed",reason="simulated_receipt",completedKeys=[p["key"]],unattemptedKeys=remaining)
    except (OSError,ValueError,TypeError,KeyError) as exc:
        return dict(result,reason="processing_failed:"+type(exc).__name__)
