import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createDeliveryStore} from './delivery-store.mjs';
import {createDispatchStore} from './dispatch-store.mjs';
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
for(const p of ['0001_storage.sql','0002_revision.sql','0005_deliveries.sql','0008_dispatch.sql'])db.exec(readFileSync(new URL('migrations/'+p,import.meta.url),'utf8'));
const adapter={prepare(sql){return {bind:(...args)=>({sql,args,first:async()=>db.prepare(sql).get(...args)??null,all:async()=>({success:true,results:db.prepare(sql).all(...args)})})}},batch:async statements=>{db.exec('BEGIN');try{const r=statements.map(s=>({success:true,results:db.prepare(s.sql).all(...s.args)}));db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}};
const now=1800000000,group=createDeliveryStore(adapter),store=createDispatchStore(adapter),token=n=>String(n).padStart(32,'0');
function fixture(id){db.prepare("INSERT INTO installations VALUES (?,?,'web','synthetic',?)").run(id,'0'.repeat(64),now+3600);db.prepare("INSERT INTO ticket_heads VALUES (?,'t',1,'pending')").run(id);db.prepare("INSERT INTO pending_tickets VALUES (?,'t',1,'synthetic',?)").run(id,now+3600);db.prepare("INSERT INTO notices(installation_id,ticket_id,revision,ready_at,expires_at) VALUES (?,'t',1,?,?)").run(id,now-200,now+3600)}
fixture('a');await group.claim('a','d1',now);
const jobs=await Promise.all([store.reserve(token(1),now),store.reserve(token(2),now)]);assert.equal(jobs.filter(Boolean).length,1);const j=jobs.find(Boolean);
assert.equal((await store.authorize(j,now)).count,1);assert.equal(await store.settle(j,'retry',now,now+60),true);assert.equal(await store.reserve(token(3),now+59),null);
const k=await store.reserve(token(4),now+60);assert.equal(k.attempts,2);assert.equal(await store.settle(j,'sent',now+60,null),false);assert.equal(await store.settle(k,'sent',now+60,null),true);assert.equal(db.prepare("SELECT status FROM notices WHERE installation_id='a'").get().status,'sent');
fixture('b');await group.claim('b','d2',now);const l=await store.reserve(token(5),now);assert.equal(await store.reserve(token(6),now+121),null);assert.equal(await store.settle(l,'sent',now+121,null),false);
fixture('c');await group.claim('c','d3',now);const m=await store.reserve(token(7),now);db.prepare("UPDATE ticket_heads SET revision=2,state='deleted' WHERE installation_id='c'").run();assert.equal(await store.authorize(m,now),null);
assert.equal(db.prepare("SELECT state FROM notification_deliveries WHERE id='d3'").get().state,'cancelled');db.close();console.log('Dispatch SQLite: exclusive reservation, retry, fencing, expiry and revision cancellation verified');
