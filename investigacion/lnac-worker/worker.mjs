// Isolated LNAC pilot, no result publication or personal notifications.
const BASE="https://www.loteriasyapuestas.es", DRAW="1333909001", DATE="2027-01-06";
function modeAt(scheduled, actual) {
  const d=new Date(scheduled), a=new Date(actual);
  if (!Number.isFinite(+d)||!Number.isFinite(+a)||actual<scheduled||actual-scheduled>10*60000) return null;
  const day=d.toISOString().slice(0,10), hm=d.toISOString().slice(11,16);
  if (["2027-01-02","2027-01-03","2027-01-04","2027-01-05"].includes(day)&&hm==="10:00") return "preflight";
  if (day===DATE && hm>="10:50" && hm<"13:00" && d.getUTCMinutes()%2===0 && a.toISOString()<"2027-01-06T13:00:00.000Z") return "live";
  return null;
}

function gate(config,state) {
  if (!config||typeof config!=="object"||Array.isArray(config)||!state||typeof state!=="object"||Array.isArray(state)) throw Error("Unexpected gate schema");
  const active=state.sorteoEnCelebracionLNAC || {};
  const out={enabled:config.permitirServicioJSONresultadosLNACTramoI===true,active:state.estadoCelebracionLNAC===true,drawId:active.drawId??null,drawIdNinyo:active.drawIdNinyo??null};
  return {...out,open:out.enabled&&out.active&&String(out.drawId)===DRAW&&String(out.drawIdNinyo)===DRAW};
}

function summarize(data) {
  if (!data||String(data.drawIdSorteo)!==DRAW||String(data.fechaSorteo??"").slice(0,10)!==DATE) throw Error("Wrong draw/date");
  if (!Array.isArray(data.compruebe)||!data.listadoPremiosAsociados||typeof data.listadoPremiosAsociados!=="object"||Array.isArray(data.listadoPremiosAsociados)||!Number.isInteger(data.importePorDefecto)||data.importePorDefecto<=0) throw Error("Unexpected provisional schema");
  const counts=Object.create(null);
  for(const row of data.compruebe){
    if (!row||typeof row.decimo!=="string"||!/^[0-9]{1,6}$/.test(row.decimo)||typeof row.prizeType!=="string"||!row.prizeType||!Number.isInteger(row.prize)||row.prize<=0) throw Error("Unexpected provisional record");
    counts[row.prizeType]=(counts[row.prizeType]||0)+1;
  }
  return {drawId:DRAW,date:DATE,model:data.modelDraw??null,rows:data.compruebe.length,categories:counts,associatedRuleKeys:Object.keys(data.listadoPremiosAsociados).sort(),officialListPresent:Boolean(data.urlListadoOficial),validation:"structure-only"};
}

function backoff(error,previous,now){
  const count=Number.isSafeInteger(previous)&&previous>=0?previous+1:1;
  if([401,403,429].includes(error.httpStatus)||count>=3)return {halt:true,count};
  const retry=String(error.retryAfter??"").trim();
  const until=retry===""?0:/^[0-9]+$/.test(retry)?now+Number(retry)*1000:Date.parse(retry);
  const pause=count===1?300000:600000;
  return {halt:false,count,until:Math.max(now+pause,Number.isFinite(until)?until:0)};
}

async function capture(env,kind,path) {
  const started=Date.now();
  const response=await fetch(BASE+path,{headers:{Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(20000)});
  if(!response.ok){const e=Error("HTTP "+response.status);e.httpStatus=response.status;e.retryAfter=response.headers.get("Retry-After");await response.body?.cancel().catch(()=>{});throw e;}
  if(!response.body)throw Error("Empty body");
  const reader=response.body.getReader(), chunks=[];
  let bytes=0;
  try {
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.byteLength;
      if(bytes>1500000){await reader.cancel();throw Error("Snapshot exceeds size cap");}
      chunks.push(value);
    }
  } finally {reader.releaseLock();}
  const buffer=new Uint8Array(bytes);
  let offset=0;
  for(const chunk of chunks){buffer.set(chunk,offset);offset+=chunk.length;}
  const sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",buffer)),x=>x.toString(16).padStart(2,"0")).join("");
  const raw=new TextDecoder("utf-8",{fatal:true}).decode(buffer);
  await env.DB.prepare("INSERT OR IGNORE INTO snapshots(kind,sha,first_seen,bytes,raw) VALUES(?,?,?,?,?)").bind(kind,sha,new Date().toISOString(),bytes,env.RETAIN_RAW==="1"?raw:null).run();
  if(env.RETAIN_RAW==="1")await env.DB.prepare("UPDATE snapshots SET raw=? WHERE kind=? AND sha=? AND raw IS NULL").bind(raw,kind,sha).run();
  return {raw,sha,bytes,elapsedMs:Date.now()-started};
}

async function run(controller,env) {
  const scheduled=controller.scheduledTime;
  let mode=modeAt(scheduled,Date.now());
  let oneOff=false;
  // Jan 2 only: D1 smoke test and separately authorized, one-shot preflight.
  if(controller.cron==="*/5 9-12 2 1 *"){
    const d=new Date(scheduled);
    if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!=="2027-01-02"||new Date().toISOString().slice(0,10)!=="2027-01-02")return;
    if(!await env.DB.prepare("SELECT value FROM control WHERE key='smoke-2027-01-02'").first()){
      await env.DB.prepare("SELECT scheduled_at FROM observations LIMIT 1").all();
      await env.DB.prepare("SELECT kind,sha FROM snapshots LIMIT 1").all();
      await env.DB.prepare("INSERT OR IGNORE INTO control(key,value) VALUES(?,?)").bind("smoke-2027-01-02",JSON.stringify({status:"d1-ok",at:new Date().toISOString()})).run();
    }
    const permission=await env.DB.prepare("SELECT value FROM control WHERE key='preflight-once-2027-01-02'").first();
    if(permission?.value!=="1")return;
    if((await env.DB.prepare("SELECT value FROM control WHERE key='halt'").first())?.value==="1")return;
    // Do not consume the one-shot permission until the cooldown has expired.
    mode="preflight";
    oneOff=true;
  }
  if(!mode)return;
  if(mode==="preflight"){
    if(!oneOff){
      const permission=await env.DB.prepare("SELECT value FROM control WHERE key='preflight-enabled'").first();
      if(permission?.value!=="1")return;
    }
  }else if(env.PILOT_ENABLED!=="1")return;
  const ts=new Date(scheduled).toISOString();
  const stopped=await env.DB.prepare("SELECT value FROM control WHERE key='halt'").first();
  if(stopped?.value==="1")return;
  const claim=await env.DB.prepare("INSERT OR IGNORE INTO observations(scheduled_at,started_at,mode,status,details) VALUES(?,?,?,?,?)").bind(ts,new Date().toISOString(),mode,"running","{}").run();
  if(claim.meta.changes!==1)return;
  // A persistent minimum interval prevents bursts from delayed/overlapping cron deliveries.
  const now=Date.now();
  const reservation=await env.DB.prepare("INSERT INTO control(key,value) VALUES('next-request-at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE CAST(control.value AS INTEGER)<=?").bind(String(now+90000),now).run();
  if(reservation.meta.changes!==1){
    await env.DB.prepare("UPDATE observations SET finished_at=?,status='cooldown' WHERE scheduled_at=?").bind(new Date().toISOString(),ts).run();
    return;
  }
  if(oneOff){
    const permissionClaim=await env.DB.prepare("UPDATE control SET value='consumed' WHERE key='preflight-once-2027-01-02' AND value='1'").run();
    if(permissionClaim.meta.changes!==1){
      await env.DB.prepare("UPDATE observations SET finished_at=?,status='not-authorized' WHERE scheduled_at=?").bind(new Date().toISOString(),ts).run();
      return;
    }
  }
  const event={stage:"config",snapshots:{}};
  let status="running";
  async function get(kind,path){
    event.stage=kind;
    // Preflight keeps only hashes and technical metadata, never raw bodies.
    const item=await capture(mode==="preflight"?{DB:env.DB,RETAIN_RAW:"0"}:env,kind,path);
    event.snapshots[kind]={sha:item.sha,bytes:item.bytes,elapsedMs:item.elapsedMs};
    if(item.elapsedMs>=10000)throw Error("Slow response/storage; pause before further requests");
    return JSON.parse(item.raw);
  }
  try{
    const config=await get("config","/f/loterias/estaticos/json/configuracionLNAC.json");
    const state=await get("state","/f/loterias/estaticos/json/estadoCelebracionLNAC.json");
    event.gate=gate(config,state);
    if(mode==="preflight")status="preflight-ok";
    else if(!event.gate.open)status="gate-closed";
    else {
      const data=await get("provisional","/servicios/premioDecimoProvisionalWeb");
      event.stage="validate";
      event.summary=summarize(data);
      status="valid-structure";
    }
    await env.DB.prepare("INSERT INTO control(key,value) VALUES('consecutive-errors','0') ON CONFLICT(key) DO UPDATE SET value='0'").run();
  }catch(error){
    status="error";
    event.error=String(error.message??error).slice(0,300);
    event.httpStatus=error.httpStatus??null;
    const prior=await env.DB.prepare("SELECT value FROM control WHERE key='consecutive-errors'").first();
    const policy=backoff(error,Number(prior?.value??0),Date.now());
    event.backoff=policy;
    await env.DB.prepare("INSERT INTO control(key,value) VALUES('consecutive-errors',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(String(policy.count)).run();
    if(policy.halt){
      await env.DB.prepare("INSERT INTO control(key,value) VALUES('halt','1') ON CONFLICT(key) DO UPDATE SET value='1'").run();
      status="halted";
    }else{
      await env.DB.prepare("INSERT INTO control(key,value) VALUES('next-request-at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(String(policy.until)).run();
      status="backoff";
    }
  }
  await env.DB.prepare("UPDATE observations SET finished_at=?,status=?,details=? WHERE scheduled_at=?").bind(new Date().toISOString(),status,JSON.stringify(event),ts).run();
  console.log(JSON.stringify({scheduled_at:ts,mode,status,...event}));
}

export { modeAt, gate, summarize, backoff, run };
export default { scheduled: run };
