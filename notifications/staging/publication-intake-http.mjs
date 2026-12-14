import {generalPublication} from './publication-general-staging.mjs';
import {attestedProcessPilot} from './publication-attested-process-pilot.mjs';
import {attestedQueuePilot} from './publication-attested-queue-pilot.mjs';
import {attestedReadPilot} from './publication-attested-read-pilot.mjs';
import {processPilot} from './publication-process-pilot.mjs';
import {base as pilotBase,target as pilotTarget,validPilotPlan,provePlan,pilotProof,pilotAncestry,createPilotReader} from './publication-queue-pilot.mjs';
import {createPublicationIntake} from './publication-intake.mjs';
import {intakeCrypto,readIntakeBytes} from './publication-intake-crypto.mjs';
import {createPublicationQueue} from './publication-queue.mjs';
import {createPagesPublicationReader} from './pages-publication-reader.mjs';
const repo='luisrequenaguerra/lotoscan',origin='https://lotoscan-notifications-staging.luis-requena-guerra.workers.dev';
const sha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const response=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
async function compare(fetcher,from,to){
 if(!sha(from)||!sha(to)||from===to)return false;
 const r=await fetcher('https://api.github.com/repos/'+repo+'/compare/'+from+'...'+to+'?per_page=1',{redirect:'manual',signal:AbortSignal.timeout(8000),headers:{Accept:'application/vnd.github+json','User-Agent':'LotoScan-publication-staging'}});
 if(r.status!==200||r.redirected)throw Error('compare HTTP '+(Number.isInteger(r.status)&&r.status>=100&&r.status<=599?r.status:'unknown'));
 // Only a bounded API response, never follow pagination or external links.
 const bytes=await readIntakeBytes(r.body),d=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 return d.status==='ahead'&&d.base_commit?.sha===from&&d.merge_base_commit?.sha===from&&Number.isSafeInteger(d.ahead_by)&&d.ahead_by>0&&d.behind_by===0;
}
async function handlePublicationHttp(request,env,{webcrypto=crypto,fetcher=(url,init)=>globalThis.fetch(url,init),nowSeconds=()=>Math.floor(Date.now()/1000),onAccepted=()=>{}}={}){
 const url=new URL(request.url);
 if(url.pathname!=='/internal/publication-v1')return null;
 const err=(status,error)=>response(status,{ok:false,error});
 if(url.origin!==origin||url.search||env?.PUBLICATION_INTAKE_ENABLED!=='1'||env.LOTOSCAN_ENV!=='notifications-staging-v1'||!env.NOTIFICATIONS_DB)return err(404,'not_found');
 if(request.method!=='POST'||request.headers.get('content-type')!=='application/json'||request.headers.has('origin'))return err(405,'method_not_allowed');
 const keys=[env.PUBLICATION_INTAKE_KEY,env.PUBLICATION_SIGNING_KEY,env.RECEIPT_ENCRYPTION_KEY,env.STAGING_SECRET];
 const validKey=k=>typeof k==='string'&&/^[a-f0-9]{64}$/.test(k);
 if(!validKey(keys[0]))return err(503,'unavailable');
 const timestamp=request.headers.get('x-lotoscan-timestamp'),signature=request.headers.get('x-lotoscan-signature');
 if(!timestamp||!/^[1-9]\d{0,12}$/.test(timestamp)||Math.abs(nowSeconds()-Number(timestamp))>300||!signature||!/^[a-f0-9]{64}$/.test(signature))return err(401,'unauthorized');
 let bytes;try{bytes=await readIntakeBytes(request.body)}catch{return err(400,'invalid_body')}
 let authenticated=false,phase='authentication';
 try{
  const {verify}=await intakeCrypto(webcrypto,keys[0]);const db=env.NOTIFICATIONS_DB;
  // No D1 work until HMAC has authenticated the exact payload.
  if(!await verify(timestamp,bytes,signature))return err(401,'unauthorized');
  authenticated=true;phase='configuration';
  // Only an authenticated publisher can see the configuration checks. Never return values or fingerprints.
  if(new Set(keys).size!==4||keys.some(k=>!validKey(k))){
   if(env.PUBLICATION_PILOT_MODE==='status')return response(503,{ok:false,error:'configuration_invalid',checks:{intake:validKey(keys[0]),signing:validKey(keys[1]),receipt:validKey(keys[2]),staging:validKey(keys[3]),distinct:new Set(keys).size===4}});
   return err(503,'unavailable');
  }
  phase='guard';
  const guard=await db.prepare("SELECT environment FROM notification_test_guard WHERE id=1").first();
  if(guard?.environment!=='lotoscan-notifications-staging-v1')return err(503,env.PUBLICATION_PILOT_MODE==='status'?'staging_guard_missing':'unavailable');
  if(env.PUBLICATION_PILOT_MODE==='status'){
   let body;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}catch{return err(400,'invalid_request')}
   if(!body||Object.keys(body).sort().join(',')!=='op,v'||body.v!==1||body.op!=='status')return err(403,'status_only');
  }
  if(env.PUBLICATION_PILOT_MODE==='attested-general-staging'){
   let body;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}catch{return err(400,'invalid_request')}
   const result=await generalPublication(body,env,{webcrypto,fetcher,nowSeconds,verify,timestamp,signature,bytes});return response(result.status,result.body);
  }
  if(env.PUBLICATION_PILOT_MODE==='attested-process-pilot'){
   let body;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}catch{return err(400,'invalid_request')}
   const result=await attestedProcessPilot(body,env,webcrypto,fetcher,nowSeconds);return response(result.status,result.body);
  }
  if(env.PUBLICATION_PILOT_MODE==='attested-queue-pilot'){
   let body;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}catch{return err(400,'invalid_request')}
   const result=await attestedQueuePilot(body,env,{webcrypto,fetcher,nowSeconds,verify,timestamp,signature,bytes});return response(result.status,result.body);
  }
  if(env.PUBLICATION_PILOT_MODE==='attested-read-pilot'){
   let body;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}catch{return err(400,'invalid_request')}
   const result=await attestedReadPilot(body,env,webcrypto,fetcher,nowSeconds);return response(result.status,result.body);
  }
  if(env.PUBLICATION_PILOT_MODE==='process-pilot'){
   phase='process';let body;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}catch{return err(400,'invalid_request')}
   const result=await processPilot(body,env,webcrypto,fetcher,nowSeconds);return response(result.status,result.body);
  }
  let pilotReader;
  if(env.PUBLICATION_PILOT_MODE==='queue-pilot'){
   let body;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}catch{return err(400,'invalid_request')}
   phase='queue_state';
   const proof=await pilotProof(db);
   if(body?.v===1&&body.op==='status'&&Object.keys(body).sort().join(',')==='op,v')return response(200,{ok:true,checkpoint:pilotBase,active:proof.batches?pilotTarget:null,pilot:'queue-pilot',diagnosticVersion:3,proof});
   if(!body||Object.keys(body).sort().join(',')!=='op,plan,v'||body.v!==1||body.op!=='submit'||!validPilotPlan(body.plan))return err(403,'pilot_plan_only');
   // Authenticate publication bytes independently before the first durable write.
   if(proof.batches===0){phase='artifact';pilotReader=createPilotReader(fetcher);await provePlan(body.plan,pilotReader,webcrypto);}
  }
  phase='intake';
  const intake=createPublicationIntake({queue:createPublicationQueue(db),nowSeconds,verify,decodeJson:b=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b)),isAncestor:async(a,b)=>{phase='ancestry';const valid=env.PUBLICATION_PILOT_MODE==='queue-pilot'?pilotAncestry(a,b):await compare(fetcher,a,b);phase='intake';return valid},verifyPublished:async release=>{phase='deployment';if(env.PUBLICATION_PILOT_MODE==='queue-pilot'&&release!==pilotTarget)throw Error('deployment not verified');await (pilotReader??(env.PUBLICATION_PILOT_MODE==='queue-pilot'?createPilotReader(fetcher):createPagesPublicationReader({release,fetcher}))).assertPublished();phase='intake'}});
  const result=await intake.handle({timestamp,signature,bytes});onAccepted(result);return response(result.status,result.body);
 }catch(e){
  if(authenticated&&['queue-pilot','process-pilot'].includes(env.PUBLICATION_PILOT_MODE)){
   const msg=typeof e?.message==='string'?e.message:'';
   const allowed=/^(?:publication read failed: (?:github-api|github-raw|github-pages) HTTP (?:[1-5][0-9]{2}|unknown)(?: redirected| no-body)?|compare HTTP (?:[1-5][0-9]{2}|unknown)|deployment not verified|publication exceeds bound|incomplete publication|served artifact differs from deployment|pilot artifact mismatch|pilot artifact contract|pilot plan not permitted|unexpected pilot state|unexpected process pilot state|invalid body|fetch failed|The operation was aborted|The operation was aborted due to timeout)$/;
   return response(503,{ok:false,error:'publication_unavailable',phase,detail:allowed.test(msg)?msg:'unclassified'});
  }
  return err(503,'publication_unavailable');
 }
}
export {handlePublicationHttp,compare};
