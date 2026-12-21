#!/usr/bin/env python3
"""Publish V2 read-only forecast to its own branch, never to main or SELAE."""
import argparse
import datetime as dt
import json
from pathlib import Path
from exportar_plan_v2_sombra import export
from publicar_plan_lnac_sombra import git,remote_head,fetch_ref,MAIN

SIDE='refs/heads/lotoscan-plan-v2-sombra'
MAX_BYTES=131072
MAX_AGE=6*3600
BASIS={
    'code':'scripts',
    'history':'datos/lotoscan/historico_oficial',
    'interface':'resultados/selae-interfaz.json',
    'calendar':'datos/lotoscan/calendario_variable.json',
    'pending':'datos/lotoscan/sondeo_pendientes_v2.json',
    'legacy':'datos/lotoscan/sondeo_pendientes.json',
    'http':'datos/lotoscan/control_http/estado.json',
}

def basis(repo,source):
    out={}
    for k,path in BASIS.items():
        sha=git(repo,'rev-parse','--verify',source+':'+path).decode().strip()
        if len(sha)!=40 or any(c not in '0123456789abcdef' for c in sha):
            raise ValueError('invalid basis')
        out[k]=sha
    return out

def horse_basis(repo,source):
    # Separate fingerprint preserves compatibility with the current V2 Worker.
    paths=('datos/lotoscan/hipica','datos/lotoscan/fuentes_hipicas.json','resultados/hipica-complementaria.json')
    return {path:git(repo,'rev-parse','--verify',source+':'+path).decode().strip() for path in paths}

def reusable(p,ident,now):
    if not isinstance(p,dict) or p.get('basis')!=ident or p.get('schema')!=1 or p.get('scope')!='v2' or p.get('mode')!='shadow_only' or p.get('dispatch') is not False or p.get('real_http')!=0:
        return False
    source=p.get('source')
    if not isinstance(source,str) or len(source)!=40 or any(c not in '0123456789abcdef' for c in source):return False
    g,s,e=(p.get(k) for k in ('generated','starts','expires'))
    if any(type(x) is not int for x in (g,s,e)):return False
    if not (p.get('step')==300 and s%300==0 and s<=g<s+300 and e==s+26*3600 and 0<=now-g<MAX_AGE and now<e):return False
    intervals=p.get('intervals')
    if not isinstance(intervals,list) or len(intervals)>312:return False
    previous=s
    for i in intervals:
        if not isinstance(i,dict):return False
        a,b=i.get('start'),i.get('end')
        if type(a) is not int or type(b) is not int or a%300 or b%300 or not previous<=a<b<=e:return False
        if i.get('lane') not in ('general','sports') or type(i.get('deferred')) is not int or i['deferred']<0:return False
        targets=i.get('targets')
        if not isinstance(targets,list) or not 1<=len(targets)<=9:return False
        seen=set()
        for t in targets:
            if not isinstance(t,dict) or t.get('game') not in ('BONO','LAPR','EMIL','EDMS','ELGR','LAQU','QGOL','LOTU','QUPL'):return False
            if i['lane']=='sports' and t['game'] not in ('LAQU','QGOL'):return False
            try:
                if dt.date.fromisoformat(t['date']).isoformat()!=t['date']:return False
            except (TypeError,KeyError,ValueError):return False
            k=t.get('key')
            if not isinstance(k,str) or len(k)!=64 or any(c not in '0123456789abcdef' for c in k) or k in seen:return False
            seen.add(k)
        previous=b
    # Additive horse plan: strictly separate, no impact on the existing general lane.
    hs=p.get("horse_intervals",[])
    if not isinstance(hs,list) or len(hs)>312:return False
    previous=s
    for i in hs:
        if not isinstance(i,dict) or i.get("lane")!="horse":return False
        a,b=i.get("start"),i.get("end")
        if type(a) is not int or type(b) is not int or a%300 or b%300 or not previous<=a<b<=e:return False
        if type(i.get("deferred")) is not int or i["deferred"]<0:return False
        ts=i.get("targets")
        if not isinstance(ts,list) or not 1<=len(ts)<=2:return False
        keys=set()
        for t in ts:
            if not isinstance(t,dict) or t.get("game") not in ("LOTU","QUPL"):return False
            try:
                if dt.date.fromisoformat(t["date"]).isoformat()!=t["date"]:return False
            except (TypeError,KeyError,ValueError):return False
            k=t.get("key")
            if not isinstance(k,str) or len(k)!=64 or any(c not in "0123456789abcdef" for c in k) or k in keys:return False
            keys.add(k)
        previous=b
    return True

def publish(repo,now):
    repo=Path(repo).resolve()
    if now.utcoffset() is None:raise ValueError('timezone required')
    source=git(repo,'rev-parse','HEAD').decode().strip()
    if git(repo,'status','--porcelain') or remote_head(repo,MAIN)!=source:
        raise RuntimeError('checkout not clean/current; leave previous V2 snapshot')
    ident=basis(repo,source)
    hb=horse_basis(repo,source) if (repo/'datos/lotoscan/hipica').exists() else {}
    old=remote_head(repo,SIDE)
    if old:
        if fetch_ref(repo,SIDE)!=old:raise RuntimeError('side branch moved')
        if git(repo,'ls-tree','--name-only',old).decode().splitlines()!=['plan.json']:raise ValueError('unexpected side tree')
        raw=git(repo,'show',old+':plan.json')
        try:cached=json.loads(raw) if len(raw)<=MAX_BYTES else None
        except (ValueError,UnicodeError):cached=None
        if reusable(cached,ident,int(now.timestamp())) and cached.get('horse_basis',{})==hb:
            if remote_head(repo,MAIN)!=source or remote_head(repo,SIDE)!=old:raise RuntimeError('refs changed')
            return {'action':'reused','source':cached['source'],'observed_source':source,'commit':old}
    p=export(repo,now,source)
    p['basis']=ident
    p['horse_basis']=hb
    raw=(json.dumps(p,separators=(',',':'),ensure_ascii=False)+'\n').encode()
    if len(raw)>MAX_BYTES or not reusable(p,ident,int(now.timestamp())):raise ValueError('invalid or oversized V2 snapshot')
    if git(repo,'status','--porcelain') or git(repo,'rev-parse','HEAD').decode().strip()!=source or remote_head(repo,MAIN)!=source or remote_head(repo,SIDE)!=old:
        raise RuntimeError('state changed during V2 export')
    blob=git(repo,'hash-object','-w','--stdin',data=raw).decode().strip()
    tree=git(repo,'mktree',data=f'100644 blob {blob}\tplan.json\n'.encode()).decode().strip()
    args=['commit-tree',tree]
    if old:args+=['-p',old]
    args+=['-m','V2 shadow snapshot from '+source]
    commit=git(repo,*args).decode().strip()
    if remote_head(repo,MAIN)!=source or remote_head(repo,SIDE)!=old:raise RuntimeError('refs changed before publication')
    git(repo,'push','origin',commit+':'+SIDE)
    return {'action':'published','source':source,'commit':commit,'bytes':len(raw),'intervals':len(p['intervals'])}

def main():
    a=argparse.ArgumentParser()
    a.add_argument('--repo',type=Path,default=Path('.'))
    args=a.parse_args()
    print('V2_SHADOW_SYNC',json.dumps(publish(args.repo,dt.datetime.now(dt.timezone.utc))),flush=True)

if __name__=='__main__':main()
