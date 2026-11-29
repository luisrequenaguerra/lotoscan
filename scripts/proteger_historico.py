"""Política experimental, sin red. No modifica Lotería Nacional."""
TABLES = ("escrutinio", "escrutinio_joker", "escrutinio_millon",
          "escrutinioElige8", "escrutinio_lluvia")
FIELDS = ("combinacion", "joker", "millon", "elige8", "lluvia", "partidos")

def present(value):
    return value is not None and value != "" and value != [] and value != {}

def internal_losses(old, new, path):
    if not present(old):
        return []
    if not present(new):
        return [path]
    if isinstance(old, dict):
        if not isinstance(new, dict):
            return [path]
        return [issue for k,v in old.items()
                for issue in internal_losses(v,new.get(k),path+"."+k)]
    if isinstance(old, list):
        if not isinstance(new,list) or len(new)<len(old):
            return [path]
        return [issue for i,v in enumerate(old)
                for issue in internal_losses(v,new[i],path+"."+str(i))]
    if path.endswith("combinacion"):
        import re
        # Compare token structure, not winning values: official corrections remain possible.
        tokens = lambda v: re.findall(r"[A-Za-z]+|[0-9]+",str(v))
        if len(tokens(new)) < len(tokens(old)) or len(str(new).strip()) < len(str(old).strip()):
            return [path]
    return []

def losses(old, new):
    issues = []
    for field in ("game_id", "id_sorteo"):
        if old.get(field) != new.get(field):
            issues.append("identidad:" + field)
    if str(old.get("fecha_sorteo", ""))[:10] != str(new.get("fecha_sorteo", ""))[:10]:
        issues.append("identidad:fecha")
    for field in FIELDS:
        issues.extend(internal_losses(old.get(field),new.get(field),field))
    for field in TABLES:
        previous = old.get(field)
        if not isinstance(previous, list) or not previous:
            continue
        current = new.get(field)
        if not isinstance(current, list) or len(current) < len(previous):
            issues.append("tabla:" + field)
            continue
        for row in previous:
            if not isinstance(row, dict):
                continue
            identity = row.get("categoria", row.get("tipo"))
            matches = [r for r in current if isinstance(r, dict)
                       and r.get("categoria", r.get("tipo")) == identity]
            if identity is None or len(matches) != 1:
                issues.append("categoria:" + field)
                continue
            for key, value in row.items():
                if present(value) and not present(matches[0].get(key)):
                    issues.append("campo:" + field + ":" + key)
    return sorted(set(issues))

def self_test():
    from copy import deepcopy
    old = {"game_id":"LAPR","id_sorteo":"123456","fecha_sorteo":"2026-11-28",
           "combinacion":"01 02 03 04 05 06","joker":"1234567",
           "escrutinio":[{"categoria":1,"ganadores":"0","premio":"0"}],
           "escrutinio_joker":[{"categoria":1,"ganadores":"1","premio":"100"}]}
    assert not losses(old, deepcopy(old))
    for field in ("combinacion","joker","escrutinio","escrutinio_joker"):
        new = deepcopy(old)
        del new[field]
        assert losses(old,new), field
    new = deepcopy(old)
    del new["escrutinio"][0]["ganadores"]
    assert losses(old,new)
    new = deepcopy(old)
    new["escrutinio"][0]["ganadores"] = "2"
    assert not losses(old,new)
    assert not losses({"game_id":"LAPR","id_sorteo":"123456","fecha_sorteo":"2026-11-28"},old)
    print("PASS synthetic protection checks")

if __name__ == "__main__":
    self_test()
