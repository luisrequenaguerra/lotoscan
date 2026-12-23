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
import {schema as routeSchema,createPassQueue} from './compact-pass-queue.mjs';
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');db.exec(compact+consent+purgeTrigger+schema+routeSchema);
const cache=new Map(),get=s=>{if(!cache.has(s))cache.set(s,db.prepare(s));return cache.get(s)};
const adapter={prepare(s){return {bind:(...args)=>({all:async()=>({success:true,results:get(s).all(...args)}),first:async()=>get(s).get(...args)??null})}}};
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
const accepted=new Set(),messages=[],attempts=new Map();
const deps={store,cipher,policy,loadEvidence:async()=>({epochs:epochs(),trustedSnapshot:{games}}),randomToken:()=>id(++seq)};
const dispatch=createPassDispatch({...deps,send:async(job,fence)=>{
 if(!await fence())return {outcome:'not_authorized'};
 assert.deepEqual(job.ticketIds,[ticketId]);
 const n=(attempts.get(job.owner)||0)+1;attempts.set(job.owner,n);
 if(job.owner===a&&n===1)return {outcome:'transient',status:429,retryAfterSeconds:90};
 assert.ok(!accepted.has(job.owner));accepted.add(job.owner);return {outcome:'accepted'}
}});
let failed=false;
const queue=createPassQueue({db:adapter,store,dispatch,nowSeconds:()=>clock,enabled:true,maxGroups:2,sendWake:async(m,o)=>{
 if(failed)throw Error('synthetic queue failure');
 assert.deepEqual(Object.keys(m).sort(),['createdAt','draw','type']);messages.push({message:m,due:clock+o.delaySeconds});
}});
const firstDraw='LAPR:'+first,lastDraw='LAPR:'+last;
await draws.publish(firstDraw,1,false);await draws.publish(lastDraw,1,false);
for(const owner of [a,b,c,d])await put(owner);
assert.equal(db.prepare('SELECT count(*) n FROM lab_pass_routes').get().n,8);
await draws.publish(lastDraw,1,true);assert.equal(await queue.start(lastDraw),'idle');
assert.equal(attempts.size,0);
// Earlier dependency published last. Must trigger all four passes.
await draws.publish(firstDraw,1,true);
db.prepare('UPDATE lab_installations SET enabled=0 WHERE id=?').run(d);
assert.equal(db.prepare('SELECT count(*) n FROM lab_pass_routes WHERE owner=?').get(d).n,0);
failed=true;assert.equal(await queue.start(firstDraw),'fallback');failed=false;
assert.equal(await queue.start(firstDraw),'continued');
const firstWake=messages.shift().message;
assert.deepEqual(await queue.consume(firstWake),{state:'continued',attempted:2,sent:1});
assert.deepEqual(await queue.consume(messages.shift().message),{state:'deferred',attempted:1,sent:1});
assert.equal(accepted.size,2);assert.equal(messages[0].due,clock+90);
assert.equal(await queue.start(lastDraw),'deferred');
clock+=90;
while(messages.length){
 const item=messages.shift();assert.equal(item.due,clock);
 assert.equal((await queue.consume(item.message)).state,'drained');
}
assert.equal(accepted.size,3);assert.equal(attempts.get(a),2);assert.equal(attempts.has(d),false);
assert.equal(db.prepare('SELECT count(*) n FROM lab_pass_routes').get().n,0);
assert.deepEqual(await queue.consume(firstWake),{state:'drained',attempted:0,sent:0});
assert.equal(await queue.start(firstDraw),'idle');assert.equal(await queue.start(lastDraw),'idle');
const e=id(5);db.prepare('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)').run(e,'a'.repeat(64),'endpoint-'+e,clock+86400);
await put(e);const {row,plan}=await checked(e);assert.ok(await store.reserve(row,plan,id(++seq)));
assert.equal(await queue.start(firstDraw),'deferred');clock+=120;
assert.deepEqual(await queue.consume(messages.shift().message),{state:'drained',attempted:1,sent:0});
assert.equal(attempts.has(e),false);assert.equal(db.prepare('SELECT count(*) n FROM lab_pass_routes').get().n,0);
assert.equal(db.prepare('SELECT count(*) n FROM lab_pass WHERE cipher IS NOT NULL').get().n,0);
assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
db.close();
console.log('PASS_QUEUE: indexed dependencies, earlier draw published last, 3 accepted notices, isolated 429, independent signals, revoke, handoff recovery, expired lease and idle silence; synthetic provider.');
