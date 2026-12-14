import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createDeliveryStore} from './delivery-store.mjs';
import {createDispatchStore} from './dispatch-store.mjs';
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
for(const p of ['0001_storage.sql','0002_revision.sql','0003_guard.sql','0005_deliveries.sql','0006_publication_queue.sql','0007_publication_replacement.sql','0008_dispatch.sql','0009_subscription_renewal.sql','0010_notice_corrections.sql','0011_notice_recheck.sql'])db.exec(readFileSync(new URL('migrations/'+p,import.meta.url),'utf8'));
const adapter={prepare(sql){return {first:async()=>db.prepare(sql).get()??null,bind:(...args)=>({sql,args,first:async()=>db.prepare(sql).get(...args)??null,all:async()=>({success:true,results:db.prepare(sql).all(...args)}),run:async()=>({success:true,meta:{changes:Number(db.prepare(sql).run(...args).changes)}})})}},batch:async statements=>{db.exec('BEGIN');try{const r=statements.map(s=>({success:true,results:db.prepare(s.sql).all(...s.args)}));db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}};
import {createNotificationCleanup} from './notification-cleanup.mjs';
const now=1800000000,env={LOTOSCAN_ENV:'notifications-staging-v1',NOTIFICATION_CLEANUP_ENABLED:'1',NOTIFICATIONS_DB:adapter};
let logs=[];const cleanup=createNotificationCleanup({nowSeconds:()=>now,report:r=>logs.push(r)});
function installation(id,expiry){db.prepare("INSERT INTO installations VALUES (?,?,'web','synthetic',?)").run(id,'0'.repeat(64),expiry)}
function pending(id,t,expiry){db.prepare("INSERT INTO ticket_heads VALUES (?,?,1,'pending')").run(id,t);db.prepare("INSERT INTO pending_tickets VALUES (?,?,1,'cipher',?)").run(id,t,expiry);db.prepare("INSERT INTO draw_routes VALUES ('BONO:date:2026-12-12',?,?,1)").run(id,t)}
for(let i=0;i<11;i++){const id='expired-'+i;installation(id,now-1);pending(id,'t',now-1)}
installation('valid',now+3600);pending('valid','future',now+3600);pending('valid','old',now-1);
pending('valid','notice',now+3600);db.prepare("INSERT INTO notices(installation_id,ticket_id,revision,ready_at,expires_at) VALUES ('valid','notice',1,?,?)").run(now-300,now-1);
pending('valid','new-notice',now+3600);db.prepare("INSERT INTO notices(installation_id,ticket_id,revision,ready_at,expires_at) VALUES ('valid','new-notice',1,?,?)").run(now-200,now+600);
assert.equal(await cleanup.run({...env,NOTIFICATION_CLEANUP_ENABLED:'0'}),null);
const r=await cleanup.run(env);assert.equal(r.installations,10);assert.equal(r.pending,2);assert.equal(r.notices,1);assert.equal(r.more,true);
assert.equal(db.prepare("SELECT state FROM ticket_heads WHERE installation_id='valid' AND ticket_id='old'").get().state,'closed');
assert.equal(db.prepare("SELECT count(*) n FROM notice_recheck_receipts WHERE installation_id='valid'").get().n,1);
assert.equal(db.prepare("SELECT count(*) n FROM pending_tickets WHERE installation_id='valid'").get().n,1);
assert.equal((await cleanup.run(env)).installations,1);
assert.deepEqual(await cleanup.run(env),{installations:0,pending:0,notices:0,copies:0,deliveries:0,more:false});
assert.equal(db.prepare('SELECT count(*) n FROM installations').get().n,1);
db.exec('DELETE FROM notification_test_guard');assert.equal(await cleanup.run(env),null);assert.deepEqual(logs.at(-1),{error:true});
db.close();console.log('Notification cleanup: bounded deletion, cascades, expired receipt cleanup, replay heads, live data preservation and isolation verified');
