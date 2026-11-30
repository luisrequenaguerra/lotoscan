"""Strict structural Bonoloto validation, with explicit rejection reasons."""
from decimal import Decimal, InvalidOperation
import re
def validate_bono(n):
    v=n['result']; nums=v['numbers']; errors=list(n['issues'])
    if len(nums)!=6 or len(set(nums))!=6 or any(type(x)!=int or not 1<=x<=49 for x in nums):errors.append('numeros_invalidos')
    c=v['complementary']; r=v['reintegro']
    if type(c)!=int or not 1<=c<=49 or c in nums:errors.append('complementario_invalido')
    if type(r)!=int or not 0<=r<=9:errors.append('reintegro_invalido')
    rows=n['prizes']
    if len(rows)!=6 or {x['category_code'] for x in rows}!={1,2,3,4,5,6}:errors.append('categorias_incompletas_o_duplicadas')
    for x in rows:
        try:
            a=Decimal(x['amount_eur'])
            if not a.is_finite() or a<0:raise ValueError()
            if not re.fullmatch(r'[0-9]+',str(x['winners'])):raise ValueError()
            if x['product']!='BONO':raise ValueError()
        except (InvalidOperation,TypeError,ValueError):errors.append('escrutinio_invalido:'+str(x['category_code']))
    return errors
