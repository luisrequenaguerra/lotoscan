// Commercial configuration only. No Worker entrypoint or automatic deployment.
import {createTestPush} from './test-push.mjs';
import {createInstallationAuth} from './installation-auth.mjs';
import {createCrypto} from './crypto.mjs';
import {createVapid} from './web-push.mjs';
import {createSubscriptionValidator} from './subscription-validator.mjs';
import {createProductionEnrollment} from './enrollment.mjs';
import {createProductionTicketService} from './ticket-service.mjs';
import {createRegistrationSnapshotReader} from './registration-snapshot-reader.mjs';
import {createCompactBridgeRuntime} from './compact-bridge-runtime.mjs';
const names=['ENDPOINT_ENCRYPTION_KEY','RECEIPT_ENCRYPTION_KEY','ENDPOINT_FINGERPRINT_KEY','PUBLICATION_SIGNING_KEY','PUBLICATION_INTAKE_KEY'];
const raw=s=>Uint8Array.from(s.match(/../g),v=>parseInt(v,16));
async function makeProductionRuntime(env,webcrypto=crypto,fetcher=(url,init)=>globalThis.fetch(url,init),nowSeconds=()=>Math.floor(Date.now()/1000)){
 if(env?.LOTOSCAN_ENV!=='notifications-production-v1'||env.NOTIFICATIONS_API_ENABLED!=='1'||!env.NOTIFICATIONS_DB)throw Error('production disabled');
 const keys=names.map(n=>env[n]);
 if(!keys.every(k=>typeof k==='string'&&/^[a-f0-9]{64}$/.test(k))||new Set(keys).size!==keys.length)throw Error('production key configuration');
 const db=env.NOTIFICATIONS_DB;
 const ready=await db.prepare("SELECT 1 AS ready FROM notification_production_guard WHERE id=1 AND environment='lotoscan-notifications-production-v1'").first();
 if(ready?.ready!==1)throw Error('production guard unavailable');
 const cap=Number(env.NOTIFICATIONS_MAX_DEVICES??'10');
 if(!Number.isSafeInteger(cap)||cap<1||cap>1000||typeof env.NOTIFICATIONS_VAPID_JWK!=='string'||env.NOTIFICATIONS_VAPID_JWK.length>2048)throw Error('production limits');
 const vapid=await createVapid(webcrypto,JSON.parse(env.NOTIFICATIONS_VAPID_JWK),env.NOTIFICATIONS_VAPID_SUBJECT);
 const auth=createInstallationAuth(webcrypto);
 const endpointCipher=createCrypto(webcrypto,new Map([['endpoint1',raw(keys[0])]]),'endpoint1');
 const receiptCipher=createCrypto(webcrypto,new Map([['receipt1',raw(keys[1])]]),'receipt1');
 const validator=createSubscriptionValidator({importPublicKey:b=>webcrypto.subtle.importKey('raw',b,{name:'ECDH',namedCurve:'P-256'},false,[])});
 const reader=createRegistrationSnapshotReader({db,webcrypto,fetcher,nowSeconds});
 const compact=createCompactBridgeRuntime({env,sourceCipher:receiptCipher,webcrypto,nowSeconds});
 const shared={db,auth,nowSeconds};
 return Object.freeze({
  enrollment:createProductionEnrollment({...shared,cipher:endpointCipher,validateSubscription:validator.validate,publicKey:vapid.publicKey,fingerprintKey:raw(keys[2]),webcrypto,enabled:env.NOTIFICATIONS_ENROLLMENT_ENABLED==='1',maxDevices:cap}),
  diagnostic:createTestPush({...shared,cipher:endpointCipher,validateSubscription:validator.validate,enabled:env.NOTIFICATIONS_TEST_ENABLED==='1'&&env.NOTIFICATIONS_DELIVERY_ENABLED==='1',pushDeps:{webcrypto,validateSubscription:validator.validate,vapid,nowSeconds,fetcher:(url,init)=>fetcher(url,{...init,signal:AbortSignal.timeout(10000)})}}),
  tickets:createProductionTicketService({...shared,cipher:receiptCipher,reader,compact})
 });
}
export {makeProductionRuntime};
