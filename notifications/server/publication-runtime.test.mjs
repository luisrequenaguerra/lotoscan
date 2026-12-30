import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {historicalFixture} from './pipeline-fixture.mjs';
import {createProductionPublicationHttp} from './publication-http.mjs';
import {makePublicationRuntime} from './publication-runtime.mjs';
import {intakeCrypto} from './publication-intake-crypto.mjs';
import {createCrypto} from './crypto.mjs';
import {makeAttestation,deploymentEvidence} from './publication-attestation.mjs';
import {createNotificationCleanup} from './notification-cleanup.mjs';
import {createProductionDeliveryWake,queueName} from './production-delivery-wake.mjs';
import {createDeliveryPump} from './delivery-pump.mjs';
import {createCompactCutoverPlan} from './compact-cutover-plan.mjs';
import {createCompactShadow} from './compact-cutover-shadow.mjs';
import {createCompactPendingAuthority} from './compact-pending-authority.mjs';
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
for(const f of readdirSync(new URL('migrations/',import.meta.url)).sort())if(f.endsWith('.sql'))db.exec(readFileSync(new URL('migrations/'+f,import.meta.url),'utf8'));
const batchPilot=process.argv.includes('--batch-pilot'),budgetPilot=process.argv.includes('--budget-pilot');
let reads=0,noticeBatches=[];
const adapter={prepare(sql){reads++;const stmt=(...args)=>({sql,args,first:async()=>db.prepare(sql).get(...args)??null,all:async()=>({success:true,results:db.prepare(sql).all(...args)})});return {...stmt(),bind:stmt}},batch:async statements=>{if(statements.some(s=>s.sql.startsWith('INSERT INTO notices(')))noticeBatches.push(statements.map(s=>s.args[2]));db.exec('BEGIN');try{const out=statements.map(s=>({success:true,results:db.prepare(s.sql).all(...s.args)}));db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}};
const quietPilot=process.argv.includes('--quiet-pilot');
const now=quietPilot?Date.parse('2026-12-30T22:59:00Z')/1000:1800000000,base='a'.repeat(40),release='b'.repeat(40),next='c'.repeat(40),day='2026-12-12',repo='luisrequenaguerra/lotoscan',api='https://notifications.example.test';
const env={LOTOSCAN_ENV:'notifications-production-v1',NOTIFICATIONS_PUBLICATION_ENABLED:'1',NOTIFICATIONS_DB:adapter,ENDPOINT_ENCRYPTION_KEY:'1'.repeat(64),RECEIPT_ENCRYPTION_KEY:'2'.repeat(64),ENDPOINT_FINGERPRINT_KEY:'3'.repeat(64),PUBLICATION_SIGNING_KEY:'4'.repeat(64),PUBLICATION_INTAKE_KEY:'5'.repeat(64)};
const normal='resultados/selae-interfaz.json',hip='resultados/hipica-complementaria.json',national='resultados/lnac/manifest.json',codes=['BONO','LAPR','EMIL','EDMS','ELGR','LAQU','QGOL','LOTU','QUPL'];
const original=historicalFixture.games.BONO[day];
const docs={[normal]:{provider:'SELAE',schema_version:'1',games:Object.fromEntries(codes.map(c=>[c,{[day]:{...structuredClone(original),draw:{...original.draw,game_id:c}}}]))},[hip]:{},[national]:{version:1,draws:[{date:day,file:'./resultados/lnac/1331409100.json'}]}};
const bytes=Object.fromEntries(Object.entries(docs).map(([k,v])=>[k,new TextEncoder().encode(JSON.stringify(v))]));
const hash=async b=>Buffer.from(await webcrypto.subtle.digest('SHA-256',b)).toString('hex');
const digests={normal:await hash(bytes[normal]),hipica:await hash(bytes[hip]),national:await hash(bytes[national])};
let artifactReads=0,bad=false;
const fetcher=async(url,init)=>{artifactReads++;assert.equal(init.method,'GET');assert.equal(init.redirect,'manual');const raw='https://raw.githubusercontent.com/'+repo+'/',live='https://luisrequenaguerra.github.io/lotoscan/';assert.ok(url.startsWith(raw)||url.startsWith(live));const p=url.startsWith(raw)?url.slice(raw.length+41):url.slice(live.length);assert.ok(bytes[p]);return new Response(bad&&url.startsWith(live)?'{}':bytes[p],{status:200})};
let requestClock=now;
const handle=createProductionPublicationHttp({apiOrigin:api,webcrypto,fetcher,nowSeconds:()=>requestClock});
const signer=await intakeCrypto(webcrypto,env.PUBLICATION_INTAKE_KEY);
const request=async(body,{signature,headers={},config=env}={})=>{const b=new TextEncoder().encode(JSON.stringify(body)),t=String(requestClock);return handle(new Request(api+'/internal/publication-v1',{method:'POST',headers:{'Content-Type':'application/json','x-lotoscan-timestamp':t,'x-lotoscan-signature':signature??await signer.sign(t,b),...headers},body:b}),config)};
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
const owner='1'.repeat(32),admission='a'.repeat(64),ticket='receipt:8e780bc2-71bb-4718-aefa-653c09d76112';
db.prepare('INSERT INTO enrollment_admissions(invite_hash,expires_at) VALUES(?,?)').run(admission,now+3600);
db.prepare("INSERT INTO installations(id,credential_hash,platform,endpoint_cipher,endpoint_fingerprint,admission_hash,expires_at) VALUES(?,?,'web','synthetic',?,?,?)").run(owner,'b'.repeat(64),'c'.repeat(64),admission,now+3600);
const cipher=createCrypto(webcrypto,new Map([['receipt1',Uint8Array.from(env.RECEIPT_ENCRYPTION_KEY.match(/../g),s=>parseInt(s,16))]]),'receipt1');
const evidence=Object.fromEntries(['game','drawDate','modality','selections','complements.reintegro'].map(k=>[k,{source:'manual',state:'confirmed'}]));
const record={kind:'receipt',schemaVersion:1,drawDates:[day],receipt:{game:'bonoloto',drawDate:day,drawCode:null,drawCount:1,subscription:0,modality:'several',selections:[{main:original.result.numbers,extra:[]},{main:[2,4,8,10,12,14],extra:[]}],amountCents:null,complements:{reintegro:original.result.reintegro},evidence}};
const sealed=await cipher.seal(record,{installationId:owner,ticketId:ticket,revision:1,purpose:'receipt'});
db.prepare("INSERT INTO ticket_heads VALUES(?,?,1,'pending')").run(owner,ticket);
db.prepare("INSERT INTO pending_tickets VALUES(?,?,1,?,?)").run(owner,ticket,sealed,now+3600);
db.prepare("INSERT INTO draw_routes VALUES(?,?,?,1)").run('BONO:date:'+day,owner,ticket);
// Same attested publication, real crypto and checker; only one owner opts in.
const other='2'.repeat(32);
if(batchPilot){
 env.NOTIFICATIONS_RECONCILIATION_BATCH_ENABLED='1';
 env.NOTIFICATIONS_RECONCILIATION_BATCH_PILOT_INSTALLATION=owner;
 db.prepare('INSERT INTO enrollment_admissions(invite_hash,expires_at) VALUES(?,?)').run('d'.repeat(64),now+3600);
 db.prepare("INSERT INTO installations(id,credential_hash,platform,endpoint_cipher,endpoint_fingerprint,admission_hash,expires_at) VALUES(?,?,'web','synthetic',?,?,?)").run(other,'e'.repeat(64),'f'.repeat(64),'d'.repeat(64),now+3600);
 for(const [id,count] of [[owner,4],[other,2]])for(let i=0;i<count;i++){
  const t='batch-'+i,revision=i+1,c=await cipher.seal(record,{installationId:id,ticketId:t,revision,purpose:'receipt'});
  db.prepare("INSERT INTO ticket_heads VALUES(?,?,?,'pending')").run(id,t,revision);
  db.prepare('INSERT INTO pending_tickets VALUES(?,?,?,?,?)').run(id,t,revision,c,now+3600);
  db.prepare('INSERT INTO draw_routes VALUES(?,?,?,?)').run('BONO:date:'+day,id,t,revision);
 }
}
const compactPilot=process.argv.includes('--compact-pilot'),directPilot=process.argv.includes('--direct-pilot'),multiCompact=process.argv.includes('--multi-compact');
if(compactPilot){
 assert.equal(batchPilot,true);
 for(const name of ['0001_shadow_cutover.sql','0004_compact_authority.sql'])db.exec(readFileSync(new URL('./compact-migrations/'+name,import.meta.url),'utf8'));
 env.NOTIFICATIONS_COMPACT_BRIDGE_ENABLED='1';
 if(directPilot){
  db.exec(readFileSync(new URL('./compact-migrations/0005_compact_direct.sql',import.meta.url),'utf8'));
  env.NOTIFICATIONS_COMPACT_DIRECT_ENABLED='1';
 }
 env.COMPACT_RECEIPT_ENCRYPTION_KEY='6'.repeat(64);
 const compactCipher=createCrypto(webcrypto,new Map([['compact1',Uint8Array.from(env.COMPACT_RECEIPT_ENCRYPTION_KEY.match(/../g),s=>parseInt(s,16))]]),'compact1');
 const nowSeconds=()=>now,randomToken=()=>Buffer.from(webcrypto.getRandomValues(new Uint8Array(16))).toString('hex');
 const compactPlan=createCompactCutoverPlan({db:adapter,sourceCipher:cipher,compactCipher,nowSeconds});
 const shadow=createCompactShadow({db:adapter,plan:compactPlan,nowSeconds,randomToken});
 const authority=createCompactPendingAuthority({db:adapter,sourceCipher:cipher,compactCipher,nowSeconds});
 const before=db.prepare('SELECT ticket_id,revision,expires_at FROM pending_tickets WHERE installation_id=? ORDER BY ticket_id').all(owner);
 const transfer=async revision=>{assert.equal((await shadow.stage(owner,revision)).state,'ready');assert.equal(await authority.take(owner),'compact');assert.equal(db.prepare('SELECT count(*) n FROM pending_tickets WHERE installation_id=?').get(owner).n,0);assert.equal(db.prepare('SELECT count(*) n FROM draw_routes WHERE installation_id=?').get(owner).n,0);assert.equal(db.prepare("SELECT count(*) n FROM ticket_heads WHERE installation_id=? AND state='pending'").get(owner).n,5)};
 await transfer(1);
 assert.equal(db.prepare('SELECT count(*) n FROM compact_pending_authority').get().n,1);
 assert.equal(db.prepare('SELECT count(*) n FROM pending_tickets WHERE installation_id=?').get(other).n,2);
 assert.throws(()=>db.prepare("UPDATE ticket_heads SET revision=revision+1 WHERE installation_id=? AND ticket_id=?").run(owner,ticket),/restore compact receipt first/);
 assert.equal(await authority.restore({owner}),'restored');
 assert.deepEqual(db.prepare('SELECT ticket_id,revision,expires_at FROM pending_tickets WHERE installation_id=? ORDER BY ticket_id').all(owner),before);
 assert.equal(db.prepare('SELECT count(*) n FROM compact_pending_authority').get().n,0);
 await transfer(2);
 if(multiCompact){
  assert.equal(directPilot,true);
  // A second owner has the same draw; the first has another pending date.
  // Both share the original production outbox, not another sender.
  assert.equal((await shadow.stage(other,1)).state,'ready');
  assert.equal(await authority.take(other),'compact');
  const futureDay='2026-12-19',futureRoute='BONO:date:'+futureDay,futureTicket='future-receipt';
  const futureRecord={...record,drawDates:[futureDay],receipt:{...record.receipt,drawDate:futureDay}};
  const futureCipher=await cipher.seal(futureRecord,{installationId:owner,ticketId:futureTicket,revision:1,purpose:'receipt'});
  db.prepare("INSERT INTO ticket_heads VALUES(?,?,1,'pending')").run(owner,futureTicket);
  db.prepare("INSERT INTO pending_tickets VALUES(?,?,1,?,?)").run(owner,futureTicket,futureCipher,now+3600);
  db.prepare("INSERT INTO draw_routes VALUES(?,?,?,1)").run(futureRoute,owner,futureTicket);
  assert.equal((await shadow.stage(owner,3)).state,'ready');
  assert.equal(await authority.take(owner,futureRoute),'compact');
  assert.equal(db.prepare('SELECT count(*) n FROM compact_pending_authority').get().n,3);
  assert.equal(db.prepare('SELECT count(*) n FROM pending_tickets').get().n,0);
  assert.deepEqual((await authority.readMember(owner,futureTicket,1)).record,futureRecord);
  assert.deepEqual((await authority.readMember(other,'batch-0',1)).record,record);
  assert.equal(await authority.readMember(other,futureTicket,1),null);
  // Selective rollback: restore only the explicitly selected group.
  assert.equal(await authority.restore({owner,ticketId:futureTicket}),'restored');
  assert.equal(db.prepare('SELECT count(*) n FROM compact_pending_authority').get().n,2);
  assert.equal(db.prepare('SELECT count(*) n FROM pending_tickets').get().n,1);
  assert.equal((await shadow.stage(owner,4)).state,'ready');
  assert.equal(await authority.take(owner,futureRoute),'compact');
 }
 assert.equal(db.prepare('SELECT count(*) n FROM notices').get().n,0);
 assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
}
const fastWake=process.argv.includes('--fast-wake'),shortWake=process.argv.includes('--short-wake');
let fastClock=now,fastMessages=[],fastSent=[],fastSerial=0,fastRuntime;
if(fastWake){
 assert.equal(multiCompact,true);assert.equal(directPilot,true);
 for(const name of ['0002_tick_budget.sql','0003_delivery_wake.sql'])db.exec(readFileSync(new URL('./compact-migrations/'+name,import.meta.url),'utf8'));
 Object.assign(env,{NOTIFICATIONS_DELIVERY_ENABLED:'1',NOTIFICATIONS_DELIVERY_WAKE_ENABLED:'1',NOTIFICATIONS_PUBLICATION_WAKE_ENABLED:'1',NOTIFICATIONS_CAPACITY_PROFILE:'paid',NOTIFICATIONS_TICK_BUDGET_ENABLED:'1',NOTIFICATIONS_TICK_DAILY_WRITES:'1000',NOTIFICATIONS_TICK_DAILY_READS:'10000',NOTIFICATIONS_TICK_ESTIMATED_WRITES:'10',NOTIFICATIONS_TICK_ESTIMATED_READS:'100',NOTIFICATIONS_WAKE_DAILY_OPS:'20000',NOTIFICATIONS_DELIVERY_QUEUE:{send:async(body,options)=>fastMessages.push({body,options})}});
 if(shortWake)Object.assign(env,{NOTIFICATIONS_GROUPING_SECONDS:'15',NOTIFICATIONS_LATENCY_LOG_ENABLED:'1'});
 const nowSeconds=()=>fastClock,randomToken=()=>String(++fastSerial).padStart(32,'0');
 const pump=createDeliveryPump({db:adapter,nowSeconds,randomToken,grouping:shortWake?15:120,send:async(job,beforeSend)=>{assert.equal(await beforeSend(),true);fastSent.push([job.installationId,job.count]);return {outcome:'accepted',status:201}}});
 const make=cfg=>createProductionDeliveryWake({env:cfg,nowSeconds,randomToken,makeRuntime:async()=>pump,makePublisher:cfg=>makePublicationRuntime(cfg,webcrypto,fetcher,nowSeconds)});
 assert.throws(()=>make({...env,NOTIFICATIONS_CAPACITY_PROFILE:'free'}),/configuration/);
 fastRuntime=make(env);
}
if(quietPilot)db.prepare('UPDATE installations SET expires_at=?').run(now+86400);
const event={key:'BONO:'+day,kind:'new',draft:{v:1,release:next,code:'BONO',date:day,drawId:original.draw.id_sorteo,digest:digests.normal,round:null,season:null,supplementDigest:null}};
const att=plan(release,next,[event]);
const submitted=await request(att);assert.equal(submitted.status,202);
if(fastWake){assert.equal((await submitted.json()).wake,'scheduled');assert.equal(fastMessages.length,1);assert.equal(fastMessages[0].options.delaySeconds,0)}
const replayReads=artifactReads;assert.equal((await request(att)).status,200);assert.equal(artifactReads,replayReads);
if(fastWake)assert.equal(fastMessages.length,1);
if(budgetPilot){
 db.exec(readFileSync(new URL('./compact-migrations/0002_tick_budget.sql',import.meta.url),'utf8'));
 Object.assign(env,{NOTIFICATIONS_TICK_BUDGET_ENABLED:'1',NOTIFICATIONS_TICK_DAILY_WRITES:'10',NOTIFICATIONS_TICK_DAILY_READS:'100',NOTIFICATIONS_TICK_ESTIMATED_WRITES:'5',NOTIFICATIONS_TICK_ESTIMATED_READS:'50'});
 const day=new Date(now*1000).toISOString().slice(0,10);
 db.prepare('INSERT INTO notification_tick_budget VALUES(?,?,?)').run(day,10,100);
 const before=db.prepare('SELECT * FROM publication_jobs').all();
 const denied=await (await request({v:1,op:'tick'})).json();
 assert.equal(denied.quota,'deferred');assert.equal(denied.result.failed,1);assert.equal(denied.active,next);
 assert.deepEqual(db.prepare('SELECT * FROM publication_jobs').all(),before);
 assert.equal(db.prepare('SELECT count(*) n FROM notices').get().n,0);
 assert.equal(db.prepare('SELECT count(*) n FROM pending_tickets').get().n,batchPilot?7:1);
 assert.deepEqual({...db.prepare('SELECT * FROM notification_tick_budget').get()},{day,reserved_writes:10,reserved_reads:100});
 // Explicitly increasing the synthetic allocation allows the existing job
 // to resume, without cursor reset or creating a second publication.
 env.NOTIFICATIONS_TICK_DAILY_WRITES='20';
 env.NOTIFICATIONS_TICK_DAILY_READS='200';
}
// Detect any attempted reconstruction of selected pending rows.
if(directPilot)db.exec("CREATE TRIGGER test_no_compact_reconstruction BEFORE INSERT ON pending_tickets WHEN NEW.installation_id='"+owner+"'"+(multiCompact?" OR NEW.installation_id='"+other+"'":"")+" BEGIN SELECT RAISE(ABORT,'direct path reconstructed'); END");
const fastBatch=body=>{let acked=0;return {queue:queueName,messages:[{body,ack:()=>acked++}],acked:()=>acked}};
if(fastWake){
 const first=fastBatch(fastMessages[0].body);
 assert.equal(await fastRuntime.consume(first),'scheduled');assert.equal(first.acked(),1);
 assert.equal(fastMessages.length,2);assert.equal(fastMessages[1].options.delaySeconds,0);
 assert.equal(db.prepare('SELECT count(*) n FROM notices').get().n,5);
 assert.equal(fastSent.length,0);
 const old=fastBatch(fastMessages[0].body);assert.equal(await fastRuntime.consume(old),'idle');
 const second=fastBatch(fastMessages[1].body);
 assert.equal(await fastRuntime.consume(second),'scheduled');assert.equal(second.acked(),1);
 assert.equal(fastMessages.length,3);assert.equal(fastMessages[2].options.delaySeconds,shortWake?15:120);
 assert.equal(db.prepare('SELECT release FROM publication_checkpoint').get().release,next);
 assert.equal(db.prepare('SELECT count(*) n FROM notices').get().n,7);
 assert.equal(fastSent.length,0);
}else if(multiCompact){
 const partial=await (await request({v:1,op:'tick'})).json();
 assert.equal(partial.result.failed,0);assert.equal(partial.active,next);assert.equal(partial.checkpoint,release);
 const job=db.prepare('SELECT state,cursor_json FROM publication_jobs WHERE release=?').get(next);
 assert.equal(job.state,'queued');assert.equal(job.cursor_json,null);
 assert.equal(db.prepare('SELECT count(*) n FROM notices').get().n,5);
 assert.equal(db.prepare('SELECT count(*) n FROM compact_pending_authority').get().n,2);
}
const progress=await (await request({v:1,op:'tick'})).json();
if(directPilot){
 assert.equal(db.prepare('SELECT count(*) n FROM compact_direct_settlement').get().n,0);
 assert.equal(db.prepare('SELECT count(*) n FROM notice_draw_routes WHERE installation_id=?').get(owner).n,5);
 const copies=db.prepare('SELECT * FROM notice_recheck_receipts WHERE installation_id=?').all(owner);
 assert.equal(copies.length,5);
 for(const row of copies)assert.deepEqual(await cipher.open(row.receipt_cipher,{installationId:owner,ticketId:row.ticket_id,revision:row.revision,purpose:'receipt'}),record);
 db.exec('DROP TRIGGER test_no_compact_reconstruction');
 console.log('COMPACT_DIRECT: five receipts checked without recreating pending rows; individual correction provenance preserved');
}assert.equal(progress.ok,true);assert.equal(progress.result.failed,0);assert.equal(progress.checkpoint,next);
if(compactPilot){assert.equal(db.prepare('SELECT count(*) n FROM compact_pending_authority').get().n,multiCompact?1:0);assert.equal(db.prepare('SELECT count(*) n FROM notice_recheck_receipts').get().n,7);assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);console.log('COMPACT_AUTHORITY: 5 individual receipts and routes removed, compact sole pending authority, rollback preserves revisions and expiry, attested publication restores to single outbox, other owner unchanged')}
if(budgetPilot){const row=db.prepare('SELECT reserved_writes,reserved_reads FROM notification_tick_budget').get();assert.equal(row.reserved_writes,15);assert.equal(row.reserved_reads,150);console.log('PRODUCTION_TICK_BUDGET: denial preserves pending publication, explicit capacity increase resumes the same job');}
assert.equal(db.prepare('SELECT count(*) n FROM notices').get().n,batchPilot?7:1);
assert.equal(db.prepare('SELECT count(*) n FROM pending_tickets').get().n,0);
if(batchPilot){assert.equal(noticeBatches.length,directPilot?0:1);if(!directPilot)assert.deepEqual(noticeBatches[0],Array(5).fill(owner));assert.equal(db.prepare('SELECT count(*) n FROM notices WHERE installation_id=?').get(other).n,2);assert.equal(db.prepare('SELECT count(*) n FROM notice_recheck_receipts').get().n,7);assert.equal(db.prepare("SELECT count(*) n FROM ticket_heads WHERE state='closed'").get().n,7)}else assert.equal(noticeBatches.length,0);
assert.equal((await request({v:1,op:'tick'})).status,200);assert.equal(db.prepare('SELECT count(*) n FROM notices').get().n,batchPilot?7:1);
if(process.argv.includes('--wake-pilot')){
 assert.equal(batchPilot,true);assert.equal(budgetPilot,false);
 for(const name of ['0002_tick_budget.sql','0003_delivery_wake.sql'])db.exec(readFileSync(new URL('./compact-migrations/'+name,import.meta.url),'utf8'));
 let clock=now,serial=0;const nowSeconds=()=>clock,randomToken=()=>String(++serial).padStart(32,'0');
 const messages=[],sent=[];
 const send=async(job,beforeSend)=>{assert.equal(await beforeSend(),true);sent.push([job.installationId,job.count]);return {outcome:'accepted',status:201}};
 const pump=createDeliveryPump({db:adapter,send,nowSeconds,randomToken});
 const config={...env,NOTIFICATIONS_DELIVERY_ENABLED:'1',NOTIFICATIONS_DELIVERY_WAKE_ENABLED:'1',NOTIFICATIONS_TICK_BUDGET_ENABLED:'1',NOTIFICATIONS_TICK_DAILY_WRITES:'10',NOTIFICATIONS_TICK_DAILY_READS:'100',NOTIFICATIONS_TICK_ESTIMATED_WRITES:'5',NOTIFICATIONS_TICK_ESTIMATED_READS:'50',NOTIFICATIONS_WAKE_DAILY_OPS:'6',NOTIFICATIONS_DELIVERY_QUEUE:{send:async(body,options)=>messages.push({body,options})}};
 const make=cfg=>createProductionDeliveryWake({env:cfg,nowSeconds,randomToken,makeRuntime:async()=>pump});
 assert.equal(make({...config,NOTIFICATIONS_DELIVERY_WAKE_ENABLED:'0'}),null);
 assert.throws(()=>make({...config,NOTIFICATIONS_TICK_BUDGET_ENABLED:'0'}),/configuration/);
 const wake=make(config);
 const starts=await Promise.all([wake.start(),wake.start()]);
 assert.deepEqual(starts.sort(),['busy','scheduled']);
 assert.equal(messages.length,1);assert.equal(messages[0].options.delaySeconds,120);
 assert.deepEqual(Object.keys(messages[0].body).sort(),['token','type']);
 const date=new Date(now*1000).toISOString().slice(0,10);
 db.prepare('INSERT INTO notification_tick_budget VALUES(?,?,?)').run(date,10,100);
 clock+=120;
 const batch=body=>{let acked=0;return {queue:queueName,messages:[{body,ack:()=>acked++}],acked:()=>acked}};
 let m=batch(messages[0].body);
 assert.equal(await wake.consume(m),'deferred');assert.equal(m.acked(),1);assert.equal(sent.length,0);
 assert.equal(db.prepare("SELECT count(*) n FROM notices WHERE status='queued'").get().n,7);
 config.NOTIFICATIONS_TICK_DAILY_WRITES='20';config.NOTIFICATIONS_TICK_DAILY_READS='200';
 const resumed=make(config);
 assert.equal(await resumed.start(),'scheduled');assert.equal(messages.length,2);assert.equal(messages[1].options.delaySeconds,0);
 const old=batch(messages[0].body);assert.equal(await resumed.consume(old),'idle');assert.equal(old.acked(),1);
 const first=batch(messages[1].body),duplicate=batch(messages[1].body);
 const results=await Promise.all([resumed.consume(first),resumed.consume(duplicate)]);
 assert.deepEqual(results.sort(),['drained','idle']);
 assert.equal(first.acked(),1);assert.equal(duplicate.acked(),1);
 assert.deepEqual(sent.sort((a,b)=>a[0].localeCompare(b[0])),[[owner,5],[other,2]]);
 assert.equal(db.prepare("SELECT count(*) n FROM notices WHERE status='sent'").get().n,7);
 assert.equal(db.prepare('SELECT count(*) n FROM notification_delivery_wake').get().n,0);
 assert.equal(db.prepare('SELECT reserved_ops FROM notification_wake_budget').get().reserved_ops,6);
 assert.equal(await resumed.start(),'idle');assert.equal(messages.length,2);
 console.log('PRODUCTION_DELIVERY_WAKE: same attested outbox, unique wake chain, grouping delay, quota deferral, resumed once, two owners, no duplicate pushes');
}
if(quietPilot){
 const {isDeliveryQuiet}=await import('./delivery-quiet-hours.mjs');
 assert.equal(batchPilot,true);
 for(const name of ['0002_tick_budget.sql','0003_delivery_wake.sql'])db.exec(readFileSync(new URL('./compact-migrations/'+name,import.meta.url),'utf8'));
 let clock=now,serial=0;
 const messages=[],sent=[];
 const config={...env,NOTIFICATIONS_DELIVERY_ENABLED:'1',NOTIFICATIONS_DELIVERY_WAKE_ENABLED:'1',NOTIFICATIONS_DELIVERY_QUIET_HOURS:'1',NOTIFICATIONS_CAPACITY_PROFILE:'paid',NOTIFICATIONS_TICK_BUDGET_ENABLED:'1',NOTIFICATIONS_TICK_DAILY_WRITES:'1000',NOTIFICATIONS_TICK_DAILY_READS:'10000',NOTIFICATIONS_TICK_ESTIMATED_WRITES:'10',NOTIFICATIONS_TICK_ESTIMATED_READS:'100',NOTIFICATIONS_WAKE_DAILY_OPS:'20000',NOTIFICATIONS_DELIVERY_QUEUE:{send:async(body,options)=>messages.push({body,options})}};
 const nowSeconds=()=>clock,randomToken=()=>String(++serial).padStart(32,'0');
 const pump=createDeliveryPump({db:adapter,nowSeconds,randomToken,canSend:t=>!isDeliveryQuiet(config,t),send:async(job,beforeSend)=>{assert.equal(await beforeSend(),true);sent.push([job.installationId,job.count]);return {outcome:'accepted',status:201}}});
 const wake=createProductionDeliveryWake({env:config,nowSeconds,randomToken,makeRuntime:async()=>pump});
 assert.equal(await wake.start(),'scheduled');assert.equal(messages[0].options.delaySeconds,120);
 clock+=120;requestClock=clock; // 00:01 Europe/Madrid
 assert.equal(isDeliveryQuiet(config,clock),true);
 assert.equal(await wake.consume(fastBatch(messages[0].body)),'idle');
 assert.equal((await pump.tick()).quiet,true);
 assert.equal((await (await request({v:1,op:'status'},{config})).json()).deliveryDue,false);
 assert.equal(sent.length,0);
 assert.equal(db.prepare("SELECT count(*) n FROM notices WHERE status='queued'").get().n,7);
 assert.equal(await wake.start(),'idle');assert.equal(messages.length,1);
 clock=Date.parse('2026-12-31T07:00:00Z')/1000;requestClock=clock;
 assert.equal((await (await request({v:1,op:'status'},{config})).json()).deliveryDue,true);
 assert.equal(await wake.start(),'scheduled');assert.equal(messages[1].options.delaySeconds,0);
 assert.equal(await wake.consume(fastBatch(messages[1].body)),'drained');
 assert.deepEqual(sent.sort((a,b)=>a[0].localeCompare(b[0])),[[owner,5],[other,2]]);
 assert.equal(await wake.consume(fastBatch(messages[1].body)),'idle');
 assert.equal(db.prepare("SELECT count(*) n FROM notices WHERE status='sent'").get().n,7);
 assert.equal(db.prepare('SELECT count(*) n FROM notification_delivery_wake').get().n,0);
 console.log('QUIET_DELIVERY: publication completed, midnight queue wake paused, valid notices retained, morning status eligible and unique grouped sends');
}
if(fastWake){
 if(shortWake){fastClock+=14;requestClock=fastClock;assert.equal((await (await request({v:1,op:'status'})).json()).deliveryDue,false)}
 fastClock+=shortWake?1:120;
 if(shortWake){requestClock=fastClock;assert.equal((await (await request({v:1,op:'status'})).json()).deliveryDue,true)}
 const final=fastBatch(fastMessages[2].body),dup=fastBatch(fastMessages[2].body);
 const outcomes=await Promise.all([fastRuntime.consume(final),fastRuntime.consume(dup)]);
 assert.deepEqual(outcomes.sort(),['drained','idle']);
 assert.equal(final.acked(),1);assert.equal(dup.acked(),1);
 assert.deepEqual(fastSent.sort((a,b)=>a[0].localeCompare(b[0])),[[owner,5],[other,2]]);
 assert.equal(db.prepare("SELECT count(*) n FROM notices WHERE status='sent'").get().n,7);
 assert.equal(db.prepare('SELECT count(*) n FROM notification_delivery_wake').get().n,0);
 assert.equal(db.prepare('SELECT reserved_ops FROM notification_wake_budget').get().reserved_ops,9);
 console.log('FAST_PUBLICATION_WAKE: signed intake starts immediate queue, automatic second reconciliation, attested checkpoint, '+(shortWake?15:120)+'s grouping, two unique deliveries, no scheduler tick needed for progression; paid capacity opt-in');
}
if(directPilot&&!fastWake&&!process.argv.includes('--wake-pilot')){
 // Correct an unsent result using the existing authenticated publication
 // path. Rechecking must restore the exact original per-ticket provenance.
 const corrected='d'.repeat(40),updated={...event,kind:'updated',draft:{...event.draft,release:corrected}};
 assert.equal((await request(plan(next,corrected,[updated]))).status,202);
 assert.equal(db.prepare('SELECT count(*) n FROM notices').get().n,0);
 assert.equal(db.prepare('SELECT count(*) n FROM pending_tickets').get().n,7);
 const again=await (await request({v:1,op:'tick'})).json();
 assert.equal(again.result.failed,0);assert.equal(again.checkpoint,corrected);
 assert.equal(db.prepare('SELECT count(*) n FROM notices').get().n,7);
 assert.equal(db.prepare('SELECT count(*) n FROM pending_tickets').get().n,0);
 console.log('COMPACT_DIRECT_CORRECTION: unsent seven notices rechecked under new attested release');
}
if(multiCompact){
 const remaining=db.prepare('SELECT installation_id,route FROM compact_pending_authority').get();
 assert.equal(remaining.installation_id,owner);assert.equal(remaining.route,'BONO:date:2026-12-19');
 assert.equal(db.prepare("SELECT state FROM ticket_heads WHERE installation_id=? AND ticket_id='future-receipt'").get(owner).state,'pending');
 console.log('COMPACT_MULTI: two owners, three compact groups, bounded leased continuation, unrelated draw retained, selective rollback and unique outbox');
}
const clean=createNotificationCleanup({nowSeconds:()=>now+90000});
assert.equal(await clean.run(env),null);
const cleared=await clean.run({...env,NOTIFICATIONS_CLEANUP_ENABLED:'1'});assert.equal(cleared.installations,batchPilot?2:1);assert.equal(db.prepare('SELECT count(*) n FROM notices').get().n,0);
if(batchPilot)console.log('PRODUCTION_BATCH_PILOT: real checker, 5 selected receipts in a single D1 batch, 2 other receipts individual, 7 unique notices, correction copies and cleanup preserved');
db.close();console.log('Production publisher: signed exact bytes, no unauthorized reads, verified artifacts, atomic attestation, real encrypted receipt reconciliation, replay and expiration cleanup passed');
