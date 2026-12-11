// Read-only Cloudflare Workers pilot. No SELAE calls, no GitHub dispatches.
const REPO = 'luisrequenaguerra/lotoscan';
const PATH = 'datos/lotoscan/lnac/planificador-sombra.json';
const STEP = 300;
const HORIZON = 26 * 3600;
const MAX_SIZE = 32768;
const REASONS = new Set(['planner','recover','uncertain','unsupported_near','recovery_review']);
const review = reason => ({decision:'review',reasons:[reason],dispatch:false});

export function decide(plan, now) {
  if (!Number.isSafeInteger(now) || !plan || plan.schema !== 1 ||
      plan.mode !== 'shadow_only' || plan.scope !== 'lnac_extraordinarios' ||
      plan.step !== STEP || !/^[a-f0-9]{40}$/.test(plan.source) ||
      ![plan.generated,plan.starts,plan.expires].every(Number.isSafeInteger) ||
      plan.starts % STEP !== 0 || plan.generated < plan.starts ||
      plan.generated >= plan.starts + STEP || plan.expires !== plan.starts + HORIZON ||
      !Array.isArray(plan.intervals) || plan.intervals.length > HORIZON / STEP)
    return review('invalid_plan');
  if (now < plan.generated || now >= plan.expires) return review('stale_plan');
  let previous = plan.starts, active = [];
  for (const i of plan.intervals) {
    if (!i || !Number.isSafeInteger(i.start) || !Number.isSafeInteger(i.end) ||
        i.start % STEP !== 0 || i.end % STEP !== 0 || i.start < previous ||
        i.end <= i.start || i.end > plan.expires || !Array.isArray(i.reasons) ||
        !i.reasons.length || i.reasons.length > REASONS.size ||
        new Set(i.reasons).size !== i.reasons.length ||
        i.reasons.some(r => !REASONS.has(r))) return review('invalid_interval');
    previous = i.end;
    if (i.start <= now && now < i.end) active = i.reasons;
  }
  const action = active.includes('planner') || active.includes('recover');
  const attention = active.some(r => ['uncertain','unsupported_near','recovery_review'].includes(r));
  return {decision:attention?'review':action?'would_wake':'idle',
          reasons:active, knownWork:action, source:plan.source, dispatch:false};
}

export async function inspect(env, now, fetcher=fetch) {
  // Read token must be restricted to Contents: read; no Actions write needed.
  // Never send a secret to any host other than the fixed GitHub API host.
  if (!env?.GITHUB_READ_TOKEN) return review('missing_read_token');
  try {
    const url = 'https://api.github.com/repos/'+REPO+'/contents/'+PATH+'?ref=main';
    const response = await fetcher(url,{
      method:'GET', redirect:'error', cache:'no-store',
      headers:{'Accept':'application/vnd.github.raw+json',
               'Authorization':'Bearer '+env.GITHUB_READ_TOKEN,
               'User-Agent':'lotoscan-shadow-planner',
               'X-GitHub-Api-Version':'2022-11-28'}
    });
    if (!response.ok) return review('github_'+response.status);
    const length=response.headers.get('content-length');
    if(length!==null && Number(length)>MAX_SIZE) return review('oversized_plan');
    if(!response.body) return review('empty_plan');
    const reader=response.body.getReader(), chunks=[];
    let size=0;
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>MAX_SIZE){await reader.cancel();return review('oversized_plan');}
      chunks.push(value);
    }
    const bytes=new Uint8Array(size);
    let at=0;
    for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.byteLength;}
    return decide(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),now);
  } catch {
    return review('read_failed');
  }
}

export default {
  async scheduled(_event, env) {
    // Use real execution time, not the nominal cron timestamp (may arrive late).
    const result = await inspect(env, Math.floor(Date.now()/1000));
    console.log(JSON.stringify({component:'lnac_external_shadow',...result}));
  },
  async fetch() { return new Response('Not found',{status:404}); }
};
