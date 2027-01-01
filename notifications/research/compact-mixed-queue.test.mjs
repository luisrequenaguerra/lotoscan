import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {createCrypto} from '../server/crypto.mjs';
import {schema as compact,createCompactDrawStore} from './compact-draw-store.mjs';
import {schema as consent,purgeTrigger} from './compact-consent.mjs';
import {createPassPolicy} from './compact-pass-policy.mjs';
import {createPassDispatch} from './compact-pass-dispatch.mjs';
import {schema,createPassStore} from './compact-pass-store.mjs';
import {createCompactSnapshot} from './compact-snapshot.mjs';
import {schema as publications} from './compact-group-dispatch.mjs';
import {schema as routes} from './compact-pass-queue.mjs';
import {schema as mixedSchema,createMixedReserve,createMixedBatchReserve} from './compact-mixed-reserve.mjs';
import {createHybridReserve} from './compact-hybrid-reserve.mjs';
import {createMixedDispatch} from './compact-mixed-dispatch.mjs';
import {schema as queueSchema,hybridRecoverySchema,createMixedQueue} from './compact-mixed-queue.mjs';
import {schema as cohortSchema} from './compact-pass-cohort.mjs';
import {partitionOf,partitionSchema} from './compact-queue-partitions.mjs';
import {schema as quotaSchema,createQuotaGate} from './compact-quota-gate.mjs';
import {createPilotSender} from './compact-pilot-sender.mjs';
import {createPersonalSender} from '../server/personal-sender.mjs';
import {createVapid} from '../server/web-push.mjs';
const cohortDiscovery=process.argv.includes('--cohort');
const parallelOwners=process.argv.includes('--parallel')?2:1;
const batchMutations=process.argv.includes('--batch');
const hybridRecovery=process.argv.includes('--hybrid');
const batchDiscovery=process.argv.includes('--read-batch');
const batchQueueReads=process.argv.includes('--queue-read-batch');
if(batchDiscovery)assert.equal(batchMutations,true);
let batchCalls=0,fault=null;
let inFlight=0,peakInFlight=0;
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');db.exec(compact+consent+purgeTrigger+schema+publications+routes+mixedSchema+queueSchema+(cohortDiscovery?cohortSchema:'')+(hybridRecovery?hybridRecoverySchema:''));
// The hybrid consumer never uses the old per-draw expiry query. Test
// a single global expiry index on disposable SQLite only, not a migration.
if(process.argv.includes('--single-expiry')){
 assert.equal(hybridRecovery,true);
 db.exec('DROP INDEX lab_expired_work');
}
const cache=new Map(),get=s=>{if(!cache.has(s))cache.set(s,db.prepare(s));return cache.get(s)};
const adapter={
 prepare(s){return {bind:(...args)=>({execute:()=>({success:true,results:get(s).all(...args)}),all:async()=>({success:true,results:get(s).all(...args)}),first:async()=>get(s).get(...args)??null})}},
 async batch(statements){
  batchCalls++;
  const injected=fault?.call===batchCalls?fault.kind:null;
  db.exec('BEGIN');
  let results;
  try{
   results=statements.map((x,i)=>{
    const r=x.execute();
    if(injected==='rollback'&&i===0)throw Error('synthetic batch abort');
    return r;
   });
   db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error}
  if(injected==='lost-response')throw Error('synthetic lost batch response');
  return results;
 }
};
let clock=1800000000,seq=100;
const id=n=>n.toString(16).padStart(32,'0'),a=id(1),b=id(2),c=id(3),d=id(4),ticketId='receipt:lab-pass';
for(const owner of [a,b,c,d])db.prepare('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)').run(owner,'a'.repeat(64),'endpoint-'+owner,clock+86400);
const first='2026-11-19',last='2026-11-21',keys=[first,last].map(x=>'LAPR:date:'+x);
const record={kind:'receipt',schemaVersion:1,drawDates:[first,last],receipt:{game:'primitiva',drawDate:first,drawCode:null,drawCount:2,subscription:1,modality:'simple',amountCents:null,combinationCount:1,selections:[{main:[1,2,3,4,5,6],extra:[]}],complements:{reintegro:2,joker:null}}};
const games=JSON.parse(readFileSync(new URL('../../resultados/selae-interfaz.json',import.meta.url),'utf8')).games;
const policy=createPassPolicy(),draws=createCompactDrawStore(adapter),store=createPassStore({db:adapter,nowSeconds:()=>clock});
const cipher=createCrypto(webcrypto,new Map([['lab1',webcrypto.getRandomValues(new Uint8Array(32))]]),'lab1');
const context=(owner,revision)=>({installationId:owner,ticketId,revision,purpose:'receipt'});
async function put(owner,revision=1){
 const dep=policy.dependencies(record);assert.deepEqual(dep.keys,keys);
 assert.ok(await store.register({owner,ticketId,revision,keys:dep.keys,cipher:await cipher.seal(dep.record,context(owner,revision))}));
}
const epochs=()=>new Map(keys.map(k=>{const r=db.prepare('SELECT epoch,ready FROM lab_draw_epoch WHERE draw_key=?').get(k.replace(':date:',':'));return [k,{epoch:r.epoch,ready:!!r.ready}]}));
async function checked(owner){
 const row=await store.read(owner,ticketId);assert.ok(row);
 const opened=await cipher.open(row.cipher,context(owner,row.revision));
 return {row,plan:policy.check({record:opened,ticketId,revision:row.revision,epochs:epochs(),trustedSnapshot:{games}})};
}
const snapshot=createCompactSnapshot({cipher}),mixed=(hybridRecovery?createHybridReserve:batchMutations?createMixedBatchReserve:createMixedReserve)({db:adapter,nowSeconds:()=>clock});
const bono='BONO:'+last,ordinaryId='receipt:lab-bono',t=clock;
const numbers=games.BONO[last].result.numbers,reintegro=games.BONO[last].result.reintegro;
const ordinaryRecord={kind:'receipt',schemaVersion:1,drawDates:[last],receipt:{game:'bonoloto',drawDate:last,drawCode:null,drawCount:1,subscription:0,modality:'several',amountCents:null,combinationCount:2,selections:[{main:numbers,extra:[]},{main:[1,3,4,5,9,10],extra:[]}],complements:{reintegro},evidence:Object.fromEntries(['game','drawDate','modality','selections','complements.reintegro'].map(k=>[k,{source:'manual',state:'confirmed'}]))}};
const evaluate=snapshot.evaluator({games:{BONO:{[last]:games.BONO[last]}}});
async function publish(draw,epoch,ready,at){await draws.publish(draw,epoch,ready);db.prepare('INSERT INTO lab_group_publications VALUES(?,?,?) ON CONFLICT(draw_key) DO UPDATE SET epoch=excluded.epoch,published_at=excluded.published_at').run(draw,epoch,at)}
async function putOrdinary(owner,id=ordinaryId){
 const items=[{ticketId:id,revision:1,record:ordinaryRecord}];
 assert.equal(evaluate(items)[0].state,'won');
 assert.ok(await draws.register(bono,owner,1,await snapshot.seal(owner,bono,1,items)));
}

await publish('LAPR:'+first,1,true,t-86400);
await publish('LAPR:'+last,1,false,t+30);
await publish(bono,1,true,t);
for(const owner of [a,b,c,d]){await put(owner);await putOrdinary(owner)}
const received=[],attempts=new Map(),messages=[];
const worker=createMixedDispatch({db:adapter,batchDiscovery,store:draws,reservations:mixed,snapshot,cipher,policy,evaluateForDraw:async()=>evaluate,loadEvidence:async()=>({epochs:epochs(),trustedSnapshot:{games}}),nowSeconds:()=>clock,randomToken:()=>id(++seq),send:async(job,fence)=>{
 if(!await fence())return {outcome:'not_authorized'};
 inFlight++;peakInFlight=Math.max(peakInFlight,inFlight);
 await new Promise(resolve=>setTimeout(resolve,15));
 inFlight--;
 const n=(attempts.get(job.owner)||0)+1;attempts.set(job.owner,n);
 if(job.owner===b&&n===1)return {outcome:'transient',status:429,retryAfterSeconds:90};
 assert.ok(!received.some(x=>x.owner===job.owner&&x.ticketIds.some(id=>job.ticketIds.includes(id))));
 received.push(job);return {outcome:'accepted'};
}});
let failWake=false;
const queue=createMixedQueue({db:adapter,reservations:mixed,dispatch:worker,nowSeconds:()=>clock,enabled:true,maxOwners:2,cohortDiscovery,parallelOwners,batchMutations,hybridRecovery,batchQueueReads,sendWake:async(m,o)=>{
 if(failWake)throw Error('synthetic queue failure');
 assert.deepEqual(Object.keys(m).sort(),['createdAt','draw','type']);messages.push({message:m,due:clock+o.delaySeconds});
}});
if(batchQueueReads){
 fault={call:batchCalls+1,kind:'rollback'};
 assert.equal(await queue.start(bono),'fallback');
 fault=null;
 assert.equal(messages.length,0);
 assert.equal(received.length,0);
 assert.equal(db.prepare('SELECT count(*) n FROM lab_mixed_jobs').get().n,0);
 console.log('QUEUE_READ_BATCH_FAILURE: no wake or transport on failed discovery');
}
assert.equal(await queue.start('LAPR:'+first),'idle');
assert.equal(await queue.start(bono),'deferred');
clock=t+30;await publish('LAPR:'+last,1,true,t+30);
assert.equal(await queue.start('LAPR:'+last),'deferred');
db.prepare('UPDATE lab_installations SET enabled=0 WHERE id=?').run(d);
let cycles=0;
async function drain(){
 while(messages.length){
  messages.sort((a,b)=>a.due-b.due);const item=messages.shift();clock=item.due;
  const r=await queue.consume(item.message);
  assert.ok(['continued','deferred','drained'].includes(r.state),JSON.stringify(r));
  assert.ok(++cycles<30);
 }
}
await drain();
assert.equal(received.length,3);assert.equal(attempts.get(b),2);assert.equal(attempts.has(d),false);
assert.ok(received.every(x=>JSON.stringify(x.ticketIds)===JSON.stringify([ordinaryId,ticketId])));
assert.equal(db.prepare('SELECT count(*) n FROM lab_mixed_jobs').get().n,0);
assert.equal(db.prepare('SELECT count(*) n FROM lab_pass_routes').get().n,0);
for(const draw of [bono,'LAPR:'+first,'LAPR:'+last])assert.equal(await queue.start(draw),'idle');
const e=id(5),f=id(6);
for(const owner of [e,f]){db.prepare('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)').run(owner,'a'.repeat(64),'endpoint-'+owner,clock+86400);await put(owner);await putOrdinary(owner)}
const {row,plan}=await checked(e),ordinary=db.prepare('SELECT * FROM lab_owner_draw WHERE owner=?').get(e);
assert.ok(await mixed.reserve(e,[{draw:bono,revision:ordinary.revision,epoch:1,cipher:ordinary.cipher}],[{ticketId,revision:row.revision,cipher:row.cipher,evidence:plan.evidence}],id(++seq)));
failWake=true;assert.equal(await queue.start(bono),'fallback');failWake=false;
assert.equal(await queue.start(bono),'continued');await drain();
assert.equal(received.length,4);assert.equal(received.at(-1).owner,f);assert.equal(attempts.has(e),false);
assert.equal(db.prepare('SELECT state FROM lab_owner_draw WHERE owner=?').get(e).state,'stopped');
assert.equal(db.prepare('SELECT state FROM lab_pass WHERE owner=?').get(e).state,'stopped');
assert.equal(db.prepare('SELECT count(*) n FROM lab_mixed_jobs').get().n,0);
assert.equal(db.prepare('SELECT count(*) n FROM lab_pass_routes').get().n,0);
assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
assert.equal(peakInFlight,parallelOwners);
assert.equal(batchCalls>0,batchMutations);
console.log('MIXED_QUEUE_BATCH_CALLS '+batchCalls);
console.log('MIXED_QUEUE_PEAK '+peakInFlight);
console.log('MIXED_QUEUE mode='+ (cohortDiscovery?'cohort':'baseline')+' : common wake chains, 429, revoke, handoff, whole-job expiry and no duplicates; cycles='+cycles);
// Exercise the real mixed batch protocol through the dispatcher and
// consumer. A lost response is intentionally indistinguishable from an
// uncertain commit; never infer delivery from an exception.
if(batchMutations){
 const makePair=async start=>{
  const pair=[id(start),id(start+1)];
  for(const owner of pair){
   db.prepare('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)').run(owner,'a'.repeat(64),'endpoint-'+owner,clock+86400);
   await put(owner);await putOrdinary(owner);
  }
  return pair;
 };
 const states=(pair,state)=>{
  for(const owner of pair)for(const table of ['lab_owner_draw','lab_pass'])
   assert.equal(db.prepare('SELECT state FROM '+table+' WHERE owner=?').get(owner).state,state);
 };
 const count=pair=>received.filter(x=>pair.includes(x.owner)).length;
 async function failPair(pair,phase,kind){
  fault={call:batchCalls+phase+Number(batchDiscovery),kind};
  await assert.rejects(worker.processWave(pair),/(mixed|hybrid) batch uncertain or aborted/);
  fault=null;
 }
 async function recover(){
  clock+=121;
  assert.equal(await queue.start(bono),'continued');
  await drain();
  assert.equal(db.prepare('SELECT count(*) n FROM lab_mixed_jobs').get().n,0);
 }
 // Reserve transaction abort: no transport, both owners remain pending.
 const g=await makePair(10);
 await failPair(g,1,'rollback');
 states(g,'pending');assert.equal(count(g),0);
 assert.equal(db.prepare('SELECT count(*) n FROM lab_mixed_jobs').get().n,0);
 const delivered=await worker.processWave(g);
 assert.deepEqual(delivered.map(x=>x.state),['sent','sent']);states(g,'sent');assert.equal(count(g),2);
 // Reserve committed but response lost: no transport, no blind retry.
 const h=await makePair(20);
 await failPair(h,1,'lost-response');
 states(h,'dispatching');assert.equal(count(h),0);
 await recover();states(h,'stopped');assert.equal(count(h),0);
 // Settlement aborted after both simulated pushes accepted: recovery
 // closes leases conservatively rather than sending those pushes again.
 const i=await makePair(30);
 await failPair(i,2,'rollback');
 states(i,'dispatching');assert.equal(count(i),2);
 await recover();states(i,'stopped');assert.equal(count(i),2);
 // Settlement committed but response lost: terminal state prevents resend.
 const j=await makePair(40);
 await failPair(j,2,'lost-response');
 states(j,'sent');assert.equal(count(j),2);
 assert.equal(await queue.start(bono),'idle');
 assert.equal(db.prepare('SELECT count(*) n FROM lab_mixed_jobs').get().n,0);
 assert.equal(db.prepare('SELECT count(*) n FROM lab_pass_routes').get().n,0);
 assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
 console.log('MIXED_BATCH_FAULTS: reserve rollback, reserve lost response, settle rollback, settle lost response; no resend; conservative recovery');
}
// Integrated hybrid-only scenarios: ordinary and mixed in one wave,
// global recovery triggered from a different draw, no busy wake loop.
if(hybridRecovery){
 const p=id(60),r=id(61),s=id(62),u=id(63);
 for(const owner of [p,r,s,u]){
  db.prepare('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)').run(owner,'a'.repeat(64),'endpoint-'+owner,clock+86400);
  await putOrdinary(owner);
 }
 await put(r);await put(s);
 const before=received.length;
 if(batchDiscovery){
  const beforeCalls=batchCalls;
  fault={call:batchCalls+1,kind:'rollback'};
  await assert.rejects(worker.processWave([p,r]),/synthetic batch abort/);
  fault=null;
  assert.equal(batchCalls,beforeCalls+1);
  assert.equal(received.length,before);
  assert.equal(db.prepare("SELECT count(*) n FROM lab_owner_draw WHERE owner IN(?,?) AND state='pending'").get(p,r).n,2);
  assert.equal(db.prepare('SELECT count(*) n FROM lab_mixed_jobs').get().n,0);
  console.log('READ_BATCH_FAILURE: no reservation or transport after discovery failure');
 }
 const wave=await worker.processWave([p,r]);
 assert.deepEqual(wave.map(x=>[x.state,x.ordinary,x.passes]),[['sent',1,0],['sent',1,1]]);
 assert.equal(received.length,before+2);
 assert.equal(db.prepare('SELECT count(*) n FROM lab_mixed_jobs').get().n,0);
 const row=db.prepare('SELECT * FROM lab_owner_draw WHERE owner=?').get(s);
 const lease=await mixed.reserve(s,[{draw:bono,revision:row.revision,epoch:1,cipher:row.cipher}],[],id(++seq));
 assert.equal(lease.kind,'ordinary');
 assert.equal(db.prepare('SELECT count(*) n FROM lab_mixed_jobs').get().n,0);
 // A ready pass for the same owner is excluded until the ordinary lease
 // expires, even when the wake originated from a different draw.
 const expiry=clock+120;
 assert.equal(await queue.start('LAPR:'+last),'deferred');
 assert.equal(messages[0].due,expiry);
 await drain();
 assert.equal(db.prepare('SELECT state FROM lab_owner_draw WHERE owner=?').get(s).state,'stopped');
 assert.equal(db.prepare('SELECT state FROM lab_pass WHERE owner=?').get(s).state,'sent');
 assert.equal(received.filter(x=>x.owner===s).length,1);
 assert.deepEqual(received.find(x=>x.owner===s).ticketIds,[ticketId]);
 // Lost direct settlement response after commit is terminal.
 fault={call:batchCalls+2+Number(batchDiscovery),kind:'lost-response'};
 await assert.rejects(worker.processWave([u]),/hybrid batch uncertain or aborted/);
 fault=null;
 assert.equal(db.prepare('SELECT state FROM lab_owner_draw WHERE owner=?').get(u).state,'sent');
 assert.equal(received.filter(x=>x.owner===u).length,1);
 assert.equal(await queue.start(bono),'idle');
 assert.equal(await queue.start('LAPR:'+last),'idle');
 assert.equal(db.prepare("SELECT count(*) n FROM lab_owner_draw WHERE state='dispatching'").get().n,0);
 assert.equal(db.prepare('SELECT count(*) n FROM lab_mixed_jobs').get().n,0);
 assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
 console.log('HYBRID_QUEUE: heterogeneous wave, global ordinary expiry, pass busy exclusion, direct lost response, no duplicates');
}
// A partition may only recover its own direct and mixed leases. A
// pass-only owner must remain discoverable even if another shard has work.
if(process.argv.includes('--partition-safety')){
 assert.ok(hybridRecovery&&batchQueueReads&&batchMutations);
 db.exec(partitionSchema);
 const [p0,p1,p2,p3]=[100,101,102,103].map(id);
 for(const owner of [p0,p1,p2,p3])db.prepare('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)').run(owner,'a'.repeat(64),'endpoint-'+owner,clock+86400);
 for(const owner of [p0,p1,p2])await putOrdinary(owner);
 await put(p1);await put(p3);
 const ordinary=owner=>{const r=db.prepare('SELECT * FROM lab_owner_draw WHERE owner=?').get(owner);return [{draw:bono,revision:r.revision,epoch:1,cipher:r.cipher}]};
 const {row,plan}=await checked(p1);
 assert.equal((await mixed.reserve(p0,ordinary(p0),[],id(++seq))).kind,'ordinary');
 assert.equal((await mixed.reserve(p1,ordinary(p1),[{ticketId,revision:row.revision,cipher:row.cipher,evidence:plan.evidence}],id(++seq))).kind,'mixed');
 clock+=121;
 const pending=Array.from({length:4},()=>[]);
 const partitions=pending.map((lane,index)=>createMixedQueue({db:adapter,reservations:mixed,dispatch:{processWave:owners=>{assert.ok(owners.every(o=>partitionOf(o)===index));return worker.processWave(owners)}},nowSeconds:()=>clock,enabled:true,maxOwners:2,parallelOwners:2,cohortDiscovery:true,batchMutations:true,hybridRecovery:true,batchQueueReads:true,partition:index,sendWake:async(m,o)=>{assert.equal(o.delaySeconds,0);lane.push(m)}}));
 const state=owner=>db.prepare('SELECT state FROM lab_owner_draw WHERE owner=?').get(owner).state;
 async function one(i,draw){
  assert.equal(await partitions[i].start(draw),'continued');
  const message=pending[i].shift();
  assert.equal((await partitions[(i+1)%4].consume(message)).state,'ignored');
  const r=await partitions[i].consume(message);
  assert.equal(r.state,'drained',JSON.stringify(r));assert.equal(pending[i].length,0);
  return r;
 }
 assert.equal((await one(2,bono)).sent,1);
 assert.equal(state(p0),'dispatching');assert.equal(state(p1),'dispatching');
 assert.equal((await one(3,'LAPR:'+last)).sent,1);
 assert.equal(state(p0),'dispatching');assert.equal(state(p1),'dispatching');
 assert.equal((await one(0,bono)).sent,0);assert.equal(state(p0),'stopped');assert.equal(state(p1),'dispatching');
 assert.equal((await one(1,bono)).sent,0);assert.equal(state(p1),'stopped');
 assert.equal(db.prepare('SELECT state FROM lab_pass WHERE owner=?').get(p1).state,'stopped');
 assert.equal(db.prepare('SELECT state FROM lab_pass WHERE owner=?').get(p3).state,'sent');
 assert.ok([p0,p1].every(o=>!received.some(r=>r.owner===o)));
 assert.ok([p2,p3].every(o=>received.filter(r=>r.owner===o).length===1));
 assert.equal(db.prepare('SELECT count(*) n FROM lab_mixed_jobs').get().n,0);
 assert.ok((await Promise.all(partitions.map(q=>q.start(bono)))).every(s=>s==='idle'));
 console.log('PARTITION_SAFETY: wrong wake ignored, direct/mixed leases isolated, ordinary/pass-only delivery exactly once');
}
if(process.argv.includes('--partition-safety')){
 db.exec(quotaSchema);
 const owner=id(104);
 db.prepare('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)').run(owner,'a'.repeat(64),'endpoint-'+owner,clock+86400);
 await putOrdinary(owner);
 const gate=createQuotaGate({db:adapter,nowSeconds:()=>clock,budget:{writes:100,reads:1000,queueOps:30}});
 const messages=[],startCost={writes:1,reads:10,queueOps:3},consumeCost={writes:100,reads:1000,queueOps:3};
 let uncertain=false;
 const q=createMixedQueue({db:adapter,reservations:mixed,dispatch:worker,nowSeconds:()=>clock,enabled:true,maxOwners:2,parallelOwners:2,cohortDiscovery:true,batchMutations:true,hybridRecovery:true,batchQueueReads:true,partition:0,quota:{reserve:cost=>uncertain?Promise.resolve({state:'unknown'}):gate.reserve(cost),startCost,consumeCost},sendWake:async(m)=>messages.push(m)});
 assert.equal(await q.start(bono),'continued');
 assert.equal(messages.length,1);
 const message=messages.shift(),before=received.length;
 assert.deepEqual(await q.consume(message),{state:'quota_deferred',attempted:0,sent:0});
 assert.equal(db.prepare('SELECT state FROM lab_owner_draw WHERE owner=?').get(owner).state,'pending');
 assert.equal(messages.length,0);assert.equal(received.length,before);
 uncertain=true;
 assert.equal(await q.start(bono),'quota_unknown');
 assert.equal((await q.consume(message)).state,'quota_unknown');
 assert.equal(messages.length,0);assert.equal(received.length,before);
 // External resumer explicitly starts again under a fresh UTC budget.
 // Use a smaller bounded consume allocation to leave room for start.
 clock=(Math.floor(clock/86400)+1)*86400;
 uncertain=false;
 const resumed=createMixedQueue({db:adapter,reservations:mixed,dispatch:worker,nowSeconds:()=>clock,enabled:true,maxOwners:2,parallelOwners:2,cohortDiscovery:true,batchMutations:true,hybridRecovery:true,batchQueueReads:true,partition:0,quota:{reserve:gate.reserve,startCost,consumeCost:{writes:90,reads:900,queueOps:3}},sendWake:async(m)=>messages.push(m)});
 // Refresh only the synthetic installation expiry; no receipt mutation.
 db.prepare('UPDATE lab_installations SET expires_at=? WHERE id=?').run(clock+86400,owner);
 assert.equal(await resumed.start(bono),'continued');
 assert.equal((await resumed.consume(messages.shift())).sent,1);
 assert.equal(received.filter(x=>x.owner===owner).length,1);
 assert.equal(db.prepare('SELECT state FROM lab_owner_draw WHERE owner=?').get(owner).state,'sent');
 assert.equal(messages.length,0);
 console.log('QUOTA_QUEUE: quota denial and uncertainty preserve pending work; explicit next-day resumption sends once');
}
if(process.argv.includes('--partition-safety')){
 const owner=id(108),other=id(109);
 const recipient=await webcrypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 const pair=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const vapid=await createVapid(webcrypto,await webcrypto.subtle.exportKey('jwk',pair.privateKey),'mailto:synthetic@example.test');
 const sub={endpoint:'https://synthetic.push.apple.com/pilot',expirationTime:null,keys:{p256dh:Buffer.from(await webcrypto.subtle.exportKey('raw',recipient.publicKey)).toString('base64url'),auth:Buffer.from(webcrypto.getRandomValues(new Uint8Array(16))).toString('base64url')}};
 const endpointCipher=await cipher.seal(sub,{installationId:owner,purpose:'endpoint'});
 db.prepare('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)').run(owner,'a'.repeat(64),endpointCipher,clock+86400);
 await putOrdinary(owner);await put(owner);
 let calls=0;
 const sender=createPersonalSender({openSubscription:(v,id)=>cipher.open(v,{installationId:id,purpose:'endpoint'}),pushDeps:{webcrypto,vapid,nowSeconds:()=>clock,validateSubscription:async s=>{assert.deepEqual(s,sub);return s},targetInstallation:owner,fetcher:async(url,init)=>{
  assert.equal(url,sub.endpoint);assert.equal(init.method,'POST');assert.equal(init.redirect,'manual');assert.equal(init.headers.TTL,'43200');assert.match(init.headers.Authorization,/^vapid t=/);assert.ok(init.body.length>86);calls++;return new Response(null,{status:201});
 }}});
 assert.throws(()=>createPilotSender({installationId:owner,sender}),/pilot configuration/);
 const send=createPilotSender({enabled:true,installationId:owner,sender});
 await assert.rejects(send({owner:other,endpointCipher,ticketIds:[ordinaryId]},async()=>true),/pilot target/);
 assert.equal((await send({owner,endpointCipher,ticketIds:[ordinaryId]},async()=>false)).outcome,'not_authorized');
 assert.equal(calls,0);
 const pilotWorker=createMixedDispatch({db:adapter,batchDiscovery:true,store:draws,reservations:mixed,snapshot,cipher,policy,evaluateForDraw:async()=>evaluate,loadEvidence:async()=>({epochs:epochs(),trustedSnapshot:{games}}),nowSeconds:()=>clock,randomToken:()=>id(++seq),send});
 const notices=[];
 const pilotQueue=createMixedQueue({db:adapter,reservations:mixed,dispatch:pilotWorker,nowSeconds:()=>clock,enabled:true,maxOwners:1,parallelOwners:1,cohortDiscovery:true,batchMutations:true,hybridRecovery:true,batchQueueReads:true,partition:0,sendWake:async m=>notices.push(m)});
 assert.equal(await pilotQueue.start(bono),'continued');
 assert.equal((await pilotQueue.consume(notices.shift())).sent,1);
 assert.equal(calls,1);
 assert.equal(db.prepare('SELECT state FROM lab_owner_draw WHERE owner=?').get(owner).state,'sent');
 assert.equal(db.prepare('SELECT state FROM lab_pass WHERE owner=?').get(owner).state,'sent');
 assert.equal(await pilotQueue.start(bono),'idle');assert.equal(calls,1);
 console.log('PILOT_PUSH: mixed queue to existing real Web Push cryptography and VAPID, single allowlisted owner, final fence, synthetic provider only');
}
db.close();
