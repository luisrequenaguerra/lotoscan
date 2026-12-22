"""Sondeo de investigación LNAC. No publica datos ni envía notificaciones."""
import argparse
import collections
import hashlib
import json
import re
from pathlib import Path
from urllib.request import Request, urlopen

BASE = "https://www.loteriasyapuestas.es"
STATE = "/f/loterias/estaticos/json/estadoCelebracionLNAC.json"
CONFIG = "/f/loterias/estaticos/json/configuracionLNAC.json"
PROVISIONAL = "/servicios/premioDecimoProvisionalWeb"
TARGETS = {
    "navidad-2026": ("2026-12-22", "1332409102", "drawIdNavidad"),
    "nino-2027": ("2027-01-06", "1333909001", "drawIdNinyo"),
}
MAX_BYTES = 4_000_000

def get_json(path):
    req = Request(BASE + path, headers={"Accept": "application/json"})
    with urlopen(req, timeout=20) as res:
        if res.status != 200:
            raise ValueError(f"HTTP {res.status}")
        raw = res.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError("Respuesta demasiado grande")
    return json.loads(raw), raw

def validate(data, target):
    date, draw_id, _ = TARGETS[target]
    if not isinstance(data, dict):
        raise ValueError("Respuesta no es un objeto")
    if str(data.get("drawIdSorteo")) != draw_id or str(data.get("fechaSorteo", ""))[:10] != date:
        raise ValueError("Fecha o drawId ajenos al sorteo objetivo")
    rows = data.get("compruebe")
    rules = data.get("listadoPremiosAsociados")
    if not isinstance(rows, list) or not isinstance(rules, dict):
        raise ValueError("Estructura provisional ausente")
    if type(data.get("importePorDefecto")) is not int or data["importePorDefecto"] <= 0:
        raise ValueError("Importe base inválido")
    counts = collections.Counter()
    seen = set()
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("Registro inválido")
        number, kind, prize = row.get("decimo"), row.get("prizeType"), row.get("prize")
        if not isinstance(number, str) or not re.fullmatch(r"[0-9]{1,6}", number):
            raise ValueError("Número inválido")
        if not isinstance(kind, str) or not kind or type(prize) is not int or prize <= 0:
            raise ValueError("Tipo o importe inválido")
        if target == "navidad-2026":
            if int(number) > 99999:
                raise ValueError("Número de Navidad fuera de rango")
            if int(number) in seen:
                raise ValueError("Número de Navidad duplicado")
            seen.add(int(number))
        counts[kind] += 1
    return {"drawId": draw_id, "date": date, "model": data.get("modelDraw"),
            "status": "provisional", "records": len(rows),
            "categories": dict(counts), "associated_rules": sorted(rules),
            "official_list_present": bool(data.get("urlListadoOficial"))}

def probe(target):
    _, draw_id, key = TARGETS[target]
    config, _ = get_json(CONFIG)
    state, _ = get_json(STATE)
    active = state.get("sorteoEnCelebracionLNAC") or {}
    if state.get("estadoCelebracionLNAC") is not True:
        raise ValueError("SELAE no anuncia sorteo en celebración")
    if str(active.get("drawId")) != draw_id or str(active.get(key)) != draw_id:
        raise ValueError("SELAE anuncia otro sorteo")
    if config.get("permitirServicioJSONresultadosLNACTramoI") is not True:
        raise ValueError("Servicio Tramo I no habilitado")
    data, raw = get_json(PROVISIONAL)
    return data, raw

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", choices=TARGETS, required=True)
    parser.add_argument("--fixture", type=Path, help="Archivo local; no realiza peticiones")
    parser.add_argument("--save", type=Path, help="Copia local explícita, no se sobreescribe")
    args = parser.parse_args()
    if args.fixture:
        raw = args.fixture.read_bytes()
        data = json.loads(raw)
    else:
        data, raw = probe(args.target)
    summary = validate(data, args.target)
    summary["sha256"] = hashlib.sha256(raw).hexdigest()
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    if args.save:
        with args.save.open("xb") as f:
            f.write(raw)

if __name__ == "__main__":
    main()
