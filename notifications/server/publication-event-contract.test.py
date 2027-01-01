# Validate the actual YAML and evaluate the restricted job guards against
# observed Pages metadata. No network, secrets or production API.
import re
from pathlib import Path
import yaml
from types import SimpleNamespace
from copy import deepcopy
p=Path(__file__).resolve().parents[2]/'.github/workflows/notifications-cloudflare-publication.yml'
w=yaml.load(p.read_text(),Loader=yaml.BaseLoader)
assert w['on']['workflow_run']=={'workflows':['pages build and deployment'],'types':['completed'],'branches':['main']}
assert 'workflow_dispatch' in w['on'] and 'schedule' not in w['on']
assert 'concurrency' not in w
assert w['permissions']=={'contents':'read','actions':'read'}
jobs=w['jobs']
assert jobs['reconcile']['concurrency']=={'group':'notifications-production-publication','cancel-in-progress':'false'}
assert 'concurrency' not in jobs['observe-pages']
assert 'secrets.' not in str(jobs['observe-pages'])
assert all('uses' not in s for s in jobs['observe-pages']['steps'])
checkout=jobs['reconcile']['steps'][0]
assert checkout['with']['ref']=='9ca0bcf9e278180c993935c857700faf226fe78c'
assert checkout['with']['persist-credentials']=='false'
assert jobs['reconcile']['steps'][-1]['run']=='node notifications/server/publisher-general-cli.mjs'
def ns(x):
    return SimpleNamespace(**{k:ns(v) for k,v in x.items()}) if isinstance(x,dict) else x
repo='luisrequenaguerra/lotoscan'
run=dict(name='pages build and deployment',path='dynamic/pages/pages-build-deployment',event='dynamic',status='completed',conclusion='success',head_branch='main',repository={'full_name':repo},head_repository={'full_name':repo})
def enabled(job,mode='',event='workflow_run',r=None,master='1',repository=repo,ref='refs/heads/main'):
    # Expressions here contain only equality, boolean operators, literals
    # and dotted context paths; no external inputs are executed.
    expr=jobs[job]['if'].replace('&&',' and ').replace('||',' or ')
    assert re.fullmatch(r"[a-zA-Z0-9_.' /()=\-\s]+",expr)
    return bool(eval(' '.join(expr.split()),{'__builtins__':{}},{'github':ns(dict(repository=repository,ref=ref,event_name=event,event={'workflow_run':r or run})),'vars':ns(dict(LOTOSCAN_PRODUCTION_PUBLISHER=master,LOTOSCAN_PRODUCTION_PUBLISHER_EVENT=mode))}))
assert enabled('reconcile',event='workflow_dispatch')
assert not enabled('reconcile',event='workflow_dispatch',master='0')
assert not enabled('reconcile',event='workflow_dispatch',ref='refs/heads/other')
assert not enabled('reconcile') and not enabled('observe-pages')
assert enabled('observe-pages','probe') and not enabled('reconcile','probe')
assert enabled('reconcile','1') and not enabled('observe-pages','1')
assert not enabled('reconcile','1',master='0')
for k,v in dict(name='fake',path='other',event='push',status='in_progress',conclusion='cancelled',head_branch='test',repository={'full_name':'other/repo'},head_repository={'full_name':'other/repo'}).items():
    invalid=deepcopy(run);invalid[k]=v
    assert not enabled('observe-pages','probe',r=invalid),k
    assert not enabled('reconcile','1',r=invalid),k
assert not enabled('reconcile','1',repository='other/repo')
print('PASS: closed/probe/active, manual recovery, canceled/foreign events, pinned code, no production secrets in probe')
