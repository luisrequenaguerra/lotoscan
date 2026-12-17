import {createDeliveryStore} from './delivery-store.mjs';
import {createDispatchStore} from './dispatch-store.mjs';
import {createDispatchPolicy} from './dispatch-policy.mjs';
import {createPersonalSender} from './personal-sender.mjs';
// Internal bounded pump. No scheduled or HTTP entrypoint.
function createDeliveryPump({db,send,nowSeconds,randomToken,publicationFence=false,demoOnly=false,realPilotOnly=false}){
 const group=createDeliveryStore(db),dispatch=createDispatchPolicy({store:createDispatchStore(db,{publicationFence,demoOnly,realPilotOnly}),send,nowSeconds,randomToken});
 async function tick(){
  const now=nowSeconds();
  const row=await db.prepare("SELECT n.installation_id FROM notices n JOIN installations i ON i.id=n.installation_id JOIN ticket_heads h ON h.installation_id=n.installation_id AND h.ticket_id=n.ticket_id AND h.revision=n.revision WHERE n.status='queued' AND n.delivery_id IS NULL AND n.ready_at<=? AND n.expires_at>? AND i.expires_at>? AND i.platform='web' AND h.state='closed' AND NOT EXISTS(SELECT 1 FROM notification_deliveries d WHERE d.installation_id=n.installation_id AND d.state IN ('prepared','dispatching')) ORDER BY n.ready_at,n.installation_id LIMIT 1").bind(now-120,now,now).first();
  const grouped=row?await group.claim(row.installation_id,randomToken(),now):null;
  return {grouped:!!grouped,outcome:await dispatch.tick()};
 }
 return Object.freeze({tick});
}
function createPersonalDeliveryPump({db,openSubscription,pushDeps,nowSeconds,randomToken,publicationFence=false,demoOnly=false,realPilotOnly=false}){
 return createDeliveryPump({db,send:createPersonalSender({openSubscription,pushDeps}),nowSeconds,randomToken,publicationFence,demoOnly,realPilotOnly});
}
export {createDeliveryPump,createPersonalDeliveryPump};
