// Independent invitation administration core. Not exposed by the Worker yet.
import {admissionDigest} from './enrollment.mjs';
const guard="EXISTS(SELECT 1 FROM notification_production_guard WHERE id=1 AND environment='lotoscan-notifications-production-v1')";
export function createInvitationAdmin({db,maxDevices=10,webcrypto=crypto,nowSeconds=()=>Math.floor(Date.now()/1000)}){
 if(!Number.isInteger(maxDevices)||maxDevices<1||maxDevices>1000)throw Error('invalid capacity');
 const q=(sql,...args)=>db.prepare(sql).bind(...args);
 const now=()=>{const t=nowSeconds();if(!Number.isSafeInteger(t)||t<0||t>Number.MAX_SAFE_INTEGER-86400)throw Error('clock');return t};
 async function rows(stmt){const r=await stmt.all();if(r.success!==true||!Array.isArray(r.results))throw Error('database');return r.results}
 async function status(){
  const t=now();
  const r=await q("SELECT (SELECT count(*) FROM installations) AS devices,(SELECT count(*) FROM enrollment_admissions WHERE consumed_id IS NULL AND expires_at>?) AS pending,(SELECT count(*) FROM enrollment_admissions WHERE consumed_id IS NOT NULL) AS used,(SELECT count(*) FROM enrollment_admissions WHERE consumed_id IS NULL AND expires_at<=?) AS expired WHERE "+guard,t,t).first();
  if(!r)throw Error('production guard');
  return {...r,maxDevices,available:Math.max(0,maxDevices-r.devices-r.pending)};
 }
 async function issue(hours=6){
  if(![1,6,24].includes(hours))throw Error('invalid duration');
  const code=Array.from(webcrypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
  const hash=await admissionDigest(webcrypto,code),t=now();
  const r=await rows(q("INSERT INTO enrollment_admissions(invite_hash,expires_at) SELECT ?,? WHERE "+guard+" AND (SELECT count(*) FROM installations)+(SELECT count(*) FROM enrollment_admissions WHERE consumed_id IS NULL AND expires_at>?)<? ON CONFLICT DO NOTHING RETURNING expires_at",hash,t+hours*3600,t,maxDevices));
  return r.length===1?{state:'invited',code,expiresAt:r[0].expires_at}:{state:'unavailable'};
 }
 async function pending(){
  return rows(q("SELECT invite_hash AS id,expires_at AS expiresAt FROM enrollment_admissions WHERE consumed_id IS NULL AND expires_at>? AND "+guard+" ORDER BY expires_at",now()));
 }
 async function cancel(id){
  if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))throw Error('invalid id');
  const r=await rows(q("DELETE FROM enrollment_admissions WHERE invite_hash=? AND consumed_id IS NULL AND expires_at>? AND "+guard+" RETURNING invite_hash",id,now()));
  return {state:r.length===1?'cancelled':'unavailable'};
 }
 return Object.freeze({status,issue,pending,cancel});
}
