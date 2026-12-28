import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createCrypto} from '../server/crypto.mjs';
import {createCompactSnapshot} from './compact-snapshot.mjs';
import {schema,createCompactDrawStore} from './compact-draw-store.mjs';
const date='2026-12-22',draw='LNAC:'+date,now=1800000000;
const official=JSON.parse(readFileSync(new URL('../../resultados/lnac/extra108_2026-12-22.json',import.meta.url),'utf8'));
assert.equal(official.lotoscan.complete,true);
assert.equal(official.modelDraw,108);
const cipher=createCrypto(webcrypto,new Map([['lab1',webcrypto.getRandomValues(new Uint8Array(32))]]),'lab1');
const snap=createCompactSnapshot({cipher}),evaluate=snap.evaluator({games:{},national:{[date]:official}}),noResults=snap.evaluator({games:{},national:{}});
const id=n=>n.toString(16).padStart(32,'0');
const numbers=[official.primerPremio.decimo,official.segundoPremio.decimo,official.extraccionesDeCincoCifras[0].decimo,'12345','98765'];
const member=(n,i)=>({ticketId:'receipt:lab-'+i,revision:i+1,record:{kind:'receipt',schemaVersion:1,drawDates:[date],receipt:{game:'loteria_nacional',drawDate:date,drawCode:String(official.drawIdSorteo).slice(-3),drawCount:1,subscription:0,modality:'simple',amountCents:2000,number:n,fractionCount:1,series:null,fractions:null,productId:null,printed:false}}});
const members=numbers.map(member),a=id(1),drawRevision=1;
const envelope=await snap.seal(a,draw,drawRevision,members);
assert.ok(!envelope.includes(members[0].ticketId));
const opened=await snap.open(a,draw,drawRevision,envelope);
assert.deepEqual(opened,members);
const checked=evaluate(opened);
assert.equal(checked.length,5);assert.ok(checked.every(x=>['won','lost','matched_unpaid'].includes(x.state)));
assert.equal(checked[0].state,'won');assert.equal(checked[1].state,'won');assert.equal(checked[2].state,'won');
assert.deepEqual(checked.map(({ticketId,revision})=>({ticketId,revision})),members.map(({ticketId,revision})=>({ticketId,revision})));
assert.ok(noResults(opened).every(x=>x.state===null));
const reuse=snap.evaluator({games:{},national:{[date]:official}},{reuseDates:true});
const reuseMissing=snap.evaluator({games:{},national:{}},{reuseDates:true});
assert.deepEqual(reuse(opened),checked);
assert.deepEqual(reuseMissing(opened),noResults(opened));
const malformed=structuredClone(opened);
malformed[0].record.drawDates=['2026-12-19'];
malformed[1].record.receipt.number='abcde';
malformed[2].record.drawDates=null;
malformed[3].record.schemaVersion=2;
malformed[4].record.receipt.drawCode='999';
assert.deepEqual(reuse(malformed),evaluate(malformed));
assert.equal(reuse(malformed)[0].state,null);
assert.equal(reuse(malformed)[1].state,null);
assert.equal(reuse(malformed)[3].state,null);
console.log('REUSE_DATES: equivalent prize states for Christmas, missing results, mismatched calendars and malformed receipts');

await assert.rejects(snap.open(id(2),draw,drawRevision,envelope));
await assert.rejects(snap.open(a,'LNAC:2026-12-19',drawRevision,envelope));
await assert.rejects(snap.open(a,draw,2,envelope));
const p=envelope.split('.');p[3]=(p[3][0]==='A'?'B':'A')+p[3].slice(1);await assert.rejects(snap.open(a,draw,1,p.join('.')));
await assert.rejects(snap.seal(a,draw,1,[members[0],members[0]]));
await assert.rejects(snap.seal(a,'LNAC:2026-12-19',1,members));
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');db.exec(schema);
const cache=new Map(),get=s=>{if(!cache.has(s))cache.set(s,db.prepare(s));return cache.get(s)};
const adapter={prepare(s){return {bind:(...args)=>({all:async()=>({success:true,results:get(s).all(...args)}),first:async()=>get(s).get(...args)??null})}}};
const store=createCompactDrawStore(adapter);assert.equal(await store.publish(draw,1,true),true);
const sizes=[100,1000];let offset=10;
for(const size of sizes){
 const start=performance.now(),before=db.prepare('SELECT total_changes() n').get().n;
 let bytes=0,prepared=0,sent=0,tickets=0;
 for(let i=0;i<size;i++){
  const owner=id(offset+i),sealed=await snap.seal(owner,draw,1,members);bytes+=Buffer.byteLength(sealed);
  assert.equal(await store.register(draw,owner,1,sealed),true);
 }
 const registered=db.prepare('SELECT total_changes() n').get().n,regMs=performance.now()-start;
 let cursor='';
 while(true){
  const rows=await store.candidates(draw,cursor,50);if(!rows.length)break;
  for(const row of rows){
   const items=await snap.open(row.owner,draw,row.revision,row.cipher),results=evaluate(items);
   assert.ok(results.every(x=>x.state!==null));tickets+=results.length;
   assert.equal(await store.prepare(draw,row.owner,row.revision,row.epoch,row.cipher),true);prepared++;
  }
  cursor=rows.at(-1).owner;
 }
 const prepMs=performance.now()-start-regMs;
 for(let i=0;i<size;i++){
  const owner=id(offset+i),lease=id(offset+i+100000);
  const job=await store.reserve(draw,owner,1,1,lease,now);
  assert.ok(job);assert.equal(await store.authorized(draw,owner,1,1,lease,now),true);
  // Synthetic acceptance only. Never call Apple from this laboratory.
  assert.equal(await store.settle(draw,owner,1,lease,now,'sent'),true);sent++;
 }
 assert.equal(prepared,size);assert.equal(sent,size);assert.equal(tickets,size*5);
 assert.equal(db.prepare('SELECT count(*) n FROM lab_owner_draw WHERE cipher IS NOT NULL').get().n,0);
 const total=db.prepare('SELECT total_changes() n').get().n;
 console.log('ENCRYPTED_ENGINE_BASELINE '+JSON.stringify({devices:size,tickets,notifications:sent,registrationRows:registered-before,processingRows:total-registered,avgEnvelopeBytes:Math.round(bytes/size),registrationMs:Math.round(regMs),realEngineAndDecryptMs:Math.round(prepMs),totalLocalMs:Math.round(performance.now()-start)}));
 offset+=size;
}
db.close();
console.log('Compact snapshot lab: actual 2026 Christmas repository artifact, real prize engine and AES-GCM; individual identities, wrong owner/date/revision, tampering, missing results and duplicate members tested; no real pushes.');
