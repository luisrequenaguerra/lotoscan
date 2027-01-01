// One grouping setting for discovery, durable claim and wake scheduling.
 // Default preserves deployed behavior. Shorter window requires an explicit capacity profile.
function groupingSeconds(env={}){
 const raw=env.NOTIFICATIONS_GROUPING_SECONDS??'120';
 if(typeof raw!=='string'||!/^[1-9][0-9]{0,2}$/.test(raw)||Number(raw)<5||Number(raw)>120||raw!=='120'&&!['free','paid'].includes(env.NOTIFICATIONS_CAPACITY_PROFILE))throw Error('delivery grouping configuration');
 return Number(raw);
}
function assertGrouping(value){
 if(!Number.isInteger(value)||value<5||value>120)throw Error('delivery grouping seconds');
 return value;
}
// Structured operational logs, not personal telemetry. Callers supply only
// bounded aggregate metrics and public release/draw identifiers, never tokens,
// receipts, endpoints or installation IDs. Instrumentation must not fail work.
function latencyTrace(env,{nowMs=()=>Date.now(),sink=line=>console.log(line)}={}){
 if(env?.NOTIFICATIONS_LATENCY_LOG_ENABLED!=='1')return ()=>{};
 return (phase,started,fields={})=>{
  try{
   const now=nowMs();
   sink(JSON.stringify({marker:'NOTIFICATIONS_LATENCY',phase,at:new Date(now).toISOString(),elapsedMs:Math.max(0,now-started),...fields}));
  }catch{}
 };
}
export {groupingSeconds,assertGrouping,latencyTrace};
