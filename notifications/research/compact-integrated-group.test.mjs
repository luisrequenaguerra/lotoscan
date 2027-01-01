import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {schema as compact,createCompactDrawStore} from './compact-draw-store.mjs';
import {schema as consent,purgeTrigger,createConsentLab} from './compact-consent.mjs';
import {createGroupReserve} from './compact-group-reserve.mjs';
import {schema,createGroupDispatch} from './compact-group-dispatch.mjs';
import {createGroupQueue} from './compact-group-queue.mjs';
import {webcrypto as c} from 'node:crypto';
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
const owners=[];
for(let n=0;n<size;n++){
 const device=await auth.issue();owners.push(device);
 const endpoint=await cipher.seal({synthetic:true,owner:device.id},{installationId:device.id,purpose:'endpoint'});
 db.prepare('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)').run(device.id,device.credentialHash,endpoint,t+10*86400);
 for(const draw of draws)assert.equal(await consentStore.register({owner:device.id,token:device.token,draw,revision:1,members:fixtures.get(draw)}),'registered');
}
assert.equal(await consentStore.register({owner:owners[0].id,token:owners[1].token,draw:draws[0],revision:2,members:fixtures.get(draws[0])}),'unauthorized');
const revoked=owners.at(-1),retry=owners[0].id;
assert.equal(await consentStore.revoke(revoked.id,revoked.token),true);
const received=new Set(),messages=[],attempts=new Map();
const ticketIds=draws.flatMap(draw=>fixtures.get(draw).map(m=>m.ticketId));
const dispatch=createGroupDispatch({db:adapter,store,reservations,snapshot,evaluateForDraw:async(draw,epoch)=>{
 assert.equal(epoch,1);const evaluate=evaluators.get(draw);assert.ok(evaluate);
 return items=>{const states=evaluate(items);assert.deepEqual(states,expected.get(draw));return states}
},nowSeconds:()=>clock,randomToken:()=> (++seq).toString(16).padStart(32,'0'),send:async(job,fence)=>{
 const endpoint=await cipher.open(job.endpointCipher,{installationId:job.owner,purpose:'endpoint'});
 assert.deepEqual(endpoint,{synthetic:true,owner:job.owner});
 if(!await fence())return {outcome:'not_authorized'};
 assert.notEqual(job.owner,revoked.id);assert.deepEqual(job.ticketIds,ticketIds);
 const n=(attempts.get(job.owner)||0)+1;attempts.set(job.owner,n);
 if(job.owner===retry&&n===1)return {outcome:'transient',status:429,retryAfterSeconds:90};
 assert.ok(!received.has(job.owner),'duplicate notice');received.add(job.owner);return {outcome:'accepted'}
}});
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
assert.equal(received.size,22);assert.equal(attempts.get(retry),2);assert.equal([...attempts.values()].reduce((a,b)=>a+b,0),23);
assert.equal(db.prepare("SELECT count(*) n FROM lab_owner_draw WHERE state='sent' AND cipher IS NULL").get().n,66);
assert.equal(db.prepare("SELECT count(*) n FROM lab_owner_draw WHERE cipher IS NOT NULL").get().n,0);
for(const draw of draws)assert.equal(await queue.start(draw),'idle');
assert.equal(messages.length,0);
console.log('INTEGRATED_GROUP '+JSON.stringify({registeredDevices:23,activeDevices:22,tickets:88,notifications:received.size,providerAttempts:23,wakes,sqlStatements:sql-before,maxPageSQL,sqliteRowChanges:db.prepare('SELECT total_changes() n').get().n-changes,localMs:Math.round(performance.now()-start),notes:'real historical engine, auth and AES-GCM; provider and clock synthetic; three publication wake chains and one retry'}));
db.close();
