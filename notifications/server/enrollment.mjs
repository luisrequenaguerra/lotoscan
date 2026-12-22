// Production admission core. No HTTP routes or deployment here.
// Initial rollout is invitation-bound; invitations are issued only by an
// independently authenticated administrator. The production database and keys
// must be distinct from the completed LotoScan Personal pilot.
import {personalLifetime} from './subscription-lifetime.mjs';
const id=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const hex=b=>Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
const enc=new TextEncoder();
const guard="EXISTS(SELECT 1 FROM notification_production_guard WHERE id=1 AND environment='lotoscan-notifications-production-v1')";
async function admissionDigest(webcrypto,invite){
 if(!id(invite))throw Error('invalid invitation');
 return hex(new Uint8Array(await webcrypto.subtle.digest('SHA-256',enc.encode('lotoscan-production-admission-v1:'+invite))));
}
function createProductionEnrollment({db,auth,cipher,validateSubscription,publicKey,fingerprintKey,webcrypto=crypto,nowSeconds=()=>Math.floor(Date.now()/1000),enabled=false,maxDevices=10}){
 if(typeof publicKey!=='string'||!/^B[A-Za-z0-9_-]{86}$/.test(publicKey)||!(fingerprintKey instanceof Uint8Array)||fingerprintKey.length!==32||!Number.isInteger(maxDevices)||maxDevices<1||maxDevices>1000)throw Error('invalid enrollment configuration');
 const key=webcrypto.subtle.importKey('raw',fingerprintKey.slice(),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const fingerprint=async endpoint=>hex(new Uint8Array(await webcrypto.subtle.sign('HMAC',await key,enc.encode('lotoscan-production-endpoint-v1:'+endpoint))));
 const q=(sql,...args)=>db.prepare(sql).bind(...args);
 const now=()=>{const t=nowSeconds();if(!Number.isSafeInteger(t)||t<0||t>Number.MAX_SAFE_INTEGER-90*86400)throw Error('clock');return t};
 async function one(statement){
  const r=await statement.all();
  if(r.success!==true||!Array.isArray(r.results)||r.results.length>1)throw Error('enrollment transaction');
  return r.results[0]??null;
 }
 async function setupHash(inviteHash){
  if(!enabled)return {state:'disabled'};
  if(!hash(inviteHash))return {state:'invalid'};
  const t=now(),old=await q("SELECT expires_at,consumed_id FROM enrollment_admissions WHERE invite_hash=? AND "+guard,inviteHash).first();
  if(old)return old.consumed_id===null&&old.expires_at>t?{state:'invited',expiresAt:old.expires_at}:{state:'unavailable'};
  const r=await one(q("INSERT INTO enrollment_admissions(invite_hash,expires_at) SELECT ?,? WHERE "+guard+" AND (SELECT count(*) FROM installations)+(SELECT count(*) FROM enrollment_admissions WHERE consumed_id IS NULL AND expires_at>?)<? ON CONFLICT DO NOTHING RETURNING expires_at",inviteHash,t+1800,t,maxDevices));
  return r?{state:'invited',expiresAt:r.expires_at}:{state:'unavailable'};
 }
 async function config(invite){
  if(!enabled||!id(invite))return {state:'unavailable'};
  const r=await q("SELECT 1 AS ready FROM enrollment_admissions WHERE invite_hash=? AND expires_at>? AND consumed_id IS NULL AND "+guard,await admissionDigest(webcrypto,invite),now()).first();
  return r?{state:'ready',publicKey}:{state:'unavailable'};
 }
 async function enroll(input){
  if(!enabled||!input||Object.keys(input).sort().join(',')!=='installationId,invite,subscription,token')return {state:'unavailable'};
  const {installationId,token,invite,subscription}=input;
  if(!id(installationId)||!id(invite)||!hash(token))return {state:'invalid'};
  const admission=await admissionDigest(webcrypto,invite);
  const a=await q("SELECT expires_at,consumed_id FROM enrollment_admissions WHERE invite_hash=? AND "+guard,admission).first();
  if(!a||a.consumed_id===null&&a.expires_at<=now()||a.consumed_id!==null&&a.consumed_id!==installationId)return {state:'unavailable'};
  let clean;try{clean=await validateSubscription(subscription)}catch{return {state:'invalid'}}
  async function replay(){
   const row=await q("SELECT id,credential_hash,endpoint_cipher,expires_at FROM installations WHERE id=? AND admission_hash=? AND platform='web' AND "+guard,installationId,admission).first();
   if(!await auth.verify(row,installationId,token,now()))return {state:'unavailable'};
   const old=await cipher.open(row.endpoint_cipher,{installationId,purpose:'endpoint'});
   return JSON.stringify(old)===JSON.stringify(clean)?{state:'enrolled',installationId,expiresAt:row.expires_at}:{state:'unavailable'};
  }
  if(a.consumed_id!==null)return replay();
  const credential=await auth.digest(installationId,token),sealed=await cipher.seal(clean,{installationId,purpose:'endpoint'}),fp=await fingerprint(clean.endpoint);
  const t=now(),expiresAt=personalLifetime.expiresAt(t,clean);
  if(expiresAt<=t)return {state:'invalid'};
  // Atomic INSERT and trigger. No separate invitation-consumption request.
  // Expiry, capacity and prior identity are rechecked after all crypto awaits.
  const row=await one(q("INSERT INTO installations(id,credential_hash,platform,endpoint_cipher,endpoint_fingerprint,admission_hash,expires_at) SELECT ?,?,'web',?,?,?,? WHERE "+guard+" AND EXISTS(SELECT 1 FROM enrollment_admissions WHERE invite_hash=? AND consumed_id IS NULL AND expires_at>?) AND NOT EXISTS(SELECT 1 FROM enrollment_admissions WHERE consumed_id=?) AND (SELECT count(*) FROM installations)<? ON CONFLICT DO NOTHING RETURNING id,expires_at",installationId,credential,sealed,fp,admission,expiresAt,admission,t,installationId,maxDevices));
  return row?{state:'enrolled',installationId,expiresAt:row.expires_at}:replay();
 }
 // Renew only an existing, unexpired authenticated installation and the
 // same browser subscription. Never revive deleted devices or change endpoints.
 async function renew(input){
  if(!input||Object.keys(input).sort().join(',')!=='installationId,subscription,token')return {state:'unavailable'};
  const {installationId,token,subscription}=input;
  if(!id(installationId)||!hash(token))return {state:'unavailable'};
  const row=await q("SELECT id,credential_hash,endpoint_cipher,expires_at FROM installations WHERE id=? AND platform='web' AND "+guard,installationId).first();
  if(!await auth.verify(row,installationId,token,now()))return {state:'unavailable'};
  let clean;try{clean=await validateSubscription(subscription)}catch{return {state:'subscription_changed'}}
  const old=await cipher.open(row.endpoint_cipher,{installationId,purpose:'endpoint'});
  if(JSON.stringify(old)!==JSON.stringify(clean))return {state:'subscription_changed'};
  const t=now();
  if(row.expires_at<=t)return {state:'unavailable'};
  if(row.expires_at-t>personalLifetime.window)return {state:'current',expiresAt:row.expires_at};
  const expiry=personalLifetime.expiresAt(t,clean);
  if(expiry<=row.expires_at)return {state:'current',expiresAt:row.expires_at};
  // CAS also fences concurrent revocation, cleanup and another renewal.
  // Pending receipts retain their immutable original coverage and revisions.
  const updated=await one(q("UPDATE installations SET expires_at=? WHERE id=? AND platform='web' AND credential_hash=? AND endpoint_cipher=? AND expires_at=? AND expires_at>? AND "+guard+" RETURNING expires_at",expiry,installationId,row.credential_hash,row.endpoint_cipher,row.expires_at,t));
  return updated?{state:'renewed',expiresAt:updated.expires_at}:{state:'retry'};
 }
 async function revoke({installationId,token}={}){
  // Closing new enrollment must never prevent an existing owner from revoking.
  if(!id(installationId)||!hash(token))return 'unauthorized';
  const g=await q("SELECT 1 AS ready WHERE "+guard).first();if(!g)return 'unavailable';
  const row=await q("SELECT id,credential_hash,expires_at FROM installations WHERE id=? AND platform='web' AND "+guard,installationId).first();
  if(!row)return 'revoked';
  if(!await auth.verify(row,installationId,token,0))return 'unauthorized';
  const deleted=await one(q("DELETE FROM installations WHERE id=? AND platform='web' AND credential_hash=? AND "+guard+" RETURNING id",installationId,row.credential_hash));
  return deleted?'revoked':'retry';
 }
 // Acknowledge only a compatible, consenting browser with its exact current subscription.
 async function capability({installationId,token,subscription}={}){
  if(!id(installationId)||!hash(token))return {state:'unavailable'};
  const row=await q("SELECT id,credential_hash,endpoint_cipher,endpoint_fingerprint,expires_at FROM installations WHERE id=? AND platform='web' AND "+guard,installationId).first();
  if(!await auth.verify(row,installationId,token,now()))return {state:'unavailable'};
  let clean;try{clean=await validateSubscription(subscription)}catch{return {state:'subscription_changed'}}
  const old=await cipher.open(row.endpoint_cipher,{installationId,purpose:'endpoint'});
  if(JSON.stringify(old)!==JSON.stringify(clean))return {state:'subscription_changed'};
  const result=await one(q("INSERT INTO notification_capabilities(installation_id,endpoint_fingerprint,targeted_version) SELECT id,endpoint_fingerprint,2 FROM installations WHERE id=? AND platform='web' AND credential_hash=? AND endpoint_cipher=? AND endpoint_fingerprint=? AND expires_at>? AND "+guard+" ON CONFLICT(installation_id) DO UPDATE SET endpoint_fingerprint=excluded.endpoint_fingerprint,targeted_version=2 RETURNING targeted_version",installationId,row.credential_hash,row.endpoint_cipher,row.endpoint_fingerprint,now()));
  return result?.targeted_version===2?{state:'registered'}:{state:'unavailable'};
 }
 return Object.freeze({setupHash,config,enroll,renew,revoke,fingerprint,capability});
}
export {admissionDigest,createProductionEnrollment};
