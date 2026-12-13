'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {createBatchChecker}=require('./batch-checker.js');
const deps={wallet:require('../integration/wallet-v1.js'),...require('../integration/prize-engine.js'),...require('../integration/wallet-service.js'),policy:require('./policy.js')};
const games=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../resultados/selae-interfaz.json'),'utf8')).games;
const d=games.BONO['2026-12-12'],v=d.result;
const snapshot={games:{BONO:{[d.draw.date]:d}}};
const engine=deps.createPrizeEngine(snapshot),svc=deps.createWalletService(deps.wallet,engine);
const a=svc.adaptLegacy({game:'bonoloto',date:d.draw.date,number:v.numbers,entries:[v.numbers,[1,3,7,9,11,13]],extra:v.reintegro});
const record=svc.make({id:'fixture',receipt:a.receipt,origin:'manual',createdAt:'2026-12-13T00:00:00Z'});
function loadTest(checker,record,sizes){
 const results=[];
 for(const n of sizes){
  const start=Date.now();let complete=0;
  for(let offset=0;offset<n;offset+=100){
   const batch=Array.from({length:Math.min(100,n-offset)},(_,i)=>({...record,id:'test-'+(offset+i)}));
   const out=checker.check(batch);
   for(let i=0;i<out.length;i++){if(out[i].id!==batch[i].id||out[i].state!=='won')throw Error('Incorrect settlement');complete++}
  }
  results.push({n,complete,elapsedMs:Date.now()-start});
 }
 return results;
}
console.log(JSON.stringify(loadTest(createBatchChecker(deps,snapshot),record,[1000,10000,100000]),null,2));
