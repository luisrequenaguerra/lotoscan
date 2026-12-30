// Opt-in recurring ordinary LNAC scheduler. Madrid wall time; no SELAE calls.
const API="https://api.github.com/repos/luisrequenaguerra/lotoscan";
const WORKFLOW=API+"/actions/workflows/actualizar-lnac-ordinaria.yml";
const FIVE=300000, RECENT=20*60000, SHA=/^[a-f0-9]{40}$/;
const madrid=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Madrid",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23",weekday:"short",timeZoneName:"longOffset"});
// Three cron ticks per slot, starting immediately. Runner still enforces <20 minutes.
export function ordinarySlot(now){
 if(!Number.isSafeInteger(now))return null;
 const t=new Date(now);
 if(!Number.isFinite(t.getTime()))return null;
 const p=Object.fromEntries(madrid.formatToParts(t).map(x=>[x.type,x.value]));
 const h=Number(p.hour),m=Number(p.minute);
 const offset=p.timeZoneName?.replace("GMT","");
 if(!/^[+-]\d{2}:\d{2}$/.test(offset))return null;
 let mins=[];
 if(p.weekday==="Thu"&&(h===22||h===23))mins=[0,30];
 const earlyDate=p.year==="2026"&&p.month==="12"&&p.day==="31";
 if(earlyDate&&h===20)mins=[30];
 if(earlyDate&&h===21)mins=[0,30];
 if(p.weekday==="Fri"&&(h===0||h===2))mins=[0];
 if(p.weekday==="Sat"&&(h===14||h===15))mins=[0,30];
 if(p.weekday==="Sat"&&(h===16||h===18))mins=[0];
 const minute=mins.find(v=>m>=v&&m<v+15);
 if(minute===undefined)return null;
 const localDay=p.year+"-"+p.month+"-"+p.day;
 const slot=localDay+"T"+p.hour+":"+String(minute).padStart(2,"0")+":00"+offset;
 const elapsed=now-Date.parse(slot);
 if(!(elapsed>=0&&elapsed<900000))return null;
 const day=p.weekday==="Fri"?new Date(Date.parse(localDay+"T00:00:00Z")-86400000).toISOString().slice(0,10):localDay;
 return {slot,day};
}
export function pilotSlot(now){return ordinarySlot(now)?.slot??null;}
function headers(token,accept="application/vnd.github+json"){
 return {Accept:accept,Authorization:"Bearer "+token,"User-Agent":"lotoscan-ordinary-pilot","X-GitHub-Api-Version":"2022-11-28"};
}
export function activityDecision(data,now){
 if(!Array.isArray(data?.workflow_runs)||!Number.isSafeInteger(data.total_count)||data.total_count<0||data.workflow_runs.length!==Math.min(data.total_count,100))return "review_runs";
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
// Mirror the runner's read-only budget precheck. No reservation or HTTP to SELAE.
export function budgetDecision(state,nowMs){
 const now=nowMs/1000, stamp=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0;
 if(!stamp(now)||!state||!stamp(state.last)||!stamp(state.until))return "review_http";
 const ledger=Object.hasOwn(state,"reservations_v2")?state.reservations_v2:[];
 if(!Array.isArray(ledger)||ledger.some((t,i)=>!stamp(t)||(i>0&&t<ledger[i-1]))||
    (ledger.length&&ledger.at(-1)>state.last))return "review_http";
 if(now<state.until||now<state.last)return "http_deferred";
 if(state.last&&now-state.last<3600&&!Object.hasOwn(state,"reservations_v2"))return "http_deferred";
 if(state.last>(ledger.at(-1)??0)&&now-state.last<3600)return "http_deferred";
 const remaining=Math.max(0,9-ledger.filter(t=>now-t<3600).length);
 if(remaining<4)return "http_deferred";
 if(state.last&&now-state.last<300)return "recent_shared_http";
 return "candidate";
}
export async function inspectOrdinary(fetcher,token,now){
 const target=ordinarySlot(now);
 if(!target||!token)return {state:"disabled_or_invalid"};
 const {slot,day}=target;
 try{
  const get=async(url,accept)=>{
   const r=await fetcher(url,{headers:headers(token,accept),redirect:"manual"});
   if(r.status!==200)throw Error("read_error");
   return r.json();
  };
  const branch=await get(API+"/git/ref/heads/main");
  const source=branch?.object?.sha;
  if(typeof source!=="string"||!SHA.test(source))return {state:"review_source"};
  const read=path=>get(API+"/contents/"+path+"?ref="+source,"application/vnd.github.raw+json");
  const manifest=await read("resultados/lnac/manifest.json");
  if(!Array.isArray(manifest?.draws)||manifest.draws.some(x=>typeof x?.date!=="string"||typeof x?.file!=="string"))return {state:"review_manifest"};
  if(manifest.draws.some(x=>x.date===day))return {state:"existing_publication"};
  const calendar=await read("datos/lotoscan/lnac/calendario.json");
  if(!calendar?.draws||typeof calendar.draws!=="object"||Array.isArray(calendar.draws))return {state:"review_calendar"};
  const rows=Object.values(calendar.draws).filter(r=>r?.date===day);
  if(rows.length===0)return {state:"unknown_calendar"};
  if(rows.length===1&&["extraordinario","navidad"].includes(rows[0].kind))return {state:"other_game_cycle"};
  if(rows.length!==1||rows[0].kind!=="ordinario"||!/^\d{10}$/.test(String(rows[0].id))||rows[0].status==="publicado")return {state:"review_identity"};
  const id=String(rows[0].id);
  if(day==="2026-12-31"&&slot.slice(11,16)<"22:00"&&slot.slice(0,10)===day&&
     (id!=="1333309105"||rows[0].source_time!=="2026-12-31T19:00:00.000Z"||rows[0].attempt_reference!==rows[0].source_time))return {state:"early_reference_changed"};
  const budget=budgetDecision(await read("datos/lotoscan/control_http/estado.json"),now);
  if(budget!=="candidate")return {state:budget};
  const runs=await get(WORKFLOW+"/runs?branch=main&per_page=100");
  const state=activityDecision(runs,now);
  if(state!=="candidate")return {state};
  const key=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([day,id,slot])))),x=>x.toString(16).padStart(2,"0")).join("");
  return {state,order:{source,slot,day,key}};
 }catch{return {state:"read_error"};}
}
export async function executeOrdinaryPilot(storage,env,order,clock,fetcher){
 const mode=env.LNAC_ORDINARY_RECURRING_MODE, now=clock(), slot=pilotSlot(now);
 if(!["observe","dispatch"].includes(mode)||!slot||order?.slot!==slot)return {state:"disabled_or_invalid"};
 const first=await inspectOrdinary(fetcher,env.GITHUB_READ_TOKEN,now);
 if(first.state!=="candidate")return {state:first.state,slot};
 if(mode==="observe")return {state:"would_dispatch",slot};
 if(!env.GITHUB_DISPATCH_TOKEN)return {state:"missing_dispatch_token"};
 const sql=storage.sql;
 sql.exec("CREATE TABLE IF NOT EXISTS ordinary_pilot (slot TEXT PRIMARY KEY, at INTEGER NOT NULL, state TEXT NOT NULL)");
 const claim=storage.transactionSync(()=>{
  const prior=sql.exec("SELECT slot,at,state FROM ordinary_pilot ORDER BY at DESC LIMIT 1").toArray()[0];
  if(prior&&prior.at>now)return "clock_regression";
  if(prior&&["reserved","uncertain","http_review"].includes(prior.state))return "review_required";
  if(sql.exec("SELECT slot FROM ordinary_pilot WHERE slot=?",slot).toArray().length)return "already_attempted";
  sql.exec("INSERT INTO ordinary_pilot(slot,at,state) VALUES (?,?,?)",slot,now,"reserved");
  return "reserved";
 });
 if(claim!=="reserved")return {state:claim,slot};
 await storage.sync();
 let state="expired";
 const after=clock();
 if(after>=now&&pilotSlot(after)===slot){
  const second=await inspectOrdinary(fetcher,env.GITHUB_READ_TOKEN,after);
  if(second.state!=="candidate")state=second.state;
  else if(JSON.stringify(second.order)!==JSON.stringify(first.order))state="changed_before_dispatch";
  else if(pilotSlot(clock())===slot){
   try{
    const r=await fetcher(WORKFLOW+"/dispatches",{method:"POST",redirect:"manual",headers:{...headers(env.GITHUB_DISPATCH_TOKEN),"Content-Type":"application/json"},body:JSON.stringify({ref:"main",inputs:{fecha:first.order.day,solo_lectura:false,cloudflare_source:first.order.source,cloudflare_slot:slot,cloudflare_key:first.order.key}})});
    state=[200,204].includes(r.status)?"accepted":"http_review";
    if(r.body)await r.body.cancel();
   }catch{state="uncertain";}
  }
 }
 sql.exec("UPDATE ordinary_pilot SET state=? WHERE slot=?",state,slot);
 await storage.sync();
 return {state,slot};
}
export function scheduleOrdinaryPilot(event,env,ctx,{clock=Date.now,report=()=>{}}={}){
 if(!["observe","dispatch"].includes(env.LNAC_ORDINARY_RECURRING_MODE)||event?.cron!=="*/5 * * * *")return false;
 const now=clock(),target=ordinarySlot(now),slot=target?.slot,raw=event.scheduledTime;
 if(!slot||!Number.isSafeInteger(raw)||raw<=0||typeof ctx?.waitUntil!=="function")return false;
 const stamp=raw<100000000000?raw*1000:raw;
 if(stamp>now+60000||now-stamp>=FIVE||pilotSlot(stamp)!==slot)return false;
 ctx.waitUntil((async()=>{
  try{
   const gate=env.DISPATCH_PROBE_GATE.get(env.DISPATCH_PROBE_GATE.idFromName("ordinary-recurring-"+target.day));
   const r=await gate.fetch("https://probe.invalid/ordinary-pilot",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({slot})});
   report(await r.json());
  }catch{report({state:"gate_unavailable"});}
 })());
 return true;
}
