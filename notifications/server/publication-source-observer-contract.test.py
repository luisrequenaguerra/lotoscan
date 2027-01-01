# Audit actual workflow activation/secret isolation and execute its evidence gate.
import yaml, re, subprocess, json, os, tempfile
from pathlib import Path
from types import SimpleNamespace
p=Path(__file__).resolve().parents[2]/'.github/workflows/notifications-source-publication-probe.yml'
w=yaml.load(p.read_text(),Loader=yaml.BaseLoader)
assert w['permissions']=={'contents':'read','actions':'read'}
assert set(w['on'])=={'workflow_run'}
assert w['on']['workflow_run']['types']==['completed']
assert w['on']['workflow_run']['branches']==['main']
assert len(w['on']['workflow_run']['workflows'])==6
jobs=w['jobs']
assert 'secrets.' not in str(jobs['observe'])
active=jobs['reconcile-source']
assert active['concurrency']=={'group':'notifications-production-publication','cancel-in-progress':'false'}
s=active['steps']
assert s[0]['with']['ref']=='bf22674d61f841614357fb1d1e7e5b0818c0dac6'
assert s[0]['with']['persist-credentials']=='false'
assert s[2]['with']['ref']=='9ca0bcf9e278180c993935c857700faf226fe78c'
assert s[2]['with']['fetch-depth']=='0'
assert s[2]['with']['persist-credentials']=='false'
assert s[0]['with']['path']=='observer' and s[2]['with']['path']=='publisher'
assert all(x['if']=="steps.evidence.outputs.allow == 'true'" for x in s[2:])
assert all('secrets.' not in str(x) for x in s[:-1])
assert s[-1]['env']['PRODUCTION_PUBLICATION_INTAKE_KEY']=='${{ secrets.PRODUCTION_PUBLICATION_INTAKE_KEY }}'
assert s[-1]['working-directory']=='publisher'
assert s[-1]['run']=='node notifications/server/publisher-general-cli.mjs'
def ns(x):
    return SimpleNamespace(**{k:ns(v) for k,v in x.items()}) if isinstance(x,dict) else x
repo='luisrequenaguerra/lotoscan'
def enabled(job,mode,master='1',conclusion='success',head_branch='main',head_repo=repo,repository=repo,ref='refs/heads/main',event='workflow_run'):
    expr=jobs[job]['if'].replace('&&',' and ').replace('||',' or ')
    assert re.fullmatch(r"[a-zA-Z0-9_.' /()=\-\s]+",expr)
    ctx=ns({'repository':repository,'ref':ref,'event_name':event,'event':{'workflow_run':{'conclusion':conclusion,'head_branch':head_branch,'repository':{'full_name':repo},'head_repository':{'full_name':head_repo}}}})
    return bool(eval(' '.join(expr.split()),{'__builtins__':{}},{'github':ctx,'vars':ns({'LOTOSCAN_PRODUCTION_PUBLISHER':master,'LOTOSCAN_PRODUCTION_PUBLISHER_EVENT':mode})}))
for mode in ('','0','1','probe','source'):
    assert enabled('observe',mode)==(mode=='probe')
    assert enabled('reconcile-source',mode)==(mode=='source')
for kwargs in ({'master':'0'},{'conclusion':'cancelled'},{'head_branch':'other'},{'head_repo':'fork/other'},{'repository':'other/repo'},{'ref':'refs/heads/other'},{'event':'workflow_dispatch'}):
    assert not enabled('reconcile-source','source',**kwargs)
# Execute the actual node expression from the workflow, using synthetic output.
gate=s[1]['run'].splitlines()[-1]
assert gate.startswith("printf '%s' \"$result\" | node -e ") and gate.endswith(' >> "$GITHUB_OUTPUT"')
with tempfile.TemporaryDirectory() as d:
    out=Path(d)/'output'
    base=dict(marker='SOURCE_PUBLICATION_PROBE',state='candidate',release='a'*40,pagesRunId=53119760992,sourceRunId=53036252897,pagesCompletedAt='2026-12-31T20:51:38Z')
    for payload,allow in [(base,True),*[(dict(base,state=x),False) for x in ('ignored','unchanged','unchanged_results','awaiting_pages','review','stale_source','unavailable')],(dict(base,release='bad'),False),(dict(base,pagesRunId=0),False),(dict(base,marker='other'),False),(dict(base,pagesCompletedAt='bad'),False)]:
        out.write_text('')
        subprocess.run(['bash','-ec',gate],check=True,env={**os.environ,'result':json.dumps(payload),'GITHUB_OUTPUT':str(out)})
        assert out.read_text().strip()==('allow=true' if allow else 'allow=false'),payload
    out.write_text('')
    result=subprocess.run(['bash','-o','pipefail','-ec',gate],env={**os.environ,'result':'not-json','GITHUB_OUTPUT':str(out)},capture_output=True)
    assert result.returncode!=0 and not out.read_text()
print('PASS: probe isolated; source explicitly gated; unchanged/invalid evidence blocks secrets; immutable publisher and shared recovery lock')
