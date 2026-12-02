"""Build an isolated publication candidate; never write into the source checkout."""
import json
import shutil
import tempfile
from pathlib import Path
from contextlib import contextmanager
from actualizar_resultados_130 import update,write_json
from auditar_integridad_historico import audit
from normalizar_resultados_selae import parse
from validar_sondeo_v2 import validate,response_candidates
from fuente_sondeo_v2 import decode,GAMES

HISTORY=Path("datos/lotoscan/historico_oficial")
INTERFACE=Path("resultados/selae-interfaz.json")

def read(path):
    return json.loads(path.read_text(encoding="utf-8"))

def normalized(item):
    n=parse(item)
    return {**{k:n[k] for k in ("draw","result","prizes","issues")},
            "source":{"provider":"SELAE","endpoint":"fechav3"}}

def preserve(before,after,changed=None):
    if before["provider"]!=after["provider"] or before["schema_version"]!=after["schema_version"]:
        raise ValueError("interface metadata changed")
    if set(before["games"])!=set(after["games"]) or set(after["games"])!=GAMES:
        raise ValueError("game coverage changed")
    for g,days in before["games"].items():
        for d,entry in days.items():
            current=after["games"][g].get(d)
            if current is None or current["draw"]["id_sorteo"]!=entry["draw"]["id_sorteo"]:
                raise ValueError("published draw lost or replaced")
            if (g,d)!=changed and current!=entry:
                raise ValueError("unrelated published draw changed")

@contextmanager
def stage(root):
    root=Path(root)
    with tempfile.TemporaryDirectory(prefix="lotoscan-v2-") as tmp:
        target=Path(tmp)
        for g in GAMES:
            shutil.copytree(root/HISTORY/g,target/HISTORY/g)
        (target/INTERFACE).parent.mkdir(parents=True)
        shutil.copy2(root/INTERFACE,target/INTERFACE)
        yield target

def candidate(root,raw,game,day,expected_id=None):
    """Return a dry-run report. All modifications discarded, even on failure."""
    payload,source=decode(raw,game,day)
    item,errors=response_candidates(payload,game,day,expected_id)
    if errors:return {"state":"rejected","errors":errors,"source":source}
    ident=str(item["id_sorteo"])
    with stage(root) as tmp:
        history=tmp/HISTORY
        before=read(tmp/INTERFACE)
        if audit(history)["errores"]:raise ValueError("baseline history corrupt")
        existing=before["games"][game].get(day)
        if existing and existing["draw"]["id_sorteo"]!=ident:
            return {"state":"identity_conflict","source":source}
        # Date-indexed interface cannot represent two different draws on one date.
        for p in (history/game).glob("*/actual.json"):
            other=read(p)
            if str(other.get("fecha_sorteo",""))[:10]==day and str(other.get("id_sorteo"))!=ident:
                return {"state":"identity_conflict","source":source}
        action,digest=update(history,game,item)
        if action=="protegido":return {"state":"protected","source":source}
        stored=read(history/game/ident/"actual.json")
        if stored!=item or validate(stored,game,day,ident):
            raise ValueError("stored result differs or incomplete")
        if audit(history)["errores"]:raise ValueError("candidate history corrupt")
        after=read(tmp/INTERFACE)
        after["games"][game][day]=normalized(stored)
        preserve(before,after,(game,day))
        write_json(tmp/INTERFACE,after)
        if read(tmp/INTERFACE)!=after:raise ValueError("export roundtrip failed")
        return {"state":"staged_only","action":action,"revision_sha256":digest,
                "source":source,"published":False,
                "before_count":sum(map(len,before["games"].values())),
                "after_count":sum(map(len,after["games"].values()))}
