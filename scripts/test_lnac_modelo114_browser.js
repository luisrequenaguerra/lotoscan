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
d.lotoscan={complete:true,publicationBlocked:false,officialContrast:{matched:true,officialList:{matched:true}}};
assert.equal(engine.register(d),'2027-01-06');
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
