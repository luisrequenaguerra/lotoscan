import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {schema as compact,createCompactDrawStore} from './compact-draw-store.mjs';
import {schema as consent,purgeTrigger,createConsentLab} from './compact-consent.mjs';
import {createGroupReserve} from './compact-group-reserve.mjs';
import {schema,createGroupDispatch} from './compact-group-dispatch.mjs';
import {createGroupQueue} from './compact-group-queue.mjs';
import {webcrypto as c} from 'node:crypto';
import {createVapid} from '../server/web-push.mjs';
import {createPersonalSender} from '../server/personal-sender.mjs';
import {createInstallationAuth} from '../server/installation-auth.mjs';
import {date,codes,cipher,snapshot,fixtures,evaluators,expected} from './compact-real-group-fixture.mjs';
const size=23,draws=codes.map(code=>code+':'+date);
const t=Math.floor(Date.parse(date+'T21:15:00Z')/1000);let clock=t-3600,seq=0,sql=0;
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');db.exec(compact+consent+purgeTrigger+schema);
const cache=new Map(),get=s=>{if(!cache.has(s))cache.set(s,db.prepare(s));return cache.get(s)};
const adapter={prepare(s){return {bind:(...args)=>({all:async()=>{sql++;return {success:true,results:get(s).all(...args)}},first:async()=>{sql++;return get(s).get(...args)??null}})}}};
const auth=createInstallationAuth(c),store=createCompactDrawStore(adapter),reservations=createGroupReserve({db:adapter,nowSeconds:()=>clock});
const consentStore=createConsentLab({db:adapter,auth,snapshot,nowSeconds:()=>clock});
for(const draw of draws)await store.publish(draw,1,false);
const owners=[],subscriptions=new Map(),endpointKeys=new Map();
const vapidPair=await c.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
const vapid=await createVapid(c,await c.subtle.exportKey('jwk',vapidPair.privateKey),'mailto:synthetic@example.test');
for(let n=0;n<size;n++){
 const device=await auth.issue();owners.push(device);
 const pair=await c.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 const pub=new Uint8Array(await c.subtle.exportKey('raw',pair.publicKey)),secret=c.getRandomValues(new Uint8Array(16));
 const sub={endpoint:'https://synthetic.push.apple.com/'+device.id,expirationTime:null,keys:{p256dh:Buffer.from(pub).toString('base64url'),auth:Buffer.from(secret).toString('base64url')}};
 subscriptions.set(device.id,sub);endpointKeys.set(sub.endpoint,{pair,pub,auth:secret});
 const endpoint=await cipher.seal(sub,{installationId:device.id,purpose:'endpoint'});
 db.prepare('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)').run(device.id,device.credentialHash,endpoint,t+10*86400);
 for(const draw of draws)assert.equal(await consentStore.register({owner:device.id,token:device.token,draw,revision:1,members:fixtures.get(draw)}),'registered');
}
assert.equal(await consentStore.register({owner:owners[0].id,token:owners[1].token,draw:draws[0],revision:2,members:fixtures.get(draws[0])}),'unauthorized');
const revoked=owners.at(-1),retry=owners[0].id;
assert.equal(await consentStore.revoke(revoked.id,revoked.token),true);
const received=new Set(),messages=[],attempts=new Map();
const ticketIds=draws.flatMap(draw=>fixtures.get(draw).map(m=>m.ticketId));
const enc=new TextEncoder(),concat=(...a)=>new Uint8Array(Buffer.concat(a));
async function hkdf(ikm,salt,info,n){const key=await c.subtle.importKey('raw',ikm,'HKDF',false,['deriveBits']);return new Uint8Array(await c.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},key,n*8))}
async function decode(url,body){
 const {pair,pub,auth}=endpointKeys.get(url);
 const salt=body.slice(0,16),len=body[20];assert.equal(len,65);
 const remote=body.slice(21,21+len),key=await c.subtle.importKey('raw',remote,{name:'ECDH',namedCurve:'P-256'},false,[]);
 const shared=new Uint8Array(await c.subtle.deriveBits({name:'ECDH',public:key},pair.privateKey,256));
 const ikm=await hkdf(shared,auth,concat(enc.encode('WebPush: info\0'),pub,remote),32);
 const cek=await hkdf(ikm,salt,enc.encode('Content-Encoding: aes128gcm\0'),16),nonce=await hkdf(ikm,salt,enc.encode('Content-Encoding: nonce\0'),12);
 const aes=await c.subtle.importKey('raw',cek,'AES-GCM',false,['decrypt']);
 const plain=new Uint8Array(await c.subtle.decrypt({name:'AES-GCM',iv:nonce,tagLength:128},aes,body.slice(21+len)));
 assert.equal(plain.at(-1),2);return JSON.parse(new TextDecoder().decode(plain.slice(0,-1)));
}
const targets=await Promise.all(ticketIds.map(async id=>Buffer.from(await c.subtle.digest('SHA-256',enc.encode('lotoscan-notification-target-v1:'+id))).subarray(0,16).toString('hex')));
const legacy=owners[1].id,wireErrors=[];
const sender=createPersonalSender({openSubscription:(v,owner)=>cipher.open(v,{installationId:owner,purpose:'endpoint'}),pushDeps:{
 webcrypto:c,vapid,nowSeconds:()=>clock,validateSubscription:async sub=>{assert.deepEqual(sub,subscriptions.get(sub.endpoint.split('/').at(-1)));return sub},
 isTargetCompatible:async job=>job.installationId!==legacy,
 fetcher:async(url,init)=>{
  try{
   assert.ok(endpointKeys.has(url),'unexpected endpoint');const owner=url.split('/').at(-1);
   const payload=await decode(url,init.body);
   assert.notEqual(owner,revoked.id);assert.equal(init.headers.TTL,'43200');assert.equal(init.redirect,'manual');assert.match(init.headers.Authorization,/^vapid t=/);
   assert.equal(payload.title,'LotoScan');assert.equal(payload.body,'Tienes boletos comprobados.');
   if(owner===legacy){assert.equal(payload.type,'lotoscan-personal-v1');assert.equal(payload.ticketIds,undefined)}
   else{assert.equal(payload.type,'lotoscan-personal-v2');assert.deepEqual(payload.ticketIds,targets)}
   const n=(attempts.get(owner)||0)+1;attempts.set(owner,n);
   if(owner===retry&&n===1)return new Response(null,{status:429,headers:{'retry-after':'90'}});
   assert.ok(!received.has(owner),'duplicate notice');received.add(owner);return new Response(null,{status:201});
  }catch(error){wireErrors.push(error);throw error}
 }
}});
const dispatch=createGroupDispatch({db:adapter,store,reservations,snapshot,evaluateForDraw:async(draw,epoch)=>{
 assert.equal(epoch,1);const evaluate=evaluators.get(draw);assert.ok(evaluate);
 return items=>{const states=evaluate(items);assert.deepEqual(states,expected.get(draw));return states}
},nowSeconds:()=>clock,randomToken:()=> (++seq).toString(16).padStart(32,'0'),send:(job,fence)=>sender({installationId:job.owner,endpointCipher:job.endpointCipher,count:job.ticketIds.length,ticketIds:job.ticketIds},fence)});
const queue=createGroupQueue({db:adapter,dispatch,store:{...store,expired:consentStore.expired},nowSeconds:()=>clock,enabled:true,sendWake:async(m,o)=>{assert.deepEqual(Object.keys(m).sort(),['createdAt','draw','type']);messages.push({message:m,due:clock+o.delaySeconds})}});
const before=sql,changes=db.prepare('SELECT total_changes() n').get().n,start=performance.now();
for(const [i,draw] of draws.entries()){
 clock=t+i*30;await store.publish(draw,1,true);
 db.prepare('INSERT INTO lab_group_publications VALUES(?,1,?)').run(draw,clock);
 assert.equal(await queue.start(draw),'deferred');
}
let wakes=0,maxPageSQL=0;
while(messages.length){
 messages.sort((a,b)=>a.due-b.due);const item=messages.shift();clock=item.due;
 const prior=sql,r=await queue.consume(item.message);wakes++;maxPageSQL=Math.max(maxPageSQL,sql-prior);
 assert.ok(['continued','deferred','drained'].includes(r.state),JSON.stringify(r));assert.ok(wakes<30,'wake loop');
}
assert.deepEqual(wireErrors,[]);assert.equal(received.size,22);assert.equal(attempts.get(retry),2);assert.equal([...attempts.values()].reduce((a,b)=>a+b,0),23);
assert.equal(db.prepare("SELECT count(*) n FROM lab_owner_draw WHERE state='sent' AND cipher IS NULL").get().n,66);
assert.equal(db.prepare("SELECT count(*) n FROM lab_owner_draw WHERE cipher IS NOT NULL").get().n,0);
for(const draw of draws)assert.equal(await queue.start(draw),'idle');
assert.equal(messages.length,0);
console.log('INTEGRATED_GROUP_WIRE '+JSON.stringify({registeredDevices:23,activeDevices:22,tickets:88,notifications:received.size,providerAttempts:23,wakes,sqlStatements:sql-before,maxPageSQL,sqliteRowChanges:db.prepare('SELECT total_changes() n').get().n-changes,localMs:Math.round(performance.now()-start),notes:'real historical engine, auth, AES-GCM, VAPID and decrypted Web Push wire; provider and clock synthetic; three publication wake chains and one retry'}));
db.close();
