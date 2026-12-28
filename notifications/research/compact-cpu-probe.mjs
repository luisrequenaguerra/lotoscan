// LAB ONLY. Real receipt decryption and checker, isolated from SQL and push.
// Synthetic owners and ephemeral key; no live credentials or data.
import {createCrypto} from '../server/crypto.mjs';
import {createCrypto as createFastCrypto} from './compact-crypto-fast.mjs';
import {createCompactSnapshot} from './compact-snapshot.mjs';
import {createPassPolicy} from './compact-pass-policy.mjs';
import {games} from './compact-cpu-results.mjs';
const first='2026-11-19',last='2026-11-21',draw='BONO:'+last;
const keys=[first,last].map(x=>'LAPR:date:'+x),ticketId='receipt:lab-pass';
const passRecord={kind:'receipt',schemaVersion:1,drawDates:[first,last],receipt:{game:'primitiva',drawDate:first,drawCode:null,drawCount:2,subscription:1,modality:'simple',amountCents:null,combinationCount:1,selections:[{main:[1,2,3,4,5,6],extra:[]}],complements:{reintegro:2,joker:null}}};
const {numbers,reintegro}=games.BONO[last].result;
const ordinaryRecord={kind:'receipt',schemaVersion:1,drawDates:[last],receipt:{game:'bonoloto',drawDate:last,drawCode:null,drawCount:1,subscription:0,modality:'several',amountCents:null,combinationCount:2,selections:[{main:numbers,extra:[]},{main:[1,3,4,5,9,10],extra:[]}],complements:{reintegro},evidence:Object.fromEntries(['game','drawDate','modality','selections','complements.reintegro'].map(k=>[k,{source:'manual',state:'confirmed'}]))}};
const context=owner=>({installationId:owner,ticketId,revision:1,purpose:'receipt'});
const id=n=>n.toString(16).padStart(32,'0');
function kit(webcrypto,key,fast=false){
 if(!(key instanceof Uint8Array)||key.length!==32)throw Error('fixture key');
 const cipher=(fast?createFastCrypto:createCrypto)(webcrypto,new Map([['lab1',key]]),'lab1'),snapshot=createCompactSnapshot({cipher}),policy=createPassPolicy();
 return {cipher,snapshot,policy};
}
async function createCpuFixture(webcrypto,size){
 if(![6,18].includes(size))throw Error('fixed fixture size');
 const key=webcrypto.getRandomValues(new Uint8Array(32)),{cipher,snapshot,policy}=kit(webcrypto,key);
 const dep=policy.dependencies(passRecord);
 if(!dep||JSON.stringify(dep.keys)!==JSON.stringify(keys))throw Error('fixture dependencies');
 const owners=[];
 for(let i=0;i<size;i++){
  const owner=id(i+1),hasPass=i%4===3;
  const items=Array.from({length:hasPass?4:5},(_,j)=>({ticketId:'receipt:lab-bono-'+j,revision:1,record:ordinaryRecord}));
  const ordinary=await snapshot.seal(owner,draw,1,items);
  const pass=hasPass?await cipher.seal(dep.record,context(owner)):null;
  owners.push({owner,ordinary,pass});
 }
 return {key:[...key],owners};
}
async function verifyCpuFixture(webcrypto,fixture,{fast=false,reuseDates=false}={}){
 if(!fixture||!Array.isArray(fixture.key)||fixture.key.length!==32||fixture.key.some(x=>!Number.isInteger(x)||x<0||x>255)||!Array.isArray(fixture.owners)||![6,18].includes(fixture.owners.length))throw Error('fixture');
 const {cipher,snapshot,policy}=kit(webcrypto,Uint8Array.from(fixture.key),fast);
 const evaluate=snapshot.evaluator({games:{BONO:games.BONO}},{reuseDates});
 const epochs=new Map(keys.map(k=>[k,{epoch:1,ready:true}]));
 let ordinary=0,passes=0,won=0;
 const seen=new Set();
 for(let offset=0;offset<fixture.owners.length;offset+=6){
  const wave=fixture.owners.slice(offset,offset+6);
  const results=await Promise.all(wave.map(async ({owner,ordinary:envelope,pass})=>{
   const members=await snapshot.open(owner,draw,1,envelope);
   const checked=evaluate(members);
   if(checked.length!==(pass?4:5)||checked.some(x=>x.state!=='won'))throw Error('ordinary fixture check');
   if(pass){
    const record=await cipher.open(pass,context(owner));
    const result=policy.check({record,ticketId,revision:1,epochs,trustedSnapshot:{games}});
    if(result.state!=='ready'||result.resultState!=='won'||result.evidence.length!==2)throw Error('pass fixture check');
   }
   return {owner,ordinary:checked.length,passes:pass?1:0};
  }));
  for(const r of results){if(seen.has(r.owner))throw Error('duplicate fixture owner');seen.add(r.owner);ordinary+=r.ordinary;passes+=r.passes;won+=r.ordinary+r.passes;}
 }
 if(ordinary+passes!==fixture.owners.length*5)throw Error('fixture receipt count');
 return {owners:seen.size,tickets:ordinary+passes,ordinary,passes,won};
}
// Diagnostic only. Same encrypted envelopes, authenticated context, and
// JSON parsing as the full probe, but no projection/routing/prize engine.
async function decryptCpuFixture(webcrypto,fixture){
 if(!fixture||!Array.isArray(fixture.key)||fixture.key.length!==32||fixture.key.some(x=>!Number.isInteger(x)||x<0||x>255)||fixture.owners?.length!==6)throw Error('decrypt fixture');
 const cipher=createCrypto(webcrypto,new Map([['lab1',Uint8Array.from(fixture.key)]]),'lab1');
 const decoded=await Promise.all(fixture.owners.map(async ({owner,ordinary,pass})=>{
  const data=await cipher.open(ordinary,{installationId:owner,ticketId:'compact-lab-'+draw.replace(':','-'),revision:1,purpose:'receipt'});
  if(data?.v!==1||!Array.isArray(data.members)||data.members.length!==(pass?4:5))throw Error('decrypt ordinary shape');
  if(pass){
   const record=await cipher.open(pass,context(owner));
   if(record?.kind!=='receipt'||record.schemaVersion!==1)throw Error('decrypt pass shape');
  }
  return {owner,ordinary:data.members.length,passes:pass?1:0};
 }));
 const owners=new Set(decoded.map(r=>r.owner)).size;
 const ordinary=decoded.reduce((n,r)=>n+r.ordinary,0),passes=decoded.reduce((n,r)=>n+r.passes,0);
 if(owners!==6||ordinary!==29||passes!==1)throw Error('decrypt counts');
 return {owners,tickets:ordinary+passes,ordinary,passes,checked:0};
}
export {createCpuFixture,verifyCpuFixture,decryptCpuFixture};
