"""Inventory all checked-in workflow definitions without network access."""
import json
from pathlib import Path
import yaml

GROUP="lotoscan-historico-oficial"
STATE="datos/lotoscan/control_http/estado.json"

def inspect(root):
    rows=[]
    for p in sorted((Path(root)/".github/workflows").glob("*")):
        if p.suffix not in (".yml",".yaml"):continue
        raw=p.read_text()
        doc=yaml.safe_load(raw)
        if not isinstance(doc,dict):raise ValueError("invalid workflow "+p.name)
        triggers=doc.get("on",doc.get(True,{}))
        if not isinstance(triggers,dict):triggers={str(triggers):None}
        env=doc.get("env") or {}
        con=doc.get("concurrency") or {}
        if isinstance(con,str):con={"group":con}
        jobs=doc.get("jobs") or {}
        rows.append({"workflow":p.name,"triggers":sorted(triggers),
            "shared_state":env.get("LOTOSCAN_HTTP_STATE")==STATE,
            "shared_group":GROUP in str(con.get("group","")),
            "conditional_group": "${{" in str(con.get("group","")),
            "cancel_in_progress":con.get("cancel-in-progress"),
            "jobs":[{"name":name,"guard":job.get("if"),
                     "commands":[s.get("run","") for s in job.get("steps",[]) if "run" in s]}
                    for name,job in jobs.items()],
            "review_required":True})
    return rows

if __name__=="__main__":
    rows=inspect(Path(__file__).resolve().parents[1])
    # Commands intentionally omitted from the public job summary.
    print(json.dumps([{**r,"jobs":[{"name":j["name"],"guard":j["guard"]} for j in r["jobs"]]} for r in rows],ensure_ascii=False))
