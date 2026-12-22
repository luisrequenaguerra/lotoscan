// Isolated synthetic benchmark, never accesses production, network or credentials.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createDeliveryPump} from './delivery-pump.mjs';
import {createReconciliationStore,createReconciler} from './reconcile.mjs';
import {createPublicationQueue} from './publication-queue.mjs';
import {nextDeliveryAt} from './queue-wake.mjs';
const size=Number(process.argv[2]);
assert.ok([100,1000,10000,40000].includes(size),'explicit synthetic scale required');
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
for(const p of readdirSync(new URL('migrations/',import.meta.url)).filter(p=>p.endsWith('.sql')).sort())db.exec(readFileSync(new URL('migrations/'+p,import.meta.url),'utf8'));
// Candidate index: isolated experiment, not a production migration.
db.exec("CREATE INDEX research_ready_order ON notices(ready_at,installation_id,ticket_id,revision) WHERE status='queued' AND delivery_id IS NULL");
let sqlCalls=0,clock=1800000000,seq=0;
const owner=n=>String(n).padStart(32,'0'),key=n=>String(n).padStart(64,'0'),token=()=>owner(++seq);
const adapter={prepare(sql){const stmt=(...args)=>({sql,args,first:async()=>{sqlCalls++;return db.prepare(sql).get(...args)??null},all:async()=>{sqlCalls++;return {success:true,results:db.prepare(sql).all(...args)}}});return {...stmt(),bind:stmt}},batch:async statements=>{sqlCalls+=statements.length;db.exec('BEGIN');try{const r=statements.map(s=>({success:true,results:db.prepare(s.sql).all(...s.args)}));db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}};
const changed=()=>db.prepare('SELECT total_changes() n').get().n;
const base='a'.repeat(40),release='b'.repeat(40),draw='LNAC:2026-12-22',route='LNAC:date:2026-12-22';
const start=performance.now();
db.exec("INSERT INTO notification_production_guard VALUES(1,'lotoscan-notifications-production-v1')");
db.prepare('INSERT INTO publication_checkpoint VALUES(1,?)').run(base);
const admission=db.prepare('INSERT INTO enrollment_admissions(invite_hash,expires_at) VALUES(?,?)'),install=db.prepare("INSERT INTO installations(id,credential_hash,platform,endpoint_cipher,endpoint_fingerprint,admission_hash,expires_at) VALUES(?,?,'web',?,?,?,?)"),head=db.prepare("INSERT INTO ticket_heads VALUES(?,?,1,'pending')"),pending=db.prepare("INSERT INTO pending_tickets VALUES(?,?,1,?,?)"),routing=db.prepare("INSERT INTO draw_routes VALUES(?,?,?,1)");
db.exec('BEGIN');
for(let i=1;i<=size;i++){
 const id=owner(i);admission.run(key(i),clock+86400);install.run(id,key(i),'synthetic-'+i,key(i+size),key(i),clock+86400);
 for(let j=0;j<5;j++){const ticket='decimo-'+j;head.run(id,ticket);pending.run(id,ticket,'synthetic-cipher',clock+86400);routing.run(route,id,ticket)}
}
db.exec('COMMIT');
const event={key:draw,kind:'new',draft:{v:1,release,code:'LNAC',date:'2026-12-22',drawId:'1234567890',digest:'d'.repeat(64),round:null,season:null,supplementDigest:null}};
db.prepare('INSERT INTO publication_attestations(release,base_release,created_at,events_json,blocked_json,proof_json) VALUES(?,?,?,?,?,?)').run(release,base,clock,JSON.stringify([event]),'[]',JSON.stringify({base,release}));
const queue=createPublicationQueue(adapter),pub={keys:[route],snapshot:{}};
const sql0=sqlCalls,rows0=changed(),t0=performance.now();let examined=0,queued=0,pages=0,maxPageSQL=0;
// Real reconciliation SQL, leases, pagination and triggers, but synthetic
// decrypt and checker. No claim about actual prize engine throughput.
while(await queue.active()){
 const before=sqlCalls,job=await queue.claim(token(),clock);
 if(!job){assert.equal(await queue.finish(release),true);break}
 const rec=createReconciler({store:createReconciliationStore(adapter,null,job),openReceipt:async()=>({}),makeChecker:()=>({check:records=>records.map(r=>({id:r.id,state:'lost'}))}),nowSeconds:()=>clock});
 const page=await rec.page(pub,job.cursor);assert.equal(page.stats.errors,0);
 assert.equal(await queue.progress(job,page,clock),true);examined+=page.stats.examined;queued+=page.stats.queued;pages++;maxPageSQL=Math.max(maxPageSQL,sqlCalls-before);
}
assert.equal(await queue.checkpoint(),release);assert.equal(examined,size*5);assert.equal(queued,size*5);assert.equal(pages,size/5);
const recMetrics={devices:size,tickets:examined,pages,sqlStatements:sqlCalls-sql0,maxPageSQL,sqliteRowChanges:changed()-rows0,localMs:Math.round(performance.now()-t0)};
console.log('SCALE_RECONCILIATION '+JSON.stringify(recMetrics));
clock+=120;
const seen=new Set(),pump=createDeliveryPump({db:adapter,nowSeconds:()=>clock,randomToken:token,send:async(job,beforeSend)=>{
 assert.equal(await beforeSend(),true);assert.equal(job.count,5);assert.ok(!seen.has(job.installationId),'duplicate');seen.add(job.installationId);return {outcome:'accepted',status:201}
}});
const sql1=sqlCalls,rows1=changed(),t1=performance.now();let invocations=0,largest=0,sent=0;
while(sent<size){
 const before=sqlCalls,r=await pump.drain();
 assert.ok(r.sent>0&&r.sent<=4,'progress');sent+=r.sent;invocations++;largest=Math.max(largest,sqlCalls-before);
}
assert.equal(seen.size,size);assert.equal(invocations,Math.ceil(size/4));
assert.equal(db.prepare("SELECT count(*) n FROM notices WHERE status='sent'").get().n,size*5);
assert.equal(db.prepare("SELECT count(*) n FROM notices WHERE status='queued'").get().n,0);
assert.equal(await nextDeliveryAt(adapter,clock),null);
assert.equal(db.prepare('SELECT count(*) n FROM notice_recheck_receipts').get().n,0);
assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
const deliveryMetrics={devices:size,tickets:size*5,notifications:sent,invocations,sqlStatements:sqlCalls-sql1,maxSqlStatementsPerInvocation:largest,sqliteRowChanges:changed()-rows1,localMs:Math.round(performance.now()-t1),totalLocalMs:Math.round(performance.now()-start)};
console.log('SCALE_DELIVERY '+JSON.stringify(deliveryMetrics));
console.log('SCALE_TOTAL '+JSON.stringify({devices:size,sqliteRowChanges:recMetrics.sqliteRowChanges+deliveryMetrics.sqliteRowChanges,sqlStatements:recMetrics.sqlStatements+deliveryMetrics.sqlStatements,minimumQueueOperationsForOneWakePerInvocation:3*(pages+invocations),notes:'local SQLite row changes include trigger mutations but not index cost; not measured Cloudflare billing or Apple delivery'}));
db.close();
