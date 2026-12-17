import crypt from '../crypto.js';
import {realPilotEnabled} from './personal-real-pilot-guard.mjs';
import {createSubscriptionValidator} from './registry.mjs';
import {createVapid} from './web-push.mjs';
import {createPersonalDeliveryPump} from './delivery-pump.mjs';
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
// No route or scheduler configured. Separate durable key from lab and receipts.
async function makeDeliveryRuntime(env,webcrypto=crypto,fetcher=(url,init)=>globalThis.fetch(url,init),nowSeconds=()=>Math.floor(Date.now()/1000),{demoOnly=false,realPilotOnly=false}={}){
 if(env?.LOTOSCAN_ENV!=='notifications-staging-v1'||env.PERSONAL_DELIVERY_ENABLED!=='1'||!env.NOTIFICATIONS_DB)throw Error('delivery disabled');
 if(realPilotOnly&&(demoOnly||!realPilotEnabled(env)))throw Error('real pilot delivery disabled');
 const keys=[env.ENDPOINT_ENCRYPTION_KEY,env.RECEIPT_ENCRYPTION_KEY,env.PUBLICATION_SIGNING_KEY,env.PUBLICATION_INTAKE_KEY,env.STAGING_SECRET];
 if(new Set(keys).size!==keys.length||keys.some(k=>typeof k!=='string'||!/^[a-f0-9]{64}$/.test(k)))throw Error('separate delivery keys required');
 const db=env.NOTIFICATIONS_DB;
 const guard=await db.prepare("SELECT environment FROM notification_test_guard WHERE id=1").first();
 if(guard?.environment!=='lotoscan-notifications-staging-v1')throw Error('staging guard missing');
 if(typeof env.PERSONAL_VAPID_JWK!=='string'||env.PERSONAL_VAPID_JWK.length>2048)throw Error('missing VAPID key');
 const raw=Uint8Array.from(keys[0].match(/../g),v=>parseInt(v,16));
 const cipher=crypt.createCrypto(webcrypto,new Map([['endpoint1',raw]]),'endpoint1');
 const validator=createSubscriptionValidator({importPublicKey:raw=>webcrypto.subtle.importKey('raw',raw,{name:'ECDH',namedCurve:'P-256'},false,[])});
 const vapid=await createVapid(webcrypto,JSON.parse(env.PERSONAL_VAPID_JWK),env.PERSONAL_VAPID_SUBJECT);
 const pump=createPersonalDeliveryPump({db,publicationFence:true,demoOnly,realPilotOnly,openSubscription:(value,id)=>cipher.open(value,{installationId:id,purpose:'endpoint'}),pushDeps:{webcrypto,demoOnly,validateSubscription:validator.validate,vapid,nowSeconds,fetcher:(url,init)=>fetcher(url,{...init,signal:AbortSignal.timeout(10000)})},nowSeconds,randomToken:()=>hex(webcrypto.getRandomValues(new Uint8Array(16)))});
 return Object.freeze({publicKey:vapid.publicKey,tick:pump.tick});
}
export {makeDeliveryRuntime};
