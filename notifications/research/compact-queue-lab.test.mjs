import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {schema,createCompactDrawStore} from './compact-draw-store.mjs';
import {createCheckedDispatch} from './compact-checked-dispatch.mjs';
import {createCompactQueueLab} from './compact-queue-lab.mjs';
const draw='LNAC:2026-12-22',id=n=>n.toString(16).padStart(32,'0');
let clock=1800000000,sequence=1000;
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');db.exec(schema);
const cache=new Map(),get=s=>{if(!cache.has(s))cache.set(s,db.prepare(s));return cache.get(s)};
let statements=0;
const adapter={prepare(s){return {bind:(...args)=>({all:async()=>{statements++;return {success:true,results:get(s).all(...args)}},first:async()=>{statements++;return get(s).get(...args)??null}})}}};
const store=createCompactDrawStore(adapter);await store.publish(draw,1,true);
const messages=[],sent=new Set();let failWake=false,rateLimited=false;
const snapshot={open:async(owner,key,revision,cipher)=>[{ticketId:'receipt:'+owner,revision,record:{cipher}}]};
const dispatchForDraw=async(key,epoch)=>createCheckedDispatch({store,snapshot,nowSeconds:()=>clock,randomToken:()=>id(++sequence),evaluate:items=>items.map(x=>({ticketId:x.ticketId,revision:x.revision,state:x.record.cipher==='incomplete'&&epoch===1?null:'lost'})),send:async(job,fence)=>{
 if(!await fence())return {outcome:'not_authorized'};
 if(job.owner===id(2)&&!rateLimited){rateLimited=true;return {outcome:'transient',status:429,retryAfterSeconds:90}}
 assert.ok(!sent.has(job.owner),'duplicate');sent.add(job.owner);return {outcome:'accepted'};
}});
const deps={store,dispatchForDraw,nowSeconds:()=>clock,sendWake:async(message,options)=>{
 if(failWake)throw Error('queue unavailable');
 assert.deepEqual(Object.keys(message).sort(),['createdAt','draw','type']);
 messages.push({message,due:clock+options.delaySeconds});
}};
const queue=createCompactQueueLab({...deps,enabled:true});
assert.equal(await createCompactQueueLab(deps).start(draw),'disabled');
assert.equal(await queue.start(draw),'idle');assert.equal(messages.length,0);
for(let n=1;n<=23;n++)await store.register(draw,id(n),1,n===1?'incomplete':'synthetic');
const before=statements;
assert.equal(await queue.start(draw),'continued');
const first=messages.shift().message;
let r=await queue.consume(first);assert.deepEqual(r,{state:'continued',attempted:10,sent:8});
assert.equal(messages[0].due,clock);
// A duplicate wake can process other owners, but never repeats accepted push.
r=await queue.consume(first);assert.deepEqual(r,{state:'continued',attempted:10,sent:10});
r=await queue.consume(messages.shift().message);assert.deepEqual(r,{state:'deferred',attempted:3,sent:3});
assert.equal(sent.size,21);
assert.equal((await store.candidates(draw,'',10,clock)).length,0);
const redundant=messages.shift();assert.equal(redundant.due,clock);
r=await queue.consume(redundant.message);assert.equal(r.state,'deferred');assert.equal(r.attempted,0);
// Collapse identical delayed wakes in this synthetic queue.
assert.ok(messages.every(m=>m.due===clock+90));
const delayed=messages.shift();messages.length=0;clock=delayed.due;
r=await queue.consume(delayed.message);assert.deepEqual(r,{state:'drained',attempted:1,sent:1});
assert.equal(sent.size,22);assert.equal(messages.length,0);
assert.equal(await queue.start(draw),'idle');
// A new validated publication epoch reopens an incomplete group, not sent ones.
await store.publish(draw,2,true);assert.equal(await queue.start(draw),'continued');
r=await queue.consume(messages.shift().message);assert.deepEqual(r,{state:'drained',attempted:1,sent:1});assert.equal(sent.size,23);
// Failed queue handoff leaves durable work for recovery.
await store.register(draw,id(24),1,'synthetic');failWake=true;assert.equal(await queue.start(draw),'fallback');
assert.equal((await store.candidates(draw,'',10,clock)).length,1);failWake=false;
assert.equal(await queue.start(draw),'continued');r=await queue.consume(messages.shift().message);assert.equal(r.state,'drained');assert.equal(sent.size,24);
// Simulate crash after reservation. Recovery closes the expired lease without sending.
await store.register(draw,id(25),1,'synthetic');const row=(await store.candidates(draw,'',10,clock))[0];
assert.ok(await store.reserveChecked(draw,row.owner,row.revision,row.epoch,row.cipher,id(++sequence),clock));
assert.equal(await queue.start(draw),'deferred');const leaseWake=messages.shift();assert.equal(leaseWake.due,clock+120);clock=leaseWake.due;
r=await queue.consume(leaseWake.message);assert.deepEqual(r,{state:'drained',attempted:1,sent:0});assert.equal(sent.size,24);
assert.equal(db.prepare("SELECT state FROM lab_owner_draw WHERE owner=?").get(id(25)).state,'stopped');
assert.equal(await queue.start(draw),'idle');assert.equal(messages.length,0);
assert.equal((await queue.consume({...first,createdAt:clock-1801})).state,'ignored');
console.log('Compact queue lab: bounded 10-group wakes, continuous backlog, duplicate signal, isolated 429, incomplete epoch fence, failed handoff, expired lease, idle silence passed; SQL statements='+String(statements-before));
db.close();
