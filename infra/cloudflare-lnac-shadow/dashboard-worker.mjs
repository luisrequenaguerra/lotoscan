// LotoScan: observación solamente. Sin consultas SELAE ni dispatch.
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
export function synchronizedDecision(plan, head, now){
  if(typeof head!=="string"||!SHA.test(head)||plan?.source!==head)
    return review("source_changed");
  const base=decide(plan,now);
  if(base.decision==="review")return review("planner_review",base);
  if(base.decision==="idle")return {action:"idle",base,keys:[],dispatch:false};
  const keys=plan.intervals.find(i=>i.start<=now&&now<i.end)?.keys;
  if(!Array.isArray(keys)||!keys.length||keys.length>32||
     new Set(keys).size!==keys.length||keys.some(k=>typeof k!=="string"||!KEY.test(k)))
    return review("missing_or_invalid_keys",base);
  return {action:"candidate",base,keys,source:head,dispatch:false};
}
export async function readSynchronized(fetcher, token, now){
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
      if(size>32768){await reader.cancel();throw Error("oversize");}
      chunks.push(value);
    }
    const bytes=new Uint8Array(size);
    let at=0;
    for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.byteLength;}
    phase="decode";
    return JSON.parse(new TextDecoder("utf-8",{fatal:true,ignoreBOM:false}).decode(bytes));
  }
  try{
    const plan=await get(API+"/contents/plan.json?ref="+SIDE_REF,true);
    stage="head";
    const head=await get(API+"/git/ref/heads/main");
    phase="validate";
    if(head.ref!=="refs/heads/main"||head.object?.type!=="commit")return review("invalid_head");
    return synchronizedDecision(plan,head.object.sha,now);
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
// Alternate experimental entrypoint. No public endpoint and no POST.
export default {
  async scheduled(_event,env){
    const result=await readSynchronized((url,options)=>globalThis.fetch(url,options),env.GITHUB_READ_TOKEN,Math.floor(Date.now()/1000));
    console.log(JSON.stringify({component:"lnac_sync_shadow",...result}));
  },
  async fetch(){return new Response("Not found",{status:404});}
};
