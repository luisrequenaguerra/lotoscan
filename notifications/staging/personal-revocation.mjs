// Internal opt-out. Revoke even an expired credential if its digest matches.
// A missing installation is already revoked; never re-enroll here.
function createPersonalRevocation({db,auth}){
 const validId=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
 const validToken=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
 async function revoke({installationId:id,token}={}){
  if(!validId(id)||!validToken(token))return 'unauthorized';
  const row=await db.prepare(`SELECT g.environment,i.id,i.credential_hash,i.expires_at
   FROM notification_test_guard g LEFT JOIN installations i ON i.id=? AND i.platform='web'
   WHERE g.id=1`).bind(id).first();
  if(row?.environment!=='lotoscan-notifications-staging-v1')return 'unavailable';
  if(row.id===null)return 'revoked';
  // Clock zero deliberately authenticates expired registrations for deletion
  // only. No expired credential may register, renew or receive notices.
  if(!await auth.verify(row,id,token,0))return 'unauthorized';
  const out=await db.prepare(`DELETE FROM installations WHERE id=? AND platform='web' AND credential_hash=?
   AND EXISTS(SELECT 1 FROM notification_test_guard WHERE id=1 AND environment='lotoscan-notifications-staging-v1') RETURNING id`).bind(id,row.credential_hash).all();
  if(out.success!==true||!Array.isArray(out.results)||out.results.length>1)throw Error('revocation transaction');
  return out.results.length===1?'revoked':'retry';
 }
 return Object.freeze({revoke});
}
export {createPersonalRevocation};
