// Research prototype only: not wired to the Worker or any live Queue.
// D1 remains authoritative. Queue messages are wake signals, never receipts,
// endpoints, installation IDs or arbitrary delivery commands.
import {publicationClear} from './delivery-fence.mjs';
const TYPE='lotoscan-delivery-wake-v1';
const MAX_AGE=1800,MAX_DELAY=600;
async function nextDeliveryAt(db,now){
 if(!Number.isSafeInteger(now)||now<120)throw Error('invalid clock');
 const row=await db.prepare("SELECT CASE WHEN "+publicationClear+" THEN (SELECT min(due) FROM (SELECT d.available_at AS due FROM notification_deliveries d JOIN installations i ON i.id=d.installation_id WHERE d.state='prepared' AND d.attempts<4 AND i.platform='web' AND i.expires_at>? UNION ALL SELECT d.dispatch_until FROM notification_deliveries d WHERE d.state='dispatching' AND d.dispatch_until IS NOT NULL UNION ALL SELECT n.ready_at+120 FROM notices n JOIN installations i ON i.id=n.installation_id JOIN ticket_heads h ON h.installation_id=n.installation_id AND h.ticket_id=n.ticket_id AND h.revision=n.revision WHERE n.status='queued' AND n.delivery_id IS NULL AND n.expires_at>max(?,n.ready_at+120) AND i.expires_at>max(?,n.ready_at+120) AND i.platform='web' AND h.state='closed' AND NOT EXISTS(SELECT 1 FROM notification_deliveries d WHERE d.installation_id=n.installation_id AND d.state IN ('prepared','dispatching')))) ELSE NULL END AS due").bind(now,now,now).first();
 if(row?.due===null)return null;
 if(!Number.isSafeInteger(row?.due)||row.due<0)throw Error('invalid due time');
 return row.due;
}
function createQueueWake({readNext,drain,send,nowSeconds,enabled=false}){
 const valid=(m,t)=>m&&Object.keys(m).sort().join(',')==='createdAt,type'&&m.type===TYPE&&Number.isSafeInteger(m.createdAt)&&m.createdAt<=t&&t-m.createdAt<=MAX_AGE;
 async function schedule(createdAt,due){
  const t=nowSeconds(),delay=Math.max(0,due-t);
  if(delay>MAX_DELAY||t+delay-createdAt>MAX_AGE)return false;
  await send({type:TYPE,createdAt},{delaySeconds:delay});return true;
 }
 async function start(){
  if(!enabled)return 'disabled';
  const t=nowSeconds(),due=await readNext(t);
  return due!==null&&await schedule(t,due)?'scheduled':'idle';
 }
 async function consume(batch){
  const t=nowSeconds();
  if(!Array.isArray(batch?.messages)||batch.messages.length>100)throw Error('invalid batch');
  const validMessages=batch.messages.filter(m=>enabled&&valid(m.body,t));
  for(const m of batch.messages)if(!validMessages.includes(m))m.ack();
  if(!validMessages.length)return 'idle';
  // Coalesce duplicate wakes received in this batch. Across invocations the
  // existing durable dispatch reservations, not Queue delivery, ensure safety.
  const oldest=Math.min(...validMessages.map(m=>m.body.createdAt));
  try{
   const due=await readNext(t);
   if(due===null){for(const m of validMessages)m.ack();return 'idle'}
   if(due>t){
    const queued=await schedule(oldest,due);
    for(const m of validMessages)m.ack();
    return queued?'deferred':'fallback';
   }
   const result=await drain();
   // An ambiguous reservation never causes an automatic replay. The existing
   // scheduler remains responsible for recovery. No spin on idle/no progress.
   if(!result||!Array.isArray(result.outcomes)||result.outcomes.includes('unconfirmed')||result.attempted===0){
    for(const m of validMessages)m.ack();return 'fallback';
   }
   const next=await readNext(nowSeconds());
   const queued=next!==null&&await schedule(oldest,next);
   for(const m of validMessages)m.ack();
   return queued?'continued':'drained';
  }catch{
   // Failed queue handoff may be duplicated; D1 still prevents double pushes.
   // Preserve the work in D1 and use the existing scheduler instead of
   // an unbounded retry loop. Production wiring must expose aggregate errors.
   for(const m of validMessages)m.ack();
   return 'fallback';
  }
 }
 return Object.freeze({start,consume});
}
export {createQueueWake,nextDeliveryAt};
