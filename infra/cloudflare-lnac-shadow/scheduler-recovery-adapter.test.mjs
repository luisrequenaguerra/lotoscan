import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {recoverNotifications,scheduleNotificationRecovery,canonicalSlot} from './scheduler-recovery-adapter.mjs';
const slot=1800000000000, nowMs=()=>slot+500, event={cron:'*/5 * * * *',scheduledTime:slot};
test('existing cron preserved, named service, authorized staging recovery, independent entrypoint',()=>{
 const config=readFileSync(new URL('wrangler.toml',import.meta.url),'utf8'), worker=readFileSync(new URL('dashboard-worker.mjs',import.meta.url),'utf8');
 assert.equal((config.match(/^crons\s*=/gm)||[]).length,1);
 assert.match(config,/^crons = \["\*\/5 \* \* \* \*"\]$/m);
 assert.match(config,/^LNAC_RECURRING_ENABLED = "1"$/m);assert.match(config,/^V2_RECURRING_ENABLED = "1"$/m);
 assert.match(config,/^NOTIFICATIONS_PRODUCTION_ENABLED = "0"$/m);
 assert.match(config,/^NOTIFICATIONS_PRODUCTION_DISPATCH_ENABLED = "0"$/m);
 assert.match(config,/\[\[services\]\]\nbinding = "NOTIFICATIONS_PRODUCTION"\nservice = "lotoscan-notifications-production"\nentrypoint = "ProductionRecovery"/);
 assert.match(worker,/startProductionCycle\(_event,env,ctx,/);
 assert.doesNotMatch(worker,/PUBLICATION_INTAKE_KEY|PUBLICATION_SIGNING_KEY/);
});
test('disabled default, only even ten-minute slot, no shared credentials',async()=>{
 let calls=0;
 const env={NOTIFICATIONS_RECOVERY_ENABLED:'1',NOTIFICATIONS_RECOVERY:{recoverPending:async(...args)=>{assert.deepEqual(args,[slot]);calls++;return {state:'idle'}}}};
 assert.deepEqual(await recoverNotifications(event,{}, {nowMs}),{state:'disabled'});
 assert.deepEqual(await recoverNotifications({...event,scheduledTime:slot-300000},env,{nowMs}),{state:'invalid_schedule'});
 assert.deepEqual(await recoverNotifications({...event,scheduledTime:slot-600000},env,{nowMs}),{state:'invalid_schedule'});
 assert.deepEqual(await recoverNotifications(event,env,{nowMs}),{state:'idle'});assert.equal(calls,1);
});
test('waitUntil isolates pending recovery from result planning and sanitizes response',async()=>{
 let finish;const pending=new Promise(resolve=>{finish=resolve});const tasks=[],reports=[];
 const env={NOTIFICATIONS_RECOVERY_ENABLED:'1',NOTIFICATIONS_RECOVERY:{recoverPending:()=>pending}};
 assert.equal(scheduleNotificationRecovery(event,{}, {waitUntil(){throw Error('disabled')}},{nowMs}),false);
 assert.equal(scheduleNotificationRecovery(event,env,{}, {nowMs}),false);
 assert.equal(scheduleNotificationRecovery(event,env,{waitUntil:p=>tasks.push(p)},{nowMs,report:r=>reports.push(r)}),true);
 assert.equal(tasks.length,1);assert.equal(reports.length,0);
 finish({state:'processed',pages:1,failed:0,stale:0,finished:1,private:'never logged'});
 await Promise.all(tasks);assert.deepEqual(reports,[{state:'processed',pages:1,failed:0,stale:0,finished:1}]);
});
test('binding failure cannot reject scheduled work, no immediate retry',async()=>{
 let calls=0;const tasks=[],reports=[];
 const env={NOTIFICATIONS_RECOVERY_ENABLED:'1',NOTIFICATIONS_RECOVERY:{recoverPending:async()=>{calls++;throw Error('offline')}}};
 assert.equal(scheduleNotificationRecovery(event,env,{waitUntil:p=>tasks.push(p)},{nowMs,report:r=>reports.push(r)}),true);
 await Promise.all(tasks);assert.deepEqual(reports,[{state:'binding_unavailable'}]);assert.equal(calls,1);
 assert.equal(scheduleNotificationRecovery(event,env,{waitUntil(){throw Error('ctx')}},{nowMs}),false);
});

test('temporary probe reaches real service capability only in bounded UTC window',async()=>{
 const start=Date.parse('2026-12-15T08:00:00Z'),end=Date.parse('2026-12-15T12:00:00Z');let calls=0;
 const env={NOTIFICATIONS_RECOVERY_ENABLED:'0',NOTIFICATIONS_RECOVERY_PROBE:'1',NOTIFICATIONS_RECOVERY:{recoverPending:async t=>{calls++;assert.equal(t,start);return {state:'probe_ok'}}}};
 const e={cron:'*/5 * * * *',scheduledTime:start};
 assert.deepEqual(await recoverNotifications(e,env,{nowMs:()=>start+500}),{state:'probe_ok'});
 assert.deepEqual(await recoverNotifications(e,env,{nowMs:()=>start-1}),{state:'disabled'});
 assert.deepEqual(await recoverNotifications({...e,scheduledTime:end},env,{nowMs:()=>end}),{state:'disabled'});
 assert.deepEqual(await recoverNotifications({...e,scheduledTime:start+300000},env,{nowMs:()=>start+300500}),{state:'skip'});
 assert.deepEqual(await recoverNotifications(e,{...env,NOTIFICATIONS_RECOVERY_PROBE:'0'},{nowMs:()=>start+500}),{state:'disabled'});
 assert.equal(calls,1);
 const pending=[],logs=[];
 assert.equal(scheduleNotificationRecovery(e,env,{waitUntil:p=>pending.push(p)},{nowMs:()=>start+500,report:r=>logs.push(r)}),true);
 await Promise.all(pending);assert.deepEqual(logs,[{state:'probe_ok'}]);assert.equal(calls,2);
 assert.equal(scheduleNotificationRecovery({...e,scheduledTime:end},env,{waitUntil(){throw Error('expired')}},{nowMs:()=>end}),false);
});

test('real Cloudflare timestamp 09:50:14 CET normalizes to 09:50 slot in either representation',async()=>{
 const actual=1797324614,canonical=1797324600000,clock=()=>1797324615353;
 const seen=[],env={NOTIFICATIONS_RECOVERY_ENABLED:'0',NOTIFICATIONS_RECOVERY_PROBE:'1',NOTIFICATIONS_RECOVERY:{recoverPending:async t=>{seen.push(t);return {state:'probe_ok'}}}};
 for(const scheduledTime of [actual,actual*1000,actual*1000+321,canonical]){
  const e={cron:'*/5 * * * *',scheduledTime};
  assert.equal(canonicalSlot(e,clock()),canonical);
  assert.deepEqual(await recoverNotifications(e,env,{nowMs:clock}),{state:'probe_ok'});
 }
 assert.deepEqual(seen,Array(4).fill(canonical));
 const odd=canonical+300000+15000;
 assert.deepEqual(await recoverNotifications({cron:event.cron,scheduledTime:odd},env,{nowMs:()=>odd+1000}),{state:'skip'});
 for(const raw of [canonical+60000,canonical+299999,canonical-600000,0,-1,'1797324614',null,undefined,NaN]){
  assert.equal(canonicalSlot({cron:event.cron,scheduledTime:raw},clock()),null);
 }
 const malformed={cron:event.cron,scheduledTime:0},tasks=[],reports=[];
 assert.equal(scheduleNotificationRecovery(malformed,env,{waitUntil:p=>tasks.push(p)},{nowMs:clock,report:r=>reports.push(r)}),true);
 await Promise.all(tasks);assert.deepEqual(reports,[{state:'invalid_schedule'}]);
 assert.deepEqual(seen,Array(4).fill(canonical));
});

test('staging activation logs idle only during observation window, no extra RPC',async()=>{
 const actual=Date.parse('2026-12-15T10:00:14Z'),canonical=Date.parse('2026-12-15T10:00:00Z');
 let calls=0;const tasks=[],reports=[],env={NOTIFICATIONS_RECOVERY_ENABLED:'1',NOTIFICATIONS_RECOVERY_PROBE:'0',NOTIFICATIONS_RECOVERY:{recoverPending:async t=>{calls++;assert.equal(t,canonical);return {state:'idle'}}}};
 assert.equal(scheduleNotificationRecovery({cron:event.cron,scheduledTime:actual},env,{waitUntil:p=>tasks.push(p)},{nowMs:()=>actual+200,report:r=>reports.push(r)}),true);
 await Promise.all(tasks);assert.deepEqual(reports,[{state:'idle'}]);assert.equal(calls,1);
 const later=Date.parse('2026-12-15T12:10:14Z'),laterSlot=Date.parse('2026-12-15T12:10:00Z');
 env.NOTIFICATIONS_RECOVERY.recoverPending=async t=>{calls++;assert.equal(t,laterSlot);return {state:'idle'}};
 assert.equal(scheduleNotificationRecovery({cron:event.cron,scheduledTime:later},env,{waitUntil:p=>tasks.push(p)},{nowMs:()=>later+200,report:r=>reports.push(r)}),true);
 await Promise.all(tasks);assert.deepEqual(reports,[{state:'idle'}]);assert.equal(calls,2);
});

test('optional odd slot sends only to private delivery method; even slot unchanged',async()=>{
 const slot=Date.parse('2026-12-17T21:10:00Z'),nowMs=()=>slot+500,event={cron:'*/5 * * * *',scheduledTime:slot};
 const odd=slot+300000,clock=()=>odd+15000,oddEvent={...event,scheduledTime:odd+14000};
 const seen=[],env={NOTIFICATIONS_RECOVERY_ENABLED:'1',NOTIFICATIONS_FAST_DELIVERY_ENABLED:'1',NOTIFICATIONS_RECOVERY:{
  recoverPending:async t=>{seen.push(['recovery',t]);return {state:'idle'}},
  deliverPending:async t=>{seen.push(['delivery',t]);return {state:'processed',private:'not exposed'}}
 }};
 assert.deepEqual(await recoverNotifications(oddEvent,{...env,NOTIFICATIONS_FAST_DELIVERY_ENABLED:'0'},{nowMs:clock}),{state:'skip'});
 assert.deepEqual(await recoverNotifications(oddEvent,{...env,NOTIFICATIONS_RECOVERY_ENABLED:'0'},{nowMs:clock}),{state:'disabled'});
 assert.deepEqual(seen,[]);
 assert.deepEqual(await recoverNotifications(oddEvent,env,{nowMs:clock}),{state:'fast_delivery_processed'});
 assert.deepEqual(await recoverNotifications(event,env,{nowMs}),{state:'idle'});
 assert.deepEqual(seen,[['delivery',odd],['recovery',slot]]);
 assert.deepEqual(await recoverNotifications(oddEvent,{...env,NOTIFICATIONS_RECOVERY:{}},{nowMs:clock}),{state:'missing_binding'});
 assert.deepEqual(await recoverNotifications(oddEvent,{...env,NOTIFICATIONS_RECOVERY:{deliverPending:async()=>({state:'unexpected'})}},{nowMs:clock}),{state:'invalid_response'});
 assert.deepEqual(await recoverNotifications(oddEvent,{...env,NOTIFICATIONS_RECOVERY:{deliverPending:async()=>{throw Error('offline')}}},{nowMs:clock}),{state:'binding_unavailable'});
 const tasks=[],logs=[];
 assert.equal(scheduleNotificationRecovery(oddEvent,env,{waitUntil:p=>tasks.push(p)},{nowMs:clock,report:r=>logs.push(r)}),true);
 await Promise.all(tasks);assert.deepEqual(logs,[{state:'fast_delivery_processed'}]);
 const cfg=readFileSync(new URL('wrangler.toml',import.meta.url),'utf8');
 assert.doesNotMatch(cfg,/^NOTIFICATIONS_FAST_DELIVERY_ENABLED\s*=/m);
 const outside=Date.parse('2026-12-17T23:35:00Z');
 assert.deepEqual(await recoverNotifications({...event,scheduledTime:outside},env,{nowMs:()=>outside+1000}),{state:'skip'});
 const before=Date.parse('2026-12-17T18:55:00Z');
 assert.deepEqual(await recoverNotifications({...event,scheduledTime:before},env,{nowMs:()=>before+1000}),{state:'skip'});
});

test('manual pilot adds only bounded evening intermediate slots',async()=>{
 let calls=0;const env={NOTIFICATIONS_RECOVERY_ENABLED:'1',NOTIFICATIONS_FAST_DELIVERY_ENABLED:'1',NOTIFICATIONS_RECOVERY:{deliverPending:async()=>{calls++;return {state:'idle'}}}};
 for(const [stamp,state] of [['2026-12-18T18:55:00Z','skip'],['2026-12-18T19:05:00Z','idle'],['2026-12-18T23:25:00Z','idle'],['2026-12-18T23:35:00Z','skip']]){
  const t=Date.parse(stamp);assert.deepEqual(await recoverNotifications({cron:'*/5 * * * *',scheduledTime:t},env,{nowMs:()=>t+500}),{state});
 }
 assert.equal(calls,2);
});
