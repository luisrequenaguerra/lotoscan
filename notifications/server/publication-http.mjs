// Signed, private publisher control. Never callable from browser origins.
// No bootstrap from an HTTP request; initial empty database baseline is an
// explicit offline administrative operation. No enrollment or push route here.
import {intakeCrypto,readIntakeBytes} from './publication-intake-crypto.mjs';
import {createAttestationStore} from './publication-attestation-store.mjs';
import {createAttestedIntake} from './publication-attested-intake.mjs';
import {createAttestedArtifactVerifier} from './publication-attested-artifacts.mjs';
import {makeDeliveryRuntime} from './delivery-runtime.mjs';
import {isDeliveryQuiet} from './delivery-quiet-hours.mjs';
import {groupingSeconds,latencyTrace} from './delivery-latency.mjs';
import {publicationClear} from './delivery-fence.mjs';
import {createProductionTickBudget} from './production-tick-budget.mjs';
import {createProductionDeliveryWake} from './production-delivery-wake.mjs';
import {createNotificationCleanup} from './notification-cleanup.mjs';
import {makePublicationRuntime,assertProductionPublication,publicationKeys} from './publication-runtime.mjs';
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===k;
function createProductionPublicationHttp({apiOrigin,webcrypto=crypto,fetcher=(url,init)=>globalThis.fetch(url,init),nowSeconds=()=>Math.floor(Date.now()/1000)}){
 if(typeof apiOrigin!=='string'||!/^https:\/\/[^/]+$/.test(apiOrigin)||new URL(apiOrigin).origin!==apiOrigin||apiOrigin.includes('staging'))throw Error('invalid publisher origin');
 const response=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 const err=(status,error)=>response(status,{ok:false,error});
 return async function handle(request,env){
  const u=new URL(request.url);
  if(u.pathname!=='/internal/publication-v1')return null;
  if(u.origin!==apiOrigin||u.search||env?.LOTOSCAN_ENV!=='notifications-production-v1'||env.NOTIFICATIONS_PUBLICATION_ENABLED!=='1'||!env.NOTIFICATIONS_DB)return err(404,'not_found');
  if(request.method!=='POST'||request.headers.get('Content-Type')!=='application/json'||request.headers.has('Origin'))return err(405,'method_not_allowed');
  const timestamp=request.headers.get('x-lotoscan-timestamp'),signature=request.headers.get('x-lotoscan-signature'),now=nowSeconds();
  if(!Number.isSafeInteger(now)||!timestamp||!/^[1-9]\d{0,12}$/.test(timestamp)||Math.abs(now-Number(timestamp))>300||!signature||!/^[a-f0-9]{64}$/.test(signature))return err(401,'unauthorized');
  let bytes;try{bytes=await readIntakeBytes(request.body)}catch{return err(400,'invalid_body')}
  try{
   const keys=publicationKeys(env),{verify}=await intakeCrypto(webcrypto,keys[4]);
   if(!await verify(timestamp,bytes,signature))return err(401,'unauthorized');
   // All database and artifact reads occur AFTER authentication.
   await assertProductionPublication(env);
   let body;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}catch{return err(400,'invalid_request')}
   const store=createAttestationStore(env.NOTIFICATIONS_DB),trace=latencyTrace(env);
   const planning=async()=>{
    const s=await store.planningStatus();
    let deliveryDue=false;
    if(env.NOTIFICATIONS_DELIVERY_ENABLED==='1'&&s.active===null&&s.checkpoint!==null&&!isDeliveryQuiet(env,nowSeconds())){
     const t=nowSeconds();
     // Only authenticated publisher receives this boolean, no ticket/device IDs.
     const r=await env.NOTIFICATIONS_DB.prepare("SELECT CASE WHEN "+publicationClear+" AND (EXISTS(SELECT 1 FROM notification_deliveries WHERE state='prepared' AND available_at<=? AND attempts<4) OR EXISTS(SELECT 1 FROM notification_deliveries WHERE state='dispatching' AND dispatch_until<=?) OR EXISTS(SELECT 1 FROM notices n JOIN installations i ON i.id=n.installation_id JOIN ticket_heads h ON h.installation_id=n.installation_id AND h.ticket_id=n.ticket_id AND h.revision=n.revision WHERE n.status='queued' AND n.delivery_id IS NULL AND n.ready_at<=? AND n.expires_at>? AND i.expires_at>? AND i.platform='web' AND h.state='closed' AND NOT EXISTS(SELECT 1 FROM notification_deliveries d WHERE d.installation_id=n.installation_id AND d.state IN ('prepared','dispatching')))) THEN 1 ELSE 0 END AS due").bind(t,t,t-groupingSeconds(env),t,t).first();
     deliveryDue=r?.due===1;
    }
    return {...s,protocol:'lotoscan-production-publication-v1',deliveryDue};
   };
   if(exact(body,'op,v')&&body.v===1&&body.op==='status')return response(200,{ok:true,...await planning()});
   if(exact(body,'op,v')&&body.v===1&&body.op==='tick'){
    // Reserve BEFORE claiming work or sending. No cursor advancement or
    // delivery retry is introduced on denial. Existing scheduler can resume
    // pending work on a later tick; normal expiry semantics still apply.
    const budget=createProductionTickBudget({env,nowSeconds});
    if(budget){
     const quota=await budget.reserve();
     if(quota.state!=='reserved')return response(200,{ok:true,...await planning(),result:{pages:0,failed:1,stale:0,finished:0},delivery:null,quota:quota.state});
    }
    const tickStarted=Date.now();
    const result=await (await makePublicationRuntime(env,webcrypto,fetcher,nowSeconds)).tick(1);
    trace('recovery_tick',tickStarted,result);
    // Preserve the existing one-page budget when publication does work.
    // In a delivery-only cycle, drain up to four groups using the same cron.
    // Publication is processed first; the delivery store independently fences
    // every send against a completed, attested checkpoint.
    let delivery=null;
    if(env.NOTIFICATIONS_DELIVERY_ENABLED==='1'&&!isDeliveryQuiet(env,nowSeconds())){
     try{
      const runtime=await makeDeliveryRuntime(env,webcrypto,fetcher,nowSeconds);
      const worked=result.pages||result.failed||result.stale||result.finished;
      delivery=worked||env.NOTIFICATIONS_BATCH_DELIVERY_ENABLED==='0'?await runtime.tick():await runtime.drain();
     }
     catch{delivery={error:true}}
    }
    // Queue wake is optional; the scheduled recovery path is unchanged.
    let wake;
    if(env.NOTIFICATIONS_DELIVERY_WAKE_ENABLED==='1'){
     try{const runtime=createProductionDeliveryWake({env,nowSeconds});wake=runtime?await runtime.start():'disabled'}
     catch{wake='fallback'}
    }
    return response(200,{ok:true,...await planning(),result,delivery,...(wake===undefined?{}:{wake})});
   }
   // Cleanup is separately requested by the existing authenticated recovery
   // caller, rather than added to every request or an independent schedule.
   if(exact(body,'op,v')&&body.v===1&&body.op==='cleanup'){
    if(env.NOTIFICATIONS_CLEANUP_ENABLED!=='1')return err(404,'not_found');
    const result=await createNotificationCleanup({nowSeconds}).run(env);
    return result===null?err(503,'cleanup_unavailable'):response(200,{ok:true,result});
   }
   if(body?.v!==2||body.op!=='submit')return err(403,'publication_only');
   if(!Array.isArray(body.plan?.events)||body.plan.events.length>8)return err(409,'publication_event_budget');
   const intakeStarted=Date.now();
   const verifier=createAttestedArtifactVerifier({webcrypto,fetcher,nowSeconds});
   const result=await createAttestedIntake({store,verify,verifyArtifacts:verifier.verifyArtifacts,nowSeconds}).handle({timestamp,signature,bytes});
   const proved=result.status===200||result.status===202;
   const completed=proved?Date.parse(body.proof?.completedAt):NaN;
   trace('signed_intake',intakeStarted,{release:proved?body.plan.to:null,status:result.status,events:body.plan.events.length,publicCompletedAt:Number.isFinite(completed)?new Date(completed).toISOString():null,handoffLagMs:Number.isFinite(completed)?Math.max(0,intakeStarted-completed):null});
   // Kick the durable worker immediately after attested intake, rather than
   // waiting for the next recovery cron. A replay may recover a lost kick.
   if((result.status===200||result.status===202)&&env.NOTIFICATIONS_PUBLICATION_WAKE_ENABLED==='1'&&env.NOTIFICATIONS_DELIVERY_WAKE_ENABLED==='1'){
    let wake;
    try{const runtime=createProductionDeliveryWake({env,nowSeconds});wake=runtime?await runtime.start():'disabled'}catch{wake='fallback'}
    return response(result.status,{...result.body,wake});
   }
   return response(result.status,result.body);
  }catch{return err(503,'publication_unavailable')}
 };
}
export {createProductionPublicationHttp};
