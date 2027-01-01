// LAB ONLY. Final bounded integrated queue probe. Historical public results
// and fixed synthetic ciphertexts; no live subscriptions, URLs or Web Push.
import {fixture} from './compact-cpu-fixture.mjs';
import {games} from './compact-cpu-results.mjs';
import {createCrypto} from '../server/crypto.mjs';
import {createCompactSnapshot} from './compact-snapshot.mjs';
import {createPassPolicy} from './compact-pass-policy.mjs';
import {createCompactDrawStore} from './compact-draw-store.mjs';
import {createHybridReserve} from './compact-hybrid-reserve.mjs';
import {createMixedDispatch} from './compact-mixed-dispatch.mjs';
import {createMixedQueue} from './compact-mixed-queue.mjs';
import {prepareHybridPilot} from './compact-hybrid-pilot.mjs';
const draw='BONO:2026-11-21',passDraws=['LAPR:2026-11-19','LAPR:2026-11-21'];
const keys=passDraws.map(d=>d.replace(':',':date:')),ticketId='receipt:lab-pass';
const ownerIds=fixture.owners.map(o=>o.owner),ownerSet=new Set(ownerIds),ownersJson=JSON.stringify(ownerIds);
const ownerPass=new Set(fixture.owners.filter(o=>o.pass).map(o=>o.owner));
const id=()=>crypto.randomUUID().replaceAll('-','');
const nowSeconds=()=>Math.floor(Date.now()/1000);
async function prepareIntegratedQueue(db,run){
 const setup=await prepareHybridPilot(db,run),t=nowSeconds();
 // Existing historical epochs may be present from older tests. Never replace
 // them or reuse an owner. Refuse conflicting active work before seeding.
 const occupied=await db.prepare("SELECT (SELECT count(*) FROM lab_installations WHERE id IN(SELECT value FROM json_each(?)))+(SELECT count(*) FROM lab_owner_draw WHERE draw_key=? AND state IN('pending','prepared','dispatching'))+(SELECT count(*) FROM lab_pass_routes r JOIN lab_pass p ON p.owner=r.owner AND p.ticket_id=r.ticket_id WHERE r.draw_key=? AND p.state IN('pending','dispatching')) AS n").bind(ownersJson,draw,draw).first();
 if(occupied?.n!==0)throw Error('integrated queue fixture occupied');
 const existing=await db.prepare("SELECT draw_key,epoch,ready FROM lab_draw_epoch WHERE draw_key IN(SELECT value FROM json_each(?))").bind(JSON.stringify([draw,...passDraws])).all();
 if(!existing.success||existing.results.some(r=>r.epoch!==1||r.ready!==1))throw Error('integrated queue epoch conflict');
 const publications=await db.prepare("SELECT published_at FROM lab_group_publications WHERE draw_key IN(SELECT value FROM json_each(?)) AND epoch=1").bind(JSON.stringify([draw,...passDraws])).all();
 if(!publications.success||publications.results.some(r=>r.published_at>t-120))throw Error('integrated queue publication not due');
 const statements=[];
 const add=(sql,...args)=>statements.push(db.prepare(sql).bind(...args));
 for(const k of [draw,...passDraws]){
  add("INSERT INTO lab_draw_epoch VALUES(?,1,1) ON CONFLICT(draw_key) DO NOTHING",k);
  add("INSERT INTO lab_group_publications VALUES(?,1,?) ON CONFLICT DO NOTHING",k,t-121);
 }
 add("INSERT INTO lab_installations SELECT value,?,'synthetic-endpoint',1,?,1 FROM json_each(?)",'0'.repeat(64),t+86400,ownersJson);
 for(const o of fixture.owners){
  add("INSERT INTO lab_owner_draw(draw_key,owner,revision,cipher,state) VALUES(?,?,1,?,'pending')",draw,o.owner,o.ordinary);
  if(o.pass)add("INSERT INTO lab_pass(owner,ticket_id,revision,dependencies,cipher,state) VALUES(?,?,1,?,?,'pending')",o.owner,ticketId,JSON.stringify(keys),o.pass);
 }
 const result=await db.batch(statements);
 if(result.length!==statements.length||result.some(r=>!r.success))throw Error('integrated queue seed');
 return {setup,registrationStatements:statements.length};
}
function metered(db){
 const totals={queries:0,rowsRead:0,rowsWritten:0,sqlMs:0},calls={calls:0,batches:0};
 function record(r){
  if(!r.success||!r.meta||!Number.isFinite(r.meta.rows_read)||!Number.isFinite(r.meta.rows_written))throw Error('missing D1 metadata');
  totals.queries++;totals.rowsRead+=r.meta.rows_read;totals.rowsWritten+=r.meta.rows_written;
  totals.sqlMs+=r.meta.timings?.sql_duration_ms??r.meta.duration??0;return r;
 }
 const adapter={prepare(s){return {bind:(...args)=>({
  statement:db.prepare(s).bind(...args),
  all:async()=>{calls.calls++;return record(await db.prepare(s).bind(...args).all())},
  first:async()=>{calls.calls++;return record(await db.prepare(s).bind(...args).all()).results[0]??null}
 })}},async batch(statements){calls.calls++;calls.batches++;return (await db.batch(statements.map(x=>x.statement))).map(record)}};
 return {adapter,totals,calls};
}
async function runIntegratedQueue(db){
 const {adapter,totals,calls}=metered(db),q=(s,...a)=>adapter.prepare(s).bind(...a);
 // Fail closed on any other pending owners or existing leases. Never run
 // global recovery against unrelated fixtures in this one-shot experiment.
 const preflight=await q("SELECT (SELECT count(*) FROM lab_owner_draw WHERE draw_key=? AND state='pending' AND owner IN(SELECT value FROM json_each(?))) AS ours,(SELECT count(*) FROM lab_owner_draw WHERE draw_key=? AND state IN('pending','prepared','dispatching')) AS active,(SELECT count(*) FROM lab_mixed_jobs)+(SELECT count(*) FROM lab_owner_draw WHERE state='dispatching')+(SELECT count(*) FROM lab_pass WHERE state='dispatching') AS leases",draw,ownersJson,draw).first();
 if(preflight?.ours!==18||preflight.active!==18||preflight.leases!==0)throw Error('integrated queue preflight');
 const preflightCost={...totals},preflightCalls={...calls};
 const cipher=createCrypto(crypto,new Map([['lab1',Uint8Array.from(fixture.key)]]),'lab1'),snapshot=createCompactSnapshot({cipher}),policy=createPassPolicy();
 const evaluate=snapshot.evaluator({games:{BONO:games.BONO}}),store=createCompactDrawStore(adapter),reservations=createHybridReserve({db:adapter,nowSeconds});
 const seen=new Set(),phases=[];
 const worker=createMixedDispatch({db:adapter,store,reservations,nowSeconds,randomToken:id,batchDiscovery:true,snapshot,cipher,policy:{dependencies:policy.dependencies,check:args=>{const r=policy.check(args);if(r.state!=='ready'||r.resultState!=='won')throw Error('pass result');return r}},
  observePhase:(phase,ms)=>phases.push({phase,ms}),
  evaluateForDraw:async(d,epoch)=>{if(d!==draw||epoch!==1)throw Error('unexpected draw');return members=>{
   const checked=evaluate(members);if(checked.some(x=>x.state!=='won'))throw Error('ordinary result');return checked;
  }},
  loadEvidence:async requested=>{
   if(JSON.stringify(requested)!==JSON.stringify(keys))throw Error('unexpected pass');
   const r=await q("SELECT d.value AS key,e.epoch,e.ready FROM json_each(?) d JOIN lab_draw_epoch e ON e.draw_key=replace(d.value,':date:',':') WHERE e.ready=1",JSON.stringify(requested)).all();
   if(r.results.length!==2||r.results.some(x=>x.epoch!==1))throw Error('pass evidence');
   return {epochs:new Map(r.results.map(x=>[x.key,{epoch:x.epoch,ready:x.ready===1}])),trustedSnapshot:{games}};
  },
  send:async(job,fence)=>{
   if(!ownerSet.has(job.owner)||job.endpointCipher!=='synthetic-endpoint'||job.ticketIds.length!==5||new Set(job.ticketIds).size!==5||seen.has(job.owner))throw Error('unexpected synthetic transport');
   if(!await fence())return {outcome:'not_authorized'};
   seen.add(job.owner);return {outcome:'accepted'};
  }});
 const scoped={processWave:owners=>{if(owners.some(o=>!ownerSet.has(o)))throw Error('unexpected owner');return worker.processWave(owners)}};
 const queue=createMixedQueue({db:adapter,reservations,dispatch:scoped,nowSeconds,enabled:true,maxOwners:18,parallelOwners:6,cohortDiscovery:true,batchMutations:true,hybridRecovery:true,batchQueueReads:true,sendWake:async()=>{throw Error('no continuation in final probe')}});
 const start=Date.now(),result=await queue.consume({type:'compact-mixed-wake-lab-v1',draw,createdAt:nowSeconds()}),elapsedMs=Date.now()-start;
 if(result.state!=='drained'||result.attempted!==18||result.sent!==18||seen.size!==18)throw Error('integrated queue incomplete');
 const delivery=Object.fromEntries(Object.keys(totals).map(k=>[k,totals[k]-preflightCost[k]])),deliveryCalls=Object.fromEntries(Object.keys(calls).map(k=>[k,calls[k]-preflightCalls[k]]));
 const ordinary=await q("SELECT count(*) n FROM lab_owner_draw WHERE owner IN(SELECT value FROM json_each(?)) AND draw_key=? AND state='sent' AND cipher IS NULL",ownersJson,draw).first();
 const passes=await q("SELECT count(*) n FROM lab_pass WHERE owner IN(SELECT value FROM json_each(?)) AND state='sent' AND cipher IS NULL",ownersJson).first();
 const jobs=await q("SELECT count(*) n FROM lab_mixed_jobs WHERE owner IN(SELECT value FROM json_each(?))",ownersJson).first();
 if(ordinary.n!==18||passes.n!==ownerPass.size||jobs.n!==0)throw Error('integrated queue verify');
 return {owners:18,tickets:90,won:90,notifications:18,passes:ownerPass.size,delivery,calls:deliveryCalls,elapsedMs,phases,preflight:preflightCost,total:{...totals},note:'Real queue, D1, AES-GCM and checker; pre-encrypted synthetic fixture; simulated acceptance only, no external transport or continuation. CPU from queue event logs.'};
}
export {prepareIntegratedQueue,runIntegratedQueue};
