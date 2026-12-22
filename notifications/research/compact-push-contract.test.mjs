// End-to-end lab with production Web Push cryptography and wire format.
// A local fetch stub intercepts every request. No Apple or live DB access.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {webcrypto as c} from 'node:crypto';
import {createCrypto} from '../server/crypto.mjs';
import {createVapid} from '../server/web-push.mjs';
import {createPersonalSender} from '../server/personal-sender.mjs';
import {createCompactSnapshot} from './compact-snapshot.mjs';
import {schema,createCompactDrawStore} from './compact-draw-store.mjs';
import {createCheckedDispatch} from './compact-checked-dispatch.mjs';
const date='2026-12-22',draw='LNAC:'+date,id=n=>n.toString(16).padStart(32,'0');
let clock=1800000000,seq=100;
const official=JSON.parse(readFileSync(new URL('../../resultados/lnac/extra108_2026-12-22.json',import.meta.url),'utf8'));
assert.equal(official.lotoscan.complete,true);
const cipher=createCrypto(c,new Map([['lab1',c.getRandomValues(new Uint8Array(32))]]),'lab1'),snapshot=createCompactSnapshot({cipher});
const evaluate=snapshot.evaluator({games:{},national:{[date]:official}});
const member=(n,i)=>({ticketId:'receipt:lab-'+i,revision:1,record:{kind:'receipt',schemaVersion:1,drawDates:[date],receipt:{game:'loteria_nacional',drawDate:date,drawCode:String(official.drawIdSorteo).slice(-3),drawCount:1,subscription:0,modality:'simple',amountCents:2000,number:n,fractionCount:1,series:null,fractions:null,productId:null,printed:false}}});
const members=[official.primerPremio.decimo,official.segundoPremio.decimo,official.extraccionesDeCincoCifras[0].decimo,'12345','98765'].map(member);
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');db.exec(schema);
const cache=new Map(),get=s=>{if(!cache.has(s))cache.set(s,db.prepare(s));return cache.get(s)};
const adapter={prepare(s){return {bind:(...args)=>({all:async()=>({success:true,results:get(s).all(...args)}),first:async()=>get(s).get(...args)??null})}}};
const store=createCompactDrawStore(adapter);await store.publish(draw,1,true);
const vapidPair=await c.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
const vapid=await createVapid(c,await c.subtle.exportKey('jwk',vapidPair.privateKey),'mailto:synthetic@example.test');
const subscriptions=new Map(),encrypted=new Map(),endpointKeys=new Map();
for(let i=1;i<=5;i++){
 const owner=id(i),pair=await c.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 const pub=new Uint8Array(await c.subtle.exportKey('raw',pair.publicKey)),auth=c.getRandomValues(new Uint8Array(16));
 const sub={endpoint:'https://synthetic.push.apple.com/'+owner,expirationTime:null,keys:{p256dh:Buffer.from(pub).toString('base64url'),auth:Buffer.from(auth).toString('base64url')}};
 subscriptions.set(owner,sub);endpointKeys.set(sub.endpoint,{pair,pub,auth});
 encrypted.set(owner,await cipher.seal(sub,{installationId:owner,purpose:'endpoint'}));
 await store.register(draw,owner,1,await snapshot.seal(owner,draw,1,members));
}
// Decrypt the outgoing RFC 8291 record as a synthetic recipient, verifying
// the payload is the same one handled by the existing service worker.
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
const targets=await Promise.all(members.map(async m=>Buffer.from(await c.subtle.digest('SHA-256',enc.encode('lotoscan-notification-target-v1:'+m.ticketId))).subarray(0,16).toString('hex')));
const calls=[],mode=new Map();
const sender=createPersonalSender({openSubscription:(v,owner)=>cipher.open(v,{installationId:owner,purpose:'endpoint'}),pushDeps:{
 webcrypto:c,vapid,nowSeconds:()=>clock,validateSubscription:async sub=>{
  const owner=sub.endpoint.split('/').at(-1);
  assert.deepEqual(sub,subscriptions.get(owner));
  if(owner===id(5))await store.revoke(draw,owner,1);
  return sub;
 },isTargetCompatible:async job=>job.installationId!==id(2),
 fetcher:async(url,init)=>{
  assert.ok(endpointKeys.has(url),'no unrecognized endpoint');
  assert.equal(init.redirect,'manual');assert.equal(init.headers.TTL,'43200');assert.match(init.headers.Authorization,/^vapid t=/);
  const owner=url.split('/').at(-1),payload=await decode(url,init.body);
  calls.push({owner,payload});
  assert.equal(payload.title,'LotoScan');assert.equal(payload.body,'Tienes boletos comprobados.');
  if(owner===id(2)){assert.equal(payload.type,'lotoscan-personal-v1');assert.equal(payload.ticketIds,undefined)}
  else{assert.equal(payload.type,'lotoscan-personal-v2');assert.deepEqual(payload.ticketIds,targets)}
  if(mode.get(owner)==='rate')return new Response(null,{status:429,headers:{'retry-after':'90'}});
  if(mode.get(owner)==='ambiguous')return new Response(null,{status:503});
  return new Response(null,{status:201});
 }
}});
const worker=createCheckedDispatch({store,snapshot,evaluate,nowSeconds:()=>clock,randomToken:()=>id(++seq),send:(job,fence)=>sender({installationId:job.owner,endpointCipher:encrypted.get(job.owner),count:job.ticketIds.length,ticketIds:job.ticketIds},fence)});
const row=async owner=>(await store.candidates(draw,'',10,clock)).find(x=>x.owner===owner);
assert.equal(await worker.process(draw,await row(id(1))),'sent');
assert.equal(await worker.process(draw,await row(id(2))),'sent');
mode.set(id(3),'rate');assert.equal(await worker.process(draw,await row(id(3))),'retry');
mode.set(id(4),'ambiguous');assert.equal(await worker.process(draw,await row(id(4))),'stopped');
assert.equal(await worker.process(draw,await row(id(5))),'unconfirmed');
assert.deepEqual(calls.map(x=>x.owner),[1,2,3,4].map(id));
clock+=89;assert.deepEqual(await store.candidates(draw,'',10,clock),[]);
clock++;mode.delete(id(3));assert.equal(await worker.process(draw,await row(id(3))),'sent');
assert.deepEqual(calls.map(x=>x.owner),[1,2,3,4,3].map(id));
assert.equal(db.prepare("SELECT count(*) n FROM lab_owner_draw WHERE state='sent'").get().n,3);
assert.equal(db.prepare('SELECT count(*) n FROM lab_owner_draw WHERE cipher IS NOT NULL').get().n,0);
db.close();
console.log('Compact Web Push contract: real AES-128-GCM wire encryption/decryption, VAPID, legacy and targeted payloads, TTL 12h, 429 recovery, ambiguous 503 no replay, revoke after async preparation; provider stub only.');
