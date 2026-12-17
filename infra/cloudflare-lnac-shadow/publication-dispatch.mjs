// Bounded internal dispatch, opt-in and off in the deployed configuration.
// A confirmed GitHub response is acceptance of an order, not completed work.
import {observeScheduledPublication,publicationWindowOpen} from './publication-observation-adapter.mjs';
const sha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const URL='https://api.github.com/repos/luisrequenaguerra/lotoscan/actions/workflows/notifications-cloudflare-publication.yml/dispatches';
const cooldown=600000,cap=12,dayMs=86400000;
function validOrder(o,now){
 return o&&Object.keys(o).sort().join(',')==='checkpoint,head,release,runId,slot'&&sha(o.head)&&sha(o.checkpoint)&&sha(o.release)&&o.release!==o.checkpoint&&Number.isSafeInteger(o.runId)&&o.runId>0&&Number.isSafeInteger(now)&&Number.isSafeInteger(o.slot)&&o.slot>0&&o.slot%600000===0&&o.slot<=now+60000&&now-o.slot<=300000;
}
function makePublicationOrder(result,head,slot,now){
 const o={checkpoint:result?.checkpoint,head,release:result?.release,runId:result?.runId,slot};
 return result?.state==='candidate'&&validOrder(o,now)?o:null;
}
async function revalidatePublication(order,env,{clock=()=>Date.now(),fetcher=(url,init)=>globalThis.fetch(url,init)}={}){
 if(!publicationWindowOpen(clock())||!publicationWindowOpen(order.slot))return {state:'disabled'};
 return observeScheduledPublication({cron:'*/5 * * * *',scheduledTime:order.slot},env,order.head,{nowMs:clock,fetcher});
}
async function executePublicationDispatch(storage,token,order,enabled,clock,fetcher,revalidate){
 if(enabled!=='1'||typeof token!=='string'||!token)return {state:'disabled'};
 if(!validOrder(order,clock()))return {state:'invalid_order'};
 let current;
 try{current=await revalidate(order)}catch{return {state:'revalidation_unavailable'}}
 const now=clock();
 if(!validOrder(order,now)||current?.state!=='candidate'||current.release!==order.release||current.checkpoint!==order.checkpoint||current.runId!==order.runId)return {state:'changed_before_reservation'};
 const sql=storage.sql,day=Math.floor(now/dayMs);
 sql.exec("CREATE TABLE IF NOT EXISTS notification_publication_orders (release TEXT PRIMARY KEY, checkpoint TEXT NOT NULL, at INTEGER NOT NULL, state TEXT NOT NULL, http_status INTEGER)");
 sql.exec("CREATE TABLE IF NOT EXISTS notification_publication_meta (id INTEGER PRIMARY KEY CHECK(id=1), day INTEGER NOT NULL, count INTEGER NOT NULL, last INTEGER NOT NULL, release TEXT NOT NULL, checkpoint TEXT NOT NULL, state TEXT NOT NULL)");
 const claim=storage.transactionSync(()=>{
  const meta=sql.exec("SELECT day,count,last,release,checkpoint,state FROM notification_publication_meta WHERE id=1").toArray()[0];
  if(meta&&(now<meta.last||day<meta.day))return {state:'clock_regression'};
  // No second dispatch while the previous outcome is ambiguous, or the
  // attested checkpoint has not moved. A successful recovery can unblock it.
  if(meta&&meta.checkpoint===order.checkpoint&&['reserved','uncertain','http_review','accepted'].includes(meta.state))return {state:'awaiting_checkpoint'};
  if(meta&&now-meta.last<cooldown)return {state:'cooldown'};
  if(sql.exec("SELECT release FROM notification_publication_orders WHERE release=?",order.release).toArray().length)return {state:'already_attempted'};
  const count=meta?.day===day?meta.count:0;
  if(count>=cap)return {state:'daily_cap'};
  sql.exec("INSERT INTO notification_publication_orders(release,checkpoint,at,state) VALUES (?,?,?,'reserved')",order.release,order.checkpoint,now);
  sql.exec("INSERT OR REPLACE INTO notification_publication_meta(id,day,count,last,release,checkpoint,state) VALUES (1,?,?,?,?,?,'reserved')",day,count+1,now,order.release,order.checkpoint);
  return {state:'reserved'};
 });
 if(claim.state!=='reserved')return claim;
 await storage.sync();
 const settle=async (state,httpStatus=null)=>{
  storage.transactionSync(()=>{
   sql.exec("UPDATE notification_publication_orders SET state=?,http_status=? WHERE release=? AND state='reserved'",state,httpStatus,order.release);
   sql.exec("UPDATE notification_publication_meta SET state=? WHERE id=1 AND release=? AND state='reserved'",state,order.release);
  });
  await storage.sync();
  return httpStatus===null?{state}:{state,httpStatus};
 };
 const at=clock();
 if(at<now||!validOrder(order,at))return settle('expired');
 // The workflow resolves and attests the newest published release itself;
 // no caller-specified code ref, result, URL, or credentials in its inputs.
 let status;
 try{
  const response=await fetcher(URL,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(8000),headers:{Accept:'application/vnd.github+json','User-Agent':'LotoScan-publication-dispatch',Authorization:'Bearer '+token,'Content-Type':'application/json','X-GitHub-Api-Version':'2022-11-28'},body:JSON.stringify({ref:'main'})});
  status=response.status;
  try{await response.body?.cancel()}catch{}
 }catch{return settle('uncertain')}
 return settle(status===204||status===200?'accepted':'http_review',status);
}
export {makePublicationOrder,executePublicationDispatch,revalidatePublication};
