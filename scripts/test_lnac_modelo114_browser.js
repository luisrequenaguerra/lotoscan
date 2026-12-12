'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {prepare114}=require('./lnac_modelo114');
const html=fs.readFileSync('index.html','utf8');
const start=html.indexOf('const NationalEngine=(()=>{');
const end=html.indexOf('return {calc:calcLNAC066,register:registerLNAC066};})();',start);
assert(start>=0&&end>start);
const source=html.slice(start,end)+'return {calc:calcLNAC066,register:registerLNAC066};})();';
const engine=vm.runInNewContext(source+'\nNationalEngine',{console});
const historical=JSON.parse(fs.readFileSync('resultados/lnac/extra113_2026-01-06.json'));
const d={...historical,modelDraw:114,drawIdSorteo:'1333909001',fechaSorteo:'2027-01-06T12:00:00.000Z'};
delete d.urlListadoOficial;
delete d.lotoscan;
assert.throws(()=>engine.register(d));
assert.throws(()=>engine.calc(d,'06703'));
d.lotoscan={complete:true,publicationBlocked:false,officialContrast:{matched:true,policy:'lnac114_json_v1',id:d.drawIdSorteo,date:'2027-01-06',extractionCountsAndAmountsCrossChecked:true,principalAmountsCrossChecked:true}};
assert.equal(engine.register(d),'2027-01-06');
for(const changed of [{policy:undefined},{principalAmountsCrossChecked:false},{extractionCountsAndAmountsCrossChecked:false},{id:'9999999999'},{date:'2027-01-07'},{matched:false}])assert.throws(()=>engine.register({...d,lotoscan:{...d.lotoscan,officialContrast:{...d.lotoscan.officialContrast,...changed}}}));
const calc=prepare114(d);
for(let i=0;i<100000;i++){
  const n=String(i).padStart(5,'0'),v=engine.calc(d,n,null,null),ref=calc(n);
  assert.equal(Math.round(v.amount*100),ref.cents,n);
  assert.equal(v.components.length,ref.hits.length,n);
  for(const p of v.components)assert(typeof p.label==='string'&&p.label.length>0,n);
}
assert.equal(engine.register(historical),'2026-01-06');
const n=d.tercerosPremios[0].decimo;
const approx=String(Number(n)+1).padStart(5,'0');
assert(engine.calc(d,approx).components.some(x=>x.label==='Aproximación al tercer premio'&&x.amount===310));
console.log('MODEL_114_BROWSER_OK: 100000 parity checks, certification gate, third approximation, historical 113 retained');

const {createPrizeEngine}=require('../integration/prize-engine');
const {receipt}=require('./test_lnac_current_engine');
const wallet=createPrizeEngine({national:{'2027-01-06':d,'2026-01-06':historical}});
const date='2027-01-06';
for(const num of [d.primerPremio.decimo,d.segundoPremio.decimo,d.tercerosPremios[0].decimo,approx,'00000','99999','18290','01829','06702']){
 const result=wallet.check(receipt(date,num));
 const expected=calc(num).cents;
 assert.equal(result.state,expected?'won':'lost',num);
 assert.equal(Math.round(result.prize*100),expected,num);
}
const multi=wallet.check(receipt(date,approx,null,null,3));
assert.equal(Math.round(multi.prize*100),3*calc(approx).cents);
assert.equal(wallet.price(receipt(date,approx,null,null,3)).cents,6000);
const missing={...d,lotoscan:{...d.lotoscan,publicationBlocked:true}};
assert.equal(createPrizeEngine({national:{[date]:missing}}).check(receipt(date,approx)).state,'pending');
assert.equal(wallet.check({...receipt(date,approx),drawCode:'999'}).state,'pending');
const repeated=JSON.parse(JSON.stringify(d));
repeated.extraccionesDeCuatroCifras[1]={...repeated.extraccionesDeCuatroCifras[0]};
const repeatedNum='0'+repeated.extraccionesDeCuatroCifras[0].decimo;
const repeatedRef=prepare114(repeated)(repeatedNum);
assert.equal(repeatedRef.hits.filter(x=>x.category==='extraccionesDeCuatroCifras').length,2);
assert.equal(Math.round(engine.calc(repeated,repeatedNum).amount*100),repeatedRef.cents);
assert.equal(Math.round(createPrizeEngine({national:{[date]:repeated}}).check(receipt(date,repeatedNum)).prize*100),repeatedRef.cents);
console.log('MODEL_114_WALLET_OK: real stored-ticket engine, multi-decimo, gross prize, tariff and fail-closed');
