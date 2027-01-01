import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {schema,nextSql,pageSql,boundedNextSql,boundedPageSql,maintenanceSchema,createCohortMaintenance} from './compact-pass-cohort.mjs';
const db=new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys=ON');
db.exec(readFileSync(new URL('./meter-migrations/0001_synthetic_meter.sql',import.meta.url),'utf8'));
db.exec(schema);
const t=1800000000,draw='LAPR:2026-11-21',other='LAPR:2026-11-19',missing='LAPR:2026-11-26';
const key=d=>d.replace(':',':date:');
const deps=d=>JSON.stringify([draw,d].map(key).sort());
const addEpoch=db.prepare('INSERT INTO lab_draw_epoch VALUES(?,?,?)');
const addPub=db.prepare('INSERT INTO lab_group_publications VALUES(?,?,?)');
for(const d of [draw,other]){addEpoch.run(d,1,1);addPub.run(d,1,t-121)}
const insertOwner=db.prepare('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)');
const insertPass=db.prepare("INSERT INTO lab_pass(owner,ticket_id,revision,dependencies,cipher,state,available_at) VALUES(?,?,1,?,'synthetic','pending',?)");
const id=n=>n.toString(16).padStart(32,'0');
db.exec('BEGIN');
for(let n=1;n<=1008;n++){
 const owner=id(n);insertOwner.run(owner,'0'.repeat(64),'endpoint',t+86400);
 insertPass.run(owner,'receipt:a',deps(n<=1000?missing:other),0);
}
db.exec('COMMIT');
const next=()=>db.prepare(nextSql).get(draw,t).due;
const page=()=>db.prepare(pageSql).all(draw,t,t,t,8).map(x=>x.owner);
assert.equal(next(),t-1);
assert.deepEqual(page(),Array.from({length:8},(_,i)=>id(1001+i)));
assert.equal(db.prepare('SELECT count(*) n FROM lab_pass_cohort_routes WHERE draw_key=?').get(draw).n,2);
// The plan must use the partial index on the exact signature.
const plan=db.prepare('EXPLAIN QUERY PLAN '+pageSql).all(draw,t,t,t,8).map(x=>x.detail);
assert.ok(plan.some(x=>x.includes('lab_pass_cohort_pending')&&x.includes('dependencies=?')),JSON.stringify(plan));
// Earlier result corrected, and its publication must match the new epoch.
db.prepare('UPDATE lab_draw_epoch SET epoch=2,ready=0 WHERE draw_key=?').run(other);
assert.equal(next(),null);assert.deepEqual(page(),[]);
db.prepare('UPDATE lab_draw_epoch SET ready=1 WHERE draw_key=?').run(other);
assert.equal(next(),null);
db.prepare('UPDATE lab_group_publications SET epoch=2 WHERE draw_key=?').run(other);
assert.equal(next(),t-1);
// Explicit retry, revoked and expired consent, and duplicate receipts.
db.prepare('UPDATE lab_pass SET available_at=? WHERE owner=?').run(t+300,id(1001));
db.prepare('UPDATE lab_installations SET enabled=0 WHERE id=?').run(id(1002));
db.prepare('UPDATE lab_installations SET expires_at=? WHERE id=?').run(t,id(1003));
insertPass.run(id(1004),'receipt:b',deps(other),0);
assert.deepEqual(page(),Array.from({length:5},(_,i)=>id(1004+i)));
// Missing dependency finally arrives: the existing cohort becomes eligible
// without per-pass writes, even when publication order is reversed.
addEpoch.run(missing,1,1);addPub.run(missing,1,t-121);
assert.deepEqual(page(),Array.from({length:8},(_,i)=>id(i+1)));
assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
console.log('PASS_COHORT: 1000 incomplete passes, 8 ready, correction, retry, consent, duplicate owner and later dependency; plan='+JSON.stringify(plan));
// The formerly incomplete cohort is now ready (1000 owners). The bounded
// page selects a small indexed prefix rather than sorting the whole cohort.
const boundedNext=()=>db.prepare(boundedNextSql).get(draw,t).due;
const boundedPage=()=>db.prepare(boundedPageSql).all(draw,t,t,t,8).map(x=>x.owner);
assert.equal(boundedNext(),next());
assert.deepEqual(boundedPage(),page());
const boundedPlan=db.prepare('EXPLAIN QUERY PLAN '+boundedPageSql).all(draw,t,t,t,8).map(x=>x.detail);
assert.ok(boundedPlan.some(x=>x.includes('lab_pass_cohort_pending')&&x.includes('dependencies=?')),JSON.stringify(boundedPlan));
// Duplicated receipts cannot produce duplicated owners. A short page is
// permitted; a consumer must verify progress before scheduling continuation.
for(let n=0;n<40;n++)insertPass.run(id(1),'receipt:extra'+n,deps(missing),0);
const short=boundedPage();
assert.ok(short.includes(id(1)));assert.equal(new Set(short).size,short.length);
assert.ok(short.length<=8);
db.prepare("UPDATE lab_pass SET state='sent',cipher=NULL WHERE owner=?").run(id(1));
assert.ok(!boundedPage().includes(id(1)));assert.ok(boundedPage().includes(id(2)));
console.log('PASS_COHORT_BOUNDED: ready population, indexed prefix, duplicate owners and continuation; plan='+JSON.stringify(boundedPlan));
// Test maintenance separately: the extra live index is not part of the
// previously measured cohort query configuration.
db.exec(maintenanceSchema);
const adapter={prepare(s){return {bind:(...args)=>({all:async()=>({success:true,results:db.prepare(s).all(...args)})})}}};
const maintenance=createCohortMaintenance(adapter);
const stale='LAPR:2026-12-03',staleDeps=deps(stale);
const owner=id(2000);insertOwner.run(owner,'0'.repeat(64),'endpoint',t+86400);
insertPass.run(owner,'receipt:stale',staleDeps,0);
db.prepare("UPDATE lab_pass SET state='dispatching',lease='test',lease_until=? WHERE owner=?").run(t+120,owner);
async function sweep(){
 let cursor=null,removed=0,steps=0;
 do{const r=await maintenance.prune(cursor,2);assert.ok(r.scanned<=2);removed+=r.removed;cursor=r.cursor;assert.ok(++steps<20)}while(cursor);
 return removed;
}
assert.equal(await sweep(),0); // dispatching may return to pending
db.prepare("UPDATE lab_pass SET state='pending',lease=NULL,lease_until=NULL WHERE owner=?").run(owner);
assert.equal(await sweep(),0);
db.prepare("UPDATE lab_pass SET state='sent',cipher=NULL WHERE owner=?").run(owner);
assert.equal(await sweep(),2); // both routes for the now-terminal signature
assert.equal(db.prepare('SELECT count(*) n FROM lab_pass_cohort_routes WHERE dependencies=?').get(staleDeps).n,0);
insertPass.run(owner,'receipt:new',staleDeps,0);
assert.equal(db.prepare('SELECT count(*) n FROM lab_pass_cohort_routes WHERE dependencies=?').get(staleDeps).n,2);
assert.equal(await sweep(),0);
console.log('PASS_COHORT_MAINTENANCE: bounded cursor, live/retry safety, terminal cleanup and restoration');
db.close();
