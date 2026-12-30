// Optional real queue adapter for the existing production outbox.
// One publication chain plus optional independent delivery lanes; no user IDs in messages.
// Keep disabled until the separate rehearsal migrations and bindings are verified.
import {publicationClear,productionGuard} from './delivery-fence.mjs';
import {makePublicationRuntime} from './publication-runtime.mjs';
import {createProductionTickBudget} from './production-tick-budget.mjs';
import {makeDeliveryRuntime} from './delivery-runtime.mjs';
import {isDeliveryQuiet} from './delivery-quiet-hours.mjs';
import {groupingSeconds,assertGrouping,latencyTrace} from './delivery-latency.mjs';
import {deliveryPartitions,partitionPredicate} from './delivery-partitions.mjs';
const queueName='lotoscan-notifications-delivery',type='lotoscan-delivery-wake-v1';
const hex=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
const valid=m=>m&&m.type===type&&hex(m.token)&&(Object.keys(m).sort().join(',')==='token,type'||Object.keys(m).sort().join(',')==='slot,token,type'&&Number.isInteger(m.slot)&&m.slot>=2&&m.slot<=5);
const duration=1800,maxDelay=600,lease=120;
async function nextDeliveryAt(db,now,grouping=120,partition=null){
 const dLane=partitionPredicate('d.installation_id',partition),nLane=partitionPredicate('n.installation_id',partition);
 assertGrouping(grouping);
 const r=await db.prepare("SELECT CASE WHEN "+publicationClear+" THEN (SELECT min(due) FROM (SELECT d.available_at AS due FROM notification_deliveries d JOIN installations i ON i.id=d.installation_id WHERE d.state='prepared' AND d.attempts<4 AND i.platform='web' AND i.expires_at>?"+dLane+" UNION ALL SELECT d.dispatch_until FROM notification_deliveries d WHERE d.state='dispatching' AND d.dispatch_until IS NOT NULL"+dLane+" UNION ALL SELECT n.ready_at+? FROM notices n JOIN installations i ON i.id=n.installation_id JOIN ticket_heads h ON h.installation_id=n.installation_id AND h.ticket_id=n.ticket_id AND h.revision=n.revision WHERE n.status='queued' AND n.delivery_id IS NULL AND n.expires_at>max(?,n.ready_at+?) AND i.expires_at>max(?,n.ready_at+?) AND i.platform='web' AND h.state='closed'"+nLane+" AND NOT EXISTS(SELECT 1 FROM notification_deliveries d WHERE d.installation_id=n.installation_id AND d.state IN ('prepared','dispatching')))) ELSE NULL END AS due").bind(now,grouping,now,grouping,now,grouping).first();
 if(r?.due===null)return null;
 if(!Number.isSafeInteger(r?.due)||r.due<0)throw Error('due');
 return r.due;
}
function createProductionDeliveryWake({env,nowSeconds=()=>Math.floor(Date.now()/1000),randomToken=()=>crypto.randomUUID().replaceAll('-',''),makeRuntime=(env,partition)=>makeDeliveryRuntime(env,undefined,undefined,nowSeconds,partition),makePublisher=makePublicationRuntime}){
 if(env?.LOTOSCAN_ENV!=='notifications-production-v1'||env.NOTIFICATIONS_DELIVERY_WAKE_ENABLED!=='1'||env.NOTIFICATIONS_DELIVERY_ENABLED!=='1'||env.NOTIFICATIONS_PUBLICATION_ENABLED!=='1')return null;
 const db=env.NOTIFICATIONS_DB,queue=env.NOTIFICATIONS_DELIVERY_QUEUE;
 const fast=env.NOTIFICATIONS_PUBLICATION_WAKE_ENABLED==='1';
 const grouping=groupingSeconds(env),trace=latencyTrace(env),lanes=deliveryPartitions(env);
 const paid=env.NOTIFICATIONS_CAPACITY_PROFILE==='paid';
 const raw=env.NOTIFICATIONS_WAKE_DAILY_OPS,cap=typeof raw==='string'&&/^[1-9][0-9]{0,6}$/.test(raw)?Number(raw):0;
 const budget=createProductionTickBudget({env,nowSeconds});
 if(!db||typeof queue?.send!=='function'||cap<3||cap>(paid?1000000:10000)||!budget)throw Error('wake configuration');
 const clock=()=>{const t=nowSeconds();if(!Number.isSafeInteger(t)||t<120||t>253402298000)throw Error('clock');return t};
 const token=()=>{const s=randomToken();if(!hex(s))throw Error('nonce');return s};
 async function all(sql,...args){
  const r=await db.prepare(sql).bind(...args).all();if(r?.success!==true||!Array.isArray(r.results)||r.results.length>1)throw Error('wake storage');return r.results;
 }
 async function reserveOps(t){
  const day=new Date(t*1000).toISOString().slice(0,10);
  const rows=await all("INSERT INTO notification_wake_budget VALUES(?,3) ON CONFLICT(day) DO UPDATE SET reserved_ops=reserved_ops+3 WHERE reserved_ops+3<=? RETURNING reserved_ops",day,cap);
  return rows.length===1&&Number.isSafeInteger(rows[0].reserved_ops)&&rows[0].reserved_ops>=3&&rows[0].reserved_ops<=cap;
 }
 async function discard(s,slot){await all("DELETE FROM notification_delivery_wake WHERE slot=? AND token=? RETURNING slot",slot,s)}
 async function nextWork(t,slot){
  if(fast&&slot===1){
   const row=await db.prepare("SELECT CASE WHEN "+productionGuard+" AND EXISTS(SELECT 1 FROM publication_batches WHERE state='active' AND superseded_by IS NULL) THEN coalesce((SELECT min(CASE WHEN j.state='leased' THEN j.lease_until ELSE j.available_at END) FROM publication_jobs j JOIN publication_batches b ON b.release=j.release WHERE b.state='active' AND b.superseded_by IS NULL AND j.state<>'done'),?) ELSE NULL END AS due").bind(t).first();
   if(row?.due!==null){
    if(!Number.isSafeInteger(row?.due)||row.due<0)throw Error('publication due');
    return {kind:'publication',at:row.due};
   }
  }
  // No repeated wake messages overnight. The existing recovery scheduler
  // resumes eligible notices after 08:00; active publications still run.
  if(isDeliveryQuiet(env,t)||lanes===4&&slot===1)return null;
  const due=await nextDeliveryAt(db,t,grouping,slot===1?null:slot-2);
  return due===null?null:{kind:'delivery',at:due};
 }
 async function schedule(started,due,previous=null,slot=1){
  const t=clock(),delay=Math.max(0,due-t);
  if(delay>maxDelay||t+delay-started>duration)return 'fallback';
  const s=token(),at=t+delay;
  const rows=previous===null?
   await all("INSERT INTO notification_delivery_wake VALUES(?,?,?,?,?,'queued') ON CONFLICT(slot) DO UPDATE SET token=excluded.token,started_at=excluded.started_at,due_at=excluded.due_at,lease_until=excluded.lease_until,state='queued' WHERE lease_until<=? OR (?=1 AND state='queued' AND due_at>excluded.due_at) RETURNING token",slot,s,started,at,at+lease,t,fast?1:0):
   await all("UPDATE notification_delivery_wake SET token=?,due_at=?,lease_until=?,state='queued' WHERE slot=? AND token=? AND state='running' AND lease_until>? RETURNING token",s,at,at+lease,slot,previous,t);
  if(rows.length!==1||rows[0].token!==s)return 'busy';
  if(!await reserveOps(t)){await discard(s,slot);return 'deferred'}
  // Never resend an uncertain queue handoff. The lease expires and the
  // existing recovery scheduler remains active, with the same outbox.
  const enqueued=Date.now();
  await queue.send(slot===1?{type,token:s}:{type,token:s,slot},{delaySeconds:delay});
  trace('queue_enqueued',enqueued,{delaySeconds:delay,lane:slot===1?null:slot-2});
  return 'scheduled';
 }
 async function startSlot(slot){
  const t=clock();
  const active=await db.prepare("SELECT state,due_at FROM notification_delivery_wake WHERE slot=? AND lease_until>?").bind(slot,t).first();
  if(active&&(!fast||active.state==='running'))return 'busy';
  const work=await nextWork(t,slot);
  if(work===null)return 'idle';
  if(active&&active.due_at<=Math.max(t,work.at))return 'busy';
  return schedule(t,work.at,null,slot);
 }
 // Independent queue messages may run on separate Workers; no owner can
 // belong to two lanes. The original periodic recovery remains global.
 async function fanout(){
  if(lanes!==4)return 'idle';
  const results=await Promise.allSettled([2,3,4,5].map(startSlot));
  if(results.some(r=>r.status==='fulfilled'&&r.value==='scheduled'))return 'scheduled';
  if(results.some(r=>r.status==='rejected'||r.value==='fallback'||r.value==='deferred'))return 'fallback';
  return results.some(r=>r.value==='busy')?'busy':'idle';
 }
 async function start(){
  const state=await startSlot(1);
  return state==='idle'&&lanes===4?fanout():state;
 }
 async function consume(batch){
  if(batch?.queue!==queueName||!Array.isArray(batch.messages)||batch.messages.length>10)throw Error('wake queue');
  let outcome='idle';
  for(const m of batch.messages){
   if(!valid(m.body)||m.body.slot!==undefined&&lanes!==4){m.ack();continue}
   const t=clock(),s=m.body.token,slot=m.body.slot??1;
   try{
    const rows=await all("UPDATE notification_delivery_wake SET state='running',lease_until=? WHERE slot=? AND token=? AND state='queued' AND due_at<=? AND lease_until>? AND started_at>=? RETURNING started_at",t+lease,slot,s,t,t,t-duration);
    if(rows.length!==1){m.ack();continue}
    const started=rows[0].started_at;
    if((await budget.reserve()).state!=='reserved'){await discard(s,slot);outcome='deferred';m.ack();continue}
    const work=await nextWork(t,slot);
    if(work!==null)trace('queue_start',Date.now(),{kind:work.kind,lane:slot===1?null:slot-2,dueLagSeconds:Math.max(0,t-work.at)});
    if(work===null){await discard(s,slot);outcome=slot===1&&lanes===4?await fanout():'idle';m.ack();continue}
    if(work.at<=t&&work.kind==='publication'){
     const started=Date.now();
     const result=await (await makePublisher(env)).tick(1);
     trace('queue_publication_tick',started,result??{});
     if(!result||!['pages','failed','stale','finished'].every(k=>Number.isSafeInteger(result[k])&&result[k]>=0&&result[k]<=1)||!(result.pages||result.failed||result.stale||result.finished)){await discard(s,slot);outcome='fallback';m.ack();continue}
    }else if(work.at<=t){
     const started=Date.now();
     const result=await (await makeRuntime(env,slot===1?null:slot-2)).drain();
     trace('queue_delivery_wave',started,{lane:slot===1?null:slot-2,attempted:result?.attempted??0,sent:result?.sent??0,outcomes:result?.outcomes??[]});
     if(!result||!Array.isArray(result.outcomes)||result.outcomes.includes('unconfirmed')||result.attempted===0){await discard(s,slot);outcome='fallback';m.ack();continue}
    }
    const next=await nextWork(clock(),slot);
    if(next===null){await discard(s,slot);const kicked=slot===1&&lanes===4?await fanout():'idle';outcome=kicked==='idle'?'drained':kicked}
    else{outcome=await schedule(started,next.at,s,slot);if(outcome!=='scheduled')await discard(s,slot)}
   }catch{outcome='fallback'} // never replay an uncertain send or enqueue
   m.ack();
  }
  return outcome;
 }
 return Object.freeze({start,consume});
}
export {createProductionDeliveryWake,queueName,nextDeliveryAt};
