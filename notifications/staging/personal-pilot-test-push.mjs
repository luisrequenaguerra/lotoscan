// One explicitly authorized transport-only test, not a ticket result.
import crypt from '../crypto.js';
import {createSubscriptionValidator} from './registry.mjs';
import {createVapid,sendPersonalTestPush} from './web-push.mjs';
import {inspectPersonalConfiguration} from './personal-runtime.mjs';
const eligible="i.platform='web' AND i.expires_at>? AND p.slot=1 AND p.consumed_id=i.id AND p.invite_hash=? AND (SELECT count(*) FROM installations)=1 AND EXISTS(SELECT 1 FROM notification_test_guard WHERE id=1 AND environment='lotoscan-notifications-staging-v1') AND NOT EXISTS(SELECT 1 FROM pending_tickets) AND NOT EXISTS(SELECT 1 FROM notices) AND NOT EXISTS(SELECT 1 FROM notification_deliveries) AND NOT EXISTS(SELECT 1 FROM publication_batches WHERE state='active' AND superseded_by IS NULL)";
async function pilotTestStatus(db){
 const schema=await db.prepare("SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_pilot_push_test') AS ready").first();
 if(schema?.ready!==1)return {ready:false,attempt:null};
 const row=await db.prepare("SELECT attempted_at,outcome,http_status FROM personal_pilot_push_test WHERE slot=1").first();
 return {ready:true,attempt:row?{at:row.attempted_at,outcome:row.outcome,http:row.http_status}:null};
}
async function runPilotTest(env,hash,{webcrypto,fetcher,nowSeconds}){
 if(env?.LOTOSCAN_ENV!=='notifications-staging-v1'||env.PERSONAL_PILOT_ENABLED!=='1'||env.PERSONAL_TEST_PUSH_ENABLED!=='1'||env.PERSONAL_DELIVERY_ENABLED!=='0'||env.PERSONAL_TICKET_API_ENABLED!=='0'||!/^[a-f0-9]{64}$/.test(hash))return {state:'disabled'};
 const db=env.NOTIFICATIONS_DB,c=await inspectPersonalConfiguration(env,webcrypto);
 if(!['endpointKeyReady','distinctKeys','vapidReady','schemaReady','guardReady'].every(k=>c[k]===true))return {state:'unavailable'};
 const previous=await pilotTestStatus(db);if(!previous.ready)return {state:'unavailable'};if(previous.attempt)return {state:'already_attempted',attempt:previous.attempt};
 const row=await db.prepare("SELECT i.id,i.endpoint_cipher FROM installations i JOIN personal_pilot_invitation p ON p.consumed_id=i.id WHERE "+eligible).bind(nowSeconds(),hash).first();
 if(!row)return {state:'unavailable'};
 const raw=Uint8Array.from(env.ENDPOINT_ENCRYPTION_KEY.match(/../g),v=>parseInt(v,16));
 const cipher=crypt.createCrypto(webcrypto,new Map([['endpoint1',raw]]),'endpoint1');
 const subscription=await cipher.open(row.endpoint_cipher,{installationId:row.id,purpose:'endpoint'});
 const validator=createSubscriptionValidator({importPublicKey:raw=>webcrypto.subtle.importKey('raw',raw,{name:'ECDH',namedCurve:'P-256'},false,[])});
 const vapid=await createVapid(webcrypto,JSON.parse(env.PERSONAL_VAPID_JWK),env.PERSONAL_VAPID_SUBJECT);
 let claimed=false;
 const beforeSend=async()=>{
  const now=nowSeconds();
  const r=await db.prepare("INSERT OR IGNORE INTO personal_pilot_push_test(slot,attempted_at,outcome,http_status) SELECT 1,?,'attempted',NULL FROM installations i JOIN personal_pilot_invitation p ON p.consumed_id=i.id WHERE "+eligible+" AND i.id=? AND i.endpoint_cipher=? RETURNING slot").bind(now,now,hash,row.id,row.endpoint_cipher).all();
  if(r?.success!==true||!Array.isArray(r.results)||r.results.length>1)throw Error('test claim');
  claimed=r.results.length===1;return claimed;
 };
 const sent=await sendPersonalTestPush({webcrypto,validateSubscription:validator.validate,vapid,nowSeconds,beforeSend,fetcher:(url,init)=>fetcher(url,{...init,signal:AbortSignal.timeout(10000)})},subscription);
 if(!claimed)return {state:'not_authorized'};
 const out=await db.prepare("UPDATE personal_pilot_push_test SET outcome=?,http_status=? WHERE slot=1 AND outcome='attempted' RETURNING slot").bind(sent.outcome,sent.status).all();
 if(out?.success!==true||out.results?.length!==1)throw Error('test receipt unavailable');
 return {state:'attempted',outcome:sent.outcome,http:sent.status};
}
export {pilotTestStatus,runPilotTest};
