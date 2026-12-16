// Read-only building block. Not wired to the scheduler or dispatcher yet.
// Use the existing authenticated GitHub read token, never the dispatch token.
const repo='luisrequenaguerra/lotoscan',url='https://api.github.com/repos/'+repo+'/actions/runs?branch=main&event=dynamic&status=success&per_page=10';
const sha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const validTime=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().replace('.000Z','Z')===s;
const LIMIT=262144;
async function boundedJson(response){
 if(!response.body)throw Error('missing body');
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{
  for(;;){
   const {value,done}=await reader.read();if(done)break;
   size+=value.byteLength;if(size>LIMIT)throw Error('oversize');
   chunks.push(value);
  }
  const bytes=new Uint8Array(size);let offset=0;
  for(const c of chunks){bytes.set(c,offset);offset+=c.byteLength}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 }finally{try{await reader.cancel()}catch{}reader.releaseLock()}
}
function decidePublishedRelease(runs,{checkpoint,now}){
 if(!sha(checkpoint)||!Number.isSafeInteger(now)||now<0||!Array.isArray(runs)||runs.length>10)return {state:'review',reason:'invalid_index'};
 // Same ordering and deployment evidence as publisher-general-cli: never
 // choose a failed/cancelled build or fall back past malformed Pages evidence.
 const run=runs.find(r=>r?.path==='dynamic/pages/pages-build-deployment');
 if(!run)return {state:'review',reason:'no_confirmed_pages'};
 if(run.event!=='dynamic'||run.status!=='completed'||run.conclusion!=='success'||run.head_branch!=='main'||run.repository?.full_name!==repo||run.head_repository?.full_name!==repo||!sha(run.head_sha)||!Number.isSafeInteger(run.id)||run.id<1||!validTime(run.updated_at)||Date.parse(run.updated_at)>now+60000)return {state:'review',reason:'invalid_deployment'};
 if(run.head_sha===checkpoint)return {state:'idle'};
 return {state:'candidate',release:run.head_sha,runId:run.id,completedAt:run.updated_at};
}
async function observePublication({enabled,head,checkpoint,active,token,now=Date.now(),fetcher=globalThis.fetch}){
 if(enabled!=='1')return {state:'disabled'};
 if(!sha(head)||!sha(checkpoint)||!(active===null||sha(active)&&active!==checkpoint)||!Number.isSafeInteger(now)||now<0)return {state:'review',reason:'invalid_checkpoint'};
 // Pending accepted work is handled by the existing recovery path. After
 // completion, look up the latest successful deployment, not simply main.
 if(active!==null)return {state:'busy'};
 if(head===checkpoint)return {state:'idle'};
 if(typeof token!=='string'||!token)return {state:'review',reason:'missing_read_token'};
 try{
  const response=await fetcher(url,{method:'GET',redirect:'manual',signal:AbortSignal.timeout(8000),headers:{Accept:'application/vnd.github+json','User-Agent':'LotoScan-publication-observer',Authorization:'Bearer '+token,'X-GitHub-Api-Version':'2022-11-28'}});
  if(response.status!==200||response.redirected){try{await response.body?.cancel()}catch{}return {state:'review',reason:'deployment_http',httpStatus:response.status}}
  const data=await boundedJson(response);
  return decidePublishedRelease(data?.workflow_runs,{checkpoint,now});
 }catch{return {state:'review',reason:'deployment_unavailable'}}
}
export {observePublication,decidePublishedRelease};
