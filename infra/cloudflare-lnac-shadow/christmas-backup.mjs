// Optional backup for 22 Dec 2026 only. Existing GitHub cron stays untouched.
const API="https://api.github.com/repos/luisrequenaguerra/lotoscan";
const WORKFLOW=API+"/actions/workflows/433212242";
const SLOTS=["12:20","12:50","13:20","13:50","14:20","14:50","15:20","15:50","16:20","16:50","17:00"].map(t=>"2026-12-22T"+t+":00Z");
const FIVE=300000, RECENT=20*60000;
// Four read-only preflight slots, one each day before the draw.
const PREFLIGHT=[18,19,20,21].map(d=>Date.parse(`2026-12-${d}T12:20:00Z`));
export function preflightAt(now){
 return Number.isSafeInteger(now)&&PREFLIGHT.some(t=>now>=t&&now-t<FIVE);
}
export function orderAt(now){
 if(!Number.isSafeInteger(now))return null;
 const slot=SLOTS.find(s=>now>=Date.parse(s)&&now-Date.parse(s)<FIVE);
 return slot?{slot}:null;
}
export function activityDecision(data,now){
 if(!Array.isArray(data?.workflow_runs)||!Number.isSafeInteger(data.total_count)||data.total_count<0||data.workflow_runs.length>100||data.workflow_runs.length!==Math.min(data.total_count,100))return "review_runs";
 let oldest=Infinity;
 for(const r of data.workflow_runs){
  const created=Date.parse(r?.created_at);
  if(!Number.isFinite(created)||created>now+60000||typeof r.status!=="string")return "review_runs";
  oldest=Math.min(oldest,created);
  if(r.status!=="completed")return "active_run";
  if(now-created<RECENT)return "recent_run";
 }
 if(data.total_count>data.workflow_runs.length&&oldest>now-RECENT)return "review_runs";
 return "candidate";
}
function headers(token,accept="application/vnd.github+json"){
 return {Accept:accept,Authorization:"Bearer "+token,"User-Agent":"lotoscan-christmas-backup","X-GitHub-Api-Version":"2022-11-28"};
}
export async function inspectChristmas(fetcher,token,now){
 if(!token)return "missing_read_token";
 try{
  const m=await fetcher(API+"/contents/resultados/lnac/manifest.json?ref=main",{headers:headers(token,"application/vnd.github.raw+json"),redirect:"manual"});
  if(m.status!==200)return "review_manifest";
  const data=await m.json();
  if(!Array.isArray(data?.draws)||data.draws.some(x=>typeof x?.date!=="string"||typeof x?.file!=="string"))return "review_manifest";
  if(data.draws.some(x=>x.date==="2026-12-22"))return "existing_publication";
  const r=await fetcher(WORKFLOW+"/runs?branch=main&per_page=100",{headers:headers(token),redirect:"manual"});
  if(r.status!==200)return "review_runs";
  return activityDecision(await r.json(),now);
 }catch{return "read_error";}
}
export async function executeChristmasBackup(storage,env,order,clock,fetcher){
 const mode=env.NAVIDAD_BACKUP_MODE, now=clock(),current=orderAt(now);
 if(!["observe","dispatch"].includes(mode)||!current||order?.slot!==current.slot)return {state:"disabled_or_invalid"};
 const decision=await inspectChristmas(fetcher,env.GITHUB_READ_TOKEN,now);
 if(decision!=="candidate"||mode==="observe")return {state:mode==="observe"&&decision==="candidate"?"would_dispatch":decision,slot:current.slot};
 if(!env.GITHUB_DISPATCH_TOKEN)return {state:"missing_dispatch_token"};
 const sql=storage.sql;
 sql.exec("CREATE TABLE IF NOT EXISTS christmas_backup (slot TEXT PRIMARY KEY, at INTEGER NOT NULL, state TEXT NOT NULL)");
 const claim=storage.transactionSync(()=>{
  const prior=sql.exec("SELECT slot,at,state FROM christmas_backup ORDER BY at DESC LIMIT 1").toArray()[0];
  if(prior&&prior.at>now)return "clock_regression";
  if(prior&&["reserved","uncertain","http_review"].includes(prior.state))return "review_required";
  if(sql.exec("SELECT slot FROM christmas_backup WHERE slot=?",current.slot).toArray().length)return "already_attempted";
  sql.exec("INSERT INTO christmas_backup(slot,at,state) VALUES (?,?,?)",current.slot,now,"reserved");
  return "reserved";
 });
 if(claim!=="reserved")return {state:claim};
 await storage.sync();
 let state="expired";
 const after=clock();
 if(after>=now&&orderAt(after)?.slot===current.slot){
  // Read again after the durable claim: no POST on recent run or publication.
  const second=await inspectChristmas(fetcher,env.GITHUB_READ_TOKEN,after);
  if(second!=="candidate")state=second;
  else if(orderAt(clock())?.slot===current.slot){
   try{
    const r=await fetcher(WORKFLOW+"/dispatches",{method:"POST",redirect:"manual",headers:{...headers(env.GITHUB_DISPATCH_TOKEN),"Content-Type":"application/json"},body:JSON.stringify({ref:"main",inputs:{cloudflare_slot:current.slot}})});
    state=[200,204].includes(r.status)?"accepted":"http_review";
    if(r.body)await r.body.cancel();
   }catch{state="uncertain";}
  }
 }
 sql.exec("UPDATE christmas_backup SET state=? WHERE slot=?",state,current.slot);
 await storage.sync();
 return {state,slot:current.slot};
}
export function scheduleChristmasBackup(event,env,ctx,{clock=Date.now,report=()=>{}}={}){
 if(!["observe","dispatch"].includes(env.NAVIDAD_BACKUP_MODE)||event?.cron!=="*/5 * * * *")return false;
 const now=clock(),order=orderAt(now),preflight=preflightAt(now);
 if((!order&&!preflight)||typeof ctx?.waitUntil!=="function")return false;
 const raw=event.scheduledTime;
 if(!Number.isSafeInteger(raw)||raw<=0)return false;
 const stamp=raw<100000000000?raw*1000:raw;
 if(stamp>now+60000||now-stamp>=FIVE)return false;
 if(preflight){
  if(!preflightAt(stamp)||Math.floor(stamp/FIVE)!==Math.floor(now/FIVE))return false;
  ctx.waitUntil(inspectChristmas(globalThis.fetch,env.GITHUB_READ_TOKEN,now).then(state=>report({state,preflight:true,dispatch:false})));
  return true;
 }
 if(orderAt(stamp)?.slot!==order.slot)return false;
 ctx.waitUntil((async()=>{
  try{
   const gate=env.DISPATCH_PROBE_GATE.get(env.DISPATCH_PROBE_GATE.idFromName("christmas-backup-2026"));
   const r=await gate.fetch("https://probe.invalid/christmas-backup",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(order)});
   report(await r.json());
  }catch{report({state:"gate_unavailable"});}
 })());
 return true;
}
