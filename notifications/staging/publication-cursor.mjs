// Internal read-only publication cursor. No receipt data, credentials, or writes.
const sha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const sql=`SELECT c.release AS checkpoint,b.release AS active,
 CASE WHEN b.release IS NULL THEN 1 ELSE EXISTS(
  SELECT 1 FROM publication_attestations x WHERE x.release=b.release AND x.base_release=b.base_release
  AND x.events_json=b.events_json AND x.blocked_json=b.blocked_json AND b.base_release=c.release
 ) END AS active_ok
 FROM publication_checkpoint c
 JOIN publication_batches p ON p.release=c.release AND p.state='done' AND p.superseded_by IS NULL
 JOIN publication_attestations a ON a.release=p.release AND a.base_release=p.base_release
 AND a.events_json=p.events_json AND a.blocked_json=p.blocked_json
 LEFT JOIN publication_batches b ON b.state='active' AND b.superseded_by IS NULL
 WHERE c.id=1 AND EXISTS(SELECT 1 FROM notification_test_guard WHERE id=1 AND environment='lotoscan-notifications-staging-v1')`;
function createPublicationCursor({nowMs=()=>Date.now()}={}){
 async function observe(scheduledTime,env){
  if(env?.LOTOSCAN_ENV!=='notifications-staging-v1'||env.PUBLICATION_PILOT_MODE!=='attested-general-staging'||env.PUBLICATION_INTAKE_ENABLED!=='1'||env.PUBLICATION_RECOVERY_SOURCE!=='binding'||env.PUBLICATION_CURSOR_ENABLED!=='1')return {state:'disabled'};
  const now=nowMs();
  if(!Number.isSafeInteger(now)||!Number.isSafeInteger(scheduledTime)||scheduledTime<=0||scheduledTime%600000!==0||scheduledTime>now+60000||now-scheduledTime>300000)return {state:'invalid_slot'};
  try{
   const row=await env.NOTIFICATIONS_DB.prepare(sql).first();
   if(!row||!sha(row.checkpoint)||!(row.active===null||sha(row.active)&&row.active!==row.checkpoint)||row.active_ok!==1)return {state:'unavailable'};
   return {state:'ready',checkpoint:row.checkpoint,active:row.active};
  }catch{return {state:'unavailable'}}
 }
 return Object.freeze({observe});
}
export {createPublicationCursor};
