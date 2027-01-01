"""Conservative gate for scheduled variable draws; reuse existing normalization,
historical protection and export logic. Zero winners and zero prizes are valid.
"""
import re
from decimal import Decimal
from normalizar_resultados_selae import parse
from sondeo_nocturno_selectivo import complete
from actualizar_resultados_130 import update
from exportar_resultados_interfaz import build

EXPECTED={'LAQU':6,'QGOL':5,'LOTU':8,'QUPL':5}
def table_ok(rows,count):
    if len(rows)!=count:return False
    if {str(p['category_code']) for p in rows}!={str(i) for i in range(1,count+1)}:return False
    for p in rows:
        try:
            winners=str(p['winners']).replace('.','')
            amount=Decimal(p['amount_eur'])
            if not re.fullmatch(r'\d+',winners) or not amount.is_finite() or amount<0:return False
        except (ValueError,TypeError,ArithmeticError):return False
    return True

def valid(item,game):
    try:
        if game not in EXPECTED or item.get('game_id')!=game or not complete(item,game):return False
        n=parse(item);r=n['result']
        if not table_ok([p for p in n['prizes'] if p['product']==game],EXPECTED[game]):return False
        if game=='LAQU':
            return (len(r['quiniela_signs'])==14 and all(s in ('1','X','2') for s in r['quiniela_signs'])
                    and bool(re.fullmatch(r'[012M]{2}',r['pleno_15'] or ''))
                    and table_ok([p for p in n['prizes'] if p['product']=='ELIGE8'],1))
        if game=='QGOL':
            return len(r['quinigol_scores'])==6 and all(re.fullmatch(r'[012M]{2}',s) for s in r['quinigol_scores'])
        if game=='LOTU':
            return (not n['issues'] and len(r['numbers'])==len(set(r['numbers']))==6 and all(1<=x<=31 for x in r['numbers'])
                    and isinstance(r['complementary'],int) and 1<=r['complementary']<=12
                    and isinstance(r['reintegro'],int) and 0<=r['reintegro']<=9)
        return (len(r['races'])==5 and all(x>0 for x in r['races'])
                and isinstance(r.get('second_fifth_race'),int) and r['second_fifth_race']>0
                and r['second_fifth_race']!=r['races'][-1])
    except (ValueError,TypeError,KeyError,AttributeError,ArithmeticError):return False

def published(root,row):
    """Verify exact draw in exported interface AND corresponding complete raw history.
    Does not claim remote publication; caller must commit/export successfully."""
    import json
    from pathlib import Path
    root=Path(root);g=row['game_id'];ident=row['id_sorteo'];day=row['fecha_sorteo']
    try:
        raw=json.loads((root/'datos/lotoscan/historico_oficial'/g/ident/'actual.json').read_text())
        interface=json.loads((root/'resultados/selae-interfaz.json').read_text())
        draw=interface['games'][g][day]['draw']
        return valid(raw,g) and str(raw['id_sorteo'])==ident and str(raw['fecha_sorteo'])[:10]==day and draw['id_sorteo']==ident
    except (OSError,ValueError,TypeError,KeyError):return False
