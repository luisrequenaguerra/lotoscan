const assert=require('node:assert/strict');
const {national,receipt,wallet}=require('./test_lnac_current_engine');
for(const [date,d] of Object.entries(national)){
 const result=wallet.check(receipt(date,d.primerPremio.decimo,1,1));
 assert.equal(result.state,'won',date+JSON.stringify(result));
}
for(const [number,series,fraction,state,prize] of [['77265',4,10,'won',15000000],['77265',1,1,'won',130000],['77265',null,null,'pending',null],['00000',null,null,'lost',0],['00996',null,null,'won',150]]){
 const result=wallet.check(receipt('2026-10-12',number,series,fraction));
 assert.equal(result.state,state,JSON.stringify(result));
 if(prize!==null)assert.equal(result.prize,prize);
}
console.log('Current wallet integration: historical draws and model 82 special cases passed');
