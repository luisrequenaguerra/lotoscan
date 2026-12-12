'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {createPrizeEngine}=require('../integration/prize-engine');
const html=fs.readFileSync('index.html','utf8');
for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))new vm.Script(m[1]);
const start=html.indexOf('const NationalEngine=(()=>{');
const sentinel='return {calc:calcLNAC066,register:registerLNAC066};})();';
const end=html.indexOf(sentinel,start);
assert(start>=0&&end>start);
const engine=vm.runInNewContext(html.slice(start,end)+sentinel+'\nNationalEngine',{console});
const manifest=JSON.parse(fs.readFileSync('resultados/lnac/manifest.json'));
const national=Object.fromEntries(manifest.draws.map(x=>[x.date,JSON.parse(fs.readFileSync(x.file))]));
function receipt(date,number,series=null,fraction=null,quantity=1){
 return {game:'loteria_nacional',drawDate:date,drawCode:null,productId:null,drawCount:1,subscription:0,number,fractionCount:quantity,series,fractions:fraction==null?null:[fraction],amountCents:null};
}
const wallet=createPrizeEngine({national});
if(require.main===module){
 assert.equal(new Set(manifest.draws.map(x=>x.date)).size,manifest.draws.length);
 assert(manifest.draws.every(x=>x.date>='2026-01-01'||(x.date==='2025-12-22'&&x.file.endsWith('extra108_2025-12-22.json'))));
 for(const row of manifest.draws){
  const d=national[row.date];
  assert.equal(engine.register(d),row.date);
  if(d.modelDraw===108){assert.equal(d.lotoscan.complete,true);assert.equal(d.extraccionesDeCincoCifras.length,1794);}
  const v=wallet.check(receipt(row.date,d.primerPremio.decimo,1,1));
  assert.equal(v.state,'won',row.date+JSON.stringify(v));
  assert.equal(v.prize,engine.calc(d,d.primerPremio.decimo,1,1).amount,row.date);
  console.log('OK',row.date,d.modelDraw);
  if(d.modelDraw===113){
   const f=require('./lnac_modelo113').prepare113(d);
   let sum=0;
   for(let i=0;i<100000;i++){
    const n=String(i).padStart(5,'0'),a=f(n),b=engine.calc(d,n,null,null);
    assert.equal(Math.round(b.amount*100),a.cents,n);
    assert.deepEqual(JSON.parse(JSON.stringify(b.components)),a.hits.map(h=>({label:h.label,amount:h.cents/100})));
    sum+=a.cents;
   }
   assert.equal(sum,140000000);
  }
 }
 assert(national['2026-01-06']);
 console.log('CURRENT_HISTORICAL_WALLET_AND_BROWSER_OK',manifest.draws.length);
}
module.exports={engine,national,receipt,wallet};
