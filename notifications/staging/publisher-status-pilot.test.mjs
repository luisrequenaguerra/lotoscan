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
const {target,validPilotPlan,pilotAncestry,createPilotReader}=await import('./publication-queue-pilot.mjs');
const day='2026-12-14',ids={BONO:'1331601348',EDMS:'1331614100'},games=Object.fromEntries(Object.entries(ids).map(([code,id])=>[code,{[day]:{draw:{date:day,game_id:code,id_sorteo:id},source:{provider:'SELAE'},issues:[],result:{},prizes:[{}]}}]));
const bytes=new TextEncoder().encode(JSON.stringify({provider:'SELAE',schema_version:'1',games})),digest=Array.from(new Uint8Array(await webcrypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
const plan={from:pilotBaseline,to:target,conflicts:[],blocked:[],events:Object.entries(ids).map(([code,drawId])=>({key:code+':'+day,kind:'new',draft:{v:1,release:target,code,date:day,drawId,digest,round:null,season:null,supplementDigest:null}}))};
assert.equal(validPilotPlan(plan),true);
assert.equal(validPilotPlan({...plan,events:plan.events.slice(0,1)}),false);
assert.equal(pilotAncestry(pilotBaseline,target),true);
assert.equal(pilotAncestry(pilotBaseline,'f'.repeat(40)),false);
let apiCalls=0,artifactCalls=0;
options.fetcher=async url=>{
 if(url.startsWith('https://api.github.com/')){apiCalls++;throw Error('unexpected API call')}
 artifactCalls++;return new Response(bytes);
};
await assert.rejects(createPilotReader(options.fetcher).readPublishedArtifact('f'.repeat(40),'resultados/selae-interfaz.json',4194304));

const queueMode={PUBLICATION_PILOT_MODE:'queue-pilot'};
r=await call({v:1,op:'status'},false,queueMode);assert.equal(r.status,200);assert.equal((await r.json()).proof.jobs,0);
assert.equal((await call({v:1,op:'submit',plan:{...plan,to:'f'.repeat(40)}},false,queueMode)).status,403);
const bad=structuredClone(plan);bad.events[0].draft.digest='f'.repeat(64);
r=await call({v:1,op:'submit',plan:bad},false,queueMode);assert.equal(r.status,503);assert.deepEqual(await r.json(),{ok:false,error:'publication_unavailable',phase:'artifact',detail:'pilot artifact mismatch'});
assert.equal(db.prepare('SELECT count(*) n FROM publication_jobs').get().n,0);
r=await call({v:1,op:'submit',plan},false,queueMode);assert.equal(r.status,202);assert.deepEqual(await r.json(),{ok:true,state:'active',duplicate:false});
r=await call({v:1,op:'submit',plan},false,queueMode);assert.equal(r.status,200);assert.equal((await r.json()).duplicate,true);
r=await call({v:1,op:'status'},false,queueMode);assert.deepEqual(await r.json(),{ok:true,checkpoint:pilotBaseline,active:target,pilot:'queue-pilot',diagnosticVersion:3,proof:{batches:1,jobs:2,expectedJobs:2,installations:0,notices:0,deliveries:0}});
assert.equal((await publicWorker.fetch(new Request(base+'/internal/publication-v1'),{...env,...queueMode})).status,200);
assert.equal(apiCalls,0);assert.equal(artifactCalls,4);
const processMode={PUBLICATION_PILOT_MODE:'process-pilot'};
r=await call({v:1,op:'status'},false,processMode);assert.equal(r.status,200);assert.equal((await r.json()).proof.queued,2);
assert.equal((await call({v:1,op:'tick'},true,processMode)).status,401);
assert.equal((await call({v:1,op:'submit',plan},false,processMode)).status,403);
r=await call({v:1,op:'tick'},false,processMode);assert.equal(r.status,200);let out=await r.json();assert.deepEqual(out.result,{pages:1,failed:0,stale:0,finished:0});assert.equal(out.proof.done,1);assert.equal(out.checkpoint,pilotBaseline);
r=await call({v:1,op:'tick'},false,processMode);assert.equal(r.status,200);out=await r.json();assert.deepEqual(out.result,{pages:1,failed:0,stale:0,finished:1});assert.equal(out.checkpoint,target);assert.equal(out.active,null);assert.deepEqual(out.proof,{jobs:2,queued:0,leased:0,done:2,errors:0,installations:0,pending:0,routes:0,notices:0,deliveries:0});
r=await call({v:1,op:'tick'},false,processMode);assert.equal(r.status,200);assert.deepEqual((await r.json()).result,{pages:0,failed:0,stale:0,finished:0});
assert.equal(apiCalls,0);assert.equal(artifactCalls,8);
db.close();console.log('Publisher status pilot: real HMAC, read-only checkpoint, invalid signature and submit rejection, key routes removed');
