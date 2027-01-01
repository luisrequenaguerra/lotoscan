import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {startProductionCycle,revalidateProduction} from './production-notification-adapter.mjs';
import {executeProductionDispatch} from './production-publication-dispatch.mjs';
const slot=1800000000000,a='a'.repeat(40),b='b'.repeat(40),c='c'.repeat(40),event={cron:'*/5 * * * *',scheduledTime:slot},repo={full_name:'luisrequenaguerra/lotoscan'};
const ready={state:'ready',checkpoint:a,active:null,deliveryDue:false,recovery:'idle',cleanup:'skip'};
const run={path:'dynamic/pages/pages-build-deployment',event:'dynamic',status:'completed',conclusion:'success',head_branch:'main',head_sha:b,repository:repo,head_repository:repo,id:123,updated_at:new Date(slot-10000).toISOString().replace('.000Z','Z')};
const order={checkpoint:a,head:b,release:b,runId:123,slot};
test('production uses the existing cron, dashboard-managed flags and dedicated binding only',()=>{
 const config=readFileSync(new URL('wrangler.toml',import.meta.url),'utf8'),worker=readFileSync(new URL('dashboard-worker.mjs',import.meta.url),'utf8');
 assert.match(config,/crons = \["\*\/5 \* \* \* \*"\]/);assert.match(config,/^keep_vars = true$/m);assert.doesNotMatch(config,/^NOTIFICATIONS_PRODUCTION_(?:DISPATCH_)?ENABLED\s*=/m);assert.match(config,/binding = "NOTIFICATIONS_PRODUCTION"\nservice = "lotoscan-notifications-production"\nentrypoint = "ProductionRecovery"/);
 assert.doesNotMatch(config,/lotoscan-notifications-staging/);assert.match(worker,/startProductionCycle\(_event,env,ctx,/);
 assert.doesNotMatch(worker,/scheduleNotificationRecovery\(_event|schedulePublicationObservation\(_event/);
});
test('one recovery even without head, no staging, no idle HTTP, no duplicate observation',async()=>{
 let cycles=0,reads=0;const tasks=[],orders=[];
 let cursor=ready;
 const env={NOTIFICATIONS_PRODUCTION_ENABLED:'1',NOTIFICATIONS_PRODUCTION_DISPATCH_ENABLED:'1',GITHUB_READ_TOKEN:'test',NOTIFICATIONS_PRODUCTION:{cycle:async t=>{cycles++;assert.equal(t,slot);return cursor}}};
 const ctx={waitUntil:p=>tasks.push(p)},opts={clock:()=>slot+1000,fetcher:async()=>{reads++;return Response.json({workflow_runs:[run]})},onOrder:async o=>orders.push(o)};
 startProductionCycle(event,{...env,NOTIFICATIONS_PRODUCTION_ENABLED:'0'},ctx,opts)(b);
 startProductionCycle({...event,scheduledTime:slot-300000},env,ctx,opts)(b);
 await Promise.all(tasks);assert.equal(cycles,0);
 startProductionCycle(event,env,ctx,opts);await Promise.all(tasks);assert.equal(cycles,1);assert.equal(reads,0);
 startProductionCycle(event,env,ctx,opts)(a);await Promise.all(tasks);assert.equal(reads,0);
 cursor={...ready,active:b};startProductionCycle(event,env,ctx,opts)(b);await Promise.all(tasks);assert.equal(reads,0);
 cursor=ready;const observe=startProductionCycle(event,env,ctx,opts);observe(b);observe(b);await Promise.all(tasks);assert.equal(reads,1);assert.deepEqual(orders,[order]);
 const check=await revalidateProduction(order,{...env,NOTIFICATIONS_PRODUCTION:{status:async()=>ready,cycle:()=>{throw Error('must not tick')}}},opts);
 assert.equal(check.release,b);
});
test('durable cap, retry after one hour, same slot deduplication and changed cursor protection',async()=>{
 const db=new DatabaseSync(':memory:');
 const storage={sql:{exec(q,...args){if(q.startsWith('SELECT'))return {toArray:()=>db.prepare(q).all(...args)};db.prepare(q).run(...args);return {}}},transactionSync(fn){db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}},sync:async()=>{}};
 let calls=0;
 const go=(t,o={},candidate={state:'candidate',checkpoint:a,release:b,runId:123})=>executeProductionDispatch(storage,'test',{...order,slot:t,...o},'1',()=>t,async(u,i)=>{calls++;assert.ok(u.endsWith('/notifications-cloudflare-publication.yml/dispatches'));assert.deepEqual(JSON.parse(i.body),{ref:'main'});if(calls===1)throw Error('lost');return new Response(null,{status:204})},async()=>candidate);
 assert.equal((await go(slot)).state,'uncertain');
 assert.equal((await go(slot)).state,'duplicate_slot');
 assert.equal((await go(slot+600000)).state,'cooldown');
 assert.equal((await go(slot+3600000)).state,'accepted');
 assert.equal((await go(slot+4200000,{}, {...order,state:'candidate',checkpoint:c})).state,'changed_before_reservation');
 assert.equal((await go(slot+4200000,{checkpoint:b,release:c},{state:'candidate',checkpoint:b,release:c,runId:123})).state,'accepted');
 assert.equal(calls,3);
 // A migrated ledger with twelve prior orders must not block evening results.
 db.prepare('UPDATE notification_production_dispatch SET count=12').run();
 assert.equal((await go(slot+4800000,{checkpoint:c,release:b},{state:'candidate',checkpoint:c,release:b,runId:123})).state,'accepted');
 assert.equal(db.prepare('SELECT count FROM notification_production_dispatch').get().count,13);
 db.prepare('UPDATE notification_production_dispatch SET count=144').run();
 assert.equal((await go(slot+5400000,{checkpoint:a,release:b},{state:'candidate',checkpoint:a,release:b,runId:123})).state,'daily_cap');
 db.close();
});

test('commissioning proves an idle RPC without dispatch or a second call; after activation idle logs only hourly',async()=>{
 const tasks=[],logs=[];let calls=0;
 const env={NOTIFICATIONS_PRODUCTION_ENABLED:'1',NOTIFICATIONS_PRODUCTION_DISPATCH_ENABLED:'0',NOTIFICATIONS_PRODUCTION:{cycle:async()=>{calls++;return ready}}};
 const ctx={waitUntil:p=>tasks.push(p)};
 const check=async(e,at)=>{logs.length=0;startProductionCycle({...event,scheduledTime:at},e,ctx,{clock:()=>at+1000,report:r=>logs.push(r),onOrder:()=>{throw Error('unexpected dispatch')},fetcher:()=>{throw Error('unexpected network')}})(a);await Promise.all(tasks)};
 await check({},slot+600000);assert.equal(calls,0);assert.deepEqual(logs,[]);
 await check(env,slot+600000);assert.equal(calls,1);assert.deepEqual(logs,[{state:'ready',recovery:'idle',cleanup:'skip'}]);
 await check({...env,NOTIFICATIONS_PRODUCTION_DISPATCH_ENABLED:'1'},slot+600000);assert.equal(calls,2);assert.deepEqual(logs,[]);
 await check({...env,NOTIFICATIONS_PRODUCTION_DISPATCH_ENABLED:'1'},slot);assert.equal(calls,3);assert.deepEqual(logs,[{state:'ready',recovery:'idle',cleanup:'skip'}]);
});

test('all 144 daily slots remain available; jitter, midnight and duplicate protection',async()=>{
 const db=new DatabaseSync(':memory:');
 const storage={sql:{exec(q,...args){if(q.startsWith('SELECT'))return {toArray:()=>db.prepare(q).all(...args)};db.prepare(q).run(...args);return {}}},transactionSync(fn){db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}},sync:async()=>{}};
 const day=86400000,step=600000,first=Date.parse('2027-01-01T00:00:00Z');
 const hex=i=>i.toString(16).padStart(40,'0');
 let sends=0;
 const go=async(i,jitter=0,checkpoint=hex(i+1))=>{
  const t=first+i*step,release=hex(i+2),runId=i+100;
  const o={slot:t,head:release,release,checkpoint,runId};
  return executeProductionDispatch(storage,'test',o,'1',()=>t+jitter,async()=>{sends++;return new Response(null,{status:204})},async()=>({state:'candidate',release,checkpoint,runId}));
 };
 // Vary invocation offset so every second physical interval is <600s.
 // Canonical slot fencing, not wall-clock jitter, controls the cadence.
 for(let i=0;i<144;i++){
  const jitter=i%2===0?25000:1000;
  assert.equal((await go(i,jitter)).state,'accepted','slot '+i);
  assert.equal((await go(i,jitter)).state,'duplicate_slot');
 }
 assert.equal(sends,144);
 assert.equal(db.prepare('SELECT count FROM notification_production_dispatch').get().count,144);
 assert.equal((await go(144,1000,hex(144))).state,'cooldown','same checkpoint at midnight');
 assert.equal((await go(144,1000)).state,'accepted','new day must not inherit cap');
 assert.equal(db.prepare('SELECT count FROM notification_production_dispatch').get().count,1);
 assert.equal(db.prepare('SELECT day FROM notification_production_dispatch').get().day,Math.floor((first+day)/day));
 assert.equal((await go(143,1000)).state,'clock_regression');
 assert.equal(sends,145);
 db.close();
});
