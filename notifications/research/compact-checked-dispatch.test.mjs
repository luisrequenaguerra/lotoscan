import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {createCrypto} from '../server/crypto.mjs';
import {createCompactSnapshot} from './compact-snapshot.mjs';
import {schema,createCompactDrawStore} from './compact-draw-store.mjs';
import {createCheckedDispatch} from './compact-checked-dispatch.mjs';
const date='2026-12-22',draw='LNAC:'+date,now=1800000000,id=n=>n.toString(16).padStart(32,'0');
const official=JSON.parse(readFileSync(new URL('../../resultados/lnac/extra108_2026-12-22.json',import.meta.url),'utf8'));
assert.equal(official.lotoscan.complete,true);
const cipher=createCrypto(webcrypto,new Map([['lab1',webcrypto.getRandomValues(new Uint8Array(32))]]),'lab1'),snapshot=createCompactSnapshot({cipher});
const evaluate=snapshot.evaluator({games:{},national:{[date]:official}}),incomplete=snapshot.evaluator({games:{},national:{}});
const nums=[official.primerPremio.decimo,official.segundoPremio.decimo,official.extraccionesDeCincoCifras[0].decimo,'12345','98765'];
const member=(n,i)=>({ticketId:'receipt:lab-'+i,revision:i+1,record:{kind:'receipt',schemaVersion:1,drawDates:[date],receipt:{game:'loteria_nacional',drawDate:date,drawCode:String(official.drawIdSorteo).slice(-3),drawCount:1,subscription:0,modality:'simple',amountCents:2000,number:n,fractionCount:1,series:null,fractions:null,productId:null,printed:false}}});
const members=nums.map(member);
function setup(){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');db.exec(schema);
 let statements=0;const cache=new Map(),get=s=>{if(!cache.has(s))cache.set(s,db.prepare(s));return cache.get(s)};
 const adapter={prepare(s){return {bind:(...args)=>({all:async()=>{statements++;return {success:true,results:get(s).all(...args)}},first:async()=>{statements++;return get(s).get(...args)??null}})}}};
 return {db,store:createCompactDrawStore(adapter),measure:()=>({statements,rows:db.prepare('SELECT total_changes() n').get().n})};
}
{
 const {db,store}=setup(),a=id(1),b=id(2);let sequence=100,network=0;
 const deps={store,snapshot,evaluate,nowSeconds:()=>now,randomToken:()=>id(++sequence),send:async(job,beforeSend)=>{if(!await beforeSend())return {outcome:'not_authorized'};network++;return {outcome:'accepted'}}};
 const worker=createCheckedDispatch(deps);
 await store.publish(draw,1,true);
 await store.register(draw,a,1,await snapshot.seal(a,draw,1,members));
 let row=(await store.candidates(draw))[0];
 assert.equal(await createCheckedDispatch({...deps,evaluate:incomplete}).process(draw,row),'pending');assert.equal(network,0);
 await assert.rejects(createCheckedDispatch({...deps,evaluate:m=>evaluate(m).reverse()}).process(draw,row));
 await store.register(draw,a,2,await snapshot.seal(a,draw,2,members));
 assert.equal(await worker.process(draw,row),'stale');assert.equal(network,0);
 row=(await store.candidates(draw))[0];
 await store.publish(draw,2,true);
 assert.equal(await worker.process(draw,row),'stale');
 row=(await store.candidates(draw))[0];
 const raced=await Promise.all([worker.process(draw,row),worker.process(draw,row)]);
 assert.deepEqual(raced.sort(),['sent','stale']);assert.equal(network,1);
 assert.equal(await worker.process(draw,row),'stale');assert.equal(network,1);
 await store.register(draw,b,1,await snapshot.seal(b,draw,1,members));
 row=(await store.candidates(draw))[0];
 // Revoke between durable reservation and the final pre-transport fence.
 const revokingStore={...store,reserveChecked:async(...args)=>{const job=await store.reserveChecked(...args);await store.revoke(draw,b,1);return job}};
 assert.equal(await createCheckedDispatch({...deps,store:revokingStore}).process(draw,row),'unconfirmed');assert.equal(network,1);
 const c=id(3);await store.register(draw,c,1,await snapshot.seal(c,draw,1,members));
 row=(await store.candidates(draw))[0];
 const correctingStore={...store,reserveChecked:async(...args)=>{const job=await store.reserveChecked(...args);await store.publish(draw,3,true);return job}};
 assert.equal(await createCheckedDispatch({...deps,store:correctingStore}).process(draw,row),'not_authorized');assert.equal(network,1);
 assert.equal((await store.candidates(draw))[0].epoch,3);
 row=(await store.candidates(draw))[0];
 assert.equal(await createCheckedDispatch({...deps,send:async(job,beforeSend)=>{assert.equal(await beforeSend(),true);network++;throw Error('ambiguous synthetic transport')}}).process(draw,row),'stopped');
 assert.equal(await worker.process(draw,row),'stale');assert.equal(network,2);
 assert.equal(db.prepare('SELECT count(*) n FROM lab_owner_draw WHERE cipher IS NOT NULL').get().n,0);
 db.close();
}
// Explicit 429 recovery, separate owners, stale retry after edits, and
// correction before the actual transport fence. All network calls synthetic.
{
 const {db,store}=setup(),a=id(1),b=id(2);let clock=now,seq=500;
 const seen=[],deps={store,snapshot,evaluate,nowSeconds:()=>clock,randomToken:()=>id(++seq)};
 await store.publish(draw,1,true);
 for(const owner of [a,b])await store.register(draw,owner,1,await snapshot.seal(owner,draw,1,members));
 let row=(await store.candidates(draw,'',10,clock))[0];
 const rate=createCheckedDispatch({...deps,send:async(job,fence)=>{
  assert.equal(await fence(),true);assert.equal(await fence(),false);seen.push(job.owner);
  return {outcome:'transient',status:429,retryAfterSeconds:90};
 }});
 assert.equal(await rate.process(draw,row),'retry');
 assert.deepEqual((await store.candidates(draw,'',10,clock)).map(r=>r.owner),[b]);
 assert.equal(await rate.process(draw,row),'stale');
 const good=createCheckedDispatch({...deps,send:async(job,fence)=>{assert.equal(await fence(),true);seen.push(job.owner);return {outcome:'accepted'}}});
 assert.equal(await good.process(draw,(await store.candidates(draw,'',10,clock))[0]),'sent');
 clock+=89;assert.deepEqual(await store.candidates(draw,'',10,clock),[]);
 clock++;row=(await store.candidates(draw,'',10,clock))[0];assert.equal(row.owner,a);
 assert.equal(await good.process(draw,row),'sent');
 assert.deepEqual(seen,[a,b,a]);
 const c=id(3);await store.register(draw,c,1,await snapshot.seal(c,draw,1,members));
 for(let attempt=1;attempt<=4;attempt++){
  row=(await store.candidates(draw,'',10,clock))[0];assert.equal(row.owner,c);
  assert.equal(await rate.process(draw,row),attempt<4?'retry':'stopped');
  if(attempt<4)clock+=Math.max(90,60*2**(attempt-1));
 }
 assert.deepEqual(await store.candidates(draw,'',10,clock),[]);
 const d=id(4);await store.register(draw,d,1,await snapshot.seal(d,draw,1,members));
 row=(await store.candidates(draw,'',10,clock))[0];assert.equal(await rate.process(draw,row),'retry');
 await store.register(draw,d,2,await snapshot.seal(d,draw,2,members));
 assert.equal(await good.process(draw,row),'stale');
 row=(await store.candidates(draw,'',10,clock))[0];assert.equal(row.revision,2);
 const corrected=createCheckedDispatch({...deps,send:async(job,fence)=>{
  await store.publish(draw,2,true);
  assert.equal(await fence(),false);
  return {outcome:'not_authorized'};
 }});
 assert.equal(await corrected.process(draw,row),'not_authorized');
 row=(await store.candidates(draw,'',10,clock))[0];assert.equal(row.epoch,2);
 assert.equal(await good.process(draw,row),'sent');
 assert.equal(db.prepare('SELECT count(*) n FROM lab_owner_draw WHERE cipher IS NOT NULL').get().n,0);
 db.close();
 console.log('Compact retry lab: explicit 429 backoff, max four attempts, isolated owner, edited revision, one-use transport fence and correction passed');
}
const size=Number(process.argv[2]||100);
assert.ok([100,1000,10000,40000].includes(size));
const {db,store,measure}=setup();await store.publish(draw,1,true);
const start=performance.now();let bytes=0;
for(let i=1;i<=size;i++){
 const owner=id(i),sealed=await snapshot.seal(owner,draw,1,members);bytes+=Buffer.byteLength(sealed);assert.equal(await store.register(draw,owner,1,sealed),true);
}
const registered=measure(),regMs=performance.now()-start;
let sequence=size+1,after='',sent=0,pages=0,maxPageSQL=0;const seen=new Set();
const worker=createCheckedDispatch({store,snapshot,evaluate,nowSeconds:()=>now,randomToken:()=>id(++sequence),send:async({owner,ticketIds},beforeSend)=>{
 assert.equal(await beforeSend(),true);
 assert.equal(ticketIds.length,5);assert.deepEqual(ticketIds,members.map(m=>m.ticketId));assert.ok(!seen.has(owner),'duplicate send');seen.add(owner);return {outcome:'accepted'};
}});
while(true){
 const before=measure(),page=await store.candidates(draw,after,10);if(!page.length)break;
 for(const row of page){assert.equal(await worker.process(draw,row),'sent');sent++}
 maxPageSQL=Math.max(maxPageSQL,measure().statements-before.statements);pages++;after=page.at(-1).owner;
}
const end=measure();
assert.equal(sent,size);assert.equal(seen.size,size);
assert.equal(end.rows-registered.rows,2*size);
assert.equal(db.prepare("SELECT count(*) n FROM lab_owner_draw WHERE state='sent' AND cipher IS NULL").get().n,size);
assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
console.log('CHECKED_DISPATCH_BASELINE '+JSON.stringify({devices:size,tickets:size*5,notifications:sent,registrationRows:registered.rows-1,processingRows:end.rows-registered.rows,sqlStatements:end.statements-registered.statements,simulatedInvocations:pages,maxPageSQL,avgEnvelopeBytes:Math.round(bytes/size),registrationMs:Math.round(regMs),processingMs:Math.round(performance.now()-start-regMs),localTotalMs:Math.round(performance.now()-start)}));
console.log('Checked fast path: real Christmas engine + AES-GCM; incomplete, stale revision, correction, revoke, exclusive lease, ambiguous transport and no duplicate replay passed. Provider simulated.');
db.close();
