import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {nextDeliveryAt} from './queue-wake.mjs';
import {createDeliveryPump} from './delivery-pump.mjs';
import {createDeliveryStore} from './delivery-store.mjs';
import {createDispatchStore} from './dispatch-store.mjs';
import {createPersonalSender} from './personal-sender.mjs';
import {makeDeliveryRuntime} from './delivery-runtime.mjs';
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
for(const p of readdirSync(new URL('migrations/',import.meta.url)).filter(p=>p.endsWith('.sql')).sort())db.exec(readFileSync(new URL('migrations/'+p,import.meta.url),'utf8'));
let sqlCalls=0;
const adapter={prepare(sql){const stmt=(...args)=>({sql,args,first:async()=>{sqlCalls++;return db.prepare(sql).get(...args)??null},all:async()=>{sqlCalls++;return {success:true,results:db.prepare(sql).all(...args)}}});return {...stmt(),bind:stmt}},batch:async statements=>{sqlCalls+=statements.length;db.exec('BEGIN');try{const r=statements.map(s=>({success:true,results:db.prepare(s.sql).all(...s.args)}));db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}};
const now=1800000000,base='a'.repeat(40),release='b'.repeat(40),next='c'.repeat(40),owner=n=>String(n).padStart(32,'0'),key=n=>String(n).padStart(64,'0');
let clock=now,seq=100,sendMode='accepted',sent=[],hook=null;
const store=createDispatchStore(adapter),group=createDeliveryStore(adapter);
const pump=createDeliveryPump({db:adapter,nowSeconds:()=>clock,randomToken:()=>owner(++seq),send:async(job,beforeSend)=>{
 if(hook){const h=hook;hook=null;await h(job)}
 if(!await beforeSend())return {outcome:'not_authorized'};
 assert.equal(await beforeSend(),false,'one authorization per attempt');
 assert.deepEqual(job.ticketIds,db.prepare('SELECT ticket_id FROM notices WHERE delivery_id=? AND installation_id=? AND status=\'queued\' ORDER BY ticket_id').all(job.id,job.installationId).map(r=>r.ticket_id));
 sent.push({owner:job.installationId,count:job.count});
 return sendMode==='rate'?{outcome:'transient',status:429,retryAfterSeconds:90}:sendMode==='ambiguous'?{outcome:'transient',status:503}:{outcome:'accepted',status:201};
}});
await assert.rejects(makeDeliveryRuntime({}),/disabled/);
assert.deepEqual(await pump.tick(),{grouped:false,outcome:'idle'});
db.exec("INSERT INTO notification_production_guard VALUES(1,'lotoscan-notifications-production-v1')");
function install(n){const id=owner(n);db.prepare('INSERT INTO enrollment_admissions(invite_hash,expires_at) VALUES(?,?)').run(key(n),now+3600);db.prepare("INSERT INTO installations(id,credential_hash,platform,endpoint_cipher,endpoint_fingerprint,admission_hash,expires_at) VALUES(?,?,'web',?,?,?,?)").run(id,key(n),'cipher-'+n,key(n+1000),key(n),now+3600);return id}
function notice(id,ticket,ready=now-200,route='BONO:date:2026-12-12'){
 db.prepare("INSERT INTO ticket_heads VALUES(?,?,1,'pending')").run(id,ticket);
 db.prepare("INSERT INTO pending_tickets VALUES(?,?,1,?,?)").run(id,ticket,'cipher-'+ticket,now+3600);
 db.prepare("INSERT INTO draw_routes VALUES(?,?,?,1)").run(route,id,ticket);
 db.prepare("INSERT INTO notices(installation_id,ticket_id,revision,ready_at,expires_at) VALUES(?,?,1,?,?)").run(id,ticket,ready,now+3600);
}
function att(from,to,events=[]){db.prepare('INSERT INTO publication_attestations(release,base_release,created_at,events_json,blocked_json,proof_json) VALUES(?,?,?,?,?,?)').run(to,from,clock,JSON.stringify(events),'[]',JSON.stringify({base:from,release:to}));}
function finish(to){db.prepare("UPDATE publication_jobs SET state='done' WHERE release=?").run(to);db.prepare("UPDATE publication_batches SET state='done' WHERE release=?").run(to)}
const a=install(1),b=install(2);
notice(a,'a1');notice(a,'a2',now-100);notice(b,'b1');
db.prepare('INSERT INTO publication_checkpoint VALUES(1,?)').run(base);
assert.deepEqual(await pump.tick(),{grouped:false,outcome:'idle'},'baseline alone cannot authorize');
att(base,release);assert.deepEqual(await pump.tick(),{grouped:false,outcome:'idle'},'active publication cannot send');assert.equal(await nextDeliveryAt(adapter,clock),null);finish(release);assert.equal(await nextDeliveryAt(adapter,clock),now-80);
assert.deepEqual(await pump.tick(),{grouped:true,outcome:'sent'});
assert.deepEqual(sent,[{owner:a,count:2}]);assert.equal(db.prepare("SELECT count(*) n FROM notice_recheck_receipts WHERE installation_id=?").get(a).n,0);
sendMode='rate';assert.deepEqual(await pump.tick(),{grouped:true,outcome:'retry'});
assert.equal(sent.at(-1).owner,b);assert.equal(await nextDeliveryAt(adapter,clock),now+90);clock=now+89;assert.deepEqual(await pump.tick(),{grouped:false,outcome:'idle'});
clock=now+90;sendMode='accepted';assert.deepEqual(await pump.tick(),{grouped:false,outcome:'sent'});assert.equal(sent.length,3);
assert.deepEqual(await pump.tick(),{grouped:false,outcome:'idle'});
const c=install(3);notice(c,'c1');sendMode='ambiguous';assert.equal((await pump.tick()).outcome,'stopped');clock+=300;
assert.equal((await pump.tick()).outcome,'idle');assert.equal(sent.filter(s=>s.owner===c).length,1);
const d=install(4);notice(d,'d1');sendMode='accepted';hook=()=>db.prepare('DELETE FROM installations WHERE id=?').run(d);
const before=sent.length;assert.equal((await pump.tick()).outcome,'unconfirmed');assert.equal(sent.length,before);
const e=install(5);notice(e,'e1');notice(e,'e2',now-150,'EDMS:date:2026-12-14');await group.claim(e,owner(++seq),clock);
const event={key:'BONO:2026-12-12',kind:'updated',draft:{v:1,release:next,code:'BONO',date:'2026-12-12',drawId:'1234567890',digest:'d'.repeat(64),round:null,season:null,supplementDigest:null}};
att(release,next,[event]);assert.equal((await pump.tick()).outcome,'idle');
assert.equal(db.prepare("SELECT state FROM ticket_heads WHERE installation_id=? AND ticket_id='e1'").get(e).state,'pending');
assert.equal(db.prepare("SELECT receipt_cipher FROM pending_tickets WHERE installation_id=? AND ticket_id='e1'").get(e).receipt_cipher,'cipher-e1');
assert.equal(db.prepare("SELECT status FROM notices WHERE installation_id=? AND ticket_id='e2'").get(e).status,'queued');
finish(next);assert.equal((await pump.tick()).outcome,'cancelled');assert.equal((await pump.tick()).outcome,'sent');assert.equal(sent.at(-1).owner,e);assert.equal(sent.at(-1).count,1);
assert.equal((await pump.tick()).outcome,'idle');
const f=install(6);notice(f,'f1');await group.claim(f,owner(++seq),clock);
const jobs=await Promise.all([store.reserve(owner(++seq),clock),store.reserve(owner(++seq),clock)]);assert.equal(jobs.filter(Boolean).length,1);
const job=jobs.find(Boolean),authorized=await store.authorize(job,clock);assert.equal(authorized.installationId,f);
db.prepare("UPDATE installations SET endpoint_cipher='new' WHERE id=?").run(f);assert.equal(await store.beforeSend(job,authorized,clock),false);
assert.equal(await store.settle(job,'invalid_endpoint',clock,null,authorized),true);assert.equal(db.prepare('SELECT endpoint_cipher FROM installations WHERE id=?').get(f).endpoint_cipher,'new');
const targets=['a'.repeat(32),'b'.repeat(32)],delivered=[];
const fakeTransport=async(deps,sub,count,ids)=>{delivered.push({count,ids});return {outcome:'accepted'};};
const pilotSender=createPersonalSender({openSubscription:async()=>({}),pushDeps:{targetInstallation:a},transport:fakeTransport});
const legacySender=createPersonalSender({openSubscription:async()=>({}),pushDeps:{},transport:fakeTransport});
const sample={installationId:a,endpointCipher:'fake',count:2,ticketIds:targets};
await pilotSender(sample,async()=>true);
await pilotSender({...sample,installationId:b},async()=>true);
await legacySender(sample,async()=>true);
assert.deepEqual(delivered,[{count:2,ids:targets},{count:2,ids:null},{count:2,ids:null}]);
// Simulate the real three-device backlog: 13 receipts, 3 independent pushes.
const batchOwners=[install(7),install(8),install(9)];
for(const [i,count] of [5,4,4].entries())for(let j=0;j<count;j++)notice(batchOwners[i],'batch-'+i+'-'+j,clock-200);
const batchStart=sent.length;
assert.deepEqual(await pump.drain(),{attempted:3,sent:3,outcomes:['sent','sent','sent','idle']});
assert.deepEqual(sent.slice(batchStart),batchOwners.map((id,i)=>({owner:id,count:[5,4,4][i]})));
assert.equal(db.prepare("SELECT count(*) n FROM notices WHERE ticket_id LIKE 'batch-%' AND status='sent'").get().n,13);
assert.deepEqual(await pump.drain(),{attempted:0,sent:0,outcomes:['idle']});
assert.equal(await nextDeliveryAt(adapter,clock),null);
assert.equal(sent.length,batchStart+3);
// A fifth due group remains durable for the next invocation, not lost.
const more=Array.from({length:5},(_,i)=>install(10+i));
for(const [i,id] of more.entries())notice(id,'bounded-'+i,clock-200);
assert.deepEqual(await pump.drain(),{attempted:4,sent:4,outcomes:['sent','sent','sent','sent']});
assert.equal(db.prepare("SELECT count(*) n FROM notices WHERE ticket_id LIKE 'bounded-%' AND status='queued'").get().n,1);
assert.deepEqual(await pump.drain(),{attempted:1,sent:1,outcomes:['sent','idle']});
// An explicitly rate-limited owner cannot delay another owner.
const rateOwner=install(15),otherOwner=install(16);
notice(rateOwner,'rate-batch',clock-200);notice(otherOwner,'other-batch',clock-200);
const isolated=createDeliveryPump({db:adapter,nowSeconds:()=>clock,randomToken:()=>owner(++seq),send:async(job,beforeSend)=>{
 assert.equal(await beforeSend(),true);
 return job.installationId===rateOwner?{outcome:'transient',status:429,retryAfterSeconds:90}:{outcome:'accepted',status:201};
}});
assert.deepEqual(await isolated.drain(),{attempted:2,sent:1,outcomes:['retry','sent','idle']});
assert.equal(db.prepare("SELECT status FROM notices WHERE ticket_id='rate-batch'").get().status,'queued');
assert.equal(db.prepare("SELECT status FROM notices WHERE ticket_id='other-batch'").get().status,'sent');
clock+=90;
assert.deepEqual(await pump.drain(),{attempted:1,sent:1,outcomes:['sent','idle']});
console.log('Batch delivery: 13 receipts / 3 owners in one cycle, hard cap, no replay, isolated 429 passed');
// Research only: measure the real SQL pump, not remote Apple or Cloudflare CPU.
// All receipts are synthetic and already eligible; this excludes reconciliation.
for(const [size,offset] of [[100,100],[1000,1000]]){
 for(let i=0;i<size;i++){const id=install(offset+i);for(let j=0;j<5;j++)notice(id,'load-'+offset+'-'+i+'-'+j,clock-200)}
 const begin=sent.length,beforeSql=sqlCalls,start=performance.now();
 let invocations=0,largest=0,processed=0;
 while(processed<size){
  const prevSql=sqlCalls,r=await pump.drain();
  assert.ok(r.sent>0&&r.sent<=4,'load run must make bounded progress');
  processed+=r.sent;invocations++;largest=Math.max(largest,sqlCalls-prevSql);
 }
 const elapsedMs=Math.round(performance.now()-start);
 assert.equal(processed,size);assert.equal(invocations,Math.ceil(size/4));
 assert.equal(new Set(sent.slice(begin).map(x=>x.owner)).size,size);
 assert.ok(sent.slice(begin).every(x=>x.count===5));
 assert.equal(db.prepare("SELECT count(*) n FROM notices WHERE ticket_id LIKE ? AND status='sent'").get('load-'+offset+'-%').n,size*5);
 assert.equal(await nextDeliveryAt(adapter,clock),null);
 console.log('LOAD_BASELINE '+JSON.stringify({devices:size,tickets:size*5,notifications:processed,invocations,sqlStatements:sqlCalls-beforeSql,maxSqlStatementsPerInvocation:largest,localElapsedMs:elapsedMs}));
}
db.close();
console.log('Production delivery: actual SQL grouping, owner isolation, attested publication, one reservation, 429 retry, ambiguous terminal, revocation, correction recheck and endpoint fence passed');

const allSender=createPersonalSender({openSubscription:async()=>({}),pushDeps:{isTargetCompatible:async job=>job.installationId===b},transport:fakeTransport});
await allSender({...sample,installationId:b},async()=>true);
await allSender(sample,async()=>true);
const failedLookup=createPersonalSender({openSubscription:async()=>({}),pushDeps:{isTargetCompatible:async()=>{throw Error('missing schema')}},transport:fakeTransport});
await failedLookup(sample,async()=>true);
assert.deepEqual(delivered.slice(-3),[{count:2,ids:targets},{count:2,ids:null},{count:2,ids:null}]);
