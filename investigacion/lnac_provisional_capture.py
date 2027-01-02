"""Capture local LNAC evidence; never publishes or notifies.

One preflight: python investigacion/lnac_provisional_capture.py --out /private/path
Live observation on 2027-01-06: add --watch (120 seconds minimum).
Keep the output outside the public repository. Only run if use is permitted.
"""
import argparse
import datetime as dt
import hashlib
import json
import time
from pathlib import Path
from zoneinfo import ZoneInfo
from urllib.error import HTTPError

import lnac_provisional_probe as probe

TARGET = "nino-2027"
TZ = ZoneInfo("Europe/Madrid")
START = dt.datetime(2027, 1, 6, 11, 50, tzinfo=TZ)
END = dt.datetime(2027, 1, 6, 14, 0, tzinfo=TZ)


def now():
    return dt.datetime.now(TZ)


def save(out, label, raw):
    digest = hashlib.sha256(raw).hexdigest()
    filename = label + "-" + digest + ".json"
    try:
        with (out / filename).open("xb") as file:
            file.write(raw)
    except FileExistsError:
        pass
    return {"file": filename, "sha256": digest, "bytes": len(raw)}


def observe(out):
    event = {"started": now().isoformat(), "target": TARGET}
    stage = "config"
    try:
        config, raw = probe.get_json(probe.CONFIG)
        event["config"] = save(out, "config", raw)
        stage = "state"
        state, raw = probe.get_json(probe.STATE)
        event["state"] = save(out, "state", raw)
        if not isinstance(config, dict) or not isinstance(state, dict):
            raise ValueError("Unexpected configuration/state schema")
        active = state.get("sorteoEnCelebracionLNAC") or {}
        if not isinstance(active, dict):
            raise ValueError("Unexpected active draw schema")
        _, draw_id, key = probe.TARGETS[TARGET]
        event["active"] = state.get("estadoCelebracionLNAC") is True
        event["enabled"] = config.get("permitirServicioJSONresultadosLNACTramoI") is True
        event["drawId"] = active.get("drawId")
        event["drawIdNinyo"] = active.get(key)
        if not (event["active"] and event["enabled"] and
                str(active.get("drawId")) == draw_id and
                str(active.get(key)) == draw_id):
            event["status"] = "gate-closed"
        else:
            stage = "provisional"
            data, raw = probe.get_json(probe.PROVISIONAL)
            # Retain evidence locally even if the schema does not pass validation.
            event["provisional"] = save(out, "provisional", raw)
            stage = "validate"
            event["summary"] = probe.validate(data, TARGET)
            event["status"] = "valid-structure"
    except HTTPError as exc:
        event.update(status="http-error", stage=stage, http_status=exc.code)
    except Exception as exc:
        event.update(status="error", stage=stage, error_type=type(exc).__name__,
                     error=str(exc)[:300])
    event["finished"] = now().isoformat()
    line = json.dumps(event, ensure_ascii=False, sort_keys=True)
    with (out / "observations.jsonl").open("a", encoding="utf-8") as file:
        file.write(line + "\n")
    print(line, flush=True)
    return event


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--watch", action="store_true")
    parser.add_argument("--interval", type=int, default=120)
    args = parser.parse_args()
    if args.interval < 120:
        parser.error("Minimum interval is 120 seconds")
    if args.watch and not START <= now() < END:
        parser.error("Watch only inside the El Niño observation window")
    args.out.mkdir(parents=True, exist_ok=True)
    while True:
        event = observe(args.out)
        # Stop on refusal/rate limiting; do not retry or bypass.
        if event.get("http_status") in (401, 403, 429):
            break
        if not args.watch:
            break
        delay = max(args.interval, 300 if event["status"] in ("error", "http-error") else 0)
        if now() + dt.timedelta(seconds=delay) >= END:
            break
        time.sleep(delay)


if __name__ == "__main__":
    main()
