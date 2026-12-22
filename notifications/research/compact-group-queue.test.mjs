import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {schema as compact,createCompactDrawStore} from './compact-draw-store.mjs';
import {schema as consent,purgeTrigger,createConsentLab} from './compact-consent.mjs';
import {createGroupReserve} from './compact-group-reserve.mjs';
import {schema,createGroupDispatch} from './compact-group-dispatch.mjs';
import {createGroupQueue} from './compact-group-queue.mjs';
const db=new DatabaseSync(':memory:');db.exec(compact+consent+purgeTrigger+schema);
const cache=new Map(),get=s=>{if(!cache.has(s)){try{cache.set(s,db.prepare(s))}catch(e){console.error('Lab SQL preparation failed:',s,e.message);throw e}}return cache.get(s)};
const adapter={prepare(s){return {bind:(...args)=>({all:async()=>({success:true,results:get(s).all(...args)}),first:async()=>get(s).get(...args)??null})}}};
let clock=1800000000,seq=10000;
const t=clock,id=n=>n.toString(16).padStart(32,'0'),draws=['BONO:2026-12-21','LAPR:2026-12-21','EDMS:2026-12-21'];
const store=createCompactDrawStore(adapter),reservations=createGroupReserve({db:adapter,nowSeconds:()=>clock});
for(let i=0;i<draws.length;i++){
 await store.publish(draws[i],1,true);db.prepare('INSERT INTO lab_group_publications VALUES(?,1,?)').run(draws[i],t+i*30);
}
for(let n=1;n<=23;n++){
 const owner=id(n);
 db.prepare('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)').run(owner,'a'.repeat(64),'endpoint-'+owner,t+86400);
 for(let i=0;i<draws.length;i++){
  const members=Array.from({length:i===0?2:1},(_,j)=>({ticketId:'receipt:'+i+'-'+j,revision:1,state:'lost'}));
  assert.ok(await store.register(draws[i],owner,1,JSON.stringify(members)));
 }
}
const snapshot={open:async(owner,key,revision,cipher)=>JSON.parse(cipher)};
const received=new Set(),messages=[];
let rateLimited=false;
const dispatch=createGroupDispatch({db:adapter,store,reservations,snapshot,evaluateForDraw:async()=>items=>items,nowSeconds:()=>clock,randomToken:()=>id(++seq),send:async(job,fence)=>{
 if(!await fence())return {outcome:'not_authorized'};
 assert.equal(job.ticketIds.length,4);
 if(job.owner===id(2)&&!rateLimited){rateLimited=true;return {outcome:'transient',status:429,retryAfterSeconds:90}}
 assert.ok(!received.has(job.owner),'duplicate notice');received.add(job.owner);return {outcome:'accepted'}
}});
const consentStore=createConsentLab({db:adapter,auth:null,snapshot,nowSeconds:()=>clock});
const queue=createGroupQueue({db:adapter,dispatch,store:{...store,expired:consentStore.expired},nowSeconds:()=>clock,enabled:true,sendWake:async(m,o)=>{assert.deepEqual(Object.keys(m).sort(),['createdAt','draw','type']);messages.push({message:m,due:clock+o.delaySeconds})}});
assert.equal(await queue.start(draws[0]),'deferred');
assert.equal(messages[0].due,t+120);clock=t+120;
const first=messages.shift().message;
assert.deepEqual(await queue.consume(first),{state:'continued',attempted:10,sent:9});
assert.deepEqual(await queue.consume(messages.shift().message),{state:'continued',attempted:10,sent:10});
assert.deepEqual(await queue.consume(messages.shift().message),{state:'deferred',attempted:3,sent:3});
assert.equal(received.size,22);assert.equal(messages[0].due,t+210);
clock=t+210;
assert.deepEqual(await queue.consume(messages.shift().message),{state:'drained',attempted:1,sent:1});
assert.equal(received.size,23);
for(const draw of draws)assert.equal(await queue.start(draw),'idle');
assert.equal((await queue.consume(first)).state,'drained');
assert.equal(messages.length,0);
assert.equal(db.prepare("SELECT count(*) n FROM lab_owner_draw WHERE state='sent' AND cipher IS NULL").get().n,69);
const plans=[...cache.keys()].filter(s=>s.includes('lab_due_work')&&s.includes('lab_group_publications')).map(s=>db.prepare('EXPLAIN QUERY PLAN '+s).all(...Array((s.match(/\?/g)||[]).length).fill(0)).map(r=>r.detail));
assert.ok(plans.length>=2);assert.ok(plans.every(p=>p.some(x=>x.includes('lab_due_work'))));
db.close();
console.log('Compact grouped queue: 23 owners, 92 tickets, 23 notices, bounded continuous cycles, two-minute window, independent 429, duplicate wake and idle silence passed; provider synthetic.');
