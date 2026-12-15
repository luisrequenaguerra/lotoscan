import {personalLifetime} from './subscription-lifetime.mjs';
// Internal only. setup() must be called by a separately authenticated admin.
// One live invitation, one device; no public route or permission prompt.
const validInvite=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const validToken=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const validKey=x=>typeof x==='string'&&/^B[A-Za-z0-9_-]{86}$/.test(x);
const hex=b=>Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
const enc=new TextEncoder();
const guard="EXISTS(SELECT 1 FROM notification_test_guard WHERE id=1 AND environment='lotoscan-notifications-staging-v1')";
function createPersonalEnrollment({db,auth,cipher,validateSubscription,publicKey,webcrypto=crypto,nowSeconds=()=>Math.floor(Date.now()/1000),enabled=false}){
 if(!validKey(publicKey))throw Error('invalid public key');
 const q=(sql,...args)=>db.prepare(sql).bind(...args);
 const clock=()=>{const n=nowSeconds();if(!Number.isSafeInteger(n)||n<0||n>Number.MAX_SAFE_INTEGER-90*86400)throw Error('clock');return n};
 const digest=async s=>hex(new Uint8Array(await webcrypto.subtle.digest('SHA-256',enc.encode('lotoscan-personal-invite-v1:'+s))));
 const same=(a,b)=>{if(!validToken(a)||!validToken(b))return false;let d=0;for(let i=0;i<64;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0};
 async function setup(){
  if(!enabled)return {state:'disabled'};
  const invite=hex(webcrypto.getRandomValues(new Uint8Array(16))),r=await setupHash(await digest(invite));
  return r.state==='invited'?{...r,invite}:r;
 }
 // Admin can authorize a phone-generated random invitation by digest only.
 // No bearer invitation ever needs to enter public CI logs.
 async function setupHash(hash){
  if(!enabled)return {state:'disabled'};
  if(!validToken(hash))return {state:'invalid'};
  const now=clock();
  const existing=await q("SELECT invite_hash,expires_at,consumed_id FROM personal_pilot_invitation WHERE slot=1 AND "+guard).first();
  if(existing&&existing.consumed_id===null&&existing.expires_at>now&&same(existing.invite_hash,hash))return {state:'invited',expiresAt:existing.expires_at};
  const out=await q("INSERT INTO personal_pilot_invitation(slot,invite_hash,expires_at,consumed_id) SELECT 1,?,?,NULL WHERE "+guard+" AND NOT EXISTS(SELECT 1 FROM installations) ON CONFLICT(slot) DO UPDATE SET invite_hash=excluded.invite_hash,expires_at=excluded.expires_at,consumed_id=NULL WHERE personal_pilot_invitation.expires_at<=? OR personal_pilot_invitation.consumed_id IS NOT NULL RETURNING slot",hash,now+1800,now).all();
  if(out.success!==true||!Array.isArray(out.results)||out.results.length>1)throw Error('invitation transaction');
  return out.results.length?{state:'invited',expiresAt:now+1800}:{state:'unavailable'};
 }
 async function invitation(code){
  if(!enabled||!validInvite(code))return null;
  const row=await q("SELECT invite_hash,expires_at,consumed_id FROM personal_pilot_invitation WHERE slot=1 AND "+guard).first();
  return row&&row.expires_at>clock()&&same(row.invite_hash,await digest(code))?row:null;
 }
 async function config(code){
  const row=await invitation(code);
  return row&&row.consumed_id===null?{state:'ready',publicKey}:{state:'unavailable'};
 }
 async function enroll(input){
  if(!input||Object.keys(input).sort().join(',')!=='installationId,invite,subscription,token')return {state:'invalid'};
  const {installationId:id,invite,subscription,token}=input;
  if(!validInvite(id)||!validToken(token))return {state:'invalid'};
  const row=await invitation(invite);if(!row)return {state:'unavailable'};
  // Client must persist its random ID and bearer token before calling.
  // Server hashes token; no plaintext credential stored in D1.
  let clean;try{clean=await validateSubscription(subscription)}catch{return {state:'invalid'}}
  if(row.consumed_id!==null){
   if(row.consumed_id!==id)return {state:'unavailable'};
   const existing=await q("SELECT id,credential_hash,expires_at,endpoint_cipher FROM installations WHERE id=? AND platform='web' AND "+guard,id).first();
   if(!await auth.verify(existing,id,token,clock()))return {state:'unavailable'};
   const old=await cipher.open(existing.endpoint_cipher,{installationId:id,purpose:'endpoint'});
   return JSON.stringify(old)===JSON.stringify(clean)?{state:'enrolled',installationId:id,expiresAt:existing.expires_at}:{state:'unavailable'};
  }
  const hash=await auth.digest(id,token),sealed=await cipher.seal(clean,{installationId:id,purpose:'endpoint'});
  const now=clock(),expiresAt=personalLifetime.expiresAt(now,clean);
  if(expiresAt<=now)return {state:'invalid'};
  const out=await db.batch([
   q("INSERT INTO installations(id,credential_hash,platform,endpoint_cipher,expires_at) SELECT ?,?,'web',?,? WHERE "+guard+" AND NOT EXISTS(SELECT 1 FROM installations) AND EXISTS(SELECT 1 FROM personal_pilot_invitation WHERE slot=1 AND invite_hash=? AND consumed_id IS NULL AND expires_at>?) RETURNING id",id,hash,sealed,expiresAt,row.invite_hash,now),
   q("UPDATE personal_pilot_invitation SET consumed_id=? WHERE slot=1 AND invite_hash=? AND consumed_id IS NULL AND expires_at>? AND "+guard+" AND EXISTS(SELECT 1 FROM installations WHERE id=? AND credential_hash=? AND endpoint_cipher=? AND expires_at=?) RETURNING consumed_id",id,row.invite_hash,now,id,hash,sealed,expiresAt)
  ]);
  if(out.length!==2||out.some(r=>r.success!==true||!Array.isArray(r.results)))throw Error('enrollment transaction');
  if(out.every(r=>r.results.length===0))return {state:'retry'};
  if(!out.every(r=>r.results.length===1))throw Error('enrollment invariant');
  return {state:'enrolled',installationId:id,expiresAt};
 }
 return Object.freeze({setup,setupHash,config,enroll});
}
export {createPersonalEnrollment};
