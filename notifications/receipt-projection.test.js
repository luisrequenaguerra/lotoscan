'use strict';
const fs=require('node:fs');
const path=require('node:path');
const read=p=>JSON.parse(fs.readFileSync(path.resolve(__dirname,'..',p),'utf8'));
const {createProjection}=require('./receipt-projection.js');
function makeFixtures(deps,snapshot){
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
 return records;
}
function runProjectionTests(deps,snapshot,makeFixtures,createProjection){
 const engine=deps.createPrizeEngine(snapshot),svc=deps.createWalletService(deps.wallet,engine),projection=createProjection(engine);
 const records=makeFixtures(deps,snapshot);
 const assert=(ok,message)=>{if(!ok)throw Error(message)};
 let checks=0;const games=[];
 for(const record of records){
  const polluted={...record,privateName:'never-send',receipt:{...record.receipt,rawQR:'never-send',evidence:{...record.receipt.evidence,privatePhoto:'never-send'},...(record.receipt.selections?{selections:record.receipt.selections.map(x=>({...x,photo:'never-send'}))}:{})}};
  const out=projection.project(polluted);
  assert(out,record.receipt.game+' projection');checks++;
  assert(!JSON.stringify(out).includes('never-send')&&!Object.hasOwn(out,'id')&&!Object.hasOwn(out,'price')&&!Object.hasOwn(out,'origin')&&!Object.hasOwn(out,'createdAt'),'metadata leak');checks++;
  const original=svc.checkRecord(record),remote=svc.checkRecord({...out,id:'remote-synthetic'});
  const summarize=x=>({state:x.state,prize:x.prize,periodic:x.periodic,days:x.days?.map(d=>({date:d.date,state:d.state,prize:d.prize,periodic:d.periodic}))});
  assert(JSON.stringify(summarize(original))===JSON.stringify(summarize(remote)),record.receipt.game+' settlement mismatch');checks++;
  games.push({game:record.receipt.game,state:remote.state});
 }
 const first=records[0];
 for(const invalid of [{...first,kind:'legacy'},{...first,drawDates:['2000-01-01']},{...first,receipt:{...first.receipt,game:'__proto__'}},{...first,receipt:{...first.receipt,drawDate:'bad'}}]){
  assert(projection.project(invalid)===null,'invalid record accepted');checks++;
 }
 const em=records.find(r=>r.receipt.game==='euromillones');
 assert(projection.project({...em,receipt:{...em.receipt,complements:{elMillon:'private string'}}})===null,'invalid complement');checks++;
 return {checks,games};
}
const row=read('resultados/lnac/manifest.json').draws[0];
const snapshot={games:read('resultados/selae-interfaz.json').games,hipica:read('resultados/hipica-complementaria.json'),national:{[row.date]:read(row.file)}};
const deps={wallet:require('../integration/wallet-v1.js'),...require('../integration/prize-engine.js'),...require('../integration/wallet-service.js'),policy:require('./policy.js')};
console.log(JSON.stringify(runProjectionTests(deps,snapshot,makeFixtures,createProjection),null,2));
