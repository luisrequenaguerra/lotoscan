// End-to-end wake-chain stress test with actual SQLite indexes, no live
// Cloudflare, no Web Push traffic and synthetic checker/envelopes.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {schema,createCompactDrawStore} from './compact-draw-store.mjs';
import {createCheckedDispatch} from './compact-checked-dispatch.mjs';
import {createCompactQueueLab} from './compact-queue-lab.mjs';
const size=Number(process.argv[2]);
assert.ok([1000,10000,40000].includes(size));
const draw='LNAC:2026-12-22',id=n=>n.toString(16).padStart(32,'0'),clock=1800000000;
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');db.exec(schema);
let sql=0,seq=size+1;const queries=new Map(),cache=new Map();
const get=s=>{if(!cache.has(s))cache.set(s,db.prepare(s));return cache.get(s)};
const run=(s,args,first)=>{
 sql++;if(!queries.has(s))queries.set(s,args);
 return first?get(s).get(...args)??null:{success:true,results:get(s).all(...args)};
};
const adapter={prepare(s){return {bind:(...args)=>({all:async()=>run(s,args,false),first:async()=>run(s,args,true)})}}};
const store=createCompactDrawStore(adapter);await store.publish(draw,1,true);
for(let i=1;i<=size;i++)assert.equal(await store.register(draw,id(i),1,'opaque-synthetic'),true);
const changed=()=>db.prepare('SELECT total_changes() n').get().n;
const before=changed(),sql0=sql,start=performance.now(),seen=new Set(),messages=[];
const snapshot={open:async(owner,key,revision,cipher)=>Array.from({length:5},(_,i)=>({ticketId:'receipt:'+owner+'-'+i,revision,record:{cipher}}))};
const dispatch=createCheckedDispatch({store,snapshot,nowSeconds:()=>clock,randomToken:()=>id(++seq),evaluate:items=>items.map(x=>({ticketId:x.ticketId,revision:x.revision,state:'lost'})),send:async(job,fence)=>{
 assert.equal(job.ticketIds.length,5);assert.ok(await fence());assert.ok(!seen.has(job.owner));seen.add(job.owner);return {outcome:'accepted'}
}});
let wakes=0;
const queue=createCompactQueueLab({store,enabled:true,dispatchForDraw:async()=>dispatch,nowSeconds:()=>clock,sendWake:async(message,options)=>{
 assert.equal(options.delaySeconds,0);assert.deepEqual(Object.keys(message).sort(),['createdAt','draw','type']);wakes++;messages.push(message);
}});
assert.equal(await queue.start(draw),'continued');
let cycles=0,maxPageSQL=0;
while(messages.length){
 assert.equal(messages.length,1);
 const prev=sql,r=await queue.consume(messages.shift());cycles++;
 assert.equal(r.state,cycles===Math.ceil(size/10)?'drained':'continued');assert.equal(r.attempted,r.sent);assert.ok(r.sent>=1&&r.sent<=10);
 maxPageSQL=Math.max(maxPageSQL,sql-prev);
 assert.ok(cycles<=Math.ceil(size/10));
}
assert.equal(seen.size,size);assert.equal(cycles,Math.ceil(size/10));assert.equal(wakes,cycles);
assert.equal(changed()-before,size*2);
assert.equal(db.prepare("SELECT count(*) n FROM lab_owner_draw WHERE state='sent' AND cipher IS NULL").get().n,size);
assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
assert.equal(await queue.start(draw),'idle');assert.equal(messages.length,0);
const plans=[];
for(const [query,args] of queries){
 if(!query.includes('INDEXED BY'))continue;
 const detail=db.prepare('EXPLAIN QUERY PLAN '+query).all(...args).map(x=>x.detail);
 assert.ok(detail.some(x=>x.includes('lab_due_work')||x.includes('lab_expired_work')));
 if(query.startsWith('SELECT min(due)'))assert.ok(detail.some(x=>x.includes('lab_due_work'))&&detail.some(x=>x.includes('lab_expired_work')));
 plans.push(detail.join(' | '));
}
assert.equal(plans.length,3);
console.log('QUEUE_SCALE '+JSON.stringify({devices:size,tickets:size*5,notifications:seen.size,wakes,cycles,queueOperationsEstimate:wakes*3,sqliteRowChanges:changed()-before,sqlStatements:sql-sql0,maxPageSQL,elapsedMs:Math.round(performance.now()-start),notes:'index updates excluded from SQLite row changes; no D1 metering, provider and clock synthetic'}));
console.log('QUEUE_PLANS '+JSON.stringify(plans));
db.close();
