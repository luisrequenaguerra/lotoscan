from pathlib import Path
from copy import deepcopy
from tempfile import TemporaryDirectory
from actualizar_resultados_130 import update
import json
from proteger_historico import losses, TABLES, FIELDS, self_test

CASES = {"BONO":"1330001332","LAPR":"1330004143","EMIL":"1329902095",
         "EDMS":"1329814095","ELGR":"1329405047","LOTU":"1329403073",
         "QUPL":"1329408073","LAQU":"1329706069","QGOL":"1329707079"}

def main():
    self_test()
    count = 0
    for game, draw in CASES.items():
        path = Path("datos/lotoscan/historico_oficial") / game / draw / "actual.json"
        old = json.loads(path.read_text(encoding="utf-8"))
        assert not losses(old, deepcopy(old)), (game, "identico")
        count += 1
        for field in FIELDS + TABLES:
            if not old.get(field):
                continue
            new = deepcopy(old)
            del new[field]
            assert losses(old, new), (game, field)
            count += 1
        for field in TABLES:
            if not isinstance(old.get(field), list) or not old[field]:
                continue
            new = deepcopy(old)
            new[field].pop()
            assert losses(old,new), (game,field,"categoria")
            count += 1
            for key in ("ganadores","premio"):
                new = deepcopy(old)
                del new[field][0][key]
                assert losses(old,new), (game,field,key)
                count += 1
        new = deepcopy(old)
        new["combinacion"] = new["combinacion"].split(" - ")[0]
        assert losses(old,new), (game,"combinacion truncada")
        count += 1
        for field in ("joker","millon","elige8"):
            if isinstance(old.get(field),dict):
                for key in ("combinacion","relsorteoid_asociado"):
                    if old[field].get(key):
                        new = deepcopy(old)
                        del new[field][key]
                        assert losses(old,new), (game,field,key)
                        count += 1
        if old.get("partidos"):
            new = deepcopy(old)
            new["partidos"].pop()
            assert losses(old,new), (game,"partido eliminado")
            count += 1
            new = deepcopy(old)
            del new["partidos"][0]["marcador"]
            assert losses(old,new), (game,"marcador eliminado")
            count += 1
        with TemporaryDirectory() as tmp:
            history = Path(tmp)
            current = history / game / draw / "actual.json"
            partial = deepcopy(old)
            del partial["escrutinio"]
            assert update(history,game,partial)[0] == "nuevo"
            assert update(history,game,old)[0] == "revisado"
            original = current.read_bytes()
            action,digest = update(history,game,partial)
            assert action == "protegido"
            assert current.read_bytes() == original
            assert json.loads((current.parent/"revisiones"/(digest+".json")).read_text()) == partial
            assert update(history,game,old)[0] == "sin_cambios"
            corrected = deepcopy(old)
            corrected["escrutinio"][0]["ganadores"] = "2"
            assert update(history,game,corrected)[0] == "revisado"
            assert json.loads(current.read_text()) == corrected
            count += 8
        print(game, "PASS")
    print("TOTAL", count)

if __name__ == "__main__":
    main()
