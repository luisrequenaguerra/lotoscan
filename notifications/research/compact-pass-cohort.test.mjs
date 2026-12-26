import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {schema,nextSql,pageSql} from './compact-pass-cohort.mjs';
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
db.close();
