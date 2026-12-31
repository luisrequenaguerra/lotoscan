import {createCrypto} from './crypto.mjs';
import {createSubscriptionValidator} from './subscription-validator.mjs';
import {createVapid} from './web-push.mjs';
import {createPersonalDeliveryPump} from './delivery-pump.mjs';
import {isDeliveryQuiet} from './delivery-quiet-hours.mjs';
import {groupingSeconds,latencyTrace} from './delivery-latency.mjs';
import {deliveryPartitions,assertPartition} from './delivery-partitions.mjs';
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
// No route or scheduler configured. Separate durable key from lab and receipts.
async function makeDeliveryRuntime(env,webcrypto=crypto,fetcher=(url,init)=>globalThis.fetch(url,init),nowSeconds=()=>Math.floor(Date.now()/1000),partition=null){
 assertPartition(partition);
 if(partition!==null&&deliveryPartitions(env)!==4)throw Error('partition disabled');
 if(env?.LOTOSCAN_ENV!=='notifications-production-v1'||env.NOTIFICATIONS_DELIVERY_ENABLED!=='1'||!env.NOTIFICATIONS_DB)throw Error('delivery disabled');
 const keys=[env.ENDPOINT_ENCRYPTION_KEY,env.RECEIPT_ENCRYPTION_KEY,env.PUBLICATION_SIGNING_KEY,env.PUBLICATION_INTAKE_KEY,env.ENDPOINT_FINGERPRINT_KEY];
 if(new Set(keys).size!==keys.length||keys.some(k=>typeof k!=='string'||!/^[a-f0-9]{64}$/.test(k)))throw Error('separate delivery keys required');
 const db=env.NOTIFICATIONS_DB;
 const guard=await db.prepare("SELECT environment FROM notification_production_guard WHERE id=1").first();
 if(guard?.environment!=='lotoscan-notifications-production-v1')throw Error('production guard missing');
 if(typeof env.NOTIFICATIONS_VAPID_JWK!=='string'||env.NOTIFICATIONS_VAPID_JWK.length>2048)throw Error('missing VAPID key');
 const raw=Uint8Array.from(keys[0].match(/../g),v=>parseInt(v,16));
 const cipher=createCrypto(webcrypto,new Map([['endpoint1',raw]]),'endpoint1');
 const validator=createSubscriptionValidator({importPublicKey:raw=>webcrypto.subtle.importKey('raw',raw,{name:'ECDH',namedCurve:'P-256'},false,[])});
 const vapid=await createVapid(webcrypto,JSON.parse(env.NOTIFICATIONS_VAPID_JWK),env.NOTIFICATIONS_VAPID_SUBJECT);
 const isTargetCompatible=async job=>{
  if(env.NOTIFICATIONS_TARGETED_ALL_ENABLED==='0')return false;
  const r=await db.prepare("SELECT 1 AS ready FROM notification_capabilities c JOIN installations i ON i.id=c.installation_id AND i.endpoint_fingerprint=c.endpoint_fingerprint WHERE c.installation_id=? AND c.targeted_version=2 AND i.platform='web' AND i.endpoint_cipher=? AND i.expires_at>?").bind(job.installationId,job.endpointCipher,nowSeconds()).first();
  return r?.ready===1;
 };
 const parallelRaw=env.NOTIFICATIONS_DELIVERY_PARALLEL??'1';
 if(typeof parallelRaw!=='string'||!/^[1-4]$/.test(parallelRaw)||parallelRaw!=='1'&&env.NOTIFICATIONS_CAPACITY_PROFILE!=='paid')throw Error('paid delivery parallel configuration');
 const pump=createPersonalDeliveryPump({db,openSubscription:(value,id)=>cipher.open(value,{installationId:id,purpose:'endpoint'}),pushDeps:{targetInstallation:env.NOTIFICATIONS_TARGETED_PILOT_INSTALLATION,isTargetCompatible,webcrypto,validateSubscription:validator.validate,vapid,nowSeconds,fetcher:(url,init)=>fetcher(url,{...init,signal:AbortSignal.timeout(10000)})},nowSeconds,randomToken:()=>hex(webcrypto.getRandomValues(new Uint8Array(16))),canSend:t=>!isDeliveryQuiet(env,t),parallel:Number(parallelRaw),grouping:groupingSeconds(env),trace:latencyTrace(env),partition,serialLimit:env.NOTIFICATIONS_CAPACITY_PROFILE==='free'?1:4});
 return Object.freeze({publicKey:vapid.publicKey,tick:pump.tick,drain:pump.drain});
}
export {makeDeliveryRuntime};
