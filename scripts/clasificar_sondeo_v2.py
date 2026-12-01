"""Conservative static triage of workflow network paths; not a runtime proof."""
import ast
import json
import re
from pathlib import Path
from inventario_sondeo_v2 import inspect

HTTP=re.compile(r'loteriasyapuestas\.es|\bselae\.es\b|\b(?:curl|wget|urlopen|open_once|fetch|httpx|requests|aiohttp|urllib\.request|HTTPSConnection)\b',re.I)
SCRIPT=re.compile(r'(?:scripts|tests)/[\w./-]+\.(?:py|js|mjs|sh)')
DISABLED={"false","${{ false }}"}
def python_deps(path,root):
    try: tree=ast.parse(path.read_text())
    except (SyntaxError,UnicodeError):return []
    names=set()
    for node in ast.walk(tree):
        if isinstance(node,ast.Import):names.update(a.name.split(".")[0] for a in node.names)
        elif isinstance(node,ast.ImportFrom) and node.module:names.add(node.module.split(".")[0])
    return [p for n in names for p in (path.parent/(n+".py"),root/"scripts"/(n+".py")) if p.is_file()]
def trace(path,root,seen):
    path=path.resolve()
    if path in seen or root not in path.parents:return set()
    seen.add(path)
    if not path.is_file():return {"missing_script:"+str(path.relative_to(root))}
    source=path.read_text(errors="replace")
    found={str(path.relative_to(root))} if HTTP.search(source) else set()
    deps=python_deps(path,root) if path.suffix==".py" else []
    deps.extend(root/m for m in SCRIPT.findall(source))
    for dep in deps:found.update(trace(dep,root,seen))
    return found
def classify(root):
    root=Path(root).resolve()
    output=[]
    for row in inspect(root):
        active=[j for j in row["jobs"] if str(j["guard"]).strip() not in DISABLED and not str(j["guard"]).strip().startswith("false &&")]
        evidence=set()
        for job in active:
            for cmd in job["commands"]:
                if HTTP.search(cmd):evidence.add("inline_command")
                for name in SCRIPT.findall(cmd):evidence.update(trace(root/name,root,set()))
        if not active:kind="disabled"
        elif row["shared_state"] and row["shared_group"]:kind="shared_control_declared"
        elif evidence:kind="network_review"
        else:kind="no_static_match_review"
        output.append({"workflow":row["workflow"],"category":kind,"triggers":row["triggers"],"evidence":sorted(evidence)})
    return output
if __name__=="__main__":
    from collections import Counter
    rows=classify(Path(__file__).resolve().parents[1])
    print("V2_TRIAGE "+json.dumps({"counts":dict(Counter(r["category"] for r in rows)),"rows":rows},ensure_ascii=False))
