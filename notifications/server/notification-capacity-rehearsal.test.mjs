import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {historicalFixture} from './pipeline-fixture.mjs';
import {createProductionPublicationHttp} from './publication-http.mjs';
import {makePublicationRuntime} from './publication-runtime.mjs';
import {intakeCrypto} from './publication-intake-crypto.mjs';
import {createCrypto} from './crypto.mjs';
import {createInstallationAuth} from './installation-auth.mjs';
import {createProductionTicketService} from './ticket-service.mjs';
import {createCompactBridgeRuntime} from './compact-bridge-runtime.mjs';
import {makeAttestation,deploymentEvidence} from './publication-attestation.mjs';
import {createNotificationCleanup} from './notification-cleanup.mjs';
import {createProductionDeliveryWake,queueName} from './production-delivery-wake.mjs';
import {createDeliveryPump} from './delivery-pump.mjs';
import {partitionOf,deliveryPartitions} from './delivery-partitions.mjs';
import {createCompactCutoverPlan} from './compact-cutover-plan.mjs';
import {createCompactShadow} from './compact-cutover-shadow.mjs';
import {createCompactPendingAuthority} from './compact-pending-authority.mjs';
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
for(const f of readdirSync(new URL('migrations/',import.meta.url)).sort())if(f.endsWith('.sql'))db.exec(readFileSync(new URL('migrations/'+f,import.meta.url),'utf8'));
const batchPilot=process.argv.includes('--batch-pilot'),budgetPilot=process.argv.includes('--budget-pilot');
let reads=0,noticeBatches=[];
const adapter={prepare(sql){reads++;const stmt=(...args)=>({sql,args,first:async()=>db.prepare(sql).get(...args)??null,all:async()=>({success:true,results:db.prepare(sql).all(...args)})});return {...stmt(),bind:stmt}},batch:async statements=>{if(statements.some(s=>s.sql.startsWith('INSERT INTO notices(')))noticeBatches.push(statements.map(s=>s.args[2]));db.exec('BEGIN');try{const out=statements.map(s=>({success:true,results:db.prepare(s.sql).all(...s.args)}));db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}};
const now=1800000000,base='a'.repeat(40),release='b'.repeat(40),next='c'.repeat(40),day='2026-12-12',repo='luisrequenaguerra/lotoscan',api='https://notifications.example.test';
const env={LOTOSCAN_ENV:'notifications-production-v1',NOTIFICATIONS_PUBLICATION_ENABLED:'1',NOTIFICATIONS_DB:adapter,ENDPOINT_ENCRYPTION_KEY:'1'.repeat(64),RECEIPT_ENCRYPTION_KEY:'2'.repeat(64),ENDPOINT_FINGERPRINT_KEY:'3'.repeat(64),PUBLICATION_SIGNING_KEY:'4'.repeat(64),PUBLICATION_INTAKE_KEY:'5'.repeat(64)};
const normal='resultados/selae-interfaz.json',hip='resultados/hipica-complementaria.json',national='resultados/lnac/manifest.json',codes=['BONO','LAPR','EMIL','EDMS','ELGR','LAQU','QGOL','LOTU','QUPL'];
const original=historicalFixture.games.BONO[day];
const docs={[normal]:{provider:'SELAE',schema_version:'1',games:Object.fromEntries(codes.map(c=>[c,{[day]:{...structuredClone(original),draw:{...original.draw,game_id:c}}}]))},[hip]:{},[national]:{version:1,draws:[{date:day,file:'./resultados/lnac/1331409100.json'}]}};
const bytes=Object.fromEntries(Object.entries(docs).map(([k,v])=>[k,new TextEncoder().encode(JSON.stringify(v))]));
const hash=async b=>Buffer.from(await webcrypto.subtle.digest('SHA-256',b)).toString('hex');
const digests={normal:await hash(bytes[normal]),hipica:await hash(bytes[hip]),national:await hash(bytes[national])};
let artifactReads=0,bad=false;
const fetcher=async(url,init)=>{artifactReads++;assert.equal(init.method,'GET');assert.equal(init.redirect,'manual');const raw='https://raw.githubusercontent.com/'+repo+'/',live='https://luisrequenaguerra.github.io/lotoscan/';assert.ok(url.startsWith(raw)||url.startsWith(live));const p=url.startsWith(raw)?url.slice(raw.length+41):url.slice(live.length);assert.ok(bytes[p]);return new Response(bad&&url.startsWith(live)?'{}':bytes[p],{status:200})};
const handle=createProductionPublicationHttp({apiOrigin:api,webcrypto,fetcher,nowSeconds:()=>now});
const signer=await intakeCrypto(webcrypto,env.PUBLICATION_INTAKE_KEY);
const request=async(body,{signature,headers={},config=env}={})=>{const b=new TextEncoder().encode(JSON.stringify(body)),t=String(now);return handle(new Request(api+'/internal/publication-v1',{method:'POST',headers:{'Content-Type':'application/json','x-lotoscan-timestamp':t,'x-lotoscan-signature':signature??await signer.sign(t,b),...headers},body:b}),config)};
assert.equal((await request({v:1,op:'status'},{signature:'0'.repeat(64)})).status,401);assert.equal(reads,0);assert.equal(artifactReads,0);
assert.equal((await request({v:1,op:'status'},{headers:{Origin:api}})).status,405);assert.equal(reads,0);
assert.equal((await request({v:1,op:'status'},{config:{...env,NOTIFICATIONS_PUBLICATION_ENABLED:'0'}})).status,404);
db.exec("INSERT INTO notification_production_guard VALUES(1,'lotoscan-notifications-production-v1')");
assert.equal((await (await request({v:1,op:'status'})).json()).checkpoint,null);
db.prepare('INSERT INTO publication_checkpoint VALUES(1,?)').run(base);
const proof=to=>deploymentEvidence({id:123,path:'dynamic/pages/pages-build-deployment',event:'dynamic',status:'completed',conclusion:'success',head_branch:'main',head_sha:to,repository:{full_name:repo},head_repository:{full_name:repo},updated_at:'2026-12-14T21:01:28Z'},to);
const plan=(from,to,events=[])=>makeAttestation({from,to,events,blocked:[],conflicts:[]},proof(to),digests,now);
bad=true;assert.equal((await request(plan(base,release))).status,503);bad=false;
assert.equal(db.prepare('SELECT count(*) n FROM publication_attestations').get().n,0);
assert.equal((await request(plan(base,release))).status,202);
assert.equal((await request({v:1,op:'tick'})).status,200);
assert.equal((await (await request({v:1,op:'status'})).json()).checkpoint,release);
// Integrated capacity rehearsal, no real endpoints or network. Compare the
// existing single-outbox implementation with the new direct compact path.
// SQLite total_changes includes trigger row mutations, not D1 index writes
// or billing metadata; this is a logical mutation count, not a quota meter.
const compact=process.argv.includes('--compact'),parallel=process.argv.includes('--parallel')?4:1,lanes=process.argv.includes('--lanes')?4:1,owners=100,ticketsPerOwner=5;
const fastRelease=process.argv.includes('--fast-release'),rollback=process.argv.includes('--rollback');
if(fastRelease){assert.equal(compact,false);assert.equal(lanes,4);assert.equal(parallel,4)}
if(rollback)assert.equal(fastRelease,true);
const mutations=()=>db.prepare('SELECT total_changes() AS n').get().n;
const nowSeconds=()=>clock;
let clock=now,serial=0;
const auth=createInstallationAuth(webcrypto),messages=[],sent=new Map();
const randomToken=()=>String(++serial).padStart(32,'0');
if(!fastRelease)for(const name of ['0002_tick_budget.sql','0003_delivery_wake.sql',...(compact?['0001_shadow_cutover.sql','0004_compact_authority.sql','0005_compact_direct.sql','0006_compact_registration.sql']:[])])
 db.exec(readFileSync(new URL('./compact-migrations/'+name,import.meta.url),'utf8'));
Object.assign(env,{NOTIFICATIONS_DELIVERY_ENABLED:'1',NOTIFICATIONS_DELIVERY_WAKE_ENABLED:'1',NOTIFICATIONS_PUBLICATION_WAKE_ENABLED:'1',NOTIFICATIONS_CAPACITY_PROFILE:'free',NOTIFICATIONS_TICK_BUDGET_ENABLED:'1',NOTIFICATIONS_TICK_DAILY_WRITES:'80000',NOTIFICATIONS_TICK_DAILY_READS:'4000000',NOTIFICATIONS_TICK_ESTIMATED_WRITES:'500',NOTIFICATIONS_TICK_ESTIMATED_READS:'5000',NOTIFICATIONS_WAKE_DAILY_OPS:'8000',NOTIFICATIONS_DELIVERY_QUEUE:{send:async(body,options)=>messages.push({body,options,at:clock+options.delaySeconds})}});
if(parallel>1)Object.assign(env,{NOTIFICATIONS_CAPACITY_PROFILE:'paid',NOTIFICATIONS_DELIVERY_PARALLEL:String(parallel),NOTIFICATIONS_WAKE_DAILY_OPS:'100000',NOTIFICATIONS_TICK_DAILY_WRITES:'1000000',NOTIFICATIONS_TICK_DAILY_READS:'10000000'});
if(lanes===4){
 assert.equal(parallel,4);assert.ok(compact||fastRelease);
 Object.assign(env,{NOTIFICATIONS_DELIVERY_PARTITIONS:'4',NOTIFICATIONS_GROUPING_SECONDS:'15'});
 assert.equal(deliveryPartitions(env),4);
 assert.throws(()=>deliveryPartitions({...env,NOTIFICATIONS_CAPACITY_PROFILE:'free'}),/configuration/);
}
if(compact)Object.assign(env,{NOTIFICATIONS_COMPACT_BRIDGE_ENABLED:'1',NOTIFICATIONS_COMPACT_DIRECT_ENABLED:'1',NOTIFICATIONS_COMPACT_REGISTRATION_ENABLED:'1',NOTIFICATIONS_COMPACT_GROUPS_PER_TICK:'6',COMPACT_RECEIPT_ENCRYPTION_KEY:'6'.repeat(64)});
const cipher=createCrypto(webcrypto,new Map([['receipt1',Uint8Array.from(env.RECEIPT_ENCRYPTION_KEY.match(/../g),s=>parseInt(s,16))]]),'receipt1');
const authority=createCompactBridgeRuntime({env,sourceCipher:cipher,webcrypto,nowSeconds});
const reader={load:async projected=>({state:'ready',snapshotRelease:release,trustedSnapshot:{games:{},national:{}},projected}),loadMany:async records=>Promise.all(records.map(r=>reader.load(r)))};
const service=createProductionTicketService({db:adapter,auth,cipher,reader,compact:authority,nowSeconds});
const evidence=Object.fromEntries(['game','drawDate','modality','selections','complements.reintegro'].map(k=>[k,{source:'manual',state:'confirmed'}]));
const record={kind:'receipt',schemaVersion:1,drawDates:[day],receipt:{game:'bonoloto',drawDate:day,drawCode:null,drawCount:1,subscription:0,modality:'several',selections:[{main:original.result.numbers,extra:[]},{main:[2,4,8,10,12,14],extra:[]}],amountCents:null,complements:{reintegro:original.result.reintegro},evidence}};
const credentials=[];
const admissionStart=mutations();
for(let i=0;i<owners;i++){
 const o=await auth.issue(),admission=String(i+1).padStart(64,'0'),fingerprint=(10000+i).toString(16).padStart(64,'0');
 db.prepare('INSERT INTO enrollment_admissions(invite_hash,expires_at) VALUES(?,?)').run(admission,now+3600);
 db.prepare("INSERT INTO installations VALUES(?,?,'web',?,?,?,?)").run(o.id,o.credentialHash,'synthetic',fingerprint,admission,now+90*86400);
 credentials.push(o);
}
const enrollmentChanges=mutations()-admissionStart;
const registrationStart=mutations(),regStatementsStart=reads;
for(const o of credentials){
 for(let j=0;j<ticketsPerOwner;j++)assert.equal(await service.sync({installationId:o.id,token:o.token,ticketId:'receipt-'+j,revision:1,record}),'registered');
}
const registrationChanges=mutations()-registrationStart,registrationStatements=reads-regStatementsStart;
assert.equal(db.prepare('SELECT count(*) n FROM ticket_heads').get().n,owners*ticketsPerOwner);
assert.equal(db.prepare('SELECT count(*) n FROM pending_tickets').get().n,compact?0:owners*ticketsPerOwner);
if(compact)assert.equal(db.prepare('SELECT count(*) n FROM compact_pending_authority').get().n,owners);
if(fastRelease){
 const before={};
 for(const table of ['installations','ticket_heads','pending_tickets','draw_routes','notices','publication_checkpoint','publication_attestations'])before[table]=db.prepare('SELECT * FROM '+table+' ORDER BY 1,2').all();
 const start=mutations();
 db.exec(readFileSync(new URL('./fast-release/0015_fast_delivery.sql',import.meta.url),'utf8'));
 assert.equal(mutations(),start,'additive migration must not change existing rows');
 for(const [table,rows] of Object.entries(before))assert.deepEqual(db.prepare('SELECT * FROM '+table+' ORDER BY 1,2').all(),rows);
 assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE name='compact_pending_authority'").get().n,0);
 assert.equal(createProductionDeliveryWake({env:{...env,NOTIFICATIONS_DELIVERY_WAKE_ENABLED:'0'},nowSeconds}),null);
}
let inFlight=0,peakInFlight=0;const observedLanes=new Set();
const pumpFor=(partition,old=false)=>createDeliveryPump({db:adapter,nowSeconds,randomToken,parallel:old?1:parallel,grouping:old?120:lanes===4?15:120,partition,send:async(job,beforeSend)=>{
 if(partition!==null){assert.equal(partitionOf(job.installationId),partition);observedLanes.add(partition)}
 assert.equal(await beforeSend(),true);assert.ok(!sent.has(job.installationId));
 sent.set(job.installationId,job.count);
 inFlight++;peakInFlight=Math.max(peakInFlight,inFlight);
 await new Promise(resolve=>setTimeout(resolve,1));
 inFlight--;return {outcome:'accepted',status:201};
}});
const wake=createProductionDeliveryWake({env,nowSeconds,randomToken,makeRuntime:async(cfg,partition)=>pumpFor(partition),makePublisher:cfg=>makePublicationRuntime(cfg,webcrypto,fetcher,nowSeconds)});
const processingStart=mutations(),processingStatementsStart=reads;
const event={key:'BONO:'+day,kind:'new',draft:{v:1,release:next,code:'BONO',date:day,drawId:original.draw.id_sorteo,digest:digests.normal,round:null,season:null,supplementDigest:null}};
const submitted=await request(plan(release,next,[event]));assert.equal(submitted.status,202);assert.equal((await submitted.json()).wake,'scheduled');
let count=0,publicationChanges=null,publicationMessages=null,duplicated=false,lost=null,recovered=false;
const consume=async(body)=>{
 let acks=0;
 const outcome=await wake.consume({queue:queueName,messages:[{body,ack:()=>acks++}]});
 assert.equal(acks,1);return outcome;
};
while(messages.length||lost&&!recovered){
 if(!messages.length){
  const slot=db.prepare('SELECT lease_until FROM notification_delivery_wake WHERE slot=?').get(lost.slot);
  assert.ok(slot);assert.ok(sent.size>0&&sent.size<owners);
  clock=Math.max(clock,slot.lease_until+1);recovered=true;
  if(rollback){
   const disabled={...env,NOTIFICATIONS_DELIVERY_WAKE_ENABLED:'0',NOTIFICATIONS_PUBLICATION_WAKE_ENABLED:'0',NOTIFICATIONS_GROUPING_SECONDS:'120',NOTIFICATIONS_DELIVERY_PARTITIONS:'1',NOTIFICATIONS_DELIVERY_PARALLEL:'1',NOTIFICATIONS_TICK_BUDGET_ENABLED:'0'};
   assert.equal(createProductionDeliveryWake({env:disabled,nowSeconds}),null);
   const old=pumpFor(null,true);
   for(let i=0;i<owners;i++){const result=await old.drain();if(result.attempted===0)break;}
   assert.equal(sent.size,owners);
   // A stale wake can be removed after its lease expires; no receipt,
   // notice or dispatch data is touched. Old code ignores this table.
   db.prepare('DELETE FROM notification_delivery_wake WHERE lease_until<=?').run(clock);
   break;
  }
  assert.equal(await wake.start(),'scheduled');
  assert.equal(await consume(lost),'idle');
 }
 assert.ok(count<200,'queue chain bound');
 messages.sort((a,b)=>a.at-b.at);clock=Math.max(clock,messages[0].at);
 const due=messages.splice(0,lanes===4?messages.filter(m=>m.at<=clock).length:1);
 if(fastRelease&&!lost){const i=due.findIndex(m=>m.body.slot===5);if(i>=0){lost=due.splice(i,1)[0].body;count++}}
 if(!due.length)continue;
 if(lanes===4&&!duplicated&&due.some(m=>m.body.slot!==undefined)){
  const body=due.find(m=>m.body.slot!==undefined).body;
  // A token bound to another slot cannot claim work; replay the real
  // message concurrently to verify a single durable reservation.
  assert.equal(await consume({...body,slot:body.slot===5?2:body.slot+1}),'idle');
  const results=await Promise.all([...due.map(m=>consume(m.body)),consume(body)]);
  assert.equal(results.at(-1),'idle');
  for(const outcome of results.slice(0,-1))assert.ok(['scheduled','drained'].includes(outcome),outcome);
  duplicated=true;
 }else{
  const results=await Promise.all(due.map(m=>consume(m.body)));
  for(const outcome of results)assert.ok(['scheduled','drained'].includes(outcome),outcome);
 }
 count+=due.length;
 if(publicationChanges===null&&db.prepare('SELECT release FROM publication_checkpoint').get().release===next){publicationChanges=mutations()-processingStart;publicationMessages=count;}
}

assert.equal(sent.size,owners);
if(fastRelease){assert.ok(lost);assert.ok(recovered)}
if(lanes===4){assert.ok(duplicated);assert.equal(observedLanes.size,rollback?3:4);assert.ok(peakInFlight>parallel&&peakInFlight<=parallel*lanes,peakInFlight)}else assert.equal(peakInFlight,parallel);
assert.ok([...sent.values()].every(n=>n===ticketsPerOwner));
assert.equal(db.prepare("SELECT count(*) n FROM notices WHERE status='sent'").get().n,owners*ticketsPerOwner);
assert.equal(db.prepare('SELECT count(*) n FROM pending_tickets').get().n,0);
assert.equal(db.prepare('SELECT count(*) n FROM notice_recheck_receipts').get().n,0);
assert.equal(db.prepare('SELECT count(*) n FROM notification_delivery_wake').get().n,0);
assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
assert.ok(publicationChanges!==null);
const processingChanges=mutations()-processingStart,processingStatements=reads-processingStatementsStart;
const queueOps=db.prepare('SELECT sum(reserved_ops) n FROM notification_wake_budget').get().n;
assert.equal(queueOps,count*3);
const report={mode:compact?'compact':fastRelease?'fast-release':'legacy',rollback,lostLaneRecovered:recovered,parallel,lanes,peakInFlight,owners,tickets:owners*ticketsPerOwner,noticesSent:sent.size,enrollmentChanges,registrationChanges,publicationChanges,deliveryChanges:processingChanges-publicationChanges,processingChanges,registrationStatements,processingStatements,publicationMessages,queueMessages:count,estimatedQueueOps:queueOps,projected10kProcessingChanges:processingChanges*100,projected10kRegistrationAndProcessingChanges:(processingChanges+registrationChanges)*100,projected10kQueueOps:queueOps*100,metric:'SQLite logical row changes, no D1 index or billed read accounting, simulated transport and time'};
console.log('INTEGRATED_CAPACITY '+JSON.stringify(report));
db.close();
