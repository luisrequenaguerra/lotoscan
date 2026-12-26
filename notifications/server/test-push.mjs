// Temporary, authenticated, self-only diagnostic. No retries or notice records.
import {sendTestPush} from './web-push.mjs';
function createTestPush({db,auth,cipher,validateSubscription,pushDeps,nowSeconds,enabled=false,send=sendTestPush}){
 const q=(sql,...args)=>db.prepare(sql).bind(...args);
 const guard="EXISTS(SELECT 1 FROM notification_production_guard WHERE id=1 AND environment='lotoscan-notifications-production-v1')";
 async function request({installationId:id,token,subscription}={}){
  if(!enabled)return {state:'unavailable'};
  const row=await q("SELECT id,credential_hash,endpoint_cipher,expires_at FROM installations WHERE id=? AND platform='web' AND "+guard,id).first();
  if(!await auth.verify(row,id,token,nowSeconds()))return {state:'unauthorized'};
  let clean;try{clean=await validateSubscription(subscription)}catch{return {state:'subscription_changed'};}
  const stored=await cipher.open(row.endpoint_cipher,{installationId:id,purpose:'endpoint'});
  if(JSON.stringify(stored)!==JSON.stringify(clean))return {state:'subscription_changed'};
  const t=nowSeconds(),day=Math.floor(t/86400);
  const fence="EXISTS(SELECT 1 FROM installations WHERE id=? AND platform='web' AND credential_hash=? AND endpoint_cipher=? AND expires_at>?) AND "+guard;
  const args=()=>[id,row.credential_hash,row.endpoint_cipher,nowSeconds()];
  const reservation=await q("INSERT INTO notification_test_limits(installation_id,day,attempts,last_at) SELECT ?,?,1,? WHERE "+fence+" ON CONFLICT(installation_id) DO UPDATE SET day=excluded.day,attempts=CASE WHEN notification_test_limits.day=excluded.day THEN notification_test_limits.attempts+1 ELSE 1 END,last_at=excluded.last_at WHERE notification_test_limits.last_at<=excluded.last_at-60 AND (notification_test_limits.day<excluded.day OR (notification_test_limits.day=excluded.day AND notification_test_limits.attempts<3)) RETURNING attempts",id,day,t,...args()).first();
  if(!reservation)return {state:'limited'};
  const beforeSend=async()=>!!await q("SELECT 1 AS ok WHERE "+fence,...args()).first();
  const result=await send({...pushDeps,beforeSend},stored);
  return {state:result.outcome,status:result.status??null};
 }
 return Object.freeze({request});
}
export {createTestPush};
