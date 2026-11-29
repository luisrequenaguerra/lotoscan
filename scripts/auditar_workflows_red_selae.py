"""Static offline inventory of workflows and referenced Python scripts.
Conservative indicators, not proof that a network branch is executed.
"""
import re
from pathlib import Path
import yaml

ROOT=Path(__file__).resolve().parents[1]
NETWORK=re.compile(r'\b(?:fetch|urlopen|build_opener|requests\.(?:get|post|request)|httpx\.(?:get|post|request)|fetch_json|urllib\.request)\s*\(|loteriasyapuestas\.es|\b(?:curl|wget)\b',re.I)
IMPORT=re.compile(r'^\s*from\s+([a-zA-Z_]\w*)\s+import|^\s*import\s+([a-zA-Z_]\w*)',re.M)
SCRIPT=re.compile(r'\bscripts/([\w-]+\.py)\b')
def scan_script(name,seen):
    if name in seen:return []
    seen.add(name)
    p=ROOT/'scripts'/name
    if not p.is_file():return []
    source=p.read_text()
    hits=[name+':'+str(i) for i,line in enumerate(source.splitlines(),1) if NETWORK.search(line)]
    for m in IMPORT.finditer(source):
        hits+=scan_script((m.group(1) or m.group(2))+'.py',seen)
    return hits

def main():
    directory=ROOT/'.github/workflows'
    files=sorted(set(directory.glob('*.yml'))|set(directory.glob('*.yaml')))
    print('TOTAL_WORKFLOWS',len(files))
    for p in files:
        source=p.read_text()
        doc=yaml.safe_load(source)
        triggers=doc.get('on',doc.get(True,{}))
        print('\nWORKFLOW',p.name,'TRIGGERS',triggers)
        for jobname,job in doc.get('jobs',{}).items():
            retired=str(job.get('if','')).strip() in ('false','${{ false }}') or job.get('if') is False
            for step in job.get('steps',[]):
                run=step.get('run','')
                if not isinstance(run,str):continue
                direct=bool(NETWORK.search(run))
                hits=[]
                for name in SCRIPT.findall(run):hits+=scan_script(name,set())
                for m in IMPORT.finditer(run):hits+=scan_script((m.group(1) or m.group(2))+'.py',set())
                if direct or hits:
                    label='RETIRED' if retired else 'REVIEW'
                    print(label,jobname,'step=',step.get('name','unnamed'),'direct=',direct,'shared=',doc.get('env',{}).get('LOTOSCAN_HTTP_STATE'),'if=',step.get('if',''),'sources=',','.join(sorted(set(hits))))
    print('\nInventory only: imports and self-tests can yield false positives; indirect shell/JS/actions may require manual review.')
if __name__=='__main__':main()
