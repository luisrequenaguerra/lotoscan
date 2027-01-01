import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {schema as compact,createCompactDrawStore} from './compact-draw-store.mjs';
import {schema as consent,purgeTrigger,createConsentLab} from './compact-consent.mjs';
import {createGroupReserve} from './compact-group-reserve.mjs';
import {schema,createGroupDispatch} from './compact-group-dispatch.mjs';
import {createGroupQueue} from './compact-group-queue.mjs';
const size=Number(process.argv[2]||1000);assert.ok([1000,10000,40000].includes(size));
const db=new DatabaseSync(':memory:');db.exec(compact+consent+purgeTrigger+schema);
const cache=new Map(),get=s=>{if(!cache.has(s)){try{cache.set(s,db.prepare(s))}catch(e){console.error('Lab SQL preparation failed:',s,e.message);throw e}}return cache.get(s)};
const adapter={prepare(s){return {bind:(...args)=>({all:async()=>({success:true,results:get(s).all(...args)}),first:async()=>get(s).get(...args)??null})}}};
let clock=1800000000,seq=size+100;
const t=clock,id=n=>n.toString(16).padStart(32,'0'),draws=['BONO:2026-12-21','LAPR:2026-12-21','EDMS:2026-12-21'];
const store=createCompactDrawStore(adapter),reservations=createGroupReserve({db:adapter,nowSeconds:()=>clock});
for(let i=0;i<draws.length;i++){
 await store.publish(draws[i],1,true);db.prepare('INSERT INTO lab_group_publications VALUES(?,1,?)').run(draws[i],t+i*30);
}
for(let n=1;n<=size;n++){
 const owner=id(n);
 db.prepare('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)').run(owner,'a'.repeat(64),'endpoint-'+owner,t+86400);
 for(let i=0;i<draws.length;i++){
  const members=Array.from({length:i===0?2:1},(_,j)=>({ticketId:'receipt:'+i+'-'+j,revision:1,state:'lost'}));
  assert.ok(await store.register(draws[i],owner,1,JSON.stringify(members)));
 }
}
const snapshot={open:async(owner,key,revision,cipher)=>JSON.parse(cipher)};
const received=new Set(),messages=[];

const dispatch=createGroupDispatch({db:adapter,store,reservations,snapshot,evaluateForDraw:async()=>items=>items,nowSeconds:()=>clock,randomToken:()=>id(++seq),send:async(job,fence)=>{
 if(!await fence())return {outcome:'not_authorized'};
 assert.equal(job.ticketIds.length,4);
 assert.ok(!received.has(job.owner),'duplicate notice');received.add(job.owner);return {outcome:'accepted'}
}});
const consentStore=createConsentLab({db:adapter,auth:null,snapshot,nowSeconds:()=>clock});
const queue=createGroupQueue({db:adapter,dispatch,store:{...store,expired:consentStore.expired},nowSeconds:()=>clock,enabled:true,sendWake:async(m,o)=>{assert.deepEqual(Object.keys(m).sort(),['createdAt','draw','type']);messages.push({message:m,due:clock+o.delaySeconds})}});
const changes=()=>db.prepare('SELECT total_changes() n').get().n;
const before=changes(),start=performance.now();
assert.equal(await queue.start(draws[0]),'deferred');
assert.equal(messages[0].due,t+120);clock=t+120;
let wakes=0;
while(messages.length){
 assert.equal(messages.length,1);
 const item=messages.shift();assert.equal(item.due,clock);
 const r=await queue.consume(item.message);wakes++;
 assert.equal(r.state,wakes===Math.ceil(size/10)?'drained':'continued');
 assert.equal(r.attempted,r.sent);assert.ok(r.sent>=1&&r.sent<=10);
 assert.ok(wakes<=Math.ceil(size/10));
}
assert.equal(received.size,size);assert.equal(wakes,Math.ceil(size/10));
assert.equal(changes()-before,size*6);
assert.equal(db.prepare("SELECT count(*) n FROM lab_owner_draw WHERE state='sent' AND cipher IS NULL").get().n,size*3);
for(const draw of draws)assert.equal(await queue.start(draw),'idle');
assert.equal(messages.length,0);
console.log('GROUP_SCALE '+JSON.stringify({devices:size,tickets:size*4,draws:3,notifications:received.size,wakes,queueOpsEstimate:wakes*3,sqliteRowChanges:changes()-before,elapsedMs:Math.round(performance.now()-start),notes:'synthetic provider and checker; excludes index writes, registration and maintenance'}));
db.close();
