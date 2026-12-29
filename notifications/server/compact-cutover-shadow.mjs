// One-device shadow rehearsal. No dispatcher is attached to these rows.
// Every relevant source mutation invalidates the slot transactionally.
import {publicationClear} from './delivery-fence.mjs';
function createCompactShadow({db,plan,nowSeconds,randomToken}){
 const all=async(s,...a)=>{const r=await db.prepare(s).bind(...a).all();if(r.success!==true||!Array.isArray(r.results))throw Error('shadow storage');return r.results};
 const clock=()=>{const t=nowSeconds();if(!Number.isSafeInteger(t)||t<1||t>Number.MAX_SAFE_INTEGER-600)throw Error('clock');return t};
 async function discard(token){await all("DELETE FROM compact_cutover_shadow WHERE slot=1 AND token=? RETURNING slot",token)}
 async function stage(owner,revision){
  if(typeof owner!=='string'||!/^[a-f0-9]{32}$/.test(owner)||!Number.isSafeInteger(revision)||revision<1)throw Error('shadow identity');
  const t=clock(),token=randomToken();
  if(typeof token!=='string'||!/^[a-f0-9]{32}$/.test(token))throw Error('shadow token');
  await all('DELETE FROM compact_cutover_shadow WHERE expires_at<=? RETURNING slot',t);
  const start=await all("INSERT INTO compact_cutover_shadow(slot,installation_id,token,revision,expires_at,state) SELECT 1,id,?,?,?,'building' FROM installations WHERE id=? AND platform='web' AND expires_at>? AND "+publicationClear+" ON CONFLICT DO NOTHING RETURNING slot",token,revision,t+600,owner,t);
  if(start.length!==1)return {state:'unavailable',authorized:false};
  try{
   const p=await plan.prepare(owner,revision);
   if(p.state!=='prepared'||!p.compact.length){await discard(token);return {state:p.state==='stale'?'stale':'legacy',authorized:false}}
   const payload=JSON.stringify(p.compact),after=clock(),expiry=Math.min(t+600,...p.compact.map(g=>g.expiresAt));
   // D1 bound parameter size and pilot TTL. Never truncate.
   if(new TextEncoder().encode(payload).length>60000||after>=expiry){await discard(token);return {state:'legacy',authorized:false}}
   const saved=await all("UPDATE compact_cutover_shadow SET state='ready',payload=?,expires_at=? WHERE slot=1 AND token=? AND installation_id=? AND state='building' AND expires_at>? AND "+publicationClear+" RETURNING slot",payload,expiry,token,owner,after);
   return {state:saved.length===1?'ready':'stale',groups:saved.length===1?p.compact.length:0,authorized:false};
  }catch{await discard(token);return {state:'failed',authorized:false}}
 }
 // Rollback is a discard, not restoration of old receipts. No second sender.
 async function rollback(){await all('DELETE FROM compact_cutover_shadow WHERE slot=1 RETURNING slot');return {state:'discarded',authorized:false}}
 return Object.freeze({stage,rollback});
}
export {createCompactShadow};
