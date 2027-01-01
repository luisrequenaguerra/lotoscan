// LAB ONLY. Atomic daily reservation of ESTIMATED resource costs, not
// Cloudflare's live billing counter. Never treat a successful reservation
// as proof that an invocation fits platform limits. No refunds or retry.
import {limits} from './compact-daily-budget.mjs';
const schema=`CREATE TABLE lab_quota_day(
 day TEXT PRIMARY KEY,
 writes INTEGER NOT NULL CHECK(writes>=0),
 reads INTEGER NOT NULL CHECK(reads>=0),
 queue_ops INTEGER NOT NULL CHECK(queue_ops>=0)
) WITHOUT ROWID;`;
const fields=['writes','reads','queueOps'];
function values(obj,max){
 if(!obj||Object.keys(obj).sort().join(',')!=='queueOps,reads,writes'||fields.some(k=>!Number.isSafeInteger(obj[k])||obj[k]<0||obj[k]>max[k]))throw Error('quota input');
 return fields.map(k=>obj[k]);
}
function createQuotaGate({db,nowSeconds,budget}){
 // Require explicit daily allocations; reserve part of the shared account
 // for other services. Caller must include expected index/retry/guard cost.
 const [w,r,q]=values(budget,limits);
 if(w<1||r<1||q<1)throw Error('quota budget');
 async function reserve(cost){
  const [cw,cr,cq]=values(cost,limits);
  if(cw<1||cr<1)throw Error('quota cost'); // includes ledger overhead
  const t=nowSeconds();
  if(!Number.isSafeInteger(t)||t<=0||t>253402300799)throw Error('quota clock');
  const day=new Date(t*1000).toISOString().slice(0,10);
  if(cw>w||cr>r||cq>q)return {state:'deferred',day};
  // SQLite serializes writes. Condition applies to both first reservation
  // and update; never read then write a separately calculated balance.
  try{
   const result=await db.prepare(`INSERT INTO lab_quota_day(day,writes,reads,queue_ops)
    VALUES(?,?,?,?) ON CONFLICT(day) DO UPDATE SET
    writes=writes+excluded.writes,reads=reads+excluded.reads,queue_ops=queue_ops+excluded.queue_ops
    WHERE writes+excluded.writes<=? AND reads+excluded.reads<=? AND queue_ops+excluded.queue_ops<=?
    RETURNING writes,reads,queue_ops`).bind(day,cw,cr,cq,w,r,q).all();
   if(result?.success!==true||!Array.isArray(result.results)||result.results.length>1)return {state:'unknown',day};
   if(!result.results.length)return {state:'deferred',day};
   const row=result.results[0];
   if(!Number.isSafeInteger(row.writes)||!Number.isSafeInteger(row.reads)||!Number.isSafeInteger(row.queue_ops)||row.writes<cw||row.reads<cr||row.queue_ops<cq||row.writes>w||row.reads>r||row.queue_ops>q)return {state:'unknown',day};
   return {state:'reserved',day,used:{writes:row.writes,reads:row.reads,queueOps:row.queue_ops}};
  }catch{return {state:'unknown',day}}
 }
 return Object.freeze({reserve});
}
export {schema,createQuotaGate};
