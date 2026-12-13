import cryptoModule from '../crypto.js';
import {createSubscriptionValidator} from './registry.mjs';
import {createLabStore,createTrial} from './lab-trial.mjs';
import {createVapid,sendTestPush} from './web-push.mjs';
import {createPipelineSmoke} from './pipeline-smoke.mjs';
const enc=new TextEncoder();
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const b64=b=>btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const subject='https://luisrequenaguerra.github.io/lotoscan/';
async function makeRuntimeTrial(env,webcrypto=crypto,fetcher=(url,init)=>globalThis.fetch(url,init)){
 const secret=env.STAGING_SECRET;
 if(env.LOTOSCAN_ENV!=='notifications-staging-v1'||!env.NOTIFICATIONS_DB||typeof secret!=='string'||!/^[a-f0-9]{64}$/.test(secret))throw Error('unavailable');
 const guard=await env.NOTIFICATIONS_DB.prepare("SELECT environment FROM notification_test_guard WHERE id=1").first();
 if(guard?.environment!=='lotoscan-notifications-staging-v1')throw Error('unavailable');
 // Staging-only domain-separated encryption key, derived from the high-entropy
 // admin secret. Rotating that secret invalidates the ephemeral trial.
 const raw=Uint8Array.from(secret.match(/../g),v=>parseInt(v,16));
 const hk=await webcrypto.subtle.importKey('raw',raw,'HKDF',false,['deriveBits']);
 const key=new Uint8Array(await webcrypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt:enc.encode('lotoscan-lab-v1'),info:enc.encode('one-device-trial-storage')},hk,256));
 const cipher=cryptoModule.createCrypto(webcrypto,new Map([['lab1',key]]),'lab1');
 const nowSeconds=()=>Math.floor(Date.now()/1000);
 const validator=createSubscriptionValidator({importPublicKey:raw=>webcrypto.subtle.importKey('raw',raw,{name:'ECDH',namedCurve:'P-256'},false,[])});
 return createTrial({store:createLabStore(env.NOTIFICATIONS_DB),nowSeconds,randomHex:n=>hex(webcrypto.getRandomValues(new Uint8Array(n))),
 digest:async s=>hex(new Uint8Array(await webcrypto.subtle.digest('SHA-256',enc.encode('lotoscan-lab-invite:'+s)))),
 makeKeys:async()=>{const pair=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);return {privateJwk:await webcrypto.subtle.exportKey('jwk',pair.privateKey),publicKey:b64(new Uint8Array(await webcrypto.subtle.exportKey('raw',pair.publicKey)))}},
 cipher,validateSubscription:validator.validate,prepareGrouped:()=>createPipelineSmoke(webcrypto,nowSeconds)(env.NOTIFICATIONS_DB),send:async(jwk,sub,count)=>sendTestPush({webcrypto,validateSubscription:validator.validate,vapid:await createVapid(webcrypto,jwk,subject),fetcher,nowSeconds},sub,count)});
}
export {makeRuntimeTrial};
