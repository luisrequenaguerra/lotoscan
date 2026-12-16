// One bounded daily calendar activation, using the existing durable-object class.
// No SELAE requests, no additional cron, no public route, no immediate retry.
const clockMadrid=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Madrid",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const URL="https://api.github.com/repos/luisrequenaguerra/lotoscan/actions/workflows/calendario-deportivo-v2.yml/dispatches";
export function sportsCalendarOrder(enabled,now){
 if(enabled!=="1"||!Number.isSafeInteger(now)||now<0||now>8640000000000000)return null;
 const p=Object.fromEntries(clockMadrid.formatToParts(new Date(now)).map(x=>[x.type,x.value]));
 const minute=Number(p.hour)*60+Number(p.minute);
 if(minute<8*60+15||minute>=9*60)return null;
 return {day:p.year+"-"+p.month+"-"+p.day};
}
export async function executeSportsCalendar(storage,token,order,enabled,clock,fetcher){
 const now=clock(),current=sportsCalendarOrder(enabled,now);
 if(!token||!current||order?.day!==current.day)return {state:"disabled_or_invalid"};
 const sql=storage.sql;
 sql.exec("CREATE TABLE IF NOT EXISTS sports_calendar_dispatch (id INTEGER PRIMARY KEY, day TEXT NOT NULL, at INTEGER NOT NULL, state TEXT NOT NULL, http_status INTEGER)");
 const claim=storage.transactionSync(()=>{
  const previous=sql.exec("SELECT day,at,state FROM sports_calendar_dispatch WHERE id=1").toArray()[0];
  if(previous&&(previous.day>current.day||previous.at>now))return "clock_regression";
  if(previous?.day===current.day)return "already_attempted";
  sql.exec("INSERT OR REPLACE INTO sports_calendar_dispatch(id,day,at,state) VALUES (1,?,?,?)",current.day,now,"reserved");
  return "reserved";
 });
 if(claim!=="reserved")return {state:claim};
 await storage.sync();
 const after=clock(),still=sportsCalendarOrder(enabled,after);
 if(after<now||after-now>=300000||still?.day!==current.day){
  sql.exec("UPDATE sports_calendar_dispatch SET state=?,http_status=? WHERE id=1","expired",null);
  await storage.sync();return {state:"reservation_expired"};
 }
 let result;
 try{
  const response=await fetcher(URL,{method:"POST",redirect:"manual",
   headers:{Accept:"application/vnd.github+json","User-Agent":"lotoscan-sports-calendar",Authorization:"Bearer "+token,"Content-Type":"application/json","X-GitHub-Api-Version":"2022-11-28"},
   body:JSON.stringify({ref:"main",inputs:{cloudflare_day:current.day}})});
  const status=response.status;
  if(response.body)await response.body.cancel();
  result={state:status===204||status===200?"accepted":"http_review",httpStatus:status};
 }catch{result={state:"uncertain"};}
 sql.exec("UPDATE sports_calendar_dispatch SET state=?,http_status=? WHERE id=1",result.state,result.httpStatus??null);
 await storage.sync();
 return {...result,day:current.day};
}
export function scheduleSportsCalendar(env,ctx,{clock=Date.now,report=()=>{}}={}){
 const order=sportsCalendarOrder(env.SPORTS_CALENDAR_ENABLED,clock());
 if(!order)return false;
 ctx.waitUntil((async()=>{
  try{
   const gate=env.DISPATCH_PROBE_GATE.get(env.DISPATCH_PROBE_GATE.idFromName("sports-calendar-production"));
   const response=await gate.fetch("https://probe.invalid/sports-calendar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(order)});
   report(await response.json());
  }catch{report({state:"gate_unavailable"});}
 })());
 return true;
}
