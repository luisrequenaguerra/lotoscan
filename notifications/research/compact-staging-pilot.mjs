// Isolated one-device, one-send staging pilot. Synthetic historical receipts
// only. Never bind a production or meter database. No scheduled recovery.
import {fixture} from './compact-cpu-fixture.mjs';
import {games} from './compact-cpu-results.mjs';
import {createCrypto} from '../server/crypto.mjs';
import {createVapid} from '../server/web-push.mjs';
import {createSubscriptionValidator} from '../server/subscription-validator.mjs';
import {createPersonalSender} from '../server/personal-sender.mjs';
import {createPilotSender} from './compact-pilot-sender.mjs';
import {createCompactSnapshot} from './compact-snapshot.mjs';
import {createPassPolicy} from './compact-pass-policy.mjs';
import {createCompactDrawStore} from './compact-draw-store.mjs';
import {createHybridReserve} from './compact-hybrid-reserve.mjs';
import {createMixedDispatch} from './compact-mixed-dispatch.mjs';
import {createMixedQueue} from './compact-mixed-queue.mjs';
import {statements as hybridSchema} from './compact-hybrid-pilot.mjs';
import {schema as quotaSchema,createQuotaGate} from './compact-quota-gate.mjs';
const selected=fixture.owners.find(x=>x.pass),owner=selected.owner;
const draw='BONO:2026-11-21',passDraws=['LAPR:2026-11-19','LAPR:2026-11-21'],keys=passDraws.map(x=>x.replace(':',':date:'));
const queueName='lotoscan-compact-pilot';
const guardSchema="CREATE TABLE compact_pilot_guard(id INTEGER PRIMARY KEY CHECK(id=1),environment TEXT NOT NULL CHECK(environment='compact-pilot-v1'),state TEXT NOT NULL CHECK(state IN('empty','enrolled','queued','started','sent','failed')),nonce TEXT)";
const now=()=>Math.floor(Date.now()/1000);
const random=()=>crypto.randomUUID().replaceAll('-','');
const hex=s=>Uint8Array.from(s.match(/../g),x=>parseInt(x,16));
async function all(db,s,...args){
 const p=db.prepare(s),r=await(args.length?p.bind(...args):p).all();
 if(!r?.success||!Array.isArray(r.results))throw Error('pilot database');
 return r.results;
}
async function config(env){
 if(env.PILOT_ENABLED!=='1'||env.PILOT_ENV!=='compact-pilot-v1'||!env.PILOT_DB||!env.PILOT_QUEUE||!/^[a-f0-9]{64}$/.test(env.PILOT_TOKEN??'')||!/^[a-f0-9]{64}$/.test(env.PILOT_ENDPOINT_KEY??'')||env.PILOT_TOKEN===env.PILOT_ENDPOINT_KEY)throw Error('pilot disabled');
 const db=env.PILOT_DB,g=await db.prepare("SELECT environment,state,nonce FROM compact_pilot_guard WHERE id=1").first();
 if(g?.environment!=='compact-pilot-v1')throw Error('pilot guard');
 const vapid=await createVapid(crypto,JSON.parse(env.PILOT_VAPID_JWK),env.PILOT_VAPID_SUBJECT);
 const validate=createSubscriptionValidator({importPublicKey:b=>crypto.subtle.importKey('raw',b,{name:'ECDH',namedCurve:'P-256'},false,[])}).validate;
 const endpointCipher=createCrypto(crypto,new Map([['pilot1',hex(env.PILOT_ENDPOINT_KEY)]]),'pilot1');
 return {db,g,vapid,validate,endpointCipher};
}
async function enroll(env,subscription){
 const {db,g,validate,endpointCipher}=await config(env);
 if(g.state!=='empty')throw Error('already enrolled');
 const sub=await validate(subscription),t=now();
 if(sub.expirationTime!==null&&sub.expirationTime<=Date.now())throw Error('expired');
 const sealed=await endpointCipher.seal(sub,{installationId:owner,purpose:'endpoint'});
 const statements=[];
 const add=(sql,...args)=>statements.push(db.prepare(sql).bind(...args));
 // The separate D1 must be initialized empty by the operator. Unique owner
 // and guard prevent replacement or enrollment races.
 add("INSERT INTO lab_installations SELECT ?,? ,?,1,?,1 WHERE EXISTS(SELECT 1 FROM compact_pilot_guard WHERE id=1 AND state='empty')",owner,'0'.repeat(64),sealed,t+3600);
 for(const d of [draw,...passDraws]){
  add('INSERT INTO lab_draw_epoch VALUES(?,1,1)',d);
  add('INSERT INTO lab_group_publications VALUES(?,1,?)',d,t-121);
 }
 add("INSERT INTO lab_owner_draw(draw_key,owner,revision,cipher,state) VALUES(?,?,1,?,'pending')",draw,owner,selected.ordinary);
 add("INSERT INTO lab_pass(owner,ticket_id,revision,dependencies,cipher,state) VALUES(?,'receipt:lab-pass',1,?,?,'pending')",owner,JSON.stringify(keys),selected.pass);
 add("UPDATE compact_pilot_guard SET state='enrolled' WHERE id=1 AND state='empty' RETURNING state");
 const result=await db.batch(statements);
 if(result.some(r=>!r.success)||result.at(-1)?.results?.[0]?.state!=='enrolled')throw Error('enrollment');
 return {state:'enrolled'};
}
async function launch(env){
 const {db,g}=await config(env);
 if(g.state!=='enrolled')throw Error('not enrolled');
 const nonce=random(),claimed=await all(db,"UPDATE compact_pilot_guard SET state='queued',nonce=? WHERE id=1 AND state='enrolled' RETURNING state",nonce);
 if(claimed.length!==1)throw Error('pilot already started');
 // Delay lets the user close the pilot app. Never retry an uncertain enqueue.
 await env.PILOT_QUEUE.send({v:1,nonce},{delaySeconds:20});
 return {state:'queued',delaySeconds:20};
}
async function consume(batch,env,{fetcher=(url,init)=>fetch(url,{...init,signal:AbortSignal.timeout(10000)})}={}){
 if(batch.queue!==queueName||batch.messages.length!==1)throw Error('pilot queue');
 const m=batch.messages[0],b=m.body;
 if(b?.v!==1||typeof b.nonce!=='string'||!/^[a-f0-9]{32}$/.test(b.nonce)){m.ack();return;}
 const {db,vapid,validate,endpointCipher}=await config(env);
 const rows=await all(db,"UPDATE compact_pilot_guard SET state='started' WHERE id=1 AND state='queued' AND nonce=? RETURNING state",b.nonce);
 if(rows.length!==1){m.ack();return;}
 let state='failed';
 try{
  const pre=await db.prepare("SELECT (SELECT count(*) FROM lab_installations) owners,(SELECT count(*) FROM lab_owner_draw) ordinary,(SELECT count(*) FROM lab_pass) passes,(SELECT count(*) FROM lab_mixed_jobs) jobs").first();
  if(pre?.owners!==1||pre.ordinary!==1||pre.passes!==1||pre.jobs!==0)throw Error('pilot isolation');
  const cipher=createCrypto(crypto,new Map([['lab1',Uint8Array.from(fixture.key)]]),'lab1'),snapshot=createCompactSnapshot({cipher}),policy=createPassPolicy(),store=createCompactDrawStore(db),reservations=createHybridReserve({db,nowSeconds:now});
  const evaluate=snapshot.evaluator({games:{BONO:games.BONO}});
  let attempts=0,accepted=0;
  const sender=createPersonalSender({openSubscription:(v,id)=>endpointCipher.open(v,{installationId:id,purpose:'endpoint'}),pushDeps:{webcrypto:crypto,vapid,validateSubscription:validate,nowSeconds:now,targetInstallation:owner,fetcher:async(url,init)=>{if(++attempts!==1)throw Error('pilot send cap');return fetcher(url,init)}}});
  const send=createPilotSender({enabled:true,installationId:owner,sender});
  const worker=createMixedDispatch({db,store,reservations,nowSeconds:now,randomToken:random,batchDiscovery:true,snapshot,cipher,policy,evaluateForDraw:async(d,e)=>{
   if(d!==draw||e!==1)throw Error('pilot draw');return evaluate;
  },loadEvidence:async requested=>{
   if(JSON.stringify(requested)!==JSON.stringify(keys))throw Error('pilot evidence');
   const r=await all(db,"SELECT d.value AS key,e.epoch,e.ready FROM json_each(?) d JOIN lab_draw_epoch e ON e.draw_key=replace(d.value,':date:',':') WHERE e.ready=1",JSON.stringify(keys));
   if(r.length!==2||r.some(x=>x.epoch!==1))throw Error('pilot evidence');
   return {epochs:new Map(r.map(x=>[x.key,{epoch:x.epoch,ready:true}])),trustedSnapshot:{games}};
  },send:async(job,fence)=>{if(job.ticketIds.length!==5)throw Error('pilot ticket count');const r=await send(job,fence);if(r.outcome==='accepted')accepted++;return r}});
  const gate=createQuotaGate({db,nowSeconds:now,budget:{writes:500,reads:5000,queueOps:20}});
  const q=createMixedQueue({db,reservations,dispatch:worker,nowSeconds:now,enabled:true,maxOwners:1,parallelOwners:1,cohortDiscovery:true,batchMutations:true,hybridRecovery:true,batchQueueReads:true,quota:{reserve:gate.reserve,startCost:{writes:10,reads:100,queueOps:3},consumeCost:{writes:150,reads:1500,queueOps:6}},sendWake:async()=>{throw Error('pilot does not retry')}});
  const result=await q.consume({type:'compact-mixed-wake-lab-v1',draw,createdAt:now()});
  if(result.state!=='drained'||result.sent!==1||attempts!==1||accepted!==1)throw Error('pilot incomplete');
  state='sent';
 }finally{
  // Purge real subscription ciphertext regardless of outcome, fail closed.
  await db.batch([db.prepare("UPDATE lab_installations SET enabled=0 WHERE id=?").bind(owner),db.prepare("UPDATE lab_installations SET endpoint_cipher='' WHERE id=?").bind(owner),db.prepare("UPDATE compact_pilot_guard SET state=?,nonce=NULL WHERE id=1 AND state='started'").bind(state)]);
  console.log(JSON.stringify({marker:'COMPACT_PILOT_END',state,owners:1,tickets:5}));
 }
 m.ack();
}
export {guardSchema,hybridSchema,quotaSchema,config,enroll,launch,consume,queueName};
