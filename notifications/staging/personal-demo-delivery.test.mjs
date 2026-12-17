import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createDeliveryStore} from './delivery-store.mjs';
import {createDispatchStore} from './dispatch-store.mjs';
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
for(const p of ['0001_storage.sql','0002_revision.sql','0003_guard.sql','0005_deliveries.sql','0006_publication_queue.sql','0007_publication_replacement.sql','0008_dispatch.sql','0010_notice_corrections.sql','0016_personal_pilot_invitation.sql'])db.exec(readFileSync(new URL('migrations/'+p,import.meta.url),'utf8'));
const adapter={prepare(sql){return {first:async()=>db.prepare(sql).get()??null,bind:(...args)=>({sql,args,first:async()=>db.prepare(sql).get(...args)??null,all:async()=>({success:true,results:db.prepare(sql).all(...args)})})}},batch:async statements=>{db.exec('BEGIN');try{const r=statements.map(s=>({success:true,results:db.prepare(s.sql).all(...s.args)}));db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}};
import {webcrypto} from 'node:crypto';
import crypt from '../crypto.js';
import {runDemoDelivery} from './personal-demo-delivery.mjs';
import {runRealPilotDelivery,runPersonalDelivery} from './personal-delivery-mode.mjs';
import {demoId} from './personal-demo-fixture.mjs';
import {makeDeliveryRuntime} from './delivery-runtime.mjs';
let now=1800000000;const raw=webcrypto.getRandomValues(new Uint8Array(32)),hex=b=>Buffer.from(b).toString('hex'),b64=b=>Buffer.from(b).toString('base64url');
const vapid=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
const peer=await webcrypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
const env={PERSONAL_PILOT_ENABLED:'1',PERSONAL_DEMO_TICKET_ENABLED:'1',PERSONAL_TICKET_API_ENABLED:'0',PERSONAL_TEST_PUSH_ENABLED:'0',PERSONAL_DEMO_DELIVERY_ENABLED:'1',LOTOSCAN_ENV:'notifications-staging-v1',PERSONAL_DELIVERY_ENABLED:'1',NOTIFICATIONS_DB:adapter,ENDPOINT_ENCRYPTION_KEY:hex(raw),RECEIPT_ENCRYPTION_KEY:'1'.repeat(64),PUBLICATION_SIGNING_KEY:'2'.repeat(64),PUBLICATION_INTAKE_KEY:'3'.repeat(64),STAGING_SECRET:'4'.repeat(64),PERSONAL_VAPID_JWK:JSON.stringify(await webcrypto.subtle.exportKey('jwk',vapid.privateKey)),PERSONAL_VAPID_SUBJECT:'https://luisrequenaguerra.github.io/lotoscan/'};
const endpoint='https://web.push.apple.com/synthetic',sub={endpoint,expirationTime:null,keys:{p256dh:b64(await webcrypto.subtle.exportKey('raw',peer.publicKey)),auth:b64(webcrypto.getRandomValues(new Uint8Array(16)))}};
const cipher=crypt.createCrypto(webcrypto,new Map([['endpoint1',raw]]),'endpoint1');
let calls=0,status=201,intercept=false;
const fetcher=async(url,init)=>{calls++;assert.equal(url,endpoint);assert.equal(init.method,'POST');assert.equal(init.redirect,'manual');assert.equal(init.headers['Content-Encoding'],'aes128gcm');assert.match(init.headers.Authorization,/^vapid t=/);assert.ok(init.body instanceof Uint8Array);assert.ok(!Buffer.from(init.body).includes(Buffer.from('Tienes')));assert.ok(init.signal);return {status}};

const run=(e=env)=>runDemoDelivery(e,()=>now,{webcrypto,fetcher});
assert.deepEqual(await run({...env,PERSONAL_DEMO_DELIVERY_ENABLED:'0'}),{state:'disabled'});
assert.deepEqual(await run(),{state:'idle'});assert.equal(calls,0);
const id='a'.repeat(32),sealed=await cipher.seal(sub,{installationId:id,purpose:'endpoint'});
db.prepare("INSERT INTO installations VALUES (?,?,'web',?,?)").run(id,'0'.repeat(64),sealed,now+3600);
db.prepare("INSERT INTO personal_pilot_invitation VALUES (1,?,?,?)").run('b'.repeat(64),now+1800,id);
db.prepare("INSERT INTO ticket_heads VALUES (?, ?,1,'pending')").run(id,demoId);
db.prepare("INSERT INTO pending_tickets VALUES (?,?,1,'synthetic',?)").run(id,demoId,now+3600);
assert.deepEqual(await run(),{state:'idle'});assert.equal(calls,0);
db.prepare("INSERT INTO notices(installation_id,ticket_id,revision,ready_at,expires_at) VALUES (?,?,1,?,?)").run(id,demoId,now,now+3600);
assert.deepEqual(await run(),{state:'idle'});now+=120;
db.prepare("INSERT INTO ticket_heads VALUES (?,'foreign',1,'deleted')").run(id);
assert.deepEqual(await run(),{state:'idle'});assert.equal(calls,0);
db.prepare("DELETE FROM ticket_heads WHERE ticket_id='foreign'").run();
assert.deepEqual(await run(),{state:'processed',grouped:true,outcome:'sent'});
assert.deepEqual(await run(),{state:'idle'});assert.equal(calls,1);
assert.equal(db.prepare("SELECT count(*) n FROM notification_deliveries WHERE state='sent'").get().n,1);
// New revision of the same synthetic identity; preserve the first sent receipt.
now+=600;
db.prepare("UPDATE ticket_heads SET revision=2,state='pending' WHERE installation_id=? AND ticket_id=?").run(id,demoId);
db.prepare("INSERT INTO pending_tickets VALUES (?,?,2,'synthetic-next',?)").run(id,demoId,now+3600);
assert.deepEqual(await run(),{state:'idle'});assert.equal(calls,1);
db.prepare("INSERT INTO notices(installation_id,ticket_id,revision,ready_at,expires_at) VALUES (?,?,2,?,?)").run(id,demoId,now,now+3600);
assert.deepEqual(await run(),{state:'idle'});now+=120;
assert.deepEqual(await run(),{state:'processed',grouped:true,outcome:'sent'});assert.deepEqual(await run(),{state:'idle'});assert.equal(calls,2);
assert.equal(db.prepare("SELECT count(*) n FROM notification_deliveries WHERE state='sent'").get().n,2);
assert.equal(db.prepare("SELECT count(*) n FROM notices WHERE status='sent'").get().n,2);
// Real mode deliberately cannot activate with any demo or test-push flag.
const real={...env,PERSONAL_REAL_PILOT_DELIVERY_ENABLED:'1',PERSONAL_TICKET_API_ENABLED:'1',PERSONAL_DEMO_TICKET_ENABLED:'0',PERSONAL_DEMO_DELIVERY_ENABLED:'0'};
const runReal=(e=real,extra={})=>runRealPilotDelivery(e,()=>now,{webcrypto,fetcher,...extra});
assert.deepEqual(await runReal(env),{state:'disabled'});
assert.deepEqual(await runPersonalDelivery({...env,PERSONAL_REAL_PILOT_DELIVERY_ENABLED:'1'},()=>now,{webcrypto,fetcher}),{state:'disabled'});
for(const key of ['PERSONAL_DEMO_TICKET_ENABLED','PERSONAL_DEMO_DELIVERY_ENABLED','PERSONAL_TEST_PUSH_ENABLED'])assert.deepEqual(await runReal({...real,[key]:'1'}),{state:'disabled'});
assert.deepEqual(await runReal(),{state:'idle'});
const addNotice=ticket=>{
 db.prepare("INSERT INTO ticket_heads VALUES (?, ?,1,'pending')").run(id,ticket);
 db.prepare("INSERT INTO pending_tickets VALUES (?,?,1,'synthetic',?)").run(id,ticket,now+3600);
 db.prepare("INSERT INTO notices(installation_id,ticket_id,revision,ready_at,expires_at) VALUES (?,?,1,?,?)").run(id,ticket,now,now+3600);
};
addNotice('real-pilot-first');addNotice('real-pilot-second');
assert.deepEqual(await runReal(),{state:'idle'});now+=120;
const other='f'.repeat(32);
const addForeign=()=>db.prepare("INSERT INTO installations VALUES (?,?,'web','fixture',?)").run(other,'9'.repeat(64),now+3600);
const removeForeign=()=>db.prepare("DELETE FROM installations WHERE id=?").run(other);
addForeign();assert.deepEqual(await runReal(),{state:'idle'});removeForeign();assert.equal(calls,2);
// A demo revision still pending blocks all real delivery, even before a notice.
db.prepare("UPDATE ticket_heads SET revision=3,state='pending' WHERE installation_id=? AND ticket_id=?").run(id,demoId);
db.prepare("INSERT INTO pending_tickets VALUES (?,?,3,'synthetic-third',?)").run(id,demoId,now+3600);
assert.deepEqual(await runReal(),{state:'idle'});assert.equal(calls,2);
// A deletion is a new revision, never an in-place transition.
db.prepare("UPDATE ticket_heads SET revision=4,state='deleted' WHERE ticket_id=?").run(demoId);
// An unexpected owner introduced after readiness must also stop the send at
// the final atomic authorization, not just at the initial idle probe.
assert.deepEqual(await runReal(real,{make:async(...args)=>{
 const runtime=await makeDeliveryRuntime(...args);addForeign();return runtime;
}}),{state:'processed',grouped:true,outcome:'cancelled'});
assert.equal(calls,2);removeForeign();
assert.deepEqual(await runReal(),{state:'processed',grouped:true,outcome:'sent'});
assert.equal(calls,3);
assert.equal(db.prepare("SELECT count(*) n FROM notices WHERE ticket_id LIKE 'real-pilot-%' AND status='sent'").get().n,2);
assert.deepEqual(await runReal(),{state:'idle'});assert.equal(calls,3);
assert.deepEqual(await runPersonalDelivery(real,()=>now,{webcrypto,fetcher}),{state:'idle'});
console.log('Real pilot delivery: disabled default, exclusive modes, historic demo preserved, one owner, live demo blocked, final authorization race, grouping and no duplicate verified');
db.close();console.log('Demo delivery: one fictional ticket only, 120-second grouping, no idle send, durable no duplicate, actual crypto with simulated Apple passed');
