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
const {createDeliveryPump}=await import('./delivery-pump.mjs');
let sends=0,clock=now,seq=100;
const pump=createDeliveryPump({db:adapter,nowSeconds:()=>clock,randomToken:()=>token(++seq),send:async j=>{sends++;assert.equal(j.count,1);return {outcome:'accepted'}}});
assert.deepEqual(await pump.tick(),{grouped:false,outcome:'idle'});
fixture('a');assert.deepEqual(await pump.tick(),{grouped:true,outcome:'sent'});
assert.deepEqual(await pump.tick(),{grouped:false,outcome:'idle'});assert.equal(sends,1);
assert.equal(db.prepare("SELECT status FROM notices WHERE installation_id='a'").get().status,'sent');
db.close();console.log('Delivery pump: grouping, dispatch and replay verified');
