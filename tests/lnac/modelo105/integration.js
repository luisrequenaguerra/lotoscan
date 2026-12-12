const assert=require('node:assert/strict');
const {wallet,national,receipt}=require('../../../scripts/test_lnac_current_engine');
for(const [date,d] of Object.entries(national)){
 assert.equal(wallet.check(receipt(date,d.primerPremio.decimo,1,1)).state,'won',date);
}
const date='2026-07-04';
const check=(n,s,f)=>wallet.check(receipt(date,n,s,f));
assert.equal(check('70334',6,1).prize,20000000);
assert.equal(check('70334',6,2).prize,200000);
assert.equal(check('70334',6,null).state,'pending');
assert.equal(check('61957',6,null).prize,60000);
assert.equal(check('45794',6,null).prize,20020);
console.log('Current wallet model 105 special and ordinary checks passed');
