// Independent horse-program scheduler. Reuses existing cron and durable object.
// Only GitHub dispatches; the receiver owns calendar, shared HTTP budget and cache.
const madrid=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Madrid",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const URL="https://api.github.com/repos/luisrequenaguerra/lotoscan/actions/workflows/hipica-programa-piloto.yml/dispatches";
export function horseProgramOrder(enabled,now){
 if(enabled!=="1"||!Number.isSafeInteger(now)||now<0||now>8640000000000000)return null;
 const p=Object.fromEntries(madrid.formatToParts(new Date(now)).map(x=>[x.type,x.value]));
 const minute=Number(p.hour)*60+Number(p.minute);
 const start=[495,675,855].find(m=>minute>=m&&minute<m+90);
 if(start===undefined)return null;
 return {slot:p.year+"-"+p.month+"-"+p.day+"T"+String(Math.floor(start/60)).padStart(2,"0")+":15"};
}
export async function executeHorseProgram(storage,token,order,enabled,clock,fetcher){
 const now=clock(),current=horseProgramOrder(enabled,now);
 if(!token||!current||order?.slot!==current.slot)return {state:"disabled_or_invalid"};
 const sql=storage.sql;
 sql.exec("CREATE TABLE IF NOT EXISTS horse_program_dispatch (id INTEGER PRIMARY KEY, slot TEXT NOT NULL, at INTEGER NOT NULL, state TEXT NOT NULL, http_status INTEGER)");
 const claim=storage.transactionSync(()=>{
  const previous=sql.exec("SELECT slot,at,state FROM horse_program_dispatch WHERE id=1").toArray()[0];
  if(previous&&(previous.slot>current.slot||previous.at>now))return "clock_regression";
  if(previous?.slot===current.slot)return "already_attempted";
  sql.exec("INSERT OR REPLACE INTO horse_program_dispatch(id,slot,at,state) VALUES (1,?,?,?)",current.slot,now,"reserved");
  return "reserved";
 });
 if(claim!=="reserved")return {state:claim};
 await storage.sync();
 const after=clock(),still=horseProgramOrder(enabled,after);
 if(after<now||after-now>=300000||still?.slot!==current.slot){
  sql.exec("UPDATE horse_program_dispatch SET state=?,http_status=? WHERE id=1","expired",null);
  await storage.sync();return {state:"reservation_expired"};
 }
 let result;
 try{
  const response=await fetcher(URL,{method:"POST",redirect:"manual",
    headers:{Accept:"application/vnd.github+json","User-Agent":"lotoscan-horse-program",Authorization:"Bearer "+token,"Content-Type":"application/json","X-GitHub-Api-Version":"2022-11-28"},
    body:JSON.stringify({ref:"main",inputs:{cloudflare_slot:current.slot}})});
  const status=response.status;
  if(response.body)await response.body.cancel();
  result={state:status===204||status===200?"accepted":"http_review",httpStatus:status};
 }catch{result={state:"uncertain"};}
 sql.exec("UPDATE horse_program_dispatch SET state=?,http_status=? WHERE id=1",result.state,result.httpStatus??null);
 await storage.sync();return {...result,slot:current.slot};
}
export function scheduleHorseProgram(event,env,ctx,{clock=Date.now,report=()=>{}}={}){
 const now=clock(),order=horseProgramOrder(env.HORSE_PROGRAM_ENABLED,now);
 if(!order||event?.cron!=="*/5 * * * *"||!Number.isSafeInteger(event.scheduledTime)||event.scheduledTime>now||now-event.scheduledTime>=300000)return false;
 ctx.waitUntil((async()=>{
  try{
   const gate=env.DISPATCH_PROBE_GATE.get(env.DISPATCH_PROBE_GATE.idFromName("horse-program-production-v1"));
   const response=await gate.fetch("https://probe.invalid/horse-program",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(order)});
   report(await response.json());
  }catch{report({state:"gate_unavailable"});}
 })());
 return true;
}
