// Separate durable production ledger. Retry only after a new observation
// of the unchanged checkpoint, with a one-hour cooldown and daily cap.
import {makePublicationOrder} from './publication-dispatch.mjs';
const url='https://api.github.com/repos/luisrequenaguerra/lotoscan/actions/workflows/notifications-cloudflare-publication.yml/dispatches';
const dayMs=86400000;
function valid(o,now){
 return o&&Object.keys(o).sort().join(',')==='checkpoint,head,release,runId,slot'&&makePublicationOrder({state:'candidate',checkpoint:o.checkpoint,release:o.release,runId:o.runId},o.head,o.slot,now)!==null;
}
async function executeProductionDispatch(storage,token,order,enabled,clock,fetcher,revalidate){
 if(enabled!=='1'||typeof token!=='string'||!token)return {state:'disabled'};
 if(!valid(order,clock()))return {state:'invalid_order'};
 let current;
 try{current=await revalidate(order)}catch{return {state:'revalidation_unavailable'}}
 const now=clock();
 if(!valid(order,now)||current?.state!=='candidate'||current.release!==order.release||current.checkpoint!==order.checkpoint||current.runId!==order.runId)return {state:'changed_before_reservation'};
 const sql=storage.sql,day=Math.floor(now/dayMs);
 sql.exec("CREATE TABLE IF NOT EXISTS notification_production_dispatch (id INTEGER PRIMARY KEY CHECK(id=1),day INTEGER NOT NULL,count INTEGER NOT NULL,last INTEGER NOT NULL,slot INTEGER NOT NULL,checkpoint TEXT NOT NULL,release TEXT NOT NULL,state TEXT NOT NULL)");
 const claim=storage.transactionSync(()=>{
  const m=sql.exec("SELECT * FROM notification_production_dispatch WHERE id=1").toArray()[0];
  if(m&&(now<m.last||day<m.day||order.slot<m.slot))return {state:'clock_regression'};
  if(m&&order.slot===m.slot)return {state:'duplicate_slot'};
  if(m&&now-m.last<(m.checkpoint===order.checkpoint?3600000:600000))return {state:'cooldown'};
  const count=m?.day===day?m.count:0;
  if(count>=12)return {state:'daily_cap'};
  sql.exec("INSERT OR REPLACE INTO notification_production_dispatch VALUES(1,?,?,?,?,?,?,'reserved')",day,count+1,now,order.slot,order.checkpoint,order.release);
  return {state:'reserved'};
 });
 if(claim.state!=='reserved')return claim;
 await storage.sync();
 const settle=async(state,httpStatus=null)=>{
  storage.transactionSync(()=>sql.exec("UPDATE notification_production_dispatch SET state=? WHERE id=1 AND slot=? AND state='reserved'",state,order.slot));
  await storage.sync();
  return httpStatus===null?{state}:{state,httpStatus};
 };
 if(clock()<now||!valid(order,clock()))return settle('expired');
 try{
  const r=await fetcher(url,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(8000),headers:{Accept:'application/vnd.github+json','User-Agent':'LotoScan-production-publication-dispatch',Authorization:'Bearer '+token,'Content-Type':'application/json','X-GitHub-Api-Version':'2022-11-28'},body:JSON.stringify({ref:'main'})});
  const status=r.status;try{await r.body?.cancel()}catch{}
  return settle(status===204||status===200?'accepted':'http_review',status);
 }catch{return settle('uncertain')}
}
export {executeProductionDispatch};
