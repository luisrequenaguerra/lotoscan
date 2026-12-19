// Private service-binding recovery. Shares the signed HTTP implementation;
// never exposes credentials, carry, ticket IDs or artifact details to caller.
import {intakeCrypto} from './publication-intake-crypto.mjs';
import {createProductionPublicationHttp} from './publication-http.mjs';
const sha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const valid=(s)=>s?.ok===true&&s.protocol==='lotoscan-production-publication-v1'&&sha(s.checkpoint)&&(s.active===null||sha(s.active)&&s.active!==s.checkpoint)&&typeof s.deliveryDue==='boolean';
function createSchedulerRecovery({env,nowMs=()=>Date.now(),webcrypto=crypto,makePublisher=createProductionPublicationHttp}){
 async function cycle(slot,{readOnly=false}={}){
  if(env?.LOTOSCAN_ENV!=='notifications-production-v1'||env.NOTIFICATIONS_PUBLICATION_ENABLED!=='1'||env.NOTIFICATIONS_SCHEDULER_ENABLED!=='1')return {state:'disabled'};
  const now=nowMs();
  if(!Number.isSafeInteger(now)||!Number.isSafeInteger(slot)||slot<=0||slot%600000!==0||slot>now+60000||now-slot>300000)return {state:'invalid_slot'};
  try{
   const apiOrigin=env.NOTIFICATIONS_API_ORIGIN;
   const handle=makePublisher({apiOrigin,webcrypto,nowSeconds:()=>Math.floor(nowMs()/1000)});
   const signer=await intakeCrypto(webcrypto,env.PUBLICATION_INTAKE_KEY);
   async function call(op){
    const ts=String(Math.floor(nowMs()/1000)),bytes=new TextEncoder().encode(JSON.stringify({v:1,op}));
    const sig=await signer.sign(ts,bytes);
    const r=await handle(new Request(apiOrigin+'/internal/publication-v1',{method:'POST',headers:{'Content-Type':'application/json','X-LotoScan-Timestamp':ts,'X-LotoScan-Signature':sig},body:bytes}),env);
    if(r?.status!==200)throw Error('recovery unavailable');
    return r.json();
   }
   let s=await call('status');
   if(!valid(s))return {state:'unavailable'};
   if(readOnly)return {state:'ready',checkpoint:s.checkpoint,active:s.active,deliveryDue:s.deliveryDue};
   let recovery='idle';
   if(s.active!==null||s.deliveryDue){
    s=await call('tick');
    if(!valid(s)||!s.result||!['pages','failed','stale','finished'].every(k=>Number.isSafeInteger(s.result[k])&&s.result[k]>=0&&s.result[k]<=1))return {state:'unavailable'};
    recovery=s.result.failed||s.result.stale?'retry_pending':s.delivery?.error?'retry_pending':'processed';
   }
   let cleanup='skip';
   if(env.NOTIFICATIONS_CLEANUP_ENABLED==='1'&&slot%3600000===0){
    // Cleanup is separately gated and bounded. Failure must not hide a
    // valid publication cursor or stop the scheduler's other games.
    try{const c=await call('cleanup');cleanup=c?.ok===true?'processed':'retry_pending'}catch{cleanup='retry_pending'}
   }
   return {state:'ready',checkpoint:s.checkpoint,active:s.active,deliveryDue:s.deliveryDue,recovery,cleanup};
  }catch{return {state:'unavailable'}}
 }
 return Object.freeze({cycle,status:slot=>cycle(slot,{readOnly:true})});
}
export {createSchedulerRecovery};
