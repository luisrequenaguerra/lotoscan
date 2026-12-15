// Demo-only delivery through the existing recovery binding. No extra cron.
import {makeDeliveryRuntime} from './delivery-runtime.mjs';
import {demoId} from './personal-demo-fixture.mjs';
const enabled=e=>e?.LOTOSCAN_ENV==='notifications-staging-v1'&&e.PERSONAL_PILOT_ENABLED==='1'&&e.PERSONAL_DEMO_TICKET_ENABLED==='1'&&e.PERSONAL_TICKET_API_ENABLED==='0'&&e.PERSONAL_TEST_PUSH_ENABLED==='0'&&e.PERSONAL_DELIVERY_ENABLED==='1'&&e.PERSONAL_DEMO_DELIVERY_ENABLED==='1';
// Bound to one authorized installation and only the fixed fictional ticket.
// Check no active publication, including one in backoff.
const ownerSql="EXISTS(SELECT 1 FROM installations i JOIN personal_pilot_invitation p ON p.slot=1 AND p.consumed_id=i.id WHERE i.platform='web') AND (SELECT count(*) FROM installations)=1 AND NOT EXISTS(SELECT 1 FROM ticket_heads WHERE ticket_id<>'"+demoId+"') AND NOT EXISTS(SELECT 1 FROM pending_tickets WHERE ticket_id<>'"+demoId+"') AND NOT EXISTS(SELECT 1 FROM notices WHERE ticket_id<>'"+demoId+"') AND EXISTS(SELECT 1 FROM notification_test_guard WHERE id=1 AND environment='lotoscan-notifications-staging-v1') AND NOT EXISTS(SELECT 1 FROM publication_batches WHERE state='active' AND superseded_by IS NULL)";
const dueSql="SELECT CASE WHEN "+ownerSql+" THEN (EXISTS(SELECT 1 FROM notification_deliveries WHERE (state='prepared' AND available_at<=? AND attempts<4) OR (state='dispatching' AND dispatch_until<=?)) OR EXISTS(SELECT 1 FROM notices n JOIN installations i ON i.id=n.installation_id JOIN ticket_heads h ON h.installation_id=n.installation_id AND h.ticket_id=n.ticket_id AND h.revision=n.revision WHERE n.status='queued' AND n.delivery_id IS NULL AND n.ready_at<=? AND n.expires_at>? AND i.expires_at>? AND h.state='closed' AND NOT EXISTS(SELECT 1 FROM notification_deliveries d WHERE d.installation_id=n.installation_id AND d.state IN ('prepared','dispatching')))) ELSE 0 END AS due";
async function runDemoDelivery(env,nowSeconds=()=>Math.floor(Date.now()/1000),{webcrypto=crypto,fetcher=globalThis.fetch,make=makeDeliveryRuntime}={}){
 if(!enabled(env))return {state:'disabled'};
 const now=nowSeconds(),row=await env.NOTIFICATIONS_DB.prepare(dueSql).bind(now,now,now-120,now,now).first();
 if(!row||![0,1].includes(row.due))throw Error('demo delivery readiness');
 if(!row.due)return {state:'idle'};
 const runtime=await make(env,webcrypto,fetcher,nowSeconds,{demoOnly:true});
 const result=await runtime.tick();
 return {state:'processed',...result};
}
export {runDemoDelivery,enabled as demoDeliveryEnabled,ownerSql};
