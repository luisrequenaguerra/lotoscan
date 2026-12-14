// Explicit operator invocation only. No cron and no fallback to main.
import {webcrypto} from 'node:crypto';
import {intakeCrypto,readIntakeBytes} from './publication-intake-crypto.mjs';
import {makePagesPlanBuilder} from './pages-plan-cli.mjs';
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
 const status=await request({v:1,op:'status'},signer);
 if(process.argv[2]==='status'){console.log(JSON.stringify({checkpoint:status.checkpoint,active:status.active}));}
 else{
  const target=process.argv[2];
  if(!/^[a-f0-9]{40}$/.test(target)||!status.checkpoint)throw Error('explicit baseline and target required');
  if(status.checkpoint===target&&!status.active)console.log(JSON.stringify({ok:true,state:'done'}));
  else{
   const plan=await makePagesPlanBuilder().build(status.checkpoint,target);
   const result=await request({v:1,op:'submit',plan},signer);
   console.log(JSON.stringify({ok:true,state:result.state,duplicate:result.duplicate,events:plan.events.length,blocked:plan.blocked.length}));
  }
 }
}catch{console.error('Publication intake failed; no checkpoint was forced.');process.exitCode=1}
