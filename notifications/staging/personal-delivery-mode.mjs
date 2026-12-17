// Reuse existing recovery slots; never fall back to demo delivery when real
// pilot mode is requested, even if its other configuration flags conflict.
import {runDemoDelivery} from './personal-demo-delivery.mjs';
import {realPilotFence,realPilotEnabled} from './personal-real-pilot-guard.mjs';
import {makeDeliveryRuntime} from './delivery-runtime.mjs';
const dueSql="SELECT CASE WHEN "+realPilotFence+" THEN (EXISTS(SELECT 1 FROM notification_deliveries WHERE (state='prepared' AND available_at<=? AND attempts<4) OR (state='dispatching' AND dispatch_until<=?)) OR EXISTS(SELECT 1 FROM notices n JOIN installations i ON i.id=n.installation_id JOIN ticket_heads h ON h.installation_id=n.installation_id AND h.ticket_id=n.ticket_id AND h.revision=n.revision WHERE n.status='queued' AND n.delivery_id IS NULL AND n.ready_at<=? AND n.expires_at>? AND i.expires_at>? AND h.state='closed' AND NOT EXISTS(SELECT 1 FROM notification_deliveries d WHERE d.installation_id=n.installation_id AND d.state IN ('prepared','dispatching')))) ELSE 0 END AS due";
async function runRealPilotDelivery(env,nowSeconds=()=>Math.floor(Date.now()/1000),{webcrypto=crypto,fetcher=globalThis.fetch,make=makeDeliveryRuntime}={}){
 if(!realPilotEnabled(env))return {state:'disabled'};
 const now=nowSeconds();if(!Number.isSafeInteger(now)||now<120)throw Error('real pilot clock');
 const row=await env.NOTIFICATIONS_DB.prepare(dueSql).bind(now,now,now-120,now,now).first();
 if(!row||![0,1].includes(row.due))throw Error('real pilot readiness');
 if(!row.due)return {state:'idle'};
 const runtime=await make(env,webcrypto,fetcher,nowSeconds,{realPilotOnly:true});
 return {state:'processed',...await runtime.tick()};
}
async function runPersonalDelivery(env,nowSeconds,deps){
 if(env?.PERSONAL_REAL_PILOT_DELIVERY_ENABLED==='1')return runRealPilotDelivery(env,nowSeconds,deps);
 return runDemoDelivery(env,nowSeconds,deps);
}
export {runRealPilotDelivery,runPersonalDelivery};
