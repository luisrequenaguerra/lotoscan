// One-shot latency rehearsal. Only the dedicated pilot DB and queue are accepted.
// Fixed historical fixtures, real checker, signed intake, one explicitly enrolled
// Apple endpoint; the other three lanes use simulated transport.
import {historicalFixture} from '../server/pipeline-fixture.mjs';
import {createProductionPublicationHttp} from '../server/publication-http.mjs';
import {makePublicationRuntime} from '../server/publication-runtime.mjs';
import {intakeCrypto} from '../server/publication-intake-crypto.mjs';
import {makeAttestation,deploymentEvidence} from '../server/publication-attestation.mjs';
import {createCrypto} from '../server/crypto.mjs';
import {createCompactBridgeRuntime} from '../server/compact-bridge-runtime.mjs';
import {createProductionDeliveryWake,queueName} from '../server/production-delivery-wake.mjs';
import {createDeliveryPump} from '../server/delivery-pump.mjs';
import {createPersonalSender} from '../server/personal-sender.mjs';
import {createSubscriptionValidator} from '../server/subscription-validator.mjs';
import {createVapid} from '../server/web-push.mjs';
const actualQueue='lotoscan-compact-pilot',repo='luisrequenaguerra/lotoscan',api='https://fast-pilot.invalid';
const day='2026-12-12',base='a'.repeat(40),release='b'.repeat(40),next='c'.repeat(40);
const ids=Array.from({length:4},(_,i)=>(i+1).toString(16).padStart(32,'0')),real=ids[0],fault=ids[3];
const normal='resultados/selae-interfaz.json',hip='resultados/hipica-complementaria.json',national='resultados/lnac/manifest.json';
const original=historicalFixture.games.BONO[day],enc=new TextEncoder();
const hex=b=>Array.from(b,v=>v.toString(16).padStart(2,'0')).join(''),raw=s=>Uint8Array.from(s.match(/../g),v=>parseInt(v,16));
const random=()=>hex(crypto.getRandomValues(new Uint8Array(16)));
const q=(db,s,...args)=>db.prepare(s).bind(...args);
async function all(db,s,...args){const r=await q(db,s,...args).all();if(r?.success!==true||!Array.isArray(r.results))throw Error('pilot storage');return r.results}
async function batch(db,statements){const r=await db.batch(statements);if(r.some(x=>x.success!==true))throw Error('pilot batch');return r}
function createFastPilot({nowMs=()=>Date.now(),fetcher=(url,init)=>fetch(url,{...init,signal:AbortSignal.timeout(10000)})}={}){
 const nowSeconds=()=>Math.floor(nowMs()/1000);
 async function config(env){
  if(env.FAST_PILOT_ENABLED!=='1'||env.PILOT_ENABLED!=='0'||env.PILOT_ENV!=='compact-pilot-v1'||!env.PILOT_DB||!env.PILOT_QUEUE||!/^[a-f0-9]{64}$/.test(env.PILOT_TOKEN??'')||!/^[a-f0-9]{64}$/.test(env.PILOT_ENDPOINT_KEY??'')||env.PILOT_TOKEN===env.PILOT_ENDPOINT_KEY)throw Error('pilot disabled');
  const db=env.PILOT_DB,g=await db.prepare("SELECT * FROM fast_pilot_guard WHERE id=1").first();
  const old=await db.prepare("SELECT state,(SELECT count(*) FROM lab_installations WHERE endpoint_cipher<>'') AS endpoints FROM compact_pilot_guard WHERE id=1 AND environment='compact-pilot-v1'").first();
  if(!g||!old||!['empty','sent','failed'].includes(old.state)||old.endpoints!==0)throw Error('pilot isolation');
  const hash=async b=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',b)));
  const derived=await Promise.all(['receipt','fingerprint','sign','intake','compact'].map(n=>hash(enc.encode('fast-pilot-v1:'+n+':'+env.PILOT_TOKEN))));
  const c={LOTOSCAN_ENV:'notifications-production-v1',NOTIFICATIONS_DB:db,NOTIFICATIONS_PUBLICATION_ENABLED:'1',ENDPOINT_ENCRYPTION_KEY:env.PILOT_ENDPOINT_KEY,RECEIPT_ENCRYPTION_KEY:derived[0],ENDPOINT_FINGERPRINT_KEY:derived[1],PUBLICATION_SIGNING_KEY:derived[2],PUBLICATION_INTAKE_KEY:derived[3],COMPACT_RECEIPT_ENCRYPTION_KEY:derived[4],NOTIFICATIONS_CAPACITY_PROFILE:'paid',NOTIFICATIONS_GROUPING_SECONDS:'15',NOTIFICATIONS_DELIVERY_PARTITIONS:'4',NOTIFICATIONS_DELIVERY_PARALLEL:'4',NOTIFICATIONS_DELIVERY_ENABLED:'1',NOTIFICATIONS_DELIVERY_WAKE_ENABLED:'1',NOTIFICATIONS_PUBLICATION_WAKE_ENABLED:'1',NOTIFICATIONS_COMPACT_BRIDGE_ENABLED:'1',NOTIFICATIONS_COMPACT_DIRECT_ENABLED:'1',NOTIFICATIONS_COMPACT_REGISTRATION_ENABLED:'1',NOTIFICATIONS_COMPACT_GROUPS_PER_TICK:'6',NOTIFICATIONS_TICK_BUDGET_ENABLED:'1',NOTIFICATIONS_TICK_DAILY_WRITES:'10000',NOTIFICATIONS_TICK_DAILY_READS:'100000',NOTIFICATIONS_TICK_ESTIMATED_WRITES:'100',NOTIFICATIONS_TICK_ESTIMATED_READS:'1000',NOTIFICATIONS_WAKE_DAILY_OPS:'300',NOTIFICATIONS_LATENCY_LOG_ENABLED:'1',NOTIFICATIONS_DELIVERY_QUEUE:env.PILOT_QUEUE};
  if(new Set([env.PILOT_ENDPOINT_KEY,...derived]).size!==6)throw Error('pilot key separation');
  const vapid=await createVapid(crypto,JSON.parse(env.PILOT_VAPID_JWK),env.PILOT_VAPID_SUBJECT);
  const validate=createSubscriptionValidator({importPublicKey:b=>crypto.subtle.importKey('raw',b,{name:'ECDH',namedCurve:'P-256'},false,[])}).validate;
  const endpoint=createCrypto(crypto,new Map([['endpoint1',raw(c.ENDPOINT_ENCRYPTION_KEY)]]),'endpoint1');
  const receipt=createCrypto(crypto,new Map([['receipt1',raw(c.RECEIPT_ENCRYPTION_KEY)]]),'receipt1');
  const codes=['BONO','LAPR','EMIL','EDMS','ELGR','LAQU','QGOL','LOTU','QUPL'];
  const docs={[normal]:{provider:'SELAE',schema_version:'1',games:Object.fromEntries(codes.map(k=>[k,{[day]:{...structuredClone(original),draw:{...original.draw,game_id:k}}}]))},[hip]:{},[national]:{version:1,draws:[{date:day,file:'./resultados/lnac/1331409100.json'}]}};
  const bytes=Object.fromEntries(Object.entries(docs).map(([k,v])=>[k,enc.encode(JSON.stringify(v))]));
  const digests={normal:await hash(bytes[normal]),hipica:await hash(bytes[hip]),national:await hash(bytes[national])};
  const artifacts=async(url,init)=>{
   const rawPrefix='https://raw.githubusercontent.com/'+repo+'/',live='https://luisrequenaguerra.github.io/lotoscan/';
   const p=url.startsWith(rawPrefix)?url.slice(rawPrefix.length+41):url.startsWith(live)?url.slice(live.length):null;
   if(!p||!Object.hasOwn(bytes,p)||init.method!=='GET'||init.redirect!=='manual')throw Error('pilot artifact');
   return new Response(bytes[p],{status:200});
  };
  const handle=createProductionPublicationHttp({apiOrigin:api,fetcher:artifacts,nowSeconds});
  const signer=await intakeCrypto(crypto,c.PUBLICATION_INTAKE_KEY);
  const call=async(body,settings=c)=>{
   const b=enc.encode(JSON.stringify(body)),t=String(nowSeconds());
   const response=await handle(new Request(api+'/internal/publication-v1',{method:'POST',headers:{'Content-Type':'application/json','x-lotoscan-timestamp':t,'x-lotoscan-signature':await signer.sign(t,b)},body:b}),settings);
   if(!response.ok)throw Error('pilot signed request '+response.status);
   return response.json();
  };
  const plan=(from,to,events)=>makeAttestation({from,to,events,blocked:[],conflicts:[]},deploymentEvidence({id:123,path:'dynamic/pages/pages-build-deployment',event:'dynamic',status:'completed',conclusion:'success',head_branch:'main',head_sha:to,repository:{full_name:repo},head_repository:{full_name:repo},updated_at:new Date(nowSeconds()*1000).toISOString().replace('.000Z','Z')},to),digests,nowSeconds());
  const makeRuntime=async(_,partition)=>{
   const realSender=createPersonalSender({openSubscription:(v,id)=>endpoint.open(v,{installationId:id,purpose:'endpoint'}),pushDeps:{webcrypto:crypto,vapid,validateSubscription:validate,nowSeconds,targetInstallation:real,fetcher:async(url,init)=>{
    const r=await all(db,"UPDATE fast_pilot_guard SET attempts=1 WHERE id=1 AND state='running' AND attempts=0 RETURNING attempts");
    if(r.length!==1)throw Error('pilot send cap');
    const result=await fetcher(url,{...init,headers:{...init.headers,TTL:'300'}});
    if([200,201,202].includes(result.status))await all(db,"UPDATE fast_pilot_guard SET accepted_ms=? WHERE id=1 AND state='running' RETURNING id",nowMs());
    return result;
   }}});
   return createDeliveryPump({db,nowSeconds,randomToken:random,partition,parallel:4,grouping:15,send:async(job,beforeSend)=>{
    if(job.count!==5||!ids.includes(job.installationId))throw Error('pilot scope');
    if(job.installationId===real)return realSender(job,beforeSend);
    if(!await beforeSend())return {outcome:'not_authorized'};
    if(job.installationId===fault){
     const rows=await all(db,"UPDATE fast_pilot_guard SET injected=1 WHERE id=1 AND state='running' AND injected=0 RETURNING injected");
     if(rows.length===1)return {outcome:'transient',status:429,retryAfterSeconds:60};
    }
    const accepted=await all(db,"UPDATE fast_pilot_guard SET simulated=simulated+1 WHERE id=1 AND state='running' AND simulated<3 RETURNING simulated");
    if(accepted.length!==1)throw Error('pilot simulated cap');
    return {outcome:'accepted',status:201};
   }});
  };
  const wake=createProductionDeliveryWake({env:c,nowSeconds,randomToken:random,makeRuntime,makePublisher:settings=>makePublicationRuntime(settings,crypto,artifacts,nowSeconds)});
  return {db,g,vapid,validate,endpoint,receipt,c,call,plan,digests,wake,hash};
 }
 async function purge(db,state){
  await batch(db,[q(db,"UPDATE installations SET endpoint_cipher='' WHERE id=?",real),q(db,"UPDATE fast_pilot_guard SET state=?,nonce=NULL,completed_ms=? WHERE id=1 AND state IN ('building','enrolled','armed','running')",state,nowMs())]);
 }
 async function enroll(env,sub){
  const {db,g,validate,endpoint,receipt,c,call,plan,hash}=await config(env);
  if(g.state!=='empty')throw Error('already enrolled');
  const subscription=await validate(sub);
  if(subscription.expirationTime!==null&&subscription.expirationTime<=nowMs())throw Error('expired');
  const isolated=await db.prepare("SELECT (SELECT count(*) FROM installations) owners,(SELECT count(*) FROM notification_production_guard) guards,(SELECT count(*) FROM publication_checkpoint) checkpoints").first();
  if(isolated?.owners!==0||isolated.guards!==0||isolated.checkpoints!==0)throw Error('not empty');
  if((await all(db,"UPDATE fast_pilot_guard SET state='building' WHERE id=1 AND state='empty' RETURNING id")).length!==1)throw Error('pilot race');
  try{
   const t=nowSeconds(),expiry=t+3600;
   await batch(db,[db.prepare("INSERT INTO notification_production_guard VALUES(1,'lotoscan-notifications-production-v1')"),q(db,'INSERT INTO publication_checkpoint VALUES(1,?)',base)]);
   const quiet={...c,NOTIFICATIONS_DELIVERY_ENABLED:'0',NOTIFICATIONS_DELIVERY_WAKE_ENABLED:'0',NOTIFICATIONS_PUBLICATION_WAKE_ENABLED:'0',NOTIFICATIONS_TICK_BUDGET_ENABLED:'0'};
   await call(plan(base,release,[]),quiet);await call({v:1,op:'tick'},quiet);
   const authority=createCompactBridgeRuntime({env:c,sourceCipher:receipt,nowSeconds});
   const evidence=Object.fromEntries(['game','drawDate','modality','selections','complements.reintegro'].map(k=>[k,{source:'manual',state:'confirmed'}]));
   const record={kind:'receipt',schemaVersion:1,drawDates:[day],receipt:{game:'bonoloto',drawDate:day,drawCode:null,drawCount:1,subscription:0,modality:'several',selections:[{main:original.result.numbers,extra:[]},{main:[2,4,8,10,12,14],extra:[]}],amountCents:null,complements:{reintegro:original.result.reintegro},evidence}};
   for(const id of ids){
    const admission=await hash(enc.encode('pilot-admission:'+id)),credential=await hash(enc.encode('pilot-credential:'+id)),fingerprint=await hash(enc.encode('pilot-fingerprint:'+id));
    const sealed=id===real?await endpoint.seal(subscription,{installationId:id,purpose:'endpoint'}):'synthetic';
    await batch(db,[q(db,'INSERT INTO enrollment_admissions(invite_hash,expires_at) VALUES(?,?)',admission,expiry),q(db,"INSERT INTO installations VALUES(?,?,'web',?,?,?,?)",id,credential,sealed,fingerprint,admission,expiry)]);
    for(let i=0;i<5;i++)if(await authority.registerFresh({owner:id,ticketId:'receipt-'+i,revision:1,record,route:'BONO:date:'+day,credentialHash:credential,expiry,snapshotRelease:release})!=='registered')throw Error('pilot registration');
   }
   if((await all(db,"UPDATE fast_pilot_guard SET state='enrolled' WHERE id=1 AND state='building' RETURNING id")).length!==1)throw Error('pilot enrollment');
   return {state:'enrolled',owners:4,tickets:20,realRecipients:1};
  }catch(e){await purge(db,'failed');throw e}
 }
 async function launch(env){
  const {db,g}=await config(env);
  if(g.state!=='enrolled')throw Error('not enrolled');
  const nonce=random();
  if((await all(db,"UPDATE fast_pilot_guard SET state='armed',nonce=? WHERE id=1 AND state='enrolled' RETURNING id",nonce)).length!==1)throw Error('pilot race');
  await env.PILOT_QUEUE.send({type:'fast-pilot-arm-v1',nonce},{delaySeconds:10});
  return {state:'armed',delaySeconds:10};
 }
 async function status(env){
  const {g,vapid}=await config(env);
  return {state:g.state,publicKey:vapid.publicKey,publishedMs:g.published_ms,acceptedMs:g.accepted_ms,completedMs:g.completed_ms,acceptanceLatencyMs:g.accepted_ms===null||g.published_ms===null?null:g.accepted_ms-g.published_ms,attempts:g.attempts,simulated:g.simulated,injected429:g.injected};
 }
 async function consume(batchEvent,env){
  if(batchEvent.queue!==actualQueue||batchEvent.messages.length!==1)throw Error('pilot queue');
  const m=batchEvent.messages[0],b=m.body;
  let cfg;try{cfg=await config(env)}catch{m.ack();return}
  const {db,g,call,plan,digests,wake}=cfg;
  if(b?.type==='fast-pilot-arm-v1'){
   if(g.state!=='armed'||g.nonce!==b.nonce){m.ack();return}
   if((await all(db,"UPDATE fast_pilot_guard SET state='running',nonce=NULL,published_ms=? WHERE id=1 AND state='armed' AND nonce=? RETURNING id",nowMs(),b.nonce)).length!==1){m.ack();return}
   try{
    const event={key:'BONO:'+day,kind:'new',draft:{v:1,release:next,code:'BONO',date:day,drawId:original.draw.id_sorteo,digest:digests.normal,round:null,season:null,supplementDigest:null}};
    const r=await call(plan(release,next,[event]));
    if(r.wake!=='scheduled')throw Error('pilot wake');
   }catch{await purge(db,'failed')}
   m.ack();return;
  }
  if(g.state!=='running'){m.ack();return}
  const outcome=await wake.consume({queue:queueName,messages:[m]});
  const row=await db.prepare("SELECT (SELECT count(*) FROM notices WHERE status='sent') AS sent,(SELECT count(*) FROM notification_delivery_wake) AS wakes,(SELECT count(*) FROM compact_pending_authority) AS compact,attempts,accepted_ms,simulated,injected FROM fast_pilot_guard WHERE id=1").first();
  if(row.sent===20&&row.wakes===0&&row.compact===0&&row.attempts===1&&row.accepted_ms!==null&&row.simulated===3&&row.injected===1)await purge(db,'done');
  else if(['fallback','deferred'].includes(outcome)&&row.wakes===0)await purge(db,'failed');
 }
 async function abort(env){const {db}=await config(env);await purge(db,'failed');return {state:'failed'}}
 return {enroll,launch,status,consume,abort};
}
export {createFastPilot,actualQueue};
