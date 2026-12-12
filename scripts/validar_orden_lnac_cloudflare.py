"""Validate Cloudflare intent against a fresh local main checkout. No SELAE calls."""
import datetime as dt
import json
import os
import re
import subprocess
from pathlib import Path
from exportar_plan_lnac_sombra import export
from planificador_lnac_respaldo import budget_status

SHA=re.compile(r'[a-f0-9]{40}')
KEY=re.compile(r'[a-f0-9]{64}')

def validate(root,now,current,source,encoded,force=False):
    if not source and not encoded:
        return True,'normal_entry'
    if force or not SHA.fullmatch(source) or not SHA.fullmatch(current) or len(encoded)>2300:
        return False,'invalid_input'
    try:
        keys=json.loads(encoded)
        if not isinstance(keys,list) or not 1<=len(keys)<=32 or any(not isinstance(k,str) or not KEY.fullmatch(k) for k in keys) or len(set(keys))!=len(keys):
            return False,'invalid_keys'
        if source!=current:
            return False,'source_changed'
        p=export(root,now,current)
        t=int(now.timestamp())
        interval=next((i for i in p['intervals'] if i['start']<=t<i['end']),None)
        if not interval or set(interval['reasons'])-{'planner','recover'}:
            return False,'no_confirmed_work'
        if not set(keys).intersection(interval['keys']):
            return False,'intent_changed'
        if budget_status(Path(root)/'datos/lotoscan/control_http/estado.json',now.timestamp())!='available':
            return False,'http_deferred'
        return True,'fresh_intent'
    except (ValueError,TypeError,KeyError,OSError,AttributeError):
        return False,'uncertain_state'

def main():
    source=os.environ.get('CF_SOURCE','')
    keys=os.environ.get('CF_KEYS','')
    current=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()
    if source or keys:
        remote=subprocess.check_output(['git','ls-remote','origin','refs/heads/main'],text=True).split()
        if len(remote)!=2 or remote[0]!=current:
            allowed,reason=False,'checkout_stale'
        else:
            allowed,reason=validate(Path('.'),dt.datetime.now(dt.timezone.utc),current,source,keys,os.environ.get('REFRESH')=='true')
    else:
        allowed,reason=True,'normal_entry'
    with open(os.environ['GITHUB_OUTPUT'],'a') as out:
        out.write('allow='+str(allowed).lower()+'\n')
    print('LNAC_ENTRY_GATE',json.dumps({'allow':allowed,'reason':reason}))

if __name__=='__main__':main()
