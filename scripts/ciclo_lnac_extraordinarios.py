"""Diagnostic cycle. No publication; live result polling requires verified clock."""
import datetime as dt
import json
import argparse
from pathlib import Path
from descubrir_calendario_lnac import discover,discover_incremental,MADRID,promote_nino114
from sondeo_lnac_extraordinarios import due,reconcile
from planificador_lnac_recuperacion_sombra import propose
from integrar_extraordinario_lnac import process
from actualizar_resultados_130 import BASE,write_json
from transporte_lnac_compartido import fetch
from auditar_historico_extraordinarios import audit

def decode(raw):
    try:return json.loads(raw) if raw else None
    except (ValueError,TypeError):return None

def refresh_due(root, now, force=False):
    """Refresh weekly, or near an extraordinary draw, with a daily failure cooldown."""
    def read_date(name):
        try:return dt.date.fromisoformat((root/name).read_text().strip())
        except (OSError,ValueError):return None
    today=now.date()
    last=read_date('ultimo-descubrimiento')
    attempted=read_date('ultimo-intento-descubrimiento')
    if attempted==today:return False
    if force or last is None or (today-last).days>=7:return True
    try:registry=json.loads((root/'calendario.json').read_text())
    except (OSError,ValueError):return True
    promote_nino114(registry)
    return any(row.get('kind')=='extraordinario' and row.get('status')!='publicado'
               and row.get('date') in ((today+dt.timedelta(days=1)).isoformat(),today.isoformat())
               for row in registry.get('draws',{}).values()) and last!=today

def select_recovery(registry,now,clock_verified):
    """At most one missed slot, only if the ordinary schedule has no due work."""
    if not clock_verified:
        return None
    rows=registry.get('draws',{})
    for row in rows.values():
        reference=row.get('source_time')
        attempts=row.get('attempts',{}) if row.get('attempt_reference',reference)==reference else {}
        if due(row,now,attempts,True) is not None:
            return None
    for ident,row in sorted(rows.items(),key=lambda item:(item[1]['date'],item[0])):
        attempts=row.get('attempts',{})
        if not isinstance(attempts,dict) or any(
                not isinstance(v,dict) or v.get('status')=='started' for v in attempts.values()):
            continue
        proposal=propose(row,now)
        if proposal['action']=='recover':
            return ident,proposal['slot']
    return None

def cycle(state,root,request,now,refresh=False,clock_verified=False,recover_missed=False):
    root.mkdir(parents=True,exist_ok=True)
    path=root/'calendario.json'
    registry=json.loads(path.read_text()) if path.exists() else {}
    promote_nino114(registry)
    if refresh:
        (root/'ultimo-intento-descubrimiento').write_text(now.date().isoformat()+'\n')
        registry,issues=discover_incremental(registry,lambda endpoint: decode(request(endpoint)),now.date())
        print('Discovery issues:',issues)
        if not any(not issue.startswith('horario_actualizado:') for issue in issues):
            (root/'ultimo-descubrimiento').write_text(now.date().isoformat()+'\n')
    reconcile(registry,json.loads(Path('resultados/lnac/manifest.json').read_text()),Path('.'),state)
    recovery=select_recovery(registry,now,clock_verified) if recover_missed and not refresh else None
    for ident,row in registry.get('draws',{}).items():
        reference=row.get('source_time')
        if row.get('attempt_reference',reference)!=reference:
            row.setdefault('attempt_history',[]).append({'reference':row['attempt_reference'],'attempts':row.get('attempts',{})})
            row['attempts']={}
        if clock_verified:row['attempt_reference']=reference
        attempts=row.setdefault('attempts',{})
        slot=due(row,now,attempts,clock_verified)
        if slot is None and recovery and recovery[0]==ident:
            slot=recovery[1]
            print('LNAC_RECOVERY',ident,slot,flush=True)
        if slot is None:continue
        attempts[str(slot)]={'time':now.isoformat(),'status':'started'}
        write_json(path,registry)
        raw=request('resultados2?idsorteo='+ident)
        if not raw:
            attempts[str(slot)]['status']='unavailable';continue
        folder=root/ident
        folder.mkdir(exist_ok=True)
        snapshots=folder/'snapshots'
        snapshots.mkdir(exist_ok=True)
        import hashlib
        data=raw if isinstance(raw,bytes) else raw.encode()
        digest=hashlib.sha256(data).hexdigest()
        snapshot=snapshots/(digest+'.json')
        if not snapshot.exists():snapshot.write_bytes(data)
        order=row.setdefault('snapshot_order',[])
        if digest not in order:order.append(digest)
        write_json(path,registry)
        try:
            result=process(row,[p.read_bytes() for p in [snapshots/(h+'.json') for h in order]],folder)
        except (ValueError,KeyError,TypeError) as e:
            result={'status':'conflicto','reason':str(e)}
        attempts[str(slot)]['status']=result['status']
        row['diagnostic']=result
        write_json(path,registry)
    write_json(path,registry)
    return registry

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--state',required=True)
    p.add_argument('--refresh',action='store_true')
    p.add_argument('--refresh-auto',action='store_true')
    p.add_argument('--sondeo-diagnostico',action='store_true')
    p.add_argument('--recuperar-ventana',action='store_true',help='Opt-in bounded recovery of one missed poll; requires production HTTP guard')
    a=p.parse_args()
    root=Path(a.state)
    if root.resolve().is_relative_to(Path('.').resolve()):raise ValueError('Estado de diagnóstico fuera del repositorio')
    def request(endpoint):
        import time
        raw,net=fetch(BASE+endpoint,retries=0)
        print(endpoint,net,flush=True)
        time.sleep(8)
        return raw
    proof_path=root/'auditoria.json'
    proof=json.loads(proof_path.read_text()) if proof_path.exists() else {}
    now=dt.datetime.now(MADRID)
    refresh=(a.refresh or a.refresh_auto) and refresh_due(root,now,a.refresh)
    if refresh:
        proof=audit(Path('.'))
        write_json(proof_path,proof)
    recover=False
    if a.recuperar_ventana:
        import os
        from planificador_lnac_respaldo import budget_status
        if os.environ.get('LOTOSCAN_LNAC_SHARED')!='1' or not a.sondeo_diagnostico:
            raise ValueError('Recovery requires shared HTTP guard and verified diagnostic clock')
        try:
            recover=budget_status(Path(os.environ.get('LOTOSCAN_HTTP_STATE','datos/lotoscan/control_http/estado.json')),now.timestamp())=='available'
        except (OSError,ValueError,TypeError,KeyError):
            recover=False
        print('LNAC_RECOVERY_GUARD', 'available' if recover else 'deferred',flush=True)
    result=cycle(proof,root,request,now,refresh,a.sondeo_diagnostico,recover)
    print(json.dumps(result,ensure_ascii=False,indent=2))
    print('Publicación desactivada; sondeo diagnóstico opcional')
if __name__=='__main__':main()
