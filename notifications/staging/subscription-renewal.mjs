import {stagingLifetime} from './subscription-lifetime.mjs';
// Internal authenticated renewal, not a public route. Keep the existing
// seven-day consent lifetime and renew near expiry, not on every app launch.
function createSubscriptionRenewal({db,auth,cipher,validateSubscription,nowSeconds,lifetimePolicy=stagingLifetime}){
 const q=(sql,...args)=>db.prepare(sql).bind(...args);
 const {lifetime,window}=lifetimePolicy;
 function clock(){const n=nowSeconds();if(!Number.isSafeInteger(n)||n<0||n>Number.MAX_SAFE_INTEGER-lifetime)throw Error('invalid clock');return n}
 async function renew({installationId:id,token,subscription}){
  if(typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id)||typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))return {state:'unauthorized'};
  const row=await q("SELECT id,credential_hash,endpoint_cipher,expires_at FROM installations WHERE id=? AND platform='web'",id).first();
  if(!await auth.verify(row,id,token,clock()))return {state:'unauthorized'};
  const clean=await validateSubscription(subscription);
  const old=await cipher.open(row.endpoint_cipher,{installationId:id,purpose:'endpoint'});
  const same=JSON.stringify(old)===JSON.stringify(clean);
  const now=clock(),expiresAt=lifetimePolicy.expiresAt(now,clean);
  if(expiresAt<=now||row.expires_at<=now)return {state:'expired'};
  if(same&&row.expires_at>now+window){
   // No write on ordinary launches; verify the row still exists unchanged.
   const current=await q("SELECT id FROM installations WHERE id=? AND credential_hash=? AND endpoint_cipher=? AND expires_at=? AND expires_at>?",id,row.credential_hash,row.endpoint_cipher,row.expires_at,now).first();
   return current?{state:'unchanged',expiresAt:row.expires_at}:{state:'retry'};
  }
  const encrypted=same?row.endpoint_cipher:await cipher.seal(clean,{installationId:id,purpose:'endpoint'});
  const at=clock();
  if(expiresAt<=at||row.expires_at<=at)return {state:'expired'};
  const r=await q("UPDATE installations SET endpoint_cipher=?,expires_at=? WHERE id=? AND platform='web' AND credential_hash=? AND endpoint_cipher=? AND expires_at=? AND expires_at>? AND (?=1 OR NOT EXISTS(SELECT 1 FROM notification_deliveries d WHERE d.installation_id=installations.id AND d.state='dispatching' AND d.dispatch_until>?)) RETURNING expires_at",encrypted,expiresAt,id,row.credential_hash,row.endpoint_cipher,row.expires_at,at,same?1:0,at).all();
  if(r.success!==true||!Array.isArray(r.results)||r.results.length>1)throw Error('renewal transaction');
  return r.results.length?{state:'renewed',expiresAt:r.results[0].expires_at}:{state:'retry'};
 }
 return Object.freeze({renew});
}
export {createSubscriptionRenewal};
