// Exact byte equality; aligned words avoid one JS callback per byte.
// Works for arbitrary Uint8Array views as well as the aligned reader buffers.
function samePublicationBytes(a,b){
 if(!(a instanceof Uint8Array)||!(b instanceof Uint8Array)||a.length!==b.length)return false;
 let i=0;
 if(a.byteOffset%4===0&&b.byteOffset%4===0){
  const n=Math.floor(a.length/4),x=new Uint32Array(a.buffer,a.byteOffset,n),y=new Uint32Array(b.buffer,b.byteOffset,n);
  for(let j=0;j<n;j++)if(x[j]!==y[j])return false;
  i=n*4;
 }
 for(;i<a.length;i++)if(a[i]!==b[i])return false;
 return true;
}
import {publicationArtifactLimit} from './publication-artifact-limits.mjs';
function createPagesPublicationReader({release,fetcher,timeoutSignal=()=>AbortSignal.timeout(8000),decodeJson=bytes=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),verifyDeployment=null}){
 const repo='luisrequenaguerra/lotoscan';
 const api='https://api.github.com/repos/'+repo+'/actions/runs?event=dynamic&status=success&branch=main&head_sha=';
 const live='https://luisrequenaguerra.github.io/lotoscan/';
 const raw='https://raw.githubusercontent.com/'+repo+'/';
 const maxFor=publicationArtifactLimit;
 if(typeof release!=='string'||!/^[a-f0-9]{40}$/.test(release)||typeof fetcher!=='function')throw Error('invalid release scope');
 async function read(url,max,isApi=false){
  const res=await fetcher(url,{method:'GET',redirect:'manual',cache:'no-store',signal:timeoutSignal(),headers:{'Accept':isApi?'application/vnd.github+json':'application/json','User-Agent':'LotoScan-publication-production'}});
  if(res?.status!==200||res.redirected===true||!res.body){
   const source=isApi?'github-api':url.startsWith(raw)?'github-raw':'github-pages';
   const status=Number.isInteger(res?.status)&&res.status>=100&&res.status<=599?String(res.status):'unknown';
   throw Error('publication read failed: '+source+' HTTP '+status+(res?.redirected===true?' redirected':!res?.body?' no-body':''));
  }
  const reader=res.body.getReader(), chunks=[];let n=0,finished=false;
  try{
   for(let i=0;i<4096;i++){
    const {done,value}=await reader.read();
    if(done){finished=true;break}
    if(!(value instanceof Uint8Array)||n+value.length>max)throw Error('publication exceeds bound');
    chunks.push(value);n+=value.length;
   }
   if(!finished||!n)throw Error('incomplete publication');
   const out=new Uint8Array(n);let offset=0;
   for(const chunk of chunks){out.set(chunk,offset);offset+=chunk.length}
   return out;
  }finally{if(!finished){try{await reader.cancel()}catch{}}reader.releaseLock()}
 }
 let proof;
 async function checkDeployment(){
  // An explicitly injected trusted deployment verifier is for the fixed audited pilot only.
  if(verifyDeployment!==null){if(await verifyDeployment(release)!==true)throw Error('deployment not verified');return;}
  const data=decodeJson(await read(api+release+'&per_page=5',524288,true));
  const matches=r=>r?.path==='dynamic/pages/pages-build-deployment'&&r.event==='dynamic'&&r.status==='completed'&&r.conclusion==='success'&&r.head_branch==='main'&&r.head_sha===release&&r.repository?.full_name===repo&&r.head_repository?.full_name===repo&&Number.isSafeInteger(r.id)&&r.id>0;
  if(!Array.isArray(data?.workflow_runs)||data.workflow_runs.length>5)throw Error('deployment not verified');
  const match=data.workflow_runs.find(matches);if(match)return match;
  // Filtered GitHub Actions indexes may lag the unfiltered branch listing.
  // Only an empty filtered result permits a bounded independent lookup.
  if(data.workflow_runs.length===0){
   const recent=decodeJson(await read('https://api.github.com/repos/'+repo+'/actions/runs?branch=main&per_page=10',1048576,true));
   if(Array.isArray(recent?.workflow_runs)&&recent.workflow_runs.length<=10){const match=recent.workflow_runs.find(matches);if(match)return match;}
  }
  throw Error('deployment not verified');
 }
 async function readPublishedArtifact(requestedRelease,path,max){
  const limit=typeof path==='string'?maxFor(path):0;
  if(requestedRelease!==release||!limit||!Number.isSafeInteger(max)||max<1||max>limit)throw Error('invalid artifact scope');
  // One metadata request per short-lived reader. Recreate on every retry.
  await assertPublished();
  // Verify immutable Git bytes AND the currently served public artifact. A
  // newer deploy or stale CDN response can cause a safe rejection.
  const [expected,served]=await Promise.all([read(raw+release+'/'+path,max),read(live+path,max)]);
  if(!samePublicationBytes(expected,served))throw Error('served artifact differs from deployment');
  return served;
 }
 async function assertPublished(){proof??=checkDeployment();return await proof;}
 return Object.freeze({readPublishedArtifact,assertPublished});
}
export {createPagesPublicationReader,samePublicationBytes};
