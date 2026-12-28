import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHybridReserve} from './compact-hybrid-reserve.mjs';
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
db.exec(readFileSync(new URL('./meter-migrations/0001_synthetic_meter.sql',import.meta.url),'utf8'));
let batchCalls=0;
const adapter={prepare(s){return {bind:(...args)=>({
 execute:()=>({success:true,results:db.prepare(s).all(...args)}),
 all:async()=>({success:true,results:db.prepare(s).all(...args)}),
 first:async()=>db.prepare(s).get(...args)??null
 })}},async batch(stmts){batchCalls++;db.exec('BEGIN');try{const results=stmts.map(s=>s.execute());db.exec('COMMIT');return results}catch(e){db.exec('ROLLBACK');throw e}}};
let clock=1800000000,seq=100;
const hybrid=createHybridReserve({db:adapter,nowSeconds:()=>clock});
const id=n=>n.toString(16).padStart(32,'0'),lease=()=>id(++seq);
const draw='BONO:2009-01-01',deps=['LAPR:2009-01-01','LAPR:2009-01-02'],keys=deps.map(x=>x.replace(':',':date:'));
for(const k of [draw,...deps])db.prepare('INSERT INTO lab_draw_epoch VALUES(?,1,1)').run(k);
const owners=Array.from({length:6},(_,i)=>id(i+1));
for(const [i,owner] of owners.entries()){
 db.prepare('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)').run(owner,'a'.repeat(64),'endpoint-'+owner,clock+86400);
 db.prepare("INSERT INTO lab_owner_draw(draw_key,owner,revision,cipher,state) VALUES(?,?,1,'synthetic','pending')").run(draw,owner);
 if(i%2)db.prepare("INSERT INTO lab_pass(owner,ticket_id,revision,dependencies,cipher,state) VALUES(?,'receipt:pass',1,?,'synthetic-pass','pending')").run(owner,JSON.stringify(keys));
}
const items=owners.map((owner,i)=>({owner,ordinary:[{draw,revision:1,epoch:1,cipher:'synthetic'}],passes:i%2?[{ticketId:'receipt:pass',revision:1,cipher:'synthetic-pass',evidence:keys.map(key=>({key,epoch:1}))}]:[],lease:lease()}));
const jobs=await hybrid.reserveWave(items);
assert.deepEqual(jobs.map(j=>j.kind),['ordinary','mixed','ordinary','mixed','ordinary','mixed']);
assert.equal(batchCalls,1);
assert.equal(db.prepare('SELECT count(*) n FROM lab_mixed_jobs').get().n,3);
assert.deepEqual(await Promise.all(jobs.map(j=>hybrid.authorized(j))),Array(6).fill(true));
// Revocation affects one direct reservation and one mixed reservation.
for(const owner of [owners[4],owners[5]])db.prepare('UPDATE lab_installations SET enabled=0 WHERE id=?').run(owner);
assert.equal(await hybrid.authorized(jobs[4]),false);assert.equal(await hybrid.authorized(jobs[5]),false);
const outcomes=['accepted','accepted','retry429','unknown','unsent','unsent'];
const states=await hybrid.settleWave(jobs.map((job,i)=>({job,outcome:outcomes[i],retryAfter:90})));
assert.deepEqual(states,['sent','sent','retry','stopped','unconfirmed','unconfirmed']);assert.equal(batchCalls,2);
assert.equal(db.prepare('SELECT count(*) n FROM lab_mixed_jobs').get().n,0);
const ordinaryStates=owners.map(owner=>db.prepare('SELECT state FROM lab_owner_draw WHERE owner=?').get(owner).state);
assert.deepEqual(ordinaryStates,['sent','sent','pending','stopped','revoked','revoked']);
assert.equal(await hybrid.reserve(owners[2],items[2].ordinary,[],lease()),null);
clock+=90;
const retry=await hybrid.reserve(owners[2],items[2].ordinary,[],lease());assert.ok(retry);
assert.equal(await hybrid.authorized(retry),true);
assert.equal(await hybrid.settle(retry,'retry429',-1),'stopped');
assert.equal(await hybrid.reserve(owners[2],items[2].ordinary,[],lease()),null);
assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
db.close();
console.log('HYBRID_RESERVE: heterogeneous batch, direct/mixed isolation, accepted/429/unknown/revoked outcomes, invalid retry, no terminal replay');
