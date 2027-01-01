import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {createCrypto} from '../server/crypto.mjs';
import {schema as compact,createCompactDrawStore} from './compact-draw-store.mjs';
import {schema as consent,purgeTrigger} from './compact-consent.mjs';
import {createPassPolicy} from './compact-pass-policy.mjs';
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
// Isolated benchmark: real SQLite, receipt crypto and prize engine; transport
// is a timer, not Web Push. No live bindings or credentials.
const [parallelOwners,latencyMs,size]=process.argv.slice(2,5).map(Number);
const overlap=process.argv.includes('--overlap');
const partitions=Number(process.argv.find(x=>x.startsWith('--partitions='))?.split('=')[1]??1);
const d1Delay=Number(process.argv.find(x=>x.startsWith('--d1-delay='))?.split('=')[1]??0);
const queueReadBatch=process.argv.includes('--queue-read-batch');
assert.ok([1,4].includes(partitions)&&[0,30].includes(d1Delay));
assert.ok(partitions===1||queueReadBatch&&!overlap);
const pause=()=>new Promise(resolve=>setTimeout(resolve,d1Delay));
let measureLatency=false;
const batchMutations=process.argv.includes('--batch');
const hybridRecovery=process.argv.includes('--hybrid');
const mix=Number(process.argv.find(x=>x.startsWith('--mixed-percent='))?.split('=')[1]??100);
assert.ok([0,20,100].includes(mix));
if(hybridRecovery)assert.equal(batchMutations,true);
if(queueReadBatch)assert.ok(hybridRecovery&&batchMutations);
let batchCalls=0,adapterCalls=0;
const pageSize=Number(process.argv.find(x=>x.startsWith('--page='))?.split('=')[1]??8);
assert.ok([1,2,4,6].includes(parallelOwners));
assert.ok([20,80,200].includes(latencyMs));
assert.ok([24,80,144,1000,10000].includes(size));
assert.ok([8,12,16,18].includes(pageSize)&&parallelOwners<=pageSize);
let inFlight=0,peakInFlight=0,sql=0,invalidSends=0;
const cohortDiscovery=true;
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');db.exec(compact+consent+purgeTrigger+schema+publications+routes+mixedSchema+queueSchema+(cohortDiscovery?cohortSchema:'')+(hybridRecovery?hybridRecoverySchema:''));
if(hybridRecovery)db.exec('DROP INDEX lab_expired_work');
if(partitions===4)db.exec(partitionSchema);
const cache=new Map(),get=s=>{if(!cache.has(s))cache.set(s,db.prepare(s));return cache.get(s)};
const adapter={
 prepare(s){return {bind:(...args)=>({
  execute:()=>{sql++;return {success:true,results:get(s).all(...args)}},
  all:async()=>{if(measureLatency&&d1Delay)await pause();adapterCalls++;sql++;return {success:true,results:get(s).all(...args)}},
  first:async()=>{if(measureLatency&&d1Delay)await pause();adapterCalls++;sql++;return get(s).get(...args)??null}
 })}},
 async batch(statements){
  if(measureLatency&&d1Delay)await pause();batchCalls++;adapterCalls++;db.exec('BEGIN');
  try{const results=statements.map(x=>x.execute());db.exec('COMMIT');return results}
  catch(error){db.exec('ROLLBACK');throw error}
 }
};
let clock=1800000000,seq=10000;
const id=n=>n.toString(16).padStart(32,'0'),ticketId='receipt:lab-pass';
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
const epochs=()=>new Map(keys.map(k=>{sql++;const r=db.prepare('SELECT epoch,ready FROM lab_draw_epoch WHERE draw_key=?').get(k.replace(':date:',':'));return [k,{epoch:r.epoch,ready:!!r.ready}]}));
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
async function putOrdinary(owner,count=4){
 const items=Array.from({length:count},(_,i)=>({ticketId:ordinaryId+'-'+i,revision:1,record:ordinaryRecord}));
 assert.equal(evaluate(items)[0].state,'won');
 assert.ok(await draws.register(bono,owner,1,await snapshot.seal(owner,bono,1,items)));
}

await publish('LAPR:'+first,1,true,t-150);
await publish('LAPR:'+last,1,true,t-121);
await publish(bono,1,true,t-121);
const owners=Array.from({length:size},(_,i)=>id(i+1));
const install=db.prepare('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)');
const passOwners=new Set(owners.filter((owner,i)=>Math.floor((i+1)*mix/100)>Math.floor(i*mix/100)));
assert.equal(passOwners.size,Math.floor(size*mix/100));
for(const owner of owners){
 install.run(owner,'a'.repeat(64),'endpoint-'+owner,clock+86400);
 if(passOwners.has(owner))await put(owner);
 await putOrdinary(owner,passOwners.has(owner)?4:5);
}
const received=new Set();
let wakes=0;
const cpuSamples=[];
const worker=createMixedDispatch({db:adapter,batchDiscovery:queueReadBatch,store:draws,reservations:mixed,snapshot,cipher,policy,evaluateForDraw:async()=>evaluate,loadEvidence:async()=>({epochs:epochs(),trustedSnapshot:{games}}),nowSeconds:()=>clock,randomToken:()=>id(++seq),send:async(job,fence)=>{
 if(!await fence())return {outcome:'not_authorized'};
 if(job.ticketIds.length!==5||new Set(job.ticketIds).size!==5||received.has(job.owner)){invalidSends++;throw Error('invalid or duplicate transport request');}
 received.add(job.owner);inFlight++;peakInFlight=Math.max(peakInFlight,inFlight);
 try{await new Promise(resolve=>setTimeout(resolve,latencyMs));return {outcome:'accepted'}}finally{inFlight--}
}});
const lanes=Array.from({length:partitions},()=>[]),messages=lanes[0];
const queues=lanes.map((lane,index)=>createMixedQueue({db:adapter,reservations:mixed,dispatch:partitions===1?worker:{processWave:owners=>{assert.ok(owners.every(o=>partitionOf(o)===index));return worker.processWave(owners)}},nowSeconds:()=>clock,enabled:true,maxOwners:pageSize,parallelOwners,cohortDiscovery,batchMutations,hybridRecovery,batchQueueReads:queueReadBatch,partition:partitions===1?null:index,sendWake:async(m,o)=>{wakes++;lane.push({message:m,delay:o.delaySeconds})}}));
const queue=queues[0];
// Keep original benchmark's single-consumer message array for overlap tests.
if(partitions===1)assert.equal(lanes[0].length,0);
measureLatency=true;
const sql0=sql,calls0=adapterCalls,batch0=batchCalls,start=performance.now();
assert.ok((await Promise.all(queues.map(q=>q.start(bono)))).every(s=>s==='continued'));
if(partitions===4){const wrong=await queues[1].consume(lanes[0][0].message);assert.equal(wrong.state,'ignored');assert.equal(wrong.attempted,0);}
let cycles=0,fallbacks=0,attempted=0,reportedSent=0,maxQueriesPerCycle=0;
async function consume(message,target=queue){
 const q0=sql,cpu0=process.cpuUsage(),r=await target.consume(message);
 if(!overlap&&partitions===1){const cpu=process.cpuUsage(cpu0);cpuSamples.push((cpu.user+cpu.system)/1000);}
 cycles++;attempted+=r.attempted;reportedSent+=r.sent;
 if(r.state==='fallback')fallbacks++;
 else assert.ok(['continued','deferred','drained'].includes(r.state),JSON.stringify(r));
 // Per-cycle SQL is only meaningful in the non-overlapping run.
 if(!overlap&&partitions===1)maxQueriesPerCycle=Math.max(maxQueriesPerCycle,sql-q0);
}
if(overlap){
 const item=messages.shift();
 assert.equal(item.delay,0);
 // Duplicate delivery of the SAME wake while reservations are in flight.
 await Promise.all([consume(item.message),consume(item.message)]);
}
await Promise.all(lanes.map(async(lane,index)=>{while(lane.length){
 assert.ok(cycles<size*4,'runaway wake chain');
 const item=lane.shift();
 assert.equal(item.delay,0,'unexpected defer in all-ready fixture');
 await consume(item.message,queues[index]);
}}));
// Duplicate wake may deliberately signal fallback. Recovery uses a new
// discovery pass, not an unsafe resend of a previously accepted request.
if(received.size<size&&overlap){
 assert.equal(await queue.start(bono),'continued');
 while(messages.length){assert.ok(cycles<size*4);const item=messages.shift();assert.equal(item.delay,0);await consume(item.message)}
}
const elapsedMs=performance.now()-start;measureLatency=false;
assert.equal(batchCalls>batch0,batchMutations);
assert.equal(invalidSends,0);assert.equal(received.size,size);assert.equal(reportedSent,size);
assert.equal(inFlight,0);
assert.ok(peakInFlight<=parallelOwners*(overlap?2:partitions));
assert.ok(peakInFlight>=parallelOwners);
if(!overlap){assert.equal(fallbacks,0);assert.equal(attempted,size);assert.equal(cycles,partitions===1?Math.ceil(size/pageSize):lanes.reduce((n,_,i)=>n+Math.ceil(owners.filter(o=>partitionOf(o)===i).length/pageSize),0));assert.equal(wakes,cycles);}
for(const table of ['lab_owner_draw','lab_pass']){
 assert.equal(db.prepare("SELECT count(*) n FROM "+table+" WHERE state='sent' AND cipher IS NULL").get().n,table==='lab_pass'?passOwners.size:size);
}
assert.equal(db.prepare('SELECT count(*) n FROM lab_mixed_jobs').get().n,0);
assert.equal(db.prepare('SELECT count(*) n FROM lab_pass_routes').get().n,0);
assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
assert.ok((await Promise.all(queues.map(q=>q.start(bono)))).every(s=>s==='idle'));
cpuSamples.sort((a,b)=>a-b);
const percentile=p=>cpuSamples.length?+cpuSamples[Math.ceil(cpuSamples.length*p)-1].toFixed(2):null;
console.log('MIXED_BENCH '+JSON.stringify({parallelOwners,pageSize,latencyMs,partitions,d1Delay,queueReadBatch,owners:size,tickets:size*5,overlap,batchMutations,hybridRecovery,passOwners:passOwners.size,notifications:received.size,attempted,cycles,wakes,queueOpsEstimate:wakes*3,fallbacks,peakInFlight,cpuProcessP50Ms:percentile(.5),cpuProcessP95Ms:percentile(.95),elapsedMs:Math.round(elapsedMs),ownersPerSecond:+(size*1000/elapsedMs).toFixed(2),sqlStatements:sql-sql0,adapterCalls:adapterCalls-calls0,batchCalls:batchCalls-batch0,maxQueriesPerCycle:overlap||partitions>1?null:maxQueriesPerCycle,notes:'SQLite in memory, real fixture checker/AES-GCM, synthetic fixed latency, logical clock. Node process CPU is indicative only, includes runtime/SQLite/crypto work, not Cloudflare CPU. Queue ops assume 3 per delivered wake, no retries. No D1 billing or real Queue/Web Push; not capacity certification'}));
db.close();
