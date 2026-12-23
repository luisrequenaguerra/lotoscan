// Recovery never dispatches the live V2 motor or contacts SELAE.
// Separate durable gate: at most 4 Git-only refreshes per UTC day,
// at least 20 minutes apart, at most twice for an unchanged snapshot.
const SHA=/^[a-f0-9]{40}$/;
const URL="https://api.github.com/repos/luisrequenaguerra/lotoscan/actions/workflows/sincronizar-plan-v2.yml/dispatches";
export function v2RefreshOrder(r,enabled){
  const p=r?.refresh;
  if(enabled!=="1"||r?.scope!=="v2"||r.action!=="review"||r.dispatch!==false||
     !["source_changed","stale_plan"].includes(r.reason)||!p||!SHA.test(p.head)||!SHA.test(p.source)||
     !Number.isSafeInteger(p.generated)||p.generated<0||
     r.reason==="source_changed"&&p.head===p.source)return null;
  return {head:p.head,source:p.source,generated:p.generated,reason:r.reason};
}
export async function executeV2PlanRefresh(storage,token,order,enabled,clock,fetcher,revalidate){
  if(enabled!=="1"||!token||!order)return {state:"disabled_or_invalid"};
  const current=v2RefreshOrder(await revalidate(),enabled);
  if(!current||JSON.stringify(current)!==JSON.stringify(order))return {state:"changed_before_reservation"};
  const now=clock(),day=Math.floor(now/86400000);
  if(!Number.isSafeInteger(now)||now<current.generated*1000)return {state:"invalid_clock"};
  const key=[current.head,current.source,current.generated].join(":");
  const sql=storage.sql;
  sql.exec("CREATE TABLE IF NOT EXISTS v2_refresh_meta (id INTEGER PRIMARY KEY, day INTEGER NOT NULL, count INTEGER NOT NULL, last INTEGER NOT NULL)");
  sql.exec("CREATE TABLE IF NOT EXISTS v2_refresh_keys (id TEXT PRIMARY KEY, attempts INTEGER NOT NULL, at INTEGER NOT NULL)");
  const claim=storage.transactionSync(()=>{
    const m=sql.exec("SELECT day,count,last FROM v2_refresh_meta WHERE id=1").toArray()[0];
    if(m&&(now<m.last||day<m.day))return "clock_regression";
    if(m&&now-m.last<1200000)return "cooldown";
    const count=m?.day===day?m.count:0;
    if(count>=4)return "daily_cap";
    sql.exec("DELETE FROM v2_refresh_keys WHERE at<?",now-7*86400000);
    const previous=sql.exec("SELECT attempts,at FROM v2_refresh_keys WHERE id=?",key).toArray()[0];
    if(previous&&previous.attempts>=2)return "already_attempted";
    sql.exec("INSERT OR REPLACE INTO v2_refresh_keys(id,attempts,at) VALUES (?,?,?)",key,(previous?.attempts??0)+1,now);
    sql.exec("INSERT OR REPLACE INTO v2_refresh_meta(id,day,count,last) VALUES (1,?,?,?)",day,count+1,now);
    return "reserved";
  });
  if(claim!=="reserved")return {state:claim};
  await storage.sync();
  const latest=v2RefreshOrder(await revalidate(),enabled);
  if(!latest||JSON.stringify(latest)!==JSON.stringify(current))return {state:"changed_after_reservation"};
  const sent=clock();
  if(sent<now||sent-now>=300000)return {state:"reservation_expired"};
  try{
    const response=await fetcher(URL,{method:"POST",redirect:"manual",headers:{Accept:"application/vnd.github+json","User-Agent":"lotoscan-v2-plan-recovery",Authorization:"Bearer "+token,"Content-Type":"application/json","X-GitHub-Api-Version":"2022-11-28"},body:JSON.stringify({ref:"main"})});
    const status=response.status;
    if(response.body)await response.body.cancel();
    return {state:status===204||status===200?"accepted":"http_review",httpStatus:status};
  }catch{return {state:"uncertain"};}
}
