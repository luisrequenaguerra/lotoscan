// Authenticated branch-local entrypoint. No secrets in command arguments or logs.
import {webcrypto} from 'node:crypto';
import {intakeCrypto,readIntakeBytes} from './publication-intake-crypto.mjs';
import {makePagesPlanBuilder} from './pages-plan-cli.mjs';
import {createCiPublicationFetcher} from './ci-publication-fetcher.mjs';
import {createGeneralPublisher} from './publisher-general-cycle.mjs';
import {deploymentEvidence} from './publication-attestation.mjs';
const url='https://lotoscan-notifications-staging.luis-requena-guerra.workers.dev/internal/publication-v1';
const api='https://api.github.com/repos/luisrequenaguerra/lotoscan/actions/runs?branch=main&event=dynamic&status=success&per_page=10';
try{
 const signer=await intakeCrypto(webcrypto,process.env.PUBLICATION_INTAKE_KEY);
 const nowSeconds=()=>Math.floor(Date.now()/1000);
 const fetcher=createCiPublicationFetcher({fetcher:globalThis.fetch,token:process.env.GH_TOKEN,wait:ms=>new Promise(resolve=>setTimeout(resolve,ms)),report:message=>console.error(message)});
 async function call(body){
  const ts=String(nowSeconds()),bytes=new TextEncoder().encode(JSON.stringify(body));
  if(bytes.length>98304)throw Error('staging payload budget exceeded');
  const sig=await signer.sign(ts,bytes);
  const r=await fetch(url,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(60000),headers:{'Content-Type':'application/json','X-LotoScan-Timestamp':ts,'X-LotoScan-Signature':sig},body:bytes});
  const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readIntakeBytes(r.body)));
  if(![200,202].includes(r.status)||r.redirected||data?.ok!==true){
   const allowed=['not_found','unavailable','unauthorized','publication_unavailable','migration_required','checkpoint_changed','invalid_attestation','attestation_conflict','publication_pending','replacement_stale','staging_event_budget'];
   console.error('GENERAL_HTTP',r.status,allowed.includes(data?.error)?data.error:'unclassified');
   throw Error('signed staging request rejected');
  }
  return data;
 }
 async function latestRelease(){
  const r=await fetcher(api,{method:'GET',redirect:'manual',headers:{Accept:'application/vnd.github+json','User-Agent':'LotoScan-publication-staging'}});
  if(r.status!==200||r.redirected)throw Error('deployment lookup rejected');
  const data=await r.json();
  if(!Array.isArray(data?.workflow_runs)||data.workflow_runs.length>10)throw Error('deployment lookup invalid');
  for(const run of data.workflow_runs){
   if(run.path!=='dynamic/pages/pages-build-deployment')continue;
   return deploymentEvidence(run,run.head_sha).release;
  }
  throw Error('no confirmed deployment');
 }
 const builder=makePagesPlanBuilder(fetcher);
 const publisher=createGeneralPublisher({getStatus:()=>call({v:1,op:'status'}),latestRelease,buildAttested:builder.buildAttested,submit:call,tick:()=>call({v:1,op:'tick'}),nowSeconds});
 const result=await publisher.run();
 console.log(JSON.stringify(result));
 if(!result.ok)process.exitCode=1;
}catch(error){
 const allowed=['general staging not ready','invalid carry','no confirmed deployment','deployment index behind active release','invalid general plan','staging event budget exceeded','general submit rejected','publication changed concurrently','invalid tick result','staging payload budget exceeded','signed staging request rejected','deployment lookup rejected','deployment lookup invalid','invalid publication ancestry','invalid replacement ancestry','publication conflicts require review','publication work exceeds staging bound','served artifact differs from deployment','deployment not verified'];
 console.error('General publisher stopped: '+(allowed.includes(error?.message)?error.message:'unclassified validation failure'));
 process.exitCode=1;
}
