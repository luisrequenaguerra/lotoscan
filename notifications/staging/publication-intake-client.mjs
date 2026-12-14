// Explicit operator invocation only. No cron and no fallback to main.
import {webcrypto} from 'node:crypto';
import {intakeCrypto,readIntakeBytes} from './publication-intake-crypto.mjs';
import {makePagesPlanBuilder} from './pages-plan-cli.mjs';
import {createCiPublicationFetcher} from './ci-publication-fetcher.mjs';
import {createPublisherHandoff} from './publisher-handoff.mjs';
const url='https://lotoscan-notifications-staging.luis-requena-guerra.workers.dev/internal/publication-v1';
async function request(body,signer){
 const timestamp=String(Math.floor(Date.now()/1000)),bytes=new TextEncoder().encode(JSON.stringify(body));
 if(bytes.length>98304)throw Error('plan exceeds bound');
 const signature=await signer.sign(timestamp,bytes);
 const r=await fetch(url,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(30000),headers:{'Content-Type':'application/json','X-LotoScan-Timestamp':timestamp,'X-LotoScan-Signature':signature},body:bytes});
 if(!r.ok||r.redirected)throw Error('intake rejected');
 const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readIntakeBytes(r.body)));
 if(data?.ok!==true)throw Error('intake rejected');return data;
}
try{
 if(process.argv.length!==3||process.argv[2]!=='status'&&!/^[a-f0-9]{40}$/.test(process.argv[2]))throw Error('usage');
 const signer=await intakeCrypto(webcrypto,process.env.PUBLICATION_INTAKE_KEY);
 if(process.argv[2]==='status'){
  const status=await request({v:1,op:'status'},signer);
  console.log(JSON.stringify({checkpoint:status.checkpoint,active:status.active}));
 }else{
  const githubFetch=createCiPublicationFetcher({fetcher:globalThis.fetch,token:process.env.GH_TOKEN,wait:ms=>new Promise(resolve=>setTimeout(resolve,ms)),report:message=>console.error(message)});
  const builder=makePagesPlanBuilder(githubFetch);
  const handoff=createPublisherHandoff({getStatus:()=>request({v:1,op:'status'},signer),buildPlan:builder.build,submitPlan:plan=>request({v:1,op:'submit',plan},signer)});
  console.log(JSON.stringify(await handoff.run(process.argv[2])));
 }
}catch{console.error('Publication intake failed; no checkpoint was forced.');process.exitCode=1}
