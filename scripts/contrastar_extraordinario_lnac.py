"""Cross-check official endpoints; never publishes."""
import json,re,time
from decimal import Decimal
from pathlib import Path
from descubrir_calendario_lnac import metadata
from actualizar_resultados_130 import BASE,fetch

def require(condition,field):
    if not condition:raise ValueError('Contraste fecha2: '+field)

def number(x):
    s=str(x)
    require(bool(re.fullmatch(r'[0-9]{1,5}',s)),'numero')
    return s.zfill(5)

def contrast(d,rows):
    m=metadata(d)
    require(m['kind']=='extraordinario','modelo')
    require(isinstance(rows,list),'respuesta')
    matches=[x for x in rows if str(x.get('id_sorteo'))==m['id']]
    require(len(matches)==1,'identificador')
    f=matches[0]
    require(f.get('game_id')=='LNAC' and f['fecha_sorteo'][:10]==m['date'],'fecha/juego')
    require(' '.join(f['nombre'].split())==m['name'],'nombre')
    require(Decimal(str(f['tenthPrice']))==Decimal(str(m['price'])),'precio')
    c=f['combinacion']
    for key,p in [('primer_premio',d['primerPremio']),('Segundo_premio',d['segundoPremio'])]+([('Tercer_premio',d['tercerosPremios'][0])] if d.get('tercerosPremios') else []):
        require(number(c[key])==number(p['decimo']),key)
    require(sorted(map(str,f['reintegros']))==sorted(str(x['decimo']) for x in d['reintegros']),'reintegros')
    e=d.get('premioEspecial')
    if e:
        require(int(f['serie'])==int(e['serie']) and int(f['fraccion'])==int(e['fraccion']),'serie/fraccion')
        require([Decimal(x['premio'])*100 for x in f['escrutinio'] if x['tipo']=='Premio Especial']==[Decimal(str(e['premio']))],'premio especial')
    else:require(f.get('serie') is None and f.get('fraccion') is None,'premio especial inesperado')
    for key,n in [('extraccionesDeCincoCifras',5),('extraccionesDeCuatroCifras',4),('extraccionesDeTresCifras',3),('extraccionesDeDosCifras',2)]:
        actual=sorted(Decimal(str(x['prize'])) for x in d.get(key,[]))
        official=sorted(Decimal(x['premio'])*100 for x in f['escrutinio'] if x['tipo']==f'Extracción de {n} cifras')
        require(actual==official,key)
    proof={'source':'SELAE fecha2','id':m['id'],'date':m['date'],'matched':True}
    if m['model']==114:
        # fecha2 independently confirms the main numbers and reintegro digits.
        # Its known extraction rows carry category/amount, not suffix digits.
        # The latter are supplied by resultados2 and verified by the full motor.
        for label,p in [('Primer Premio',d['primerPremio']),('Segundo Premio',d['segundoPremio']),('Tercer Premio',d['tercerosPremios'][0])]:
            amounts=[Decimal(str(x['premio']))*100 for x in f['escrutinio'] if str(x['tipo']).casefold()==label.casefold()]
            require(amounts==[Decimal(str(p['prize']))],label+' importe')
        require([Decimal(str(x['premio']))*100 for x in f['escrutinio'] if str(x['tipo']).casefold()=='reintegro']==[Decimal(2000)],'reintegro importe')
        proof.update(policy='lnac114_json_v1',primarySource='SELAE resultados2',
                     extractionDigitsSource='resultados2',extractionDigitsCrossChecked=False,
                     extractionCountsAndAmountsCrossChecked=True,principalAmountsCrossChecked=True)
    return proof

def main():
    for model in (82,101,105,112,113):
        p=sorted(Path('resultados/lnac').glob(f'extra{model}_2026-*.json'))[-1]
        d=json.loads(p.read_text())
        raw,net=fetch(BASE+'fecha2?game_id=LNAC&fecha_sorteo='+metadata(d)['date'].replace('-',''),retries=0)
        require(bool(raw),str(net))
        rows=json.loads(raw)
        print(contrast(d,rows),flush=True)
        from copy import deepcopy
        bad=deepcopy(rows)
        bad[0]['combinacion']['primer_premio']='99999' if number(d['primerPremio']['decimo'])!='99999' else '00000'
        try:contrast(d,bad)
        except ValueError:pass
        else:raise AssertionError('Contradicción admitida')
        time.sleep(8)
if __name__=='__main__':main()
