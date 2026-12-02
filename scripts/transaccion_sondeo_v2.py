"""Prepare a multi-draw publication as one isolated Git commit.
Never pushes, never changes the source checkout, and never opens a network connection.
Only intended for offline rehearsal until live provenance is independently established.
"""
import json
import subprocess
import tempfile
from pathlib import Path
from publicacion_sondeo_v2 import candidate,HISTORY,INTERFACE,normalized,read
from actualizar_resultados_130 import update,write_json
from exportar_resultados_interfaz import build
from auditar_integridad_historico import audit
from fuente_sondeo_v2 import decode
from validar_sondeo_v2 import response_candidates,validate

def git(root,*args):
    return subprocess.check_output(["git","-C",str(root),*args],text=True).strip()

def prepare(root,entries,destination):
    """Create a local clone and one candidate commit, without remote publication.
    entries contain (game,date,raw_bytes,expected_id). All-or-nothing batch.
    Destination must not exist and must be outside the source checkout.
    """
    root=Path(root).resolve();dest=Path(destination).resolve()
    if dest.exists() or dest==root or root in dest.parents:
        raise ValueError("destination must be new and outside source")
    if git(root,"status","--porcelain"):raise ValueError("source checkout dirty")
    base=git(root,"rev-parse","HEAD")
    if not entries:raise ValueError("empty batch")
    before=read(root/INTERFACE)
    if audit(root/HISTORY)["errores"]:raise ValueError("baseline audit failed")
    if build(root)!=before:raise ValueError("baseline export mismatch")
    with tempfile.TemporaryDirectory(dir=dest.parent,prefix="v2-transaction-") as tmp:
        work=Path(tmp)/"candidate"
        subprocess.run(["git","clone","--quiet","--no-local","--no-hardlinks",str(root),str(work)],check=True)
        git(work,"checkout","--detach",base)
        git(work,"remote","remove","origin")
        git(work,"config","user.name","LotoScan offline rehearsal")
        git(work,"config","user.email","offline@invalid.example")
        allowed=set();targets=set();reports=[]
        expected=json.loads(json.dumps(before))
        for game,day,raw,expected_id in entries:
            if (game,day) in targets:raise ValueError("duplicate batch target")
            targets.add((game,day))
            report=candidate(work,raw,game,day,expected_id)
            if report["state"]!="staged_only":raise ValueError("candidate rejected: "+report["state"])
            payload,_=decode(raw,game,day)
            item,errors=response_candidates(payload,game,day,expected_id)
            if errors:raise ValueError("validation failed")
            ident=str(item["id_sorteo"])
            p=HISTORY/game/ident
            action,digest=update(work/HISTORY,game,item)
            if action!=report["action"] or digest!=report["revision_sha256"]:
                raise ValueError("candidate changed")
            if read(work/p/"actual.json")!=item or validate(item,game,day,ident):
                raise ValueError("candidate not preserved")
            expected["games"][game][day]=normalized(item)
            if read(work/INTERFACE)!=expected:
                write_json(work/INTERFACE,expected)
            allowed.add(str(p))
            reports.append({"game":game,"date":day,"id":ident,"action":action,"source":report["source"]})
        if audit(work/HISTORY)["errores"]:raise ValueError("final audit failed")
        if build(work)!=expected:raise ValueError("final export mismatch")
        if git(root,"rev-parse","HEAD")!=base or git(root,"status","--porcelain"):
            raise ValueError("source moved")
        git(work,"add","--",str(HISTORY),str(INTERFACE))
        changed=git(work,"diff","--cached","--name-only").splitlines()
        for path in changed:
            if path!=str(INTERFACE) and not any(path.startswith(p+"/") for p in allowed):
                raise ValueError("unexpected staged path")
        if changed:
            git(work,"-c","core.hooksPath=/dev/null","commit","-m","Offline V2 rehearsal - NOT FOR PUBLICATION")
        if git(work,"status","--porcelain"):raise ValueError("candidate checkout dirty")
        result={"mode":"offline","published":False,"base":base,"commit":git(work,"rev-parse","HEAD"),
                "changed":changed,"draws":reports,"count":sum(map(len,expected["games"].values()))}
        work.rename(dest)
        return result
