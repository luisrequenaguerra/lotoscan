import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {createCrypto} from './crypto.mjs';
import {createInstallationAuth} from './installation-auth.mjs';
import {createEngineTicketRegistry} from './engine-ticket-registry.mjs';
import {createCompactCutoverPlan} from './compact-cutover-plan.mjs';
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
for(const f of readdirSync(new URL('./migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync(new URL('./migrations/'+f,import.meta.url),'utf8'));
const adapter={prepare(s){return {bind:(...args)=>({s,args,first:async()=>db.prepare(s).get(...args)??null,all:async()=>({success:true,results:db.prepare(s).all(...args)})})}},async batch(stmts){db.exec('BEGIN');try{const r=stmts.map(x=>({success:true,results:db.prepare(x.s).all(...x.args)}));db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}};
const auth=createInstallationAuth(webcrypto),a=await auth.issue(),b=await auth.issue();
let clock=Date.parse('2026-12-18T22:00:00Z')/1000;
const nowSeconds=()=>clock,key=()=>webcrypto.getRandomValues(new Uint8Array(32)),sourceCipher=createCrypto(webcrypto,new Map([['receipt1',key()]]),'receipt1'),compactCipher=createCrypto(webcrypto,new Map([['compact1',key()]]),'compact1');
db.exec("INSERT INTO notification_production_guard VALUES(1,'lotoscan-notifications-production-v1')");
for(const [i,o] of [a,b].entries()){
 const admission=String(i+1).repeat(64);
 db.prepare('INSERT INTO enrollment_admissions(invite_hash,expires_at) VALUES(?,?)').run(admission,clock+3600);
 db.prepare("INSERT INTO installations VALUES(?,?,'web',?,?,?,?)").run(o.id,o.credentialHash,'synthetic',String(i+3).repeat(64),admission,clock+90*86400);
}
const base='0'.repeat(40),release='a'.repeat(40);
db.prepare('INSERT INTO publication_checkpoint VALUES(1,?)').run(base);
db.prepare('INSERT INTO publication_attestations VALUES(?,?,?,?,?,?)').run(release,base,clock,'[]','[]',JSON.stringify({base,release}));
db.prepare("UPDATE publication_batches SET state='done' WHERE release=?").run(release);
const reg=createEngineTicketRegistry({db:adapter,auth,cipher:sourceCipher,trustedSnapshot:{games:{},national:{}},snapshotRelease:release,nowSeconds});
const date='2026-12-20',route='BONO:date:'+date;
const evidence=Object.fromEntries(['game','drawDate','modality','selections','complements.reintegro'].map(k=>[k,{source:'manual',state:'confirmed'}]));
const record={kind:'receipt',schemaVersion:1,drawDates:[date],receipt:{game:'bonoloto',drawDate:date,drawCode:null,drawCount:1,subscription:0,modality:'several',selections:[{main:[1,3,7,9,11,13],extra:[]},{main:[2,4,8,10,12,14],extra:[]}],amountCents:null,complements:{reintegro:0},evidence}};
const put=(o,ticketId,revision=1)=>reg.put({installationId:o.id,token:o.token,ticketId,revision,record});
for(let i=0;i<5;i++)assert.equal(await put(a,'a'+i,i+1),'registered');
assert.equal(await put(b,'b0'),'registered');
const original=db.prepare('SELECT * FROM pending_tickets ORDER BY installation_id,ticket_id').all();
const plan=createCompactCutoverPlan({db:adapter,sourceCipher,compactCipher,nowSeconds});
const result=await plan.prepare(a.id,1);
assert.equal(result.state,'prepared');assert.equal(result.authorized,false);assert.equal(result.total,5);assert.equal(result.legacyCount,0);assert.equal(result.compact.length,1);assert.equal(result.compact[0].count,5);
const context={installationId:a.id,ticketId:'compact-cutover-v1-'+route.replaceAll(':','-'),revision:1,purpose:'receipt'};
const opened=await compactCipher.open(result.compact[0].envelope,context);
assert.deepEqual(opened.members.map(m=>[m.ticketId,m.revision]),Array.from({length:5},(_,i)=>['a'+i,i+1]));
assert.ok(opened.members.every(m=>m.expiresAt===clock+90*86400));
await assert.rejects(compactCipher.open(result.compact[0].envelope,{...context,installationId:b.id}));
await assert.rejects(sourceCipher.open(result.compact[0].envelope,context));
assert.deepEqual(db.prepare('SELECT * FROM pending_tickets ORDER BY installation_id,ticket_id').all(),original);
assert.equal((await plan.prepare(b.id,1)).total,1);
// Incorrect stored route must not be transformed.
db.prepare("UPDATE draw_routes SET draw_key='BONO:date:2026-12-21' WHERE installation_id=? AND ticket_id='a0'").run(a.id);
let p=await plan.prepare(a.id,2);assert.equal(p.legacyCount,1);assert.equal(p.compact[0].count,4);
db.prepare("UPDATE draw_routes SET draw_key=? WHERE installation_id=? AND ticket_id='a0'").run(route,a.id);
// A concurrent valid registration supersedes the read snapshot.
const race=createCompactCutoverPlan({db:adapter,sourceCipher,compactCipher:{open:compactCipher.open,seal:async(...args)=>{assert.equal(await put(a,'a0',2),'registered');return compactCipher.seal(...args)}},nowSeconds});
assert.equal((await race.prepare(a.id,3)).state,'stale');
// An oversized draw is retained intact on the legacy path.
for(let i=5;i<11;i++)assert.equal(await put(a,'a'+i),'registered');
p=await plan.prepare(a.id,4);assert.equal(p.total,11);assert.equal(p.legacyCount,11);assert.equal(p.compact.length,0);
db.close();console.log('CUTOVER_PLAN: real registry receipts, encrypted grouping, preserved expiry and revisions, wrong route retained, concurrent edit rejected, oversized group retained, original rows untouched');
