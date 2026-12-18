import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {createInstallationAuth} from './installation-auth.mjs';
import {createCrypto} from './crypto.mjs';
import {createProductionEnrollment,admissionDigest} from './enrollment.mjs';
import {createSubscriptionValidator} from './subscription-validator.mjs';
import {createEngineTicketRegistry} from './engine-ticket-registry.mjs';
import {createTicketRegistry} from './ticket-registry.mjs';
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
for(const file of readdirSync(new URL('migrations/',import.meta.url)).sort())if(file.endsWith('.sql'))db.exec(readFileSync(new URL('migrations/'+file,import.meta.url),'utf8'));
const adapter={prepare(sql){return {bind:(...args)=>({sql,args,first:async()=>db.prepare(sql).get(...args)??null,all:async()=>({success:true,results:db.prepare(sql).all(...args)})})}},batch:async statements=>{db.exec('BEGIN');try{const out=statements.map(s=>({success:true,results:db.prepare(s.sql).all(...s.args)}));db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}};
const auth=createInstallationAuth(webcrypto),a=await auth.issue(),b=await auth.issue();
const key=()=>webcrypto.getRandomValues(new Uint8Array(32)),endpointCipher=createCrypto(webcrypto,new Map([['endpoint1',key()]]),'endpoint1'),cipher=createCrypto(webcrypto,new Map([['receipt1',key()]]),'receipt1');
const validator=createSubscriptionValidator({importPublicKey:raw=>webcrypto.subtle.importKey('raw',raw,{name:'ECDH',namedCurve:'P-256'},false,[])});
const pair=await webcrypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
const b64=x=>Buffer.from(x).toString('base64url'),publicKey=b64(await webcrypto.subtle.exportKey('raw',pair.publicKey));
let clock=Date.parse('2026-12-18T22:00:00Z')/1000;
const enrollment=createProductionEnrollment({db:adapter,auth,cipher:endpointCipher,validateSubscription:validator.validate,publicKey,fingerprintKey:key(),webcrypto,nowSeconds:()=>clock,enabled:true});
db.exec("INSERT INTO notification_production_guard VALUES (1,'lotoscan-notifications-production-v1')");
for(const owner of [a,b]){
 const invite=Buffer.from(webcrypto.getRandomValues(new Uint8Array(16))).toString('hex');
 assert.equal((await enrollment.setupHash(await admissionDigest(webcrypto,invite))).state,'invited');
 assert.equal((await enrollment.enroll({installationId:owner.id,token:owner.token,invite,subscription:{endpoint:'https://web.push.apple.com/synthetic-'+owner.id,expirationTime:null,keys:{p256dh:publicKey,auth:b64(webcrypto.getRandomValues(new Uint8Array(16)))}}})).state,'enrolled');
}
const base='0'.repeat(40),releaseA='a'.repeat(40),releaseB='b'.repeat(40);
db.prepare("INSERT INTO publication_checkpoint VALUES (1,?)").run(base);
function attest(from,to,finish=false){
 db.prepare("INSERT INTO publication_attestations VALUES (?,?,?,?,?,?)").run(to,from,clock,'[]','[]',JSON.stringify({base:from,release:to}));
 if(finish)db.prepare("UPDATE publication_batches SET state='done' WHERE release=?").run(to);
}
const empty={games:{},national:{}},make=(release=releaseA,other={})=>createEngineTicketRegistry({db:adapter,auth,cipher,trustedSnapshot:empty,snapshotRelease:release,nowSeconds:()=>clock,...other});
const date='2026-12-20',ticketId='same-local-id';
function request(owner,revision=1,n=0){
 const evidence=Object.fromEntries(['game','drawDate','modality','selections','complements.reintegro'].map(k=>[k,{source:'manual',state:'confirmed'}]));
 return {installationId:owner.id,token:owner.token,ticketId,revision,record:{kind:'receipt',schemaVersion:1,drawDates:[date],receipt:{game:'bonoloto',drawDate:date,drawCode:null,drawCount:1,subscription:0,modality:'several',selections:[{main:[1,3,7,9,11,13],extra:[]},{main:[2,4,8,10,12,14],extra:[]}],amountCents:null,complements:{reintegro:n},evidence}}};
}
const reg=make();
assert.equal(await reg.put(request(a)),'retry_publication');
attest(base,releaseA,true);
assert.equal(await reg.put({...request(a),installationId:b.id}),'unauthorized');
assert.equal(await reg.put(request(a)),'registered');
assert.equal(await reg.put(request(b,1,1)),'registered');
assert.equal(await reg.put(request(a)),'stale');
const rows=db.prepare('SELECT * FROM pending_tickets').all();
assert.equal(rows.length,2);
for(const r of rows){
 const own=r.installation_id===a.id?a:b,ctx={installationId:own.id,ticketId,revision:1,purpose:'receipt'};
 const p=await cipher.open(r.receipt_cipher,ctx);
 assert.equal(p.receipt.complements.reintegro,own===a?0:1);
 await assert.rejects(cipher.open(r.receipt_cipher,{...ctx,installationId:own===a?b.id:a.id}));
 assert.ok(!JSON.stringify(r).includes('reintegro'));
}
assert.equal(await reg.sync({...request(a,2,2),installationId:b.id}),'unauthorized');
assert.equal(await reg.sync(request(a,2,2)),'registered');
assert.equal(db.prepare('SELECT revision FROM pending_tickets WHERE installation_id=?').get(a.id).revision,2);
assert.equal(db.prepare('SELECT revision FROM pending_tickets WHERE installation_id=?').get(b.id).revision,1);
const noProof=createTicketRegistry({db:adapter,auth,cipher,project:r=>r,ticketKeys:()=>['BONO:date:'+date],isPending:()=>true,nowSeconds:()=>clock});
assert.equal(await noProof.put(request(a,3)),'retry_publication');
// Publication starts during encryption. Atomic write must fail closed.
const race=make(releaseA,{cipher:{seal:async(...args)=>{attest(releaseA,releaseB);return cipher.seal(...args)}}});
assert.equal(await race.put(request(a,3,3)),'retry_publication');
assert.equal(await reg.sync(request(a,3,3)),'invalidated_retry_publication');
assert.equal(db.prepare('SELECT count(*) n FROM pending_tickets WHERE installation_id=?').get(a.id).n,0);
assert.equal(db.prepare('SELECT count(*) n FROM pending_tickets WHERE installation_id=?').get(b.id).n,1);
db.prepare("UPDATE publication_batches SET state='done' WHERE release=?").run(releaseB);
assert.equal(await reg.put(request(a,4)),'retry_publication');
const fresh=make(releaseB);
assert.equal(await fresh.put(request(a,3)),'stale');
assert.equal(await fresh.put(request(a,4)),'registered');
assert.equal(await fresh.remove({...request(a,5),installationId:b.id}),'unauthorized');
assert.equal(await fresh.remove(request(a,5)),'deleted');
assert.equal(db.prepare('SELECT count(*) n FROM draw_routes WHERE installation_id=?').get(a.id).n,0);
assert.equal(db.prepare('SELECT count(*) n FROM draw_routes WHERE installation_id=?').get(b.id).n,1);
assert.equal(await fresh.put(request(a,6)),'registered');
// Definitive closure consumes the pending encrypted receipt, not the other user's.
db.prepare("INSERT INTO notices(installation_id,ticket_id,revision,ready_at,expires_at) VALUES (?,?,?,?,?)").run(a.id,ticketId,6,clock,clock+3600);
assert.equal(db.prepare('SELECT state FROM ticket_heads WHERE installation_id=? AND ticket_id=?').get(a.id,ticketId).state,'closed');
assert.equal(db.prepare('SELECT count(*) n FROM pending_tickets WHERE installation_id=?').get(a.id).n,0);
assert.equal(db.prepare('SELECT count(*) n FROM notice_draw_routes WHERE installation_id=?').get(a.id).n,1);
assert.equal(await enrollment.revoke({installationId:a.id,token:a.token}),'revoked');
for(const table of ['pending_tickets','draw_routes','ticket_heads','notices','notice_draw_routes'])assert.equal(db.prepare('SELECT count(*) n FROM '+table+' WHERE installation_id=?').get(a.id).n,0);
assert.equal(db.prepare('SELECT count(*) n FROM pending_tickets WHERE installation_id=?').get(b.id).n,1);
db.exec('DELETE FROM notification_production_guard');
assert.equal(await fresh.put(request(b,2)),'unauthorized');
assert.equal(await fresh.remove(request(b,2)),'unauthorized');
db.close();
console.log('Production ticket registry: actual engine, isolated owners, same local IDs, AES-GCM, revision replay, attested publication race, closure and cascading revocation passed');
