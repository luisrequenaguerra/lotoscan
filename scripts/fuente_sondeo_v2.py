"""Single source contract for V2. URL construction only; never opens a connection."""
from datetime import date
from urllib.parse import urlencode
from hashlib import sha256
import json

DOCUMENTATION="https://www.loteriasyapuestas.es/es/resultados-medios/resultados-ultimos-sorteos"
ENDPOINT="https://www.loteriasyapuestas.es/servicios/fechav3"
GAMES=frozenset(("BONO","LAPR","EMIL","EDMS","ELGR","LAQU","QGOL","LOTU","QUPL"))
AUDIT_RUNS=(46645008450,46645559904,46646126752)
AUDIT_ARTIFACTS=(15486398100,15488260093,15486973230)

def url(game,day):
    if game not in GAMES:raise ValueError("unsupported source game")
    day=date.fromisoformat(day)
    return ENDPOINT+"?"+urlencode({"game_id":game,"fecha_sorteo":day.strftime("%Y%m%d")})

def decode(raw,game,day):
    """Keep provenance of original bytes. Simulation is never live evidence."""
    if not isinstance(raw,bytes) or len(raw)>2_000_000:raise ValueError("invalid response bytes")
    requested=url(game,day)
    payload=json.loads(raw.decode("utf-8-sig"))
    if not isinstance(payload,list):raise ValueError("expected list")
    return payload,{"provider":"SELAE","endpoint":"fechav3","url":requested,
                    "sha256":sha256(raw).hexdigest(),"mode":"offline","live_verified":False}
