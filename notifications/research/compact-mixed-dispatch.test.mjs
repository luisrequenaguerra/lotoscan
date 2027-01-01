import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {createCrypto} from '../server/crypto.mjs';
import {schema as compact,createCompactDrawStore} from './compact-draw-store.mjs';
import {schema as consent,purgeTrigger} from './compact-consent.mjs';
import {createPassPolicy} from './compact-pass-policy.mjs';
import {createPassDispatch} from './compact-pass-dispatch.mjs';
import {schema,createPassStore} from './compact-pass-store.mjs';
import {createCompactSnapshot} from './compact-snapshot.mjs';
import {schema as publications} from './compact-group-dispatch.mjs';
import {schema as routes} from './compact-pass-queue.mjs';
import {schema as mixedSchema,createMixedReserve} from './compact-mixed-reserve.mjs';
import {createMixedDispatch} from './compact-mixed-dispatch.mjs';
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');db.exec(compact+consent+purgeTrigger+schema+publications+routes+mixedSchema);
const cache=new Map(),get=s=>{if(!cache.has(s))cache.set(s,db.prepare(s));return cache.get(s)};
const adapter={prepare(s){return {bind:(...args)=>({all:async()=>({success:true,results:get(s).all(...args)}),first:async()=>get(s).get(...args)??null})}}};
let clock=1800000000,seq=100;
const id=n=>n.toString(16).padStart(32,'0'),a=id(1),b=id(2),c=id(3),d=id(4),ticketId='receipt:lab-pass';
for(const owner of [a,b,c,d])db.prepare('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)').run(owner,'a'.repeat(64),'endpoint-'+owner,clock+86400);
const first='2026-11-19',last='2026-11-21',keys=[first,last].map(x=>'LAPR:date:'+x);
const record={kind:'receipt',schemaVersion:1,drawDates:[first,last],receipt:{game:'primitiva',drawDate:first,drawCode:null,drawCount:2,subscription:1,modality:'simple',amountCents:null,combinationCount:1,selections:[{main:[1,2,3,4,5,6],extra:[]}],complements:{reintegro:2,joker:null}}};
const games=JSON.parse(readFileSync(new URL('../../resultados/selae-interfaz.json',import.meta.url),'utf8')).games;
const policy=createPassPolicy(),draws=createCompactDrawStore(adapter),store=createPassStore({db:adapter,nowSeconds:()=>clock});
const cipher=createCrypto(webcrypto,new Map([['lab1',webcrypto.getRandomValues(new Uint8Array(32))]]),'lab1');
const context=(owner,revision)=>({installationId:owner,ticketId,revision,purpose:'receipt'});
async function put(owner,revision=1){
 const dep=policy.dependencies(record);assert.deepEqual(dep.keys,keys);
 assert.ok(await store.register({owner,ticketId,revision,keys:dep.keys,cipher:await cipher.seal(dep.record,context(owner,revision))}));
}
const epochs=()=>new Map(keys.map(k=>{const r=db.prepare('SELECT epoch,ready FROM lab_draw_epoch WHERE draw_key=?').get(k.replace(':date:',':'));return [k,{epoch:r.epoch,ready:!!r.ready}]}));
async function checked(owner){
 const row=await store.read(owner,ticketId);assert.ok(row);
 const opened=await cipher.open(row.cipher,context(owner,row.revision));
 return {row,plan:policy.check({record:opened,ticketId,revision:row.revision,epochs:epochs(),trustedSnapshot:{games}})};
}
const snapshot=createCompactSnapshot({cipher}),mixed=createMixedReserve({db:adapter,nowSeconds:()=>clock});
const bono='BONO:'+last,ordinaryId='receipt:lab-bono',t=clock;
const numbers=games.BONO[last].result.numbers,reintegro=games.BONO[last].result.reintegro;
const ordinaryRecord={kind:'receipt',schemaVersion:1,drawDates:[last],receipt:{game:'bonoloto',drawDate:last,drawCode:null,drawCount:1,subscription:0,modality:'several',amountCents:null,combinationCount:2,selections:[{main:numbers,extra:[]},{main:[1,3,4,5,9,10],extra:[]}],complements:{reintegro},evidence:Object.fromEntries(['game','drawDate','modality','selections','complements.reintegro'].map(k=>[k,{source:'manual',state:'confirmed'}]))}};
const evaluate=snapshot.evaluator({games:{BONO:{[last]:games.BONO[last]}}});
async function publish(draw,epoch,ready,at){await draws.publish(draw,epoch,ready);db.prepare('INSERT INTO lab_group_publications VALUES(?,?,?) ON CONFLICT(draw_key) DO UPDATE SET epoch=excluded.epoch,published_at=excluded.published_at').run(draw,epoch,at)}
async function putOrdinary(owner,id=ordinaryId){
 const items=[{ticketId:id,revision:1,record:ordinaryRecord}];
 assert.equal(evaluate(items)[0].state,'won');
 assert.ok(await draws.register(bono,owner,1,await snapshot.seal(owner,bono,1,items)));
}
await publish('LAPR:'+first,1,true,t-86400);
await publish('LAPR:'+last,1,false,t+30);
await publish(bono,1,true,t);
for(const owner of [a,b,c,d]){await put(owner);await putOrdinary(owner)}
const received=[],attempts=new Map();
const send=async(job,fence)=>{
 if(!await fence())return {outcome:'not_authorized'};
 assert.equal(await fence(),false);
 const n=(attempts.get(job.owner)||0)+1;attempts.set(job.owner,n);
 if(job.owner===b&&n===1)return {outcome:'transient',status:429,retryAfterSeconds:90};
 assert.ok(!received.some(x=>x.owner===job.owner&&x.ticketIds.some(id=>job.ticketIds.includes(id))));
 received.push(job);return {outcome:'accepted'};
};
const deps={db:adapter,store:draws,reservations:mixed,snapshot,cipher,policy,evaluateForDraw:async(draw,epoch)=>{assert.equal(draw,bono);return evaluate},loadEvidence:async()=>({epochs:epochs(),trustedSnapshot:{games}}),nowSeconds:()=>clock,randomToken:()=>id(++seq)};
const worker=createMixedDispatch({...deps,send});
assert.equal((await worker.process(a)).state,'waiting');
clock=t+30;await publish('LAPR:'+last,1,true,t+30);
clock=t+120;
const raced=await Promise.all([worker.process(a),worker.process(a)]);
assert.equal(raced.filter(x=>x.state==='sent').length,1);assert.equal(received.length,1);
assert.deepEqual(received[0].ticketIds,[ordinaryId,ticketId]);
assert.equal((await worker.process(a)).state,'idle');
assert.equal((await worker.process(b)).state,'retry');
assert.equal((await worker.process(b)).state,'idle');
const correction=createMixedDispatch({...deps,send:async(job,fence)=>{await publish('LAPR:'+first,2,true,t-86400);return send(job,fence)}});
assert.equal((await correction.process(c)).state,'not_authorized');assert.equal(attempts.has(c),false);
assert.equal((await worker.process(c)).state,'sent');
clock+=90;assert.equal((await worker.process(b)).state,'sent');
const unknown=createMixedDispatch({...deps,send:async(job,fence)=>{assert.ok(await fence());throw Error('ambiguous synthetic provider')}});
assert.equal((await unknown.process(d)).state,'stopped');assert.equal((await worker.process(d)).state,'idle');
// An abono with a missing result must not postpone an ordinary notice.
const e=id(5);db.prepare('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)').run(e,'a'.repeat(64),'endpoint-'+e,clock+86400);
await put(e);await putOrdinary(e);await publish('LAPR:'+last,2,false,clock);
assert.equal((await worker.process(e)).state,'sent');assert.deepEqual(received.at(-1).ticketIds,[ordinaryId]);
await publish('LAPR:'+last,2,true,clock);assert.equal((await worker.process(e)).state,'waiting');
clock+=120;assert.equal((await worker.process(e)).state,'sent');assert.deepEqual(received.at(-1).ticketIds,[ticketId]);
// Refuse overlapping receipt identities rather than send one twice.
const f=id(6);db.prepare('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)').run(f,'a'.repeat(64),'endpoint-'+f,clock+86400);
await put(f);await putOrdinary(f,ticketId);
await publish(bono,2,true,clock-120);await publish('LAPR:'+last,3,true,clock-120);
assert.equal((await worker.process(f)).state,'unsupported_overlap');assert.equal(attempts.has(f),false);
assert.equal(db.prepare('SELECT count(*) n FROM lab_mixed_jobs').get().n,0);
assert.equal(received.length,5);assert.equal(received.reduce((n,x)=>n+x.ticketIds.length,0),8);
db.close();
console.log('MIXED_DISPATCH: actual historical Bonoloto and Primitiva abono, encrypted receipts, 2-minute window, one mixed notification, concurrent claims, correction, 429, ambiguity, incomplete pass isolation and overlap rejection; simulated provider.');
