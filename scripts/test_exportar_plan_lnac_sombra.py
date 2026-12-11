#!/usr/bin/env python3
"""Offline synthetic export with ordinary, unsupported and recovery windows."""
import datetime as dt
import json
import sys
import tempfile
from pathlib import Path
from exportar_plan_lnac_sombra import export
from sondeo_lnac_extraordinarios import MADRID

def main():
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp)
        state=root/"datos/lotoscan/lnac"
        history=root/"resultados/lnac"
        state.mkdir(parents=True)
        history.mkdir(parents=True)
        base=dt.datetime(2026,12,6,12,tzinfo=MADRID)
        row=dict(id="100000",date="2026-12-06",model=82,kind="extraordinario",
                 source_time="2026-12-06T12:00:00Z",attempt_reference="2026-12-06T12:00:00Z",
                 status="programado",attempts={})
        christmas=dict(row,id="100001",model=108,kind="navidad")
        unsupported=dict(row,id="100002",model=114,kind="desconocido",
                         date="2026-12-07",source_time="2026-12-07T12:00:00Z",
                         attempt_reference="2026-12-07T12:00:00Z")
        path=state/"calendario.json"
        def save(rows):
            path.write_text(json.dumps({"draws":{r["id"]:r for r in rows}}))
        save([row,christmas])
        (history/"manifest.json").write_text('{"draws":[]}')
        for name in ("ultimo-descubrimiento","ultimo-intento-descubrimiento"):
            (state/name).write_text("2026-12-06")
        snapshot=export(root,base,"a"*40)
        def reasons(s,minute):
            t=int((base+dt.timedelta(minutes=minute)).timestamp())
            return next((i["reasons"] for i in s["intervals"] if i["start"]<=t<i["end"]),[])
        assert reasons(snapshot,0)==[]
        assert reasons(snapshot,60)==["planner"]
        assert reasons(snapshot,210)==["recover"]
        assert reasons(snapshot,300)==["recover"]
        save([row])
        assert export(root,base,"a"*40)==snapshot, "Christmas must not affect export"
        save([row,christmas,unsupported])
        flagged=export(root,base,"a"*40)
        assert reasons(flagged,0)==["unsupported_near"]
        assert reasons(flagged,60)==["planner","unsupported_near"]
        assert reasons(flagged,210)==["recover","unsupported_near"]
        Path(sys.argv[1]).write_text(json.dumps(snapshot))
        Path(sys.argv[2]).write_text(json.dumps(flagged))
        print("EXPORT_SYNTHETIC_OK: normal, recovery, unknown and Christmas independence")

if __name__=="__main__":
    main()
