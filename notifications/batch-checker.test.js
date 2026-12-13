'use strict';
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
const {createBatchChecker}=require('./batch-checker.js');
function runIntegrationTests(deps,snapshot){
 const {wallet,createPrizeEngine,createWalletService,policy}=deps;
 const engine=createPrizeEngine(snapshot),svc=createWalletService(wallet,engine);
 const list=Object.entries(snapshot.games).map(([code,rows])=>{const d=Object.values(rows).at(-1),v=d.result;const base={date:d.draw.date,number:v.numbers};switch(code){case "BONO":return {...base,game:"bonoloto",entries:[v.numbers,[1,3,7,9,11,13]],extra:v.reintegro};case "EMIL":return {...base,game:"euromillones",extra:v.stars,elMillon:"AAA00000"};case "LAPR":return {...base,game:"primitiva",extra:v.reintegro,joker:v.joker.combinacion};case "ELGR":return {...base,game:"gordo",extra:v.key_number};case "EDMS":return {...base,game:"eurodreams",extra:v.dream};case "LAQU":return {...base,game:"quiniela",number:v.quiniela_signs.join(""),entries:[v.quiniela_signs.join(""),"11111111111111"],extra:v.pleno_15.split("").join("-")};case "QGOL":return {...base,game:"quinigol",number:v.quinigol_scores.map(x=>x.split("").join("-")).join(",")};case "LOTU":return {...base,game:"lototurf",horse:v.complementary,reintegro:v.reintegro};case "QUPL":return {...base,game:"quintuple",number:[...v.races,v.second_fifth_race]};default:throw Error(code)}});
 const [date,national]=Object.entries(snapshot.national)[0];
 list.push({game:"loteria_nacional",date,number:String(national.primerPremio.decimo).padStart(5,"0")});
 const records=list.map(t=>{
  const a=svc.adaptLegacy(t);
  if(!a.ready)throw Error(t.game+': '+a.message);
  return svc.make({id:"synthetic-"+t.game,receipt:a.receipt,origin:"manual",createdAt:"2026-12-13T00:00:00Z"});
 });
 const checker=createBatchChecker(deps,snapshot), out=checker.check(records);
 function assert(ok,message){if(!ok)throw Error(message)}
 const expected=records.map(record=>policy.classifyCheck(svc.checkRecord(record),engine.dates(record.receipt)));
 for(let i=0;i<out.length;i++){
  assert(out[i].state===expected[i],records[i].receipt.game+' parity');
  assert(Object.keys(out[i]).sort().join(',')==='id,state','private fields leaked');
 }
 const empty=createBatchChecker(deps,{games:{},national:{}});
 assert(empty.check(records).every(r=>r.state===null),'missing data');
 const first=records[0];
 assert(checker.check([{...first,drawDates:['2000-01-01']}])[0].state===null,'calendar mismatch');
 assert(checker.check([{...first,kind:'legacy'}])[0].state===null,'legacy blocked');
 let duplicate=false;try{checker.check([first,first])}catch{duplicate=true}
 assert(duplicate,'duplicate blocked');
 let oversized=false;try{checker.check(Array.from({length:101},(_,i)=>({...first,id:String(i)})))}catch{oversized=true}
 assert(oversized,'oversized blocked');
 return {games:out.map((x,i)=>({game:records[i].receipt.game,state:x.state})),checks:out.length*2+5};
}
const row=read('resultados/lnac/manifest.json').draws[0];
const snapshot={games:read('resultados/selae-interfaz.json').games,hipica:read('resultados/hipica-complementaria.json'),national:{[row.date]:read(row.file)}};
const deps={wallet:require('../integration/wallet-v1.js'),...require('../integration/prize-engine.js'),...require('../integration/wallet-service.js'),policy:require('./policy.js')};
console.log(JSON.stringify(runIntegrationTests(deps,snapshot),null,2));
