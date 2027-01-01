// Shared optional compatibility bridge. No new route or migration.
import {createCrypto} from './crypto.mjs';
import {createCompactPendingAuthority} from './compact-pending-authority.mjs';
const names=['ENDPOINT_ENCRYPTION_KEY','RECEIPT_ENCRYPTION_KEY','ENDPOINT_FINGERPRINT_KEY','PUBLICATION_SIGNING_KEY','PUBLICATION_INTAKE_KEY','COMPACT_RECEIPT_ENCRYPTION_KEY'];
const raw=s=>Uint8Array.from(s.match(/../g),v=>parseInt(v,16));
function createCompactBridgeRuntime({env,sourceCipher=null,webcrypto=crypto,nowSeconds}){
 if(env?.NOTIFICATIONS_COMPACT_BRIDGE_ENABLED!=='1')return null;
 const keys=names.map(n=>env[n]);
 if(env.LOTOSCAN_ENV!=='notifications-production-v1'||!env.NOTIFICATIONS_DB||keys.some(k=>typeof k!=='string'||!/^[a-f0-9]{64}$/.test(k))||new Set(keys).size!==keys.length)throw Error('distinct compact bridge keys required');
 return createCompactPendingAuthority({db:env.NOTIFICATIONS_DB,sourceCipher:sourceCipher??createCrypto(webcrypto,new Map([['receipt1',raw(keys[1])]]),'receipt1'),compactCipher:createCrypto(webcrypto,new Map([['compact1',raw(keys[5])]]),'compact1'),nowSeconds,freshRegistration:env.NOTIFICATIONS_COMPACT_REGISTRATION_ENABLED==='1',randomToken:()=>Array.from(webcrypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')});
}
export {createCompactBridgeRuntime};
