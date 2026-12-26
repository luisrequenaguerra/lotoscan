"""Validate Cloudflare V2 intent against the actual, freshly computed plan.
No transport or production writes. The live motor retains all existing guards.
"""
import json
import re
from hashlib import sha256
from pathlib import Path
from planificador_sondeo_v2 import window
from planificador_lnac_respaldo import budget_status

SHA=re.compile(r'[a-f0-9]{40}')
KEY=re.compile(r'[a-f0-9]{64}')

def intent(game,day,last_attempt):
    return sha256(json.dumps([game,day,last_attempt],separators=(',',':')).encode()).hexdigest()

def select(root,now,current,source,encoded,lane,p,*,force=False,read_only=False,plan_only=False):
    """Return only exact authorized targets, or a bounded rejection reason."""
    if not (source or encoded or lane):return None,'normal_entry'
    if force or read_only or plan_only or not isinstance(source,str) or not SHA.fullmatch(source) or not isinstance(current,str) or not SHA.fullmatch(current) or not isinstance(encoded,str) or len(encoded)>700 or lane not in ('general','sports','horse'):
        return [],'invalid_input'
    try:
        keys=json.loads(encoded)
        if not isinstance(keys,list) or not 1<=len(keys)<=9 or any(not isinstance(k,str) or not KEY.fullmatch(k) for k in keys) or len(set(keys))!=len(keys):
            return [],'invalid_keys'
        if lane!='horse' and current!=source:return [],'source_changed'
        if lane!='horse' and lane!=('sports' if window(now)=='closed' else 'general'):return [],'lane_changed'
        eligible={intent(g,d,p['records'][(g,d)]['last_attempt']):(g,d) for g,d in p['targets']}
        if lane=='horse':
            # Exact still-due keys can survive an unrelated commit or a time-window change.
            # Never include an unrequested, already completed or newly changed intent.
            keys=[k for k in keys if k in eligible and eligible[k][0] in ('LOTU','QUPL')]
            if not keys:return [],'intent_changed'
        elif not set(keys)<=eligible.keys():return [],'intent_changed'
        if budget_status(Path(root)/'datos/lotoscan/control_http/estado.json',now.timestamp())!='available':return [],'http_deferred'
        chosen=set(eligible[k] for k in keys)
        return [k for k in p['targets'] if k in chosen],'fresh_intent'
    except (ValueError,TypeError,KeyError,OSError,AttributeError):
        return [],'uncertain_state'
