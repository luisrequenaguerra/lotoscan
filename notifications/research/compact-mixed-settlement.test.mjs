import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {schema as compact,createCompactDrawStore} from './compact-draw-store.mjs';
import {schema as consent,purgeTrigger} from './compact-consent.mjs';
import {schema as passSchema,createPassStore} from './compact-pass-store.mjs';
import {schema as routes} from './compact-pass-queue.mjs';
import {schema,createMixedReserve} from './compact-mixed-reserve.mjs';
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');db.exec(compact+consent+purgeTrigger+passSchema+routes+schema);
const cache=new Map(),get=s=>{if(!cache.has(s))cache.set(s,db.prepare(s));return cache.get(s)};
const adapter={prepare(s){return {bind:(...args)=>({all:async()=>({success:true,results:get(s).all(...args)}),first:async()=>get(s).get(...args)??null})}}};
let clock=1800000000,seq=100;
const id=n=>n.toString(16).padStart(32,'0'),a=id(1),b=id(2),c=id(3),d=id(4);
const bono='BONO:2026-11-21',first='LAPR:2026-11-19',last='LAPR:2026-11-21',ticketId='receipt:lab-pass';
const keys=[first,last].map(k=>k.replace(':',':date:'));
const store=createCompactDrawStore(adapter),passes=createPassStore({db:adapter,nowSeconds:()=>clock}),mixed=createMixedReserve({db:adapter,nowSeconds:()=>clock});
for(const k of [bono,first,last])await store.publish(k,1,true);
for(const owner of [a,b,c,d]){
 db.prepare('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)').run(owner,'a'.repeat(64),'endpoint-'+owner,clock+86400);
 assert.ok(await store.register(bono,owner,1,'ordinary-'+owner));
 assert.ok(await passes.register({owner,ticketId,revision:1,keys,cipher:'pass-'+owner}));
}
const plan=(owner,epoch=1)=>({ordinary:[{draw:bono,revision:1,epoch:1,cipher:'ordinary-'+owner}],passes:[{ticketId,revision:1,cipher:'pass-'+owner,evidence:keys.map((key,i)=>({key,epoch:i===0?epoch:1}))}]});
const claim=(owner,p=plan(owner))=>mixed.reserve(owner,p.ordinary,p.passes,id(++seq));
const state=owner=>[db.prepare('SELECT state FROM lab_owner_draw WHERE owner=?').get(owner).state,db.prepare('SELECT state FROM lab_pass WHERE owner=?').get(owner).state];
const changes=()=>db.prepare('SELECT total_changes() n').get().n;
const before=changes();
let job=await claim(a);assert.ok(job);assert.ok(await mixed.authorized(job));
assert.equal(await mixed.settle(job,'accepted'),'sent');assert.deepEqual(state(a),['sent','sent']);
assert.equal(await mixed.settle(job,'accepted'),'unconfirmed');assert.equal(await claim(a),null);
assert.equal(db.prepare('SELECT count(*) n FROM lab_pass_routes WHERE owner=?').get(a).n,0);
const ordinarySuccessChanges=changes()-before;
assert.equal(db.prepare('SELECT count(*) n FROM lab_mixed_jobs').get().n,0);
job=await claim(b);assert.ok(job);await store.publish(first,2,true);
assert.equal(await mixed.authorized(job),false);
assert.equal(await mixed.settle(job,'unsent'),'not_authorized');assert.deepEqual(state(b),['pending','pending']);
assert.equal(db.prepare('SELECT attempts FROM lab_pass WHERE owner=?').get(b).attempts,0);
job=await claim(b,plan(b,2));assert.ok(await mixed.authorized(job));
assert.equal(await mixed.settle(job,'retry429',90),'retry');
assert.equal(await claim(b,plan(b,2)),null);
const independent=await claim(c,plan(c,2));assert.ok(await mixed.authorized(independent));
assert.equal(await mixed.settle(independent,'unknown'),'stopped');assert.deepEqual(state(c),['stopped','stopped']);
clock+=89;assert.equal(await claim(b,plan(b,2)),null);clock++;
for(let n=2;n<=4;n++){
 job=await claim(b,plan(b,2));assert.ok(job);assert.ok(await mixed.authorized(job));
 assert.equal(await mixed.settle(job,'retry429',90),n<4?'retry':'stopped');
 if(n<4)clock+=Math.max(90,60*2**(n-1));
}
assert.deepEqual(state(b),['stopped','stopped']);assert.equal(await claim(b,plan(b,2)),null);
job=await claim(d,plan(d,2));assert.ok(job);
assert.equal(await mixed.settle(job,'expired'),'unconfirmed');
clock+=120;assert.equal(await mixed.settle(job,'accepted'),'unconfirmed');
assert.equal(await mixed.settle(job,'expired'),'stopped');assert.deepEqual(state(d),['stopped','stopped']);
const e=id(5),f=id(6);
for(const owner of [e,f]){
 db.prepare('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)').run(owner,'a'.repeat(64),'endpoint-'+owner,clock+86400);
 assert.ok(await store.register(bono,owner,1,'ordinary-'+owner));
 assert.ok(await passes.register({owner,ticketId,revision:1,keys,cipher:'pass-'+owner}));
}
job=await claim(e,plan(e,2));assert.ok(job);
db.prepare('UPDATE lab_installations SET enabled=0 WHERE id=?').run(e);
assert.equal(await mixed.settle(job,'accepted'),'unconfirmed');assert.deepEqual(state(e),['revoked','revoked']);
// Deliberately corrupt one reserved member in the isolated fixture. The
// terminal trigger must roll back the other update, leaving work visible.
job=await claim(f,plan(f,2));assert.ok(job);
db.prepare("UPDATE lab_pass SET state='pending',evidence=NULL,lease=NULL,lease_until=NULL WHERE owner=?").run(f);
assert.equal(await mixed.settle(job,'accepted'),'unconfirmed');
assert.deepEqual(state(f),['dispatching','pending']);
assert.equal(db.prepare('SELECT outcome FROM lab_mixed_jobs WHERE owner=?').get(f).outcome,null);
db.prepare('UPDATE lab_installations SET enabled=0 WHERE id=?').run(f);
assert.equal(db.prepare('SELECT count(*) n FROM lab_mixed_jobs').get().n,0);
assert.equal(db.prepare('SELECT count(*) n FROM lab_pass_routes').get().n,0);
assert.equal(db.prepare('SELECT count(*) n FROM lab_pass WHERE cipher IS NOT NULL').get().n,0);
assert.equal(db.prepare('SELECT count(*) n FROM lab_owner_draw WHERE cipher IS NOT NULL').get().n,0);
assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
console.log('MIXED_SETTLEMENT '+JSON.stringify({normalMixedNoticeRowChanges:ordinarySuccessChanges,includesRouteCleanup:true,notes:'SQLite row changes only; excludes index writes and registration'}));
console.log('Mixed settlement: atomic close, correction release, 429 backoff and cap, independent owner, ambiguous expiry, revocation, stale member rollback; synthetic only.');
db.close();
