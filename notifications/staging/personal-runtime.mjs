// Prepare the internal pilot services with the same keys used by publication
// and delivery. Never create an installation during configuration inspection.
import authModule from '../installation-auth.js';
import crypt from '../crypto.js';
import {createVapid} from './web-push.mjs';
import {createSubscriptionValidator} from './registry.mjs';
import {personalLifetime} from './subscription-lifetime.mjs';
import {createSubscriptionRenewal} from './subscription-renewal.mjs';
import {createPersonalEnrollment} from './personal-enrollment.mjs';
import {createPersonalRevocation} from './personal-revocation.mjs';
import {createPersonalTicketService} from './personal-ticket-service.mjs';
const names=['ENDPOINT_ENCRYPTION_KEY','RECEIPT_ENCRYPTION_KEY','PUBLICATION_SIGNING_KEY','PUBLICATION_INTAKE_KEY','STAGING_SECRET'];
const validKey=k=>typeof k==='string'&&/^[a-f0-9]{64}$/.test(k);
const raw=s=>Uint8Array.from(s.match(/../g),v=>parseInt(v,16));
async function inspectPersonalConfiguration(env,webcrypto=crypto){
 const keys=names.map(n=>env?.[n]),endpointKeyReady=validKey(keys[0]),distinctKeys=keys.every(validKey)&&new Set(keys).size===keys.length;
 let vapidReady=false;
 try{
  if(typeof env.PERSONAL_VAPID_JWK==='string'&&env.PERSONAL_VAPID_JWK.length<=2048){
   await createVapid(webcrypto,JSON.parse(env.PERSONAL_VAPID_JWK),env.PERSONAL_VAPID_SUBJECT);
   vapidReady=true;
  }
 }catch{}
 const row=await env.NOTIFICATIONS_DB.prepare("SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_pilot_invitation') AS schema_ready,EXISTS(SELECT 1 FROM notification_test_guard WHERE id=1 AND environment='lotoscan-notifications-staging-v1') AS guarded").first();
 const schemaReady=row?.schema_ready===1,guardReady=row?.guarded===1;
 return {endpointKeyReady,distinctKeys,vapidReady,schemaReady,guardReady,personalEnabled:env.PERSONAL_PILOT_ENABLED==='1',deliveryEnabled:env.PERSONAL_DELIVERY_ENABLED==='1'};
}
async function makePersonalRuntime(env,webcrypto=crypto,fetcher=(url,init)=>globalThis.fetch(url,init),nowSeconds=()=>Math.floor(Date.now()/1000)){
 if(env?.LOTOSCAN_ENV!=='notifications-staging-v1'||env.PERSONAL_PILOT_ENABLED!=='1'||!env.NOTIFICATIONS_DB)throw Error('personal pilot disabled');
 const checks=await inspectPersonalConfiguration(env,webcrypto);
 if(!checks.endpointKeyReady||!checks.distinctKeys||!checks.vapidReady||!checks.schemaReady||!checks.guardReady)throw Error('personal configuration unavailable');
 const db=env.NOTIFICATIONS_DB,auth=authModule.createInstallationAuth(webcrypto);
 const endpointCipher=crypt.createCrypto(webcrypto,new Map([['endpoint1',raw(env.ENDPOINT_ENCRYPTION_KEY)]]),'endpoint1');
 const receiptCipher=crypt.createCrypto(webcrypto,new Map([['receipt1',raw(env.RECEIPT_ENCRYPTION_KEY)]]),'receipt1');
 const validator=createSubscriptionValidator({importPublicKey:raw=>webcrypto.subtle.importKey('raw',raw,{name:'ECDH',namedCurve:'P-256'},false,[])});
 const vapid=await createVapid(webcrypto,JSON.parse(env.PERSONAL_VAPID_JWK),env.PERSONAL_VAPID_SUBJECT);
 const shared={db,auth,nowSeconds};
 return Object.freeze({
  enrollment:createPersonalEnrollment({...shared,cipher:endpointCipher,validateSubscription:validator.validate,publicKey:vapid.publicKey,webcrypto,enabled:true}),
  renewal:createSubscriptionRenewal({...shared,cipher:endpointCipher,validateSubscription:validator.validate,lifetimePolicy:personalLifetime}),
  tickets:createPersonalTicketService({...shared,cipher:receiptCipher,webcrypto,fetcher}),
  revocation:createPersonalRevocation({db,auth})
 });
}
export {inspectPersonalConfiguration,makePersonalRuntime};
