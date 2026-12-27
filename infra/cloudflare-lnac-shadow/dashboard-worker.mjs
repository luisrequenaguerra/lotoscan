import {executeHorseProgram,scheduleHorseProgram} from './horse-program-adapter.mjs';
import {executeOrdinaryPilot,scheduleOrdinaryPilot} from './ordinary-pilot.mjs';
import {executeChristmasBackup,scheduleChristmasBackup} from './christmas-backup.mjs';
import {startProductionCycle,revalidateProduction} from './production-notification-adapter.mjs';
import {executeProductionDispatch} from './production-publication-dispatch.mjs';
import {executeSportsCalendar,scheduleSportsCalendar} from './sports-calendar-adapter.mjs';
import {v2RefreshOrder,executeV2PlanRefresh} from './v2-plan-recovery.mjs';
// LotoScan: observación y piloto acotado de entrada. Nunca consulta SELAE directamente.
const STEP = 300;
const HORIZON = 26 * 3600;
const REASONS = new Set(['planner','recover','uncertain','unsupported_near','recovery_review']);
const planReview = reason => ({decision:'review',reasons:[reason],dispatch:false});

export function decide(plan, now) {
  if (!Number.isSafeInteger(now) || !plan || plan.schema !== 1 ||
      plan.mode !== 'shadow_only' || plan.scope !== 'lnac_extraordinarios' ||
      plan.step !== STEP || !/^[a-f0-9]{40}$/.test(plan.source) ||
      ![plan.generated,plan.starts,plan.expires].every(Number.isSafeInteger) ||
      plan.starts % STEP !== 0 || plan.generated < plan.starts ||
      plan.generated >= plan.starts + STEP || plan.expires !== plan.starts + HORIZON ||
      !Array.isArray(plan.intervals) || plan.intervals.length > HORIZON / STEP)
    return planReview('invalid_plan');
  if (now < plan.generated || now >= plan.expires) return planReview('stale_plan');
  let previous = plan.starts, active = [];
  for (const i of plan.intervals) {
    if (!i || !Number.isSafeInteger(i.start) || !Number.isSafeInteger(i.end) ||
        i.start % STEP !== 0 || i.end % STEP !== 0 || i.start < previous ||
        i.end <= i.start || i.end > plan.expires || !Array.isArray(i.reasons) ||
        !i.reasons.length || i.reasons.length > REASONS.size ||
        new Set(i.reasons).size !== i.reasons.length ||
        i.reasons.some(r => !REASONS.has(r))) return planReview('invalid_interval');
    previous = i.end;
    if (i.start <= now && now < i.end) active = i.reasons;
  }
  const action = active.includes('planner') || active.includes('recover');
  const attention = active.some(r => ['uncertain','unsupported_near','recovery_review'].includes(r));
  return {decision:attention?'review':action?'would_wake':'idle',
          reasons:active, knownWork:action, source:plan.source, dispatch:false};
}

const API="https://api.github.com/repos/luisrequenaguerra/lotoscan";
const SIDE_REF="lotoscan-plan-lnac-sombra";
const SHA=/^[a-f0-9]{40}$/;
const KEY=/^[a-f0-9]{64}$/;
const review=(reason,base)=>({action:"review",reason,base,keys:[],dispatch:false});
function validBasis(b){
  return b && typeof b==="object" && !Array.isArray(b) &&
    Object.keys(b).length===3 && ["state","history","code"].every(k=>typeof b[k]==="string"&&SHA.test(b[k]));
}
function sameBasis(a,b){
  return validBasis(a)&&validBasis(b)&&["state","history","code"].every(k=>a[k]===b[k]);
}
export function synchronizedDecision(plan, head, now, basis=null){
  if(typeof head!=="string"||!SHA.test(head)||
     (plan?.source!==head&&!sameBasis(plan?.basis,basis)))
    return review("source_changed");

  const base=decide(plan,now);
  if(base.decision==="review")return review("planner_review",base);
  if(base.decision==="idle")return {action:"idle",base,keys:[],dispatch:false,...(plan.source!==head?{observedSource:head}:{})};
  const keys=plan.intervals.find(i=>i.start<=now&&now<i.end)?.keys;
  if(!Array.isArray(keys)||!keys.length||keys.length>32||
     new Set(keys).size!==keys.length||keys.some(k=>typeof k!=="string"||!KEY.test(k)))
    return review("missing_or_invalid_keys",base);
  return {action:"candidate",base,keys,source:head,dispatch:false};
}
export async function readBasis(get,head){
  const tree=async sha=>{
    if(!SHA.test(sha))throw Error("invalid_tree_sha");
    const result=await get(API+"/git/trees/"+sha);
    if(result.truncated!==false||!Array.isArray(result.tree))throw Error("invalid_tree");
    return result.tree;
  };
  const entry=(items,path)=>{
    const matches=items.filter(x=>x.path===path);
    if(matches.length!==1||matches[0].type!=="tree"||matches[0].mode!=="040000"||!SHA.test(matches[0].sha))
      throw Error("missing_tree");
    return matches[0].sha;
  };
  const root=await tree(head), data=await tree(entry(root,"datos"));
  const app=await tree(entry(data,"lotoscan")), history=await tree(entry(root,"resultados"));
  return {state:entry(app,"lnac"),history:entry(history,"lnac"),code:entry(root,"scripts")};
}
// V2 observation only. The LNAC dispatch functions never consume these results.
const V2_SIDE="lotoscan-plan-v2-sombra";
const V2_BASIS=["code","history","interface","calendar","pending","legacy","http"];
const V2_GAMES=new Set(["BONO","LAPR","EMIL","EDMS","ELGR","LAQU","QGOL","LOTU","QUPL"]);
function validV2Basis(b){
  return b&&typeof b==="object"&&!Array.isArray(b)&&Object.keys(b).length===V2_BASIS.length&&V2_BASIS.every(k=>typeof b[k]==="string"&&SHA.test(b[k]));
}
function validDate(s){
  if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const t=Date.parse(s+"T00:00:00Z");
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s;
}
// Additive horse lane, not another cron or another SELAE budget.
// Existing V2, LNAC, Christmas and notification decisions are unchanged.
const HORSE_BASIS=["datos/lotoscan/hipica","datos/lotoscan/fuentes_hipicas.json","resultados/hipica-complementaria.json"];
function validHorseBasis(b){
  return b&&typeof b==="object"&&!Array.isArray(b)&&Object.keys(b).length===HORSE_BASIS.length&&HORSE_BASIS.every(k=>typeof b[k]==="string"&&SHA.test(b[k]));
}
function horseDecision(p,head,now,proof){
  if(now<Date.parse("2026-12-23T00:00:00+01:00")/1000||!validHorseBasis(p.horse_basis)||
     p.source!==head&&(!validHorseBasis(proof)||!HORSE_BASIS.every(k=>proof[k]===p.horse_basis[k]))||
     !Array.isArray(p.horse_intervals)||p.horse_intervals.length>HORIZON/STEP)return null;
  let previous=p.starts,active=null;
  for(const i of p.horse_intervals){
    if(!i||i.lane!=="horse"||![i.start,i.end].every(Number.isSafeInteger)||i.start%STEP||i.end%STEP||
       i.start<previous||i.end<=i.start||i.end>p.expires||!Number.isSafeInteger(i.deferred)||i.deferred<0||
       !Array.isArray(i.targets)||i.targets.length<1||i.targets.length>2)return null;
    const keys=new Set(),draws=new Set();
    for(const t of i.targets){
      if(!t||!["LOTU","QUPL"].includes(t.game)||!validDate(t.date)||t.date<"2026-12-23"||
         typeof t.key!=="string"||!KEY.test(t.key)||keys.has(t.key)||draws.has(t.game+":"+t.date))return null;
      keys.add(t.key);draws.add(t.game+":"+t.date);
    }
    previous=i.end;
    if(i.start<=now&&now<i.end)active=i;
  }
  return active?{scope:"v2",action:"candidate",source:head,observedSource:p.source,generated:p.generated,
    expires:p.expires,dispatch:false,lane:"horse",targets:active.targets,deferred:active.deferred}:null;
}
function forV2Lane(r,lane){return lane==="horse"?(r?.lane==="horse"?r:r?.horseCandidate):r;}

export function decideV2(p,head,now,basis=null,horseProof=null){
  const reject=reason=>({action:"review",reason,scope:"v2",dispatch:false});
  if(!p||p.schema!==1||p.mode!=="shadow_only"||p.scope!=="v2"||
     p.dispatch!==false||p.real_http!==0||typeof p.source!=="string"||!SHA.test(p.source)||
     !validV2Basis(p.basis)||p.step!==STEP||
     ![p.generated,p.starts,p.expires,now].every(Number.isSafeInteger)||
     p.starts%STEP!==0||p.generated<p.starts||p.generated>=p.starts+STEP||
     p.expires!==p.starts+HORIZON||!Array.isArray(p.intervals)||p.intervals.length>HORIZON/STEP)
    return reject("invalid_plan");
  // A stale snapshot never authorizes a provider call. It can only request
  // a fresh Git-only snapshot, through a separate bounded durable gate.
  const refresh=reason=>({...reject(reason),refresh:{head,source:p.source,generated:p.generated}});
  if(typeof head!=="string"||!SHA.test(head))return reject("source_changed");
  if(now<p.generated)return reject("stale_plan");
  if(now>=p.expires)return refresh("stale_plan");
  if(p.source!==head){
    if(!validV2Basis(basis))return reject("source_changed");
    if(!V2_BASIS.every(k=>basis[k]===p.basis[k]))return refresh("source_changed");
  }
  let previous=p.starts,active=null;
  for(const i of p.intervals){
    if(!i||![i.start,i.end].every(Number.isSafeInteger)||i.start%STEP!==0||i.end%STEP!==0||
       i.start<previous||i.end<=i.start||i.end>p.expires||!["general","sports"].includes(i.lane)||
       !Number.isSafeInteger(i.deferred)||i.deferred<0||
       !Array.isArray(i.targets)||i.targets.length<1||i.targets.length>9)
      return reject("invalid_interval");
    const keys=new Set(),draws=new Set();
    for(const t of i.targets){
      if(!t||!V2_GAMES.has(t.game)||!validDate(t.date)||typeof t.key!=="string"||!KEY.test(t.key)||
         keys.has(t.key)||draws.has(t.game+":"+t.date)||
         (i.lane==="sports"&&!["LAQU","QGOL"].includes(t.game)))return reject("invalid_target");
      keys.add(t.key);draws.add(t.game+":"+t.date);
    }
    previous=i.end;
    if(i.start<=now&&now<i.end)active=i;
  }
  const h=horseDecision(p,head,now,horseProof);
  if(h&&(!active||active.targets.every(t=>["LOTU","QUPL"].includes(t.game))))return h;
  return {scope:"v2",action:active?"candidate":"idle",source:head,observedSource:p.source,
    generated:p.generated,expires:p.expires,dispatch:false,
    ...(active?{lane:active.lane,targets:active.targets,deferred:active.deferred}:{}),...(h?{horseCandidate:h}:{})};
}
export async function readV2Basis(get,head,horseProof=null){
  const tree=async sha=>{
    if(typeof sha!=="string"||!SHA.test(sha))throw Error("invalid_tree_sha");
    const r=await get(API+"/git/trees/"+sha);
    if(r.truncated!==false||!Array.isArray(r.tree))throw Error("invalid_tree");
    return r.tree;
  };
  const entry=(items,path,type)=>{
    const matches=items.filter(x=>x.path===path);
    const mode=type==="tree"?"040000":"100644";
    if(matches.length!==1||matches[0].type!==type||matches[0].mode!==mode||
       typeof matches[0].sha!=="string"||!SHA.test(matches[0].sha))throw Error("missing_tree_entry");
    return matches[0].sha;
  };
  const root=await tree(head),data=await tree(entry(root,"datos","tree"));
  const app=await tree(entry(data,"lotoscan","tree"));
  const results=await tree(entry(root,"resultados","tree"));
  const control=await tree(entry(app,"control_http","tree"));
  if(horseProof){
    try{
      horseProof[HORSE_BASIS[0]]=entry(app,"hipica","tree");
      horseProof[HORSE_BASIS[1]]=entry(app,"fuentes_hipicas.json","blob");
      horseProof[HORSE_BASIS[2]]=entry(results,"hipica-complementaria.json","blob");
    }catch{/* Horse proof unavailable; preserve normal V2. */}
  }
  return {code:entry(root,"scripts","tree"),history:entry(app,"historico_oficial","tree"),
    interface:entry(results,"selae-interfaz.json","blob"),calendar:entry(app,"calendario_variable.json","blob"),
    pending:entry(app,"sondeo_pendientes_v2.json","blob"),legacy:entry(app,"sondeo_pendientes.json","blob"),
    http:entry(control,"estado.json","blob")};
}
export async function readV2Synchronized(fetcher,token,now){
  // Separate result type and scope; always read-only.
  return readSynchronized(fetcher,token,now,"v2");
}

export async function readSynchronized(fetcher, token, now, scope="lnac",onHead=()=>{}){
  const v2=scope==="v2";
  if(!token)return review("missing_read_token");
  const headers={Accept:"application/vnd.github+json","User-Agent":"lotoscan-shadow",
    Authorization:"Bearer "+token,"X-GitHub-Api-Version":"2022-11-28"};
  let stage="plan", phase="fetch", httpStatus;
  async function get(url,raw=false){
    phase="fetch"; httpStatus=undefined;
    const res=await fetcher(url,{method:"GET",cache:"no-store",
      headers:{...headers,...(raw?{Accept:"application/vnd.github.raw+json"}:{})},redirect:"manual"});
    httpStatus=res.status;
    phase="response";
    // Never follow redirects: manual is supported by this Workers compatibility date.
    if(res.status>=300&&res.status<400)throw Error("redirect_refused");
    if(!res.ok||!res.body)throw Error("HTTP response");
    phase="body";
    const reader=res.body.getReader(), chunks=[];
    let size=0;
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>(v2&&stage==="plan"?131072:32768)){await reader.cancel();throw Error("oversize");}
      chunks.push(value);
    }
    const bytes=new Uint8Array(size);
    let at=0;
    for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.byteLength;}
    phase="decode";
    return JSON.parse(new TextDecoder("utf-8",{fatal:true,ignoreBOM:false}).decode(bytes));
  }
  try{
    const plan=await get(API+"/contents/plan.json?ref="+(v2?V2_SIDE:SIDE_REF),true);
    stage="head";
    const head=await get(API+"/git/ref/heads/main");
    phase="validate";
    if(head.ref!=="refs/heads/main"||head.object?.type!=="commit")return review("invalid_head");
    const sha=head.object.sha;
    // Read-only notification observer reuses this validated head; never lets
    // a diagnostic failure change the established lottery planning path.
    if(typeof sha==="string"&&SHA.test(sha)){try{onHead(sha)}catch{}}
    let basis=null,horseProof=null;
    if(plan?.source!==sha&&(v2?validV2Basis(plan?.basis):validBasis(plan?.basis))&&typeof sha==="string"&&SHA.test(sha)){
      stage="basis";
      if(v2){horseProof={};basis=await readV2Basis(get,sha,horseProof);}
      else basis=await readBasis(get,sha);
    }
    return v2?decideV2(plan,sha,now,basis,horseProof):synchronizedDecision(plan,sha,now,basis);
  }catch(error){
    // Log only bounded diagnostic categories; never headers, bodies, or exception messages.
    const message=typeof error?.message==="string"?error.message:"";
    const kind=message==="redirect_refused"?"redirect_refused":
      /illegal invocation/i.test(message)?"illegal_invocation":
      /unsupported cache mode/i.test(message)?"unsupported_cache_mode":
      error instanceof SyntaxError?"invalid_json":error instanceof TypeError?"type_error":"other";
    return {...review("sync_unavailable"),diagnostic:{stage,phase,kind,
      ...(Number.isInteger(httpStatus)?{httpStatus}:{})}};
  }
}
// Temporary, isolated simulation; no real fetch, no writes, no dispatch.
export async function simulateDecisions(){
  const source="a".repeat(40), key="b".repeat(64), start=1800000000;
  const empty={schema:1,mode:"shadow_only",scope:"lnac_extraordinarios",generated:start,starts:start,
    expires:start+HORIZON,source,step:STEP,intervals:[]};
  const active=(reasons,keys=[key])=>({...empty,intervals:[{start:start+STEP,end:start+2*STEP,reasons,keys}]});
  const cases=[
    ["before_window",active(["planner"]),source,start,"idle",null],
    ["due",active(["planner"]),source,start+STEP,"candidate",null],
    ["after_window",active(["planner"]),source,start+2*STEP,"idle",null],
    ["recovery_due",active(["recover"]),source,start+STEP,"candidate",null],
    ["unknown_model",active(["unsupported_near"]),source,start+STEP,"review","planner_review"],
    ["stale",empty,source,empty.expires,"review","planner_review"],
    ["changed_source",empty,"c".repeat(40),start,"review","source_changed"],
    ["invalid_key",active(["planner"],[]),source,start+STEP,"review","missing_or_invalid_keys"],
    ["network_failure",empty,source,start,"review","sync_unavailable"]
  ];
  const checks=[];
  for(const [name,plan,head,now,expected,reason] of cases){
    let calls=0;
    const mock=async(url,options)=>{
      calls++;
      if(options.method!=="GET"||options.redirect!=="manual")throw Error("unexpected request");
      if(name==="network_failure")throw new TypeError("synthetic network failure");
      if(url===API+"/contents/plan.json?ref="+SIDE_REF)return new Response(JSON.stringify(plan));
      if(url===API+"/git/ref/heads/main")return new Response(JSON.stringify({ref:"refs/heads/main",object:{type:"commit",sha:head}}));
      throw Error("unexpected URL");
    };
    const r=await readSynchronized(mock,"synthetic-only",now);
    checks.push({name,expected,actual:r.action,passed:r.action===expected&&r.dispatch===false&&
      (reason===null||reason===r.reason)&&calls===(name==="network_failure"?1:2)&&
      (expected!=="candidate"||r.keys?.[0]===key)});
  }
  return {simulation:true,passed:checks.filter(c=>c.passed).length,total:checks.length,checks,dispatch:false,externalRequests:0};
}


// Bounded production-entry pilot. Existing scheduled production runner stays enabled.
// A malformed-intent probe proves the real entry rejects work; a single real
// calendar-refresh intent can then be attempted during its known window.
const LIVE_URL=API+"/actions/workflows/actualizar-lnac-extraordinarios.yml/dispatches";
const ENTRY_PROBE_START=Date.parse("2026-12-12T10:10:00Z");
const ENTRY_PROBE_END=Date.parse("2026-12-12T11:00:00Z");
const LIVE_START=Date.parse("2026-12-13T09:00:00Z");
const LIVE_END=Date.parse("2026-12-13T11:00:00Z");
const LIVE_KEY="c6a4c4a53b8deea88815571590ff80b5cc9428850a9666665fb0de0e65e530e0";
export function pilotIntent(result,now){
  if(now>=ENTRY_PROBE_START&&now<ENTRY_PROBE_END&&result?.action==="idle"){
    const source=result.observedSource||result.base?.source;
    if(typeof source==="string"&&SHA.test(source))
      return {id:"entry-reject-v1",source,keys:[]};
  }
  if(now>=LIVE_START&&now<LIVE_END&&result?.action==="candidate"&&
      typeof result.source==="string"&&SHA.test(result.source)&&
      Array.isArray(result.keys)&&result.keys.length===1&&result.keys[0]===LIVE_KEY&&
      result.base?.reasons?.length===1&&result.base.reasons[0]==="planner")
    return {id:"calendar-live-v1",source:result.source,keys:[LIVE_KEY]};
  return null;
}
export function validPilot(order,now){
  if(!order||typeof order.source!=="string"||!SHA.test(order.source)||!Array.isArray(order.keys))return false;
  return order.id==="entry-reject-v1"&&now>=ENTRY_PROBE_START&&now<ENTRY_PROBE_END&&order.keys.length===0 ||
    order.id==="calendar-live-v1"&&now>=LIVE_START&&now<LIVE_END&&order.keys.length===1&&order.keys[0]===LIVE_KEY;
}
export async function sendLive(fetcher,token,order){
  try{
    const response=await fetcher(LIVE_URL,{method:"POST",redirect:"manual",
      headers:{Accept:"application/vnd.github+json","User-Agent":"lotoscan-pilot",
        Authorization:"Bearer "+token,"Content-Type":"application/json","X-GitHub-Api-Version":"2022-11-28"},
      body:JSON.stringify({ref:"main",inputs:{refresh:false,cloudflare_source:order.source,cloudflare_keys:JSON.stringify(order.keys)}})});
    const status=response.status;
    if(response.body)await response.body.cancel();
    return {state:status===204||status===200?"accepted":"http_review",httpStatus:status};
  }catch{return {state:"uncertain"};}
}
export async function executePilot(storage,token,order,clock,fetcher){
  if(!validPilot(order,clock()))return {state:"outside_or_invalid"};
  if(!token)return {state:"missing_dispatch_token"};
  const sql=storage.sql;
  sql.exec("CREATE TABLE IF NOT EXISTS entry_pilot (id TEXT PRIMARY KEY, state TEXT NOT NULL, http_status INTEGER)");
  const claim=storage.transactionSync(()=>{
    const previous=sql.exec("SELECT state,http_status FROM entry_pilot WHERE id=?",order.id).toArray()[0];
    if(previous)return {claimed:false,previous};
    sql.exec("INSERT INTO entry_pilot(id,state) VALUES (?,?)",order.id,"reserved");
    return {claimed:true};
  });
  if(!claim.claimed)return {state:"duplicate_blocked",previous:claim.previous.state,httpStatus:claim.previous.http_status};
  await storage.sync();
  if(!validPilot(order,clock()))return {state:"reservation_expired"};
  const r=await sendLive(fetcher,token,order);
  sql.exec("UPDATE entry_pilot SET state=?,http_status=? WHERE id=?",r.state,r.httpStatus??null,order.id);
  await storage.sync();
  return r;
}

// Recurring dispatcher: explicitly OFF until the bounded production pilot is validated.
// Reservations mean attempted dispatch, never completed lottery work.
// Existing GitHub backup must remain active even after this feature is enabled.
const RECURRING_CAP=12, RECURRING_COOLDOWN=30*60*1000, RETAIN=7*86400000;
export function recurringOrder(result,enabled){
  if(enabled!=="1"||result?.action!=="candidate"||
     typeof result.source!=="string"||!SHA.test(result.source)||
     !Array.isArray(result.keys)||result.keys.length<1||result.keys.length>32||
     new Set(result.keys).size!==result.keys.length||
     result.keys.some(k=>typeof k!=="string"||!KEY.test(k))||
     !Array.isArray(result.base?.reasons)||!result.base.reasons.length||
     result.base.reasons.some(r=>r!=="planner"&&r!=="recover"))return null;
  return {source:result.source,keys:[...result.keys].sort()};
}
export async function executeRecurring(storage,token,order,enabled,clock,fetcher,revalidate){
  const valid=recurringOrder({action:"candidate",source:order?.source,keys:order?.keys,base:{reasons:["planner"]}},enabled);
  if(!valid||!token)return {state:"disabled_or_invalid"};
  // Re-read the actual plan immediately before taking a durable reservation.
  const current=recurringOrder(await revalidate(),enabled);
  if(!current||current.source!==valid.source||JSON.stringify(current.keys)!==JSON.stringify(valid.keys))
    return {state:"changed_before_reservation"};
  const now=clock(), day=Math.floor(now/86400000), sql=storage.sql;
  if(!Number.isSafeInteger(now)||now<0)return {state:"invalid_clock"};
  sql.exec("CREATE TABLE IF NOT EXISTS recurring_keys (id TEXT PRIMARY KEY, at INTEGER NOT NULL)");
  sql.exec("CREATE TABLE IF NOT EXISTS recurring_meta (id INTEGER PRIMARY KEY, day INTEGER NOT NULL, count INTEGER NOT NULL, last INTEGER NOT NULL, state TEXT NOT NULL)");
  const claim=storage.transactionSync(()=>{
    const meta=sql.exec("SELECT day,count,last,state FROM recurring_meta WHERE id=1").toArray()[0];
    if(meta&&(now<meta.last||day<meta.day))return {state:"clock_regression"};
    if(meta&&["reserved","uncertain","http_review"].includes(meta.state))return {state:"review_required"};
    if(meta&&now-meta.last<RECURRING_COOLDOWN)return {state:"cooldown"};
    const count=meta?.day===day?meta.count:0;
    if(count>=RECURRING_CAP)return {state:"daily_cap"};
    sql.exec("DELETE FROM recurring_keys WHERE at<?",now-RETAIN);
    const unseen=valid.keys.filter(k=>!sql.exec("SELECT id FROM recurring_keys WHERE id=?",k).toArray().length);
    if(!unseen.length)return {state:"already_attempted"};
    // Reserve all currently advertised keys conservatively. Unfinished work is
    // left to the independent backup, not repeatedly dispatched on ambiguity.
    for(const k of unseen)sql.exec("INSERT INTO recurring_keys(id,at) VALUES (?,?)",k,now);
    sql.exec("INSERT OR REPLACE INTO recurring_meta(id,day,count,last,state) VALUES (1,?,?,?,?)",day,count+1,now,"reserved");
    return {state:"reserved",keys:unseen};
  });
  if(claim.state!=="reserved")return claim;
  await storage.sync();
  const r=await sendLive(fetcher,token,{source:valid.source,keys:claim.keys});
  sql.exec("UPDATE recurring_meta SET state=? WHERE id=1",r.state);
  await storage.sync();
  return {...r,attempted:claim.keys.length};
}

// V2 bounded pilot: one deliberately invalid order, then at most one
// real Bonoloto intent in the existing evening window. No recurring dispatch.
const V2_PILOT_URL=API+"/actions/workflows/sondeo-nocturno-selectivo.yml/dispatches";
const V2_REJECT_START=Date.parse("2026-12-13T10:15:00Z");
const V2_REJECT_END=Date.parse("2026-12-13T11:30:00Z");
const V2_LIVE_START=Date.parse("2026-12-13T20:40:00Z");
const V2_LIVE_END=Date.parse("2026-12-13T21:30:00Z");
export function v2PilotOrder(r,now){
  if(r?.scope!=="v2"||r.dispatch!==false||typeof r.source!=="string"||!SHA.test(r.source))return null;
  if(now>=V2_REJECT_START&&now<V2_REJECT_END&&r.action==="idle")
    return {id:"v2-reject-20261213",source:r.source,keys:[],lane:"general"};
  if(now>=V2_LIVE_START&&now<V2_LIVE_END&&r.action==="candidate"&&r.lane==="general"){
    const matches=r.targets?.filter(t=>t.game==="BONO"&&t.date==="2026-12-13")||[];
    if(matches.length===1&&typeof matches[0].key==="string"&&KEY.test(matches[0].key))
      return {id:"v2-bono-20261213",source:r.source,keys:[matches[0].key],lane:"general"};
  }
  return null;
}
export async function executeV2Pilot(storage,token,order,clock,fetcher,revalidate){
  if(!token||!order)return {state:"disabled_or_invalid"};
  const current=v2PilotOrder(await revalidate(),clock());
  const equal=(a,b)=>a&&b&&a.id===b.id&&a.source===b.source&&a.lane===b.lane&&JSON.stringify(a.keys)===JSON.stringify(b.keys);
  if(!equal(current,order))return {state:"changed_before_reservation"};
  const sql=storage.sql;
  sql.exec("CREATE TABLE IF NOT EXISTS v2_entry_pilot (id TEXT PRIMARY KEY, state TEXT NOT NULL, http_status INTEGER)");
  const claimed=storage.transactionSync(()=>{
    const existing=sql.exec("SELECT state FROM v2_entry_pilot WHERE id=?",current.id).toArray()[0];
    if(existing)return false;
    sql.exec("INSERT INTO v2_entry_pilot(id,state) VALUES (?,?)",current.id,"reserved");
    return true;
  });
  if(!claimed)return {state:"duplicate_blocked"};
  await storage.sync();
  const now=clock();
  const inWindow=current.id==="v2-reject-20261213"?now>=V2_REJECT_START&&now<V2_REJECT_END:now>=V2_LIVE_START&&now<V2_LIVE_END;
  if(!inWindow)return {state:"reservation_expired"};
  let result;
  try{
    const response=await fetcher(V2_PILOT_URL,{method:"POST",redirect:"manual",
      headers:{Accept:"application/vnd.github+json","User-Agent":"lotoscan-v2-pilot",
        Authorization:"Bearer "+token,"Content-Type":"application/json","X-GitHub-Api-Version":"2022-11-28"},
      body:JSON.stringify({ref:"main",inputs:{forzar:false,solo_lectura:false,solo_plan:false,
        cloudflare_source:current.source,cloudflare_keys:JSON.stringify(current.keys),cloudflare_lane:current.lane}})});
    const status=response.status;
    if(response.body)await response.body.cancel();
    result={state:status===204||status===200?"accepted":"http_review",httpStatus:status};
  }catch{result={state:"uncertain"};}
  sql.exec("UPDATE v2_entry_pilot SET state=?,http_status=? WHERE id=?",result.state,result.httpStatus??null,current.id);
  await storage.sync();
  return result;
}

// V2 recurring production dispatch. Separate durable ledger from LNAC and
// the two historical pilots. GitHub remains the authority for actual work.
// Global dispatch spacing only. Python still enforces 30 minutes per draw
// and its durable shared HTTP budget. A new game need not wait 30 minutes
// after an unrelated game's activation (e.g. BONO 21:50 / LAPR 22:00).
const V2_CAP=18, V2_COOLDOWN=10*60*1000;
const madridClock=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Madrid",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
export function v2RecurringOrder(r,enabled,now){
  if(enabled!=="1"||r?.scope!=="v2"||r.action!=="candidate"||r.dispatch!==false||
     typeof r.source!=="string"||!SHA.test(r.source)||!["general","sports","horse"].includes(r.lane)||
     !Number.isSafeInteger(now)||!Number.isSafeInteger(r.generated)||!Number.isSafeInteger(r.expires)||
     now<r.generated*1000||now>=r.expires*1000||
     !Array.isArray(r.targets)||!r.targets.length||r.targets.length>9)return null;
  const keys=new Set(),draws=new Set();
  for(const t of r.targets){
    if(!t||!V2_GAMES.has(t.game)||!validDate(t.date)||typeof t.key!=="string"||!KEY.test(t.key)||
       keys.has(t.key)||draws.has(t.game+":"+t.date)||
       (r.lane==="sports"&&!["LAQU","QGOL"].includes(t.game))||
       (r.lane==="horse"&&(!["LOTU","QUPL"].includes(t.game)||t.date<"2026-12-23"||now<Date.parse("2026-12-23T00:00:00+01:00"))))return null;
    keys.add(t.key);draws.add(t.game+":"+t.date);
  }
  // Provisional lower bound for today's Bonoloto only: the real 21:40 pilot
  // returned incomplete data. Do not delay older recovery draws or other games.
  // This is a conservative dispatcher filter, not an official publication time.
  const parts=Object.fromEntries(madridClock.formatToParts(new Date(now)).map(p=>[p.type,p.value]));
  const today=parts.year+"-"+parts.month+"-"+parts.day;
  const minute=Number(parts.hour)*60+Number(parts.minute);
  const selected=r.targets.filter(t=>!(t.game==="BONO"&&t.date===today&&minute<21*60+50)).map(t=>t.key).sort();
  if(!selected.length)return null;
  return {source:r.source,lane:r.lane,keys:selected,expires:r.expires};
}
// A dispatch receipt is not a provider receipt. An unchanged intent in a newer
// synchronized plan means its durable last_attempt has not advanced.
export function v2RecoveryEvidence(data,previous,now){
  if(!Array.isArray(data?.workflow_runs)||!Number.isSafeInteger(data.total_count)||data.total_count<0||
     data.workflow_runs.length!==Math.min(data.total_count,100)||!Number.isSafeInteger(now))return false;
  const completed=[];
  for(const r of data.workflow_runs){
    const created=Date.parse(r?.created_at),updated=Date.parse(r?.updated_at);
    if(!Number.isFinite(created)||!Number.isFinite(updated)||created>now+60000||
       updated<created||updated>now+60000||r.status!=="completed")return false;
    if(r.event==="workflow_dispatch"&&["success","failure","cancelled","timed_out"].includes(r.conclusion))
      completed.push(created);
  }
  return previous.every(at=>completed.some(t=>t>=at-60000&&t<=at+300000));
}
export async function readV2RecoveryEvidence(fetcher,token,previous,now){
  if(!token||!previous.length)return false;
  try{
    const r=await fetcher(API+"/actions/workflows/sondeo-nocturno-selectivo.yml/runs?branch=main&per_page=100",
      {headers:{Accept:"application/vnd.github+json","User-Agent":"lotoscan-v2-recovery",Authorization:"Bearer "+token,"X-GitHub-Api-Version":"2022-11-28"},redirect:"manual"});
    return r.status===200&&v2RecoveryEvidence(await r.json(),previous,now);
  }catch{return false;}
}
const V2_RECOVERY_LEASE=20*60*1000;
export async function executeV2Recurring(storage,token,order,enabled,clock,fetcher,revalidate,recover=async()=>false){
  if(enabled!=="1"||!token||!order)return {state:"disabled_or_invalid"};
  const observed=forV2Lane(await revalidate(),order.lane);
  const current=v2RecurringOrder(observed,enabled,clock());
  if(!current||current.source!==order.source||current.lane!==order.lane||
     current.expires!==order.expires||JSON.stringify(current.keys)!==JSON.stringify(order.keys))
    return {state:"changed_before_reservation"};
  const now=clock(), day=Math.floor(now/86400000),sql=storage.sql;
  if(!Number.isSafeInteger(now)||now<0||now>=current.expires*1000)return {state:"expired_or_invalid_clock"};
  sql.exec("CREATE TABLE IF NOT EXISTS v2_recurring_keys (id TEXT PRIMARY KEY, at INTEGER NOT NULL)");
  sql.exec("CREATE TABLE IF NOT EXISTS v2_recurring_meta (id INTEGER PRIMARY KEY, day INTEGER NOT NULL, count INTEGER NOT NULL, last INTEGER NOT NULL, state TEXT NOT NULL)");
  // Existing rows retain their original meaning. Do not clear the old ledger.
  const keyTime=k=>sql.exec("SELECT id,at FROM v2_recurring_keys WHERE id=?",k).toArray()[0]?.at;
  const eligible=new Map();
  for(const k of current.keys){
    const at=keyTime(k);
    if(Number.isSafeInteger(at)&&now-at>=V2_RECOVERY_LEASE&&observed.generated*1000>at)
      eligible.set(k,at);
  }
  let recovered=new Map();
  if(eligible.size){
    const checked=await recover([...new Set(eligible.values())],now);
    if(checked===true){
      const again=forV2Lane(await revalidate(),order.lane);
      const verified=v2RecurringOrder(again,enabled,clock());
      if(verified&&again.generated===observed.generated&&JSON.stringify(verified)===JSON.stringify(current))
        recovered=eligible;
    }
  }
  const claim=storage.transactionSync(()=>{
    const meta=sql.exec("SELECT day,count,last,state FROM v2_recurring_meta WHERE id=1").toArray()[0];
    if(meta&&(now<meta.last||day<meta.day))return {state:"clock_regression"};
    if(meta&&["reserved","uncertain","http_review"].includes(meta.state))return {state:"review_required"};
    if(meta&&now-meta.last<V2_COOLDOWN)return {state:"cooldown"};
    const count=meta?.day===day?meta.count:0;
    if(count>=V2_CAP)return {state:"daily_cap"};
    sql.exec("DELETE FROM v2_recurring_keys WHERE at<?",now-RETAIN);
    const unseen=current.keys.filter(k=>{
      const at=keyTime(k);
      return at===undefined||(recovered.has(k)&&recovered.get(k)===at&&meta?.state==="accepted");
    });
    if(!unseen.length)return {state:"already_attempted"};
    for(const k of unseen)sql.exec("INSERT OR REPLACE INTO v2_recurring_keys(id,at) VALUES (?,?)",k,now);
    sql.exec("INSERT OR REPLACE INTO v2_recurring_meta(id,day,count,last,state) VALUES (1,?,?,?,?)",day,count+1,now,"reserved");
    return {state:"reserved",keys:unseen};
  });
  if(claim.state!=="reserved")return claim;
  await storage.sync();
  // Refuse to send a reservation that aged while being durably committed.
  const sentAt=clock();
  if(sentAt<now||sentAt-now>=STEP*1000||sentAt>=current.expires*1000){
    sql.exec("UPDATE v2_recurring_meta SET state=? WHERE id=1","expired");
    await storage.sync();
    return {state:"reservation_expired"};
  }
  let result;
  try{
    const response=await fetcher(V2_PILOT_URL,{method:"POST",redirect:"manual",
      headers:{Accept:"application/vnd.github+json","User-Agent":"lotoscan-v2-recurring",
        Authorization:"Bearer "+token,"Content-Type":"application/json","X-GitHub-Api-Version":"2022-11-28"},
      body:JSON.stringify({ref:"main",inputs:{forzar:false,solo_lectura:false,solo_plan:false,
        cloudflare_source:current.source,cloudflare_keys:JSON.stringify(claim.keys),cloudflare_lane:current.lane}})});
    const status=response.status;
    if(response.body)await response.body.cancel();
    result={state:status===204||status===200?"accepted":"http_review",httpStatus:status};
  }catch{result={state:"uncertain"};}
  sql.exec("UPDATE v2_recurring_meta SET state=? WHERE id=1",result.state);
  await storage.sync();
  return {...result,attempted:claim.keys.length,lane:current.lane};
}

// One isolated activation, with a durable reservation before any POST.
// No automatic retry: an ambiguous response must be reconciled in GitHub.
const PROBE_ID="cf-probe-5de6c2998ac5db6d5851cd5a6a129807";
const PROBE_START=Date.parse("2026-12-12T08:40:00Z");
const PROBE_END=Date.parse("2026-12-12T09:30:00Z");
const PROBE_URL=API+"/actions/workflows/probar-cloudflare-dispatch.yml/dispatches";
export function probeWindow(now){return now>=PROBE_START&&now<PROBE_END;}
export async function sendProbe(fetcher,token){
  try{
    const response=await fetcher(PROBE_URL,{method:"POST",redirect:"manual",
      headers:{Accept:"application/vnd.github+json","User-Agent":"lotoscan-probe",
        Authorization:"Bearer "+token,"Content-Type":"application/json","X-GitHub-Api-Version":"2022-11-28"},
      body:JSON.stringify({ref:"main",inputs:{probe_id:PROBE_ID}})});
    const status=response.status;
    if(response.body)await response.body.cancel();
    return {state:status===204||status===200?"accepted":"http_review",httpStatus:status};
  }catch{return {state:"uncertain"};}
}
export class DispatchProbeGate {
  constructor(ctx,env){this.storage=ctx.storage;this.env=env;this.sql=ctx.storage.sql;}
  async fetch(request){
    const path=new URL(request.url).pathname;
    if(request.method!=="POST")return new Response("Not found",{status:404});
    if(path==="/entry-pilot"){
      let order;
      try{order=await request.json();}catch{return Response.json({state:"invalid_json"});}
      return Response.json(await executePilot(this.storage,this.env.GITHUB_DISPATCH_TOKEN,order,Date.now,(url,opts)=>globalThis.fetch(url,opts)));
    }
    if(path==="/recurring"){
      let order;
      try{order=await request.json();}catch{return Response.json({state:"invalid_json"});}
      const result=await executeRecurring(this.storage,this.env.GITHUB_DISPATCH_TOKEN,order,this.env.LNAC_RECURRING_ENABLED,Date.now,
        (url,opts)=>globalThis.fetch(url,opts),
        ()=>readSynchronized((url,opts)=>globalThis.fetch(url,opts),this.env.GITHUB_READ_TOKEN,Math.floor(Date.now()/1000)));
      return Response.json(result);
    }
    if(path==="/v2-entry-pilot"){
      let order;
      try{order=await request.json();}catch{return Response.json({state:"invalid_json"});}
      return Response.json(await executeV2Pilot(this.storage,this.env.GITHUB_DISPATCH_TOKEN,order,Date.now,
        (url,opts)=>globalThis.fetch(url,opts),
        ()=>readV2Synchronized((url,opts)=>globalThis.fetch(url,opts),this.env.GITHUB_READ_TOKEN,Math.floor(Date.now()/1000))));
    }
    if(path==="/v2-plan-refresh"){
      let order;try{order=await request.json();}catch{return Response.json({state:"invalid_json"});}
      return Response.json(await executeV2PlanRefresh(this.storage,this.env.GITHUB_DISPATCH_TOKEN,order,this.env.V2_RECURRING_ENABLED,Date.now,
        (url,opts)=>globalThis.fetch(url,opts),
        ()=>readV2Synchronized((url,opts)=>globalThis.fetch(url,opts),this.env.GITHUB_READ_TOKEN,Math.floor(Date.now()/1000))));
    }
    if(path==="/v2-recurring"){
      let order;
      try{order=await request.json();}catch{return Response.json({state:"invalid_json"});}
      return Response.json(await executeV2Recurring(this.storage,this.env.GITHUB_DISPATCH_TOKEN,order,this.env.V2_RECURRING_ENABLED,Date.now,
        (url,opts)=>globalThis.fetch(url,opts),
        ()=>readV2Synchronized((url,opts)=>globalThis.fetch(url,opts),this.env.GITHUB_READ_TOKEN,Math.floor(Date.now()/1000)),
        (previous,now)=>readV2RecoveryEvidence((url,opts)=>globalThis.fetch(url,opts),this.env.GITHUB_READ_TOKEN,previous,now)));
    }
    if(path==="/notification-production-publication"){
      if(this.env.NOTIFICATIONS_PRODUCTION_ENABLED!=="1"||this.env.NOTIFICATIONS_PRODUCTION_DISPATCH_ENABLED!=="1")return Response.json({state:"disabled"});
      let order;try{order=await request.json();}catch{return Response.json({state:"invalid_json"});}
      return Response.json(await executeProductionDispatch(this.storage,this.env.GITHUB_DISPATCH_TOKEN,order,this.env.NOTIFICATIONS_PRODUCTION_DISPATCH_ENABLED,Date.now,(url,opts)=>globalThis.fetch(url,opts),o=>revalidateProduction(o,this.env)));
    }
    if(path==="/ordinary-pilot"){
      let order;try{order=await request.json();}catch{return Response.json({state:"invalid_json"});}
      return Response.json(await executeOrdinaryPilot(this.storage,this.env,order,Date.now,(url,opts)=>globalThis.fetch(url,opts)));
    }
    if(path==="/christmas-backup"){
      let order;try{order=await request.json();}catch{return Response.json({state:"invalid_json"});}
      return Response.json(await executeChristmasBackup(this.storage,this.env,order,Date.now,(url,opts)=>globalThis.fetch(url,opts)));
    }
    if(path==="/horse-program"){
      let order;try{order=await request.json();}catch{return Response.json({state:"invalid_json"});}
      return Response.json(await executeHorseProgram(this.storage,this.env.GITHUB_DISPATCH_TOKEN,order,this.env.HORSE_PROGRAM_ENABLED,Date.now,(url,opts)=>globalThis.fetch(url,opts)));
    }
    if(path==="/sports-calendar"){
      let order;
      try{order=await request.json();}catch{return Response.json({state:"invalid_json"});}
      return Response.json(await executeSportsCalendar(this.storage,this.env.GITHUB_DISPATCH_TOKEN,order,this.env.SPORTS_CALENDAR_ENABLED,Date.now,(url,opts)=>globalThis.fetch(url,opts)));
    }
    if(path!=="/dispatch")return new Response("Not found",{status:404});
    const result=await this.run();
    return Response.json({probeId:PROBE_ID,...result});
  }
  async run(){
    if(!probeWindow(Date.now()))return {state:"outside_window"};
    if(!this.env.GITHUB_DISPATCH_TOKEN)return {state:"missing_dispatch_token"};
    this.sql.exec("CREATE TABLE IF NOT EXISTS probe (id TEXT PRIMARY KEY, state TEXT NOT NULL, http_status INTEGER)");
    const claim=this.storage.transactionSync(()=>{
      const previous=this.sql.exec("SELECT state,http_status FROM probe WHERE id=?",PROBE_ID).toArray()[0];
      if(previous)return {claimed:false,previous};
      this.sql.exec("INSERT INTO probe(id,state) VALUES (?,?)",PROBE_ID,"reserved");
      return {claimed:true};
    });
    if(!claim.claimed)return {state:"duplicate_blocked",previous:claim.previous.state,
      httpStatus:claim.previous.http_status};
    await this.storage.sync();
    // Never dispatch after the authorized window, even following a delayed commit.
    if(!probeWindow(Date.now()))return {state:"reservation_expired"};
    const r=await sendProbe((url,opts)=>globalThis.fetch(url,opts),this.env.GITHUB_DISPATCH_TOKEN);
    this.sql.exec("UPDATE probe SET state=?,http_status=? WHERE id=?",r.state,r.httpStatus??null,PROBE_ID);
    await this.storage.sync();
    return r;
  }
}

// Cron entrypoint. No public endpoint; only the two explicitly bounded pilot orders.
export default {
  async scheduled(_event,env,ctx){
    scheduleHorseProgram(_event,env,ctx,{report:r=>console.log(JSON.stringify({component:"horse_program",...r}))});
    scheduleOrdinaryPilot(_event,env,ctx,{report:r=>console.log(JSON.stringify({component:"ordinary_pilot",...r}))});
    scheduleChristmasBackup(_event,env,ctx,{report:r=>console.log(JSON.stringify({component:"christmas_backup",...r}))});
    // Independent sports maintenance. Disabled until runner and real dispatch are verified.
    scheduleSportsCalendar(env,ctx,{report:r=>console.log(JSON.stringify({component:"sports_calendar",...r}))});
    // Independent production recovery; reuse the head already read by LNAC.
    const observeProduction=startProductionCycle(_event,env,ctx,{
      report:r=>console.log(JSON.stringify({component:"notifications_production",...r})),
      onOrder:async order=>{
        try{
          const gate=env.DISPATCH_PROBE_GATE.get(env.DISPATCH_PROBE_GATE.idFromName("notifications-production-publication-v1"));
          const response=await gate.fetch("https://probe.invalid/notification-production-publication",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(order)});
          console.log(JSON.stringify({component:"notifications_production_dispatch",...await response.json()}));
        }catch{console.log(JSON.stringify({component:"notifications_production_dispatch",state:"gate_unavailable"}));}
      }
    });
    const result=await readSynchronized((url,options)=>globalThis.fetch(url,options),env.GITHUB_READ_TOKEN,Math.floor(Date.now()/1000),"lnac",observeProduction);
    console.log(JSON.stringify({component:"lnac_sync_shadow",...result}));
    const order=pilotIntent(result,Date.now());
    if(order){
      try{
        const gate=env.DISPATCH_PROBE_GATE.get(env.DISPATCH_PROBE_GATE.idFromName("production-entry-pilot"));
        const r=await gate.fetch("https://probe.invalid/entry-pilot",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(order)});
        console.log(JSON.stringify({component:"lnac_entry_pilot",id:order.id,...await r.json()}));
      }catch{console.log(JSON.stringify({component:"lnac_entry_pilot",id:order.id,state:"gate_unavailable"}));}
    }
    const recurring=recurringOrder(result,env.LNAC_RECURRING_ENABLED);
    if(recurring&&!order){
      try{
        const gate=env.DISPATCH_PROBE_GATE.get(env.DISPATCH_PROBE_GATE.idFromName("recurring-production"));
        const r=await gate.fetch("https://probe.invalid/recurring",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(recurring)});
        console.log(JSON.stringify({component:"lnac_recurring",...await r.json()}));
      }catch{console.log(JSON.stringify({component:"lnac_recurring",state:"gate_unavailable"}));}
    }
    if(probeWindow(Date.now())){
      try{
        const gate=env.DISPATCH_PROBE_GATE.get(env.DISPATCH_PROBE_GATE.idFromName("single-isolated-probe"));
        const r=await gate.fetch("https://probe.invalid/dispatch",{method:"POST"});
        console.log(JSON.stringify({component:"lnac_dispatch_probe",...await r.json()}));
      }catch{console.log(JSON.stringify({component:"lnac_dispatch_probe",state:"gate_unavailable"}));}
    }
    // Observe V2 independently; the explicit switch permits bounded recurring dispatch.
    try{
      const v2=await readV2Synchronized((url,options)=>globalThis.fetch(url,options),env.GITHUB_READ_TOKEN,Math.floor(Date.now()/1000));
      console.log(JSON.stringify({component:"v2_sync_shadow",...v2,dispatch:false}));
      const refresh=v2RefreshOrder(v2,env.V2_RECURRING_ENABLED);
      if(refresh){
        try{
          const gate=env.DISPATCH_PROBE_GATE.get(env.DISPATCH_PROBE_GATE.idFromName("v2-plan-refresh-v1"));
          const response=await gate.fetch("https://probe.invalid/v2-plan-refresh",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(refresh)});
          console.log(JSON.stringify({component:"v2_plan_refresh",...await response.json()}));
        }catch{console.log(JSON.stringify({component:"v2_plan_refresh",state:"gate_unavailable"}));}
      }
      const pilot=v2PilotOrder(v2,Date.now());
      if(pilot){
        try{
          const gate=env.DISPATCH_PROBE_GATE.get(env.DISPATCH_PROBE_GATE.idFromName("v2-production-pilot"));
          const r=await gate.fetch("https://probe.invalid/v2-entry-pilot",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(pilot)});
          console.log(JSON.stringify({component:"v2_entry_pilot",id:pilot.id,...await r.json()}));
        }catch{console.log(JSON.stringify({component:"v2_entry_pilot",id:pilot.id,state:"gate_unavailable"}));}
      }
      const v2Order=v2RecurringOrder(v2,env.V2_RECURRING_ENABLED,Date.now());
      if(v2Order&&!pilot){
        try{
          const gate=env.DISPATCH_PROBE_GATE.get(env.DISPATCH_PROBE_GATE.idFromName("v2-recurring-production"));
          const r=await gate.fetch("https://probe.invalid/v2-recurring",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(v2Order)});
          const receipt=await r.json();
          console.log(JSON.stringify({component:"v2_recurring",...receipt}));
          // If the normal lane has no new work, offer the horse intent to the SAME durable gate.
          if(receipt.state==="already_attempted"&&v2.horseCandidate){
            const h=v2RecurringOrder(v2.horseCandidate,env.V2_RECURRING_ENABLED,Date.now());
            if(h){const hr=await gate.fetch("https://probe.invalid/v2-recurring",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(h)});
              console.log(JSON.stringify({component:"v2_horse_recurring",...await hr.json()}));}
          }
        }catch{console.log(JSON.stringify({component:"v2_recurring",state:"gate_unavailable"}));}
      }
    }catch{console.log(JSON.stringify({component:"v2_sync_shadow",action:"review",reason:"observer_error",dispatch:false}));}
    // Automatically stop the pilot at noon UTC on 12 December; real observation continues.
    if(Date.now()<Date.parse("2026-12-12T12:00:00Z")){
      try{console.log(JSON.stringify({component:"lnac_shadow_simulation",...await simulateDecisions()}));}
      catch{console.log(JSON.stringify({component:"lnac_shadow_simulation",simulation:true,passed:0,total:9,reason:"simulation_error",dispatch:false}));}
    }
  },
  async fetch(){return new Response("Not found",{status:404});}
};
