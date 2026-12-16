"""Attach teams only from the original verified diagnostic artifact; no HTTP."""
import json, hashlib, sys
from pathlib import Path
from calendario_deportivo import ordered_teams
from calendario_variable import validate
def enrich(path, evidence):
    data=json.loads(path.read_text())
    rows=[r for r in data['jornadas'] if r.get('fuente')=='fechav3' and r.get('sha256_fuente')]
    assert len(rows)==5
    for r in rows:
        day=r['fecha_sorteo']; game=r['game_id']
        raw=(evidence/(game+'-'+day+'.json')).read_bytes()
        if hashlib.sha256(raw).hexdigest()!=r['sha256_fuente']:raise ValueError('hash distinto')
        x,=json.loads(raw)
        if not (x['game_id']==game and str(x['id_sorteo'])==r['id_sorteo'] and int(x['jornada'])==r['jornada'] and x['temporada']==r['temporada'] and x['fecha_sorteo'][:10]==day):raise ValueError('identidad distinta')
        r['equipos']=ordered_teams(x['partidos'],game)
        assert len(r['equipos'])==r['partidos']
        print(game,r['jornada'],len(r['equipos']),'equipos verificados')
    validate(data['jornadas'])
    path.write_text(json.dumps(data,ensure_ascii=False,indent=2,sort_keys=True)+'\n')
if __name__=='__main__':enrich(Path(sys.argv[1]),Path(sys.argv[2]))
