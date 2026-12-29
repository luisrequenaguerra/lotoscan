import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {historicalFixture} from './pipeline-fixture.mjs';
import {createProductionPublicationHttp} from './publication-http.mjs';
import {intakeCrypto} from './publication-intake-crypto.mjs';
import {createCrypto} from './crypto.mjs';
import {makeAttestation,deploymentEvidence} from './publication-attestation.mjs';
import {createNotificationCleanup} from './notification-cleanup.mjs';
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
const event={key:'BONO:'+day,kind:'new',draft:{v:1,release:next,code:'BONO',date:day,drawId:original.draw.id_sorteo,digest:digests.normal,round:null,season:null,supplementDigest:null}};
const att=plan(release,next,[event]);
assert.equal((await request(att)).status,202);
const replayReads=artifactReads;assert.equal((await request(att)).status,200);assert.equal(artifactReads,replayReads);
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
const progress=await (await request({v:1,op:'tick'})).json();assert.equal(progress.ok,true);assert.equal(progress.result.failed,0);assert.equal(progress.checkpoint,next);
if(budgetPilot){const row=db.prepare('SELECT reserved_writes,reserved_reads FROM notification_tick_budget').get();assert.equal(row.reserved_writes,15);assert.equal(row.reserved_reads,150);console.log('PRODUCTION_TICK_BUDGET: denial preserves pending publication, explicit capacity increase resumes the same job');}
assert.equal(db.prepare('SELECT count(*) n FROM notices').get().n,batchPilot?7:1);
assert.equal(db.prepare('SELECT count(*) n FROM pending_tickets').get().n,0);
if(batchPilot){assert.equal(noticeBatches.length,1);assert.deepEqual(noticeBatches[0],Array(5).fill(owner));assert.equal(db.prepare('SELECT count(*) n FROM notices WHERE installation_id=?').get(other).n,2);assert.equal(db.prepare('SELECT count(*) n FROM notice_recheck_receipts').get().n,7);assert.equal(db.prepare("SELECT count(*) n FROM ticket_heads WHERE state='closed'").get().n,7)}else assert.equal(noticeBatches.length,0);
assert.equal((await request({v:1,op:'tick'})).status,200);assert.equal(db.prepare('SELECT count(*) n FROM notices').get().n,batchPilot?7:1);
const clean=createNotificationCleanup({nowSeconds:()=>now+90000});
assert.equal(await clean.run(env),null);
const cleared=await clean.run({...env,NOTIFICATIONS_CLEANUP_ENABLED:'1'});assert.equal(cleared.installations,batchPilot?2:1);assert.equal(db.prepare('SELECT count(*) n FROM notices').get().n,0);
if(batchPilot)console.log('PRODUCTION_BATCH_PILOT: real checker, 5 selected receipts in a single D1 batch, 2 other receipts individual, 7 unique notices, correction copies and cleanup preserved');
db.close();console.log('Production publisher: signed exact bytes, no unauthorized reads, verified artifacts, atomic attestation, real encrypted receipt reconciliation, replay and expiration cleanup passed');
