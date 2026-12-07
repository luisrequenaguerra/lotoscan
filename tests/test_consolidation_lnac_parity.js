'use strict';
// Compare the currently deployed legacy LNAC engine against the candidate
// that will replace it. The independent historic model tests remain in CI.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {createPrizeEngine}=require('../integration/prize-engine.js');
const html=fs.readFileSync('tests/fixtures/legacy-production-index.txt','utf8');
const source=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(x=>x[1]).join('\n');
function section(a,b){const i=source.indexOf(a),j=source.indexOf(b,i);assert(i>=0&&j>i,a);return source.slice(i,j);}
const ctx=vm.createContext({console});
vm.runInContext('const LNAC_DRAWS_066={};\n'+section('function calcLNAC82(','\nfor(const d of LNAC_FIXTURES_066)')+'\n'+section('function checkLNAC067(','async function importLNAC066('),ctx);
const manifest=JSON.parse(fs.readFileSync('resultados/lnac/manifest.json','utf8'));
const national=Object.fromEntries(manifest.draws.map(row=>[row.date,JSON.parse(fs.readFileSync(row.file,'utf8'))]));
const candidate=createPrizeEngine({national});
const receipt=(date,number,series,fraction,count=1)=>({game:'loteria_nacional',drawDate:date,drawCode:null,drawCount:1,subscription:0,modality:'simple',number,fractionCount:count,series,fractions:fraction===null?null:[fraction],amountCents:null});
let comparisons=0;const failures=[],models=new Map();
const cents=n=>Math.round(n*100);
const pad=n=>String((n+100000)%100000).padStart(5,'0');
function compare(date,number,series,fraction){
 ctx.ticket={date,number,series,fraction};
 const old=vm.runInContext('checkLNAC067(ticket)',ctx);
 const actual=candidate.check(receipt(date,number,series,fraction));
 comparisons++;
 if(old.state!==actual.state||['won','lost'].includes(old.state)&&cents(old.prize)!==cents(actual.prize))failures.push({date,number,series,fraction,old:{state:old.state,prize:old.prize},new:{state:actual.state,prize:actual.prize,message:actual.message}});
 if(['won','lost'].includes(actual.state))assert.equal(cents(actual.prize),actual.components.reduce((sum,c)=>sum+cents(c.amount),0));
 return actual;
}
for(const [date,d] of Object.entries(national)){
 ctx.d=d;assert.equal(vm.runInContext('registerLNAC066(d)',ctx),date);
 models.set(d.modelDraw,(models.get(d.modelDraw)||0)+1);
 const set=new Set(['00000','99999','01234','12345','54321']);
 for(const row of [d.primerPremio,d.segundoPremio,...(d.tercerosPremios||[]),...(d.cuartosPremios||[]),...(d.quintosPremios||[])]){
  if(/^\d{5}$/.test(String(row?.decimo))){const n=Number(row.decimo);for(const off of [-1,0,1])set.add(pad(n+off));}
 }
 // Exercise each listed ending and reintegro; sample Christmas pedrea
 // deterministically rather than recomputing its full 100000-number universe.
 for(const field of ['extraccionesDeCuatroCifras','extraccionesDeTresCifras','extraccionesDeDosCifras','reintegros']){
  for(const row of d[field]||[]){const ending=String(row.decimo??'');if(/^\d{1,4}$/.test(ending)){set.add(ending.padStart(5,'0'));set.add('98765'.slice(0,5-ending.length)+ending);}}
 }
 const pedrea=d.extraccionesDeCincoCifras||[];
 for(let i=0;i<pedrea.length;i+=Math.max(1,Math.floor(pedrea.length/20)))if(/^\d{5}$/.test(String(pedrea[i].decimo)))set.add(String(pedrea[i].decimo));
 for(let i=0;i<32;i++)set.add(pad(7919*i+Number(date.replaceAll('-',''))%100000));
 for(const number of set)compare(date,number,1,1);
 // Missing series/fraction must never turn a potentially special award into
 // a definite amount. Compare the first prize with both fields omitted.
 compare(date,String(d.primerPremio.decimo),null,null);
 if([82,105].includes(d.modelDraw)){
  // Scan all fractions of the special-winning series when the data includes it.
  const sp=d.premioEspecial;
  const series=Number(sp?.serie??sp?.series);
  if(Number.isInteger(series)&&series>0)for(let f=1;f<=10;f++)compare(date,String(d.primerPremio.decimo),series,f);
 }
 const unit=receipt(date,String(d.primerPremio.decimo),1,1);
 assert.equal(candidate.price(unit).cents,Math.round(d.precioDecimo*100),date+' official tariff');
 const wrong={...unit,drawCode:String((Number(String(d.drawIdSorteo).slice(-3))%999)+1).padStart(3,'0')};
 assert.equal(candidate.check(wrong).state,'pending',date+' conflicting draw ID');
}
assert.equal(candidate.check(receipt('2027-12-31','12345',1,1)).state,'pending');
console.log('LNAC parity: '+comparisons+' comparisons across '+Object.keys(national).length+' draws, models '+JSON.stringify([...models.entries()]));
if(failures.length)console.error('First mismatches:',JSON.stringify(failures.slice(0,12)));
assert.equal(failures.length,0,'legacy/candidate prize parity mismatches');
