import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createDeliveryStore} from './delivery-store.mjs';
import {createDispatchStore} from './dispatch-store.mjs';
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
for(const p of ['0001_storage.sql','0002_revision.sql','0003_guard.sql','0005_deliveries.sql','0006_publication_queue.sql','0007_publication_replacement.sql','0008_dispatch.sql','0009_subscription_renewal.sql','0010_notice_corrections.sql','0011_notice_recheck.sql'])db.exec(readFileSync(new URL('migrations/'+p,import.meta.url),'utf8'));
const adapter={prepare(sql){return {first:async()=>db.prepare(sql).get()??null,bind:(...args)=>({sql,args,first:async()=>db.prepare(sql).get(...args)??null,all:async()=>({success:true,results:db.prepare(sql).all(...args)}),run:async()=>({success:true,meta:{changes:Number(db.prepare(sql).run(...args).changes)}})})}},batch:async statements=>{db.exec('BEGIN');try{const r=statements.map(s=>({success:true,results:db.prepare(s.sql).all(...s.args)}));db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}};
import {webcrypto} from 'node:crypto';
import {intakeCrypto} from './publication-intake-crypto.mjs';
import {handlePublicationHttp} from './publication-intake-http.mjs';
import {pilotBaseline} from './baseline-initialization.mjs';
import {createStagingWorker} from './core.mjs';
const now=1800000000,env={LOTOSCAN_ENV:'notifications-staging-v1',PUBLICATION_PILOT_MODE:'status',PUBLICATION_INTAKE_ENABLED:'1',STAGING_SECRET:'a'.repeat(64),PUBLICATION_INTAKE_KEY:'b'.repeat(64),PUBLICATION_SIGNING_KEY:'c'.repeat(64),RECEIPT_ENCRYPTION_KEY:'d'.repeat(64),NOTIFICATIONS_DB:adapter};
db.prepare('INSERT INTO publication_checkpoint VALUES (1,?)').run(pilotBaseline);
const signer=await intakeCrypto(webcrypto,env.PUBLICATION_INTAKE_KEY);
let wakes=0;
const options={webcrypto,nowSeconds:()=>now,fetcher:async()=>{throw Error('no network expected')},onAccepted:r=>{if(r.body.state==='active')wakes++}};
async function call(body,wrong=false,override={}){
 const bytes=new TextEncoder().encode(JSON.stringify(body)),timestamp=String(now),signature=wrong?'0'.repeat(64):await signer.sign(timestamp,bytes);
 return handlePublicationHttp(new Request('https://lotoscan-notifications-staging.luis-requena-guerra.workers.dev/internal/publication-v1',{method:'POST',headers:{'Content-Type':'application/json','X-LotoScan-Timestamp':timestamp,'X-LotoScan-Signature':signature},body:bytes}),{...env,...override},options)
}
let r=await call({v:1,op:'status'});assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,checkpoint:pilotBaseline,active:null});
assert.equal((await call({v:1,op:'status'},true)).status,401);
const missing=await call({v:1,op:'status'},false,{RECEIPT_ENCRYPTION_KEY:undefined});
assert.equal(missing.status,503);assert.deepEqual(await missing.json(),{ok:false,error:'configuration_invalid',checks:{intake:true,signing:true,receipt:false,staging:true,distinct:true}});
const unauth=await call({v:1,op:'status'},true,{RECEIPT_ENCRYPTION_KEY:undefined});assert.equal(unauth.status,401);assert.equal((await unauth.json()).checks,undefined);
assert.equal((await call({v:1,op:'status'},false,{PUBLICATION_INTAKE_KEY:undefined})).status,503);
const duplicate=await call({v:1,op:'status'},false,{RECEIPT_ENCRYPTION_KEY:env.PUBLICATION_SIGNING_KEY});
assert.equal((await duplicate.json()).checks.distinct,false);
assert.equal((await call({v:1,op:'submit',plan:{}})).status,403);
assert.equal((await call({v:1,op:'status',extra:1})).status,403);
const worker=createStagingWorker({randomId:()=> 'f'.repeat(32),nowSeconds:()=>now});
for(const p of ['generate-pilot-keys','generate-pilot-key/intake','generate-pilot-key/signing','generate-pilot-key/receipt'])assert.equal((await worker.handle({method:'POST',path:'/internal/'+p,authorization:'Bearer '+env.STAGING_SECRET,hasBody:false,hasQuery:false},env)).status,404);
assert.equal(wakes,0);assert.equal(db.prepare('SELECT count(*) n FROM publication_jobs').get().n,0);
const {createStatusWorker}=await import('./publisher-status-worker.mjs');
let handled=0;const publicWorker=createStatusWorker(async()=>{handled++;return new Response('{}',{status:200})});
const base='https://lotoscan-notifications-staging.luis-requena-guerra.workers.dev';
for(const path of ['/','/internal/generate-pilot-key/intake','/internal/initialize-publication','/internal/smoke','/lab']){
 assert.equal((await publicWorker.fetch(new Request(base+path),env)).status,404);
}
assert.equal((await publicWorker.fetch(new Request(base+'/internal/publication-v1'),{...env,PUBLICATION_PILOT_MODE:'wrong'})).status,404);
assert.equal(handled,0);assert.equal((await publicWorker.fetch(new Request(base+'/internal/publication-v1'),env)).status,200);assert.equal(handled,1);assert.equal(publicWorker.scheduled,undefined);
db.close();console.log('Publisher status pilot: real HMAC, read-only checkpoint, invalid signature and submit rejection, key routes removed');
