// Signed general publication control in empty-ticket staging only.
import {pilotTestStatus,runPilotTest} from './personal-pilot-test-push.mjs';
import {demoDeliveryEnabled} from './personal-demo-delivery.mjs';
import {demoId} from './personal-demo-fixture.mjs';
import {inspectPersonalConfiguration,makePersonalRuntime} from './personal-runtime.mjs';
import {measureRegistrationSnapshot} from './registration-snapshot-audit.mjs';
import {readRecoveryProbe} from './publication-recovery-probe.mjs';
import {assertAttestation} from './publication-attestation.mjs';
import {createAttestationStore} from './publication-attestation-store.mjs';
import {createAttestedIntake} from './publication-attested-intake.mjs';
import {createAttestedArtifactVerifier} from './publication-attested-artifacts.mjs';
import {makePublicationRuntime} from './publication-runtime.mjs';
const sha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
async function readiness(db,allowPersonal=false){
 const r=await db.prepare("SELECT (SELECT count(*) FROM sqlite_master WHERE (type='table' AND name='publication_attestations') OR (type='trigger' AND name IN ('publication_attestation_guard','publication_attestation_batch','publication_attestation_immutable','publication_attestation_no_delete','publication_attestation_carry_guard'))) AS schema_count,(SELECT count(*) FROM sqlite_master WHERE type='trigger' AND name='publication_attestation_batch' AND instr(sql,'publication_replacements')>0) AS replacement_ready,EXISTS(SELECT 1 FROM installations) AS installations,EXISTS(SELECT 1 FROM pending_tickets) AS pending,EXISTS(SELECT 1 FROM draw_routes) AS routes,EXISTS(SELECT 1 FROM notices) AS notices,EXISTS(SELECT 1 FROM notification_deliveries) AS deliveries").first();
 if(!r)throw Error('general staging unavailable');
 if([r.installations,r.pending,r.routes,r.notices,r.deliveries].some(n=>n!==0)){
  if(!allowPersonal)throw Error('general staging requires empty personal storage');
  // Exactly one enrolled pilot installation, identified by the consumed
  // invitation; no arbitrary legacy or synthetic installations permitted.
  const owner=await db.prepare("SELECT (SELECT count(*) FROM installations) AS n,EXISTS(SELECT 1 FROM installations i JOIN personal_pilot_invitation p ON p.slot=1 AND p.consumed_id=i.id WHERE i.platform='web') AS enrolled").first();
  if(owner?.n!==1||owner.enrolled!==1)throw Error('personal pilot owner invalid');
 }
 return r.schema_count===6&&r.replacement_ready===1;
}
async function generalPublication(body,env,{webcrypto,fetcher,nowSeconds,verify,timestamp,signature,bytes}){
 const result=(status,body)=>({status,body}),err=(status,error)=>result(status,{ok:false,error});
 const status=body?.v===1&&body.op==='status'&&Object.keys(body).sort().join(',')==='op,v';
 const tick=body?.v===1&&body.op==='tick'&&Object.keys(body).sort().join(',')==='op,v';
 const submit=body?.v===2&&body.op==='submit';
 const audit=body?.v===1&&body.op==='audit'&&Object.keys(body).sort().join(',')==='attestation,op,v';
 const probe=body?.v===1&&body.op==='recovery_probe'&&Object.keys(body).sort().join(',')==='op,v';
 const registrationAudit=body?.v===1&&body.op==='registration_audit'&&Object.keys(body).sort().join(',')==='case,op,v'&&['bono','lnac-pending','lnac-published'].includes(body.case)&&env.PUBLICATION_REGISTRATION_AUDIT==='1';
 const personalConfig=body?.v===1&&body.op==='personal_config'&&Object.keys(body).sort().join(',')==='op,v';
 const enrollmentStatus=body?.v===1&&body.op==='personal_enrollment_status'&&Object.keys(body).sort().join(',')==='op,v'&&env.PERSONAL_PILOT_ENABLED==='1';
 const demoStatus=body?.v===1&&body.op==='personal_demo_status'&&Object.keys(body).sort().join(',')==='op,v'&&env.PERSONAL_PILOT_ENABLED==='1';
 const testStatus=body?.v===1&&body.op==='personal_test_status'&&Object.keys(body).sort().join(',')==='op,v'&&env.PERSONAL_PILOT_ENABLED==='1';
 const testPush=body?.v===1&&body.op==='personal_test_push'&&Object.keys(body).sort().join(',')==='hash,op,v'&&typeof body.hash==='string'&&/^[a-f0-9]{64}$/.test(body.hash)&&env.PERSONAL_TEST_PUSH_ENABLED==='1';
 const authorizeInvite=body?.v===1&&body.op==='personal_invite_hash'&&Object.keys(body).sort().join(',')==='hash,op,v'&&typeof body.hash==='string'&&/^[a-f0-9]{64}$/.test(body.hash)&&env.PERSONAL_PILOT_ENABLED==='1'&&env.PERSONAL_KEY_SETUP_PAGE==='0';
 if(!status&&!tick&&!submit&&!audit&&!probe&&!registrationAudit&&!personalConfig&&!authorizeInvite&&!enrollmentStatus&&!testStatus&&!testPush&&!demoStatus)return err(403,'general_publication_only');
 const common={ok:true,pilot:'attested-general-staging',diagnosticVersion:8},db=env.NOTIFICATIONS_DB;
 if(!await readiness(db,env.PERSONAL_PILOT_ENABLED==='1'&&!audit&&!registrationAudit&&!authorizeInvite))return status?result(200,{...common,migrationReady:false}):err(503,'migration_required');
 const store=createAttestationStore(db);
 async function planning(){
  const p=await store.planningStatus();
  if(!sha(p.checkpoint)||!(p.active===null||sha(p.active)))throw Error('missing checkpoint');
  const row=await db.prepare("SELECT EXISTS(SELECT 1 FROM publication_batches b JOIN publication_attestations a ON a.release=b.release WHERE b.release=? AND b.state='done' AND b.superseded_by IS NULL AND a.base_release=b.base_release AND a.events_json=b.events_json AND a.blocked_json=b.blocked_json) AS checkpoint_ok,CASE WHEN ? IS NULL THEN 1 ELSE EXISTS(SELECT 1 FROM publication_batches b JOIN publication_attestations a ON a.release=b.release WHERE b.release=? AND b.base_release=? AND b.state='active' AND b.superseded_by IS NULL AND a.base_release=b.base_release AND a.events_json=b.events_json AND a.blocked_json=b.blocked_json) END AS active_ok").bind(p.checkpoint,p.active,p.active,p.checkpoint).first();
  if(row?.checkpoint_ok!==1||row.active_ok!==1)throw Error('attested checkpoint required');
  return p;
 }
 const before=await planning();
 if(status)return result(200,{...common,migrationReady:true,...before});
 if(probe)return result(200,{...common,...before,recoveryProbe:await readRecoveryProbe(db),recoveryEnabled:env.PUBLICATION_RECOVERY_ENABLED==='1'&&env.PUBLICATION_RECOVERY_SOURCE==='binding'&&env.PUBLICATION_RECOVERY_PROBE==='0'});
 if(personalConfig)return result(200,{...common,migrationReady:true,...before,configuration:await inspectPersonalConfiguration(env,webcrypto)});
 if(enrollmentStatus){
  // Read only; never return an identifier, hash, endpoint or credential.
  const row=await db.prepare("SELECT (SELECT count(*) FROM installations) AS devices,EXISTS(SELECT 1 FROM installations i JOIN personal_pilot_invitation p ON p.slot=1 AND p.consumed_id=i.id WHERE i.platform='web' AND i.expires_at>?) AS enrolled,(SELECT count(*) FROM pending_tickets) AS pending,(SELECT count(*) FROM notices) AS notices,(SELECT count(*) FROM notification_deliveries) AS deliveries").bind(nowSeconds()).first();
  if(!row||![0,1].includes(row.devices)||![0,1].includes(row.enrolled)||!['pending','notices','deliveries'].every(k=>Number.isSafeInteger(row[k])&&row[k]>=0))return err(503,'unavailable');
  return result(200,{...common,...before,enrollment:{registered:row.devices===1&&row.enrolled===1,devices:row.devices,pending:row.pending,notices:row.notices,deliveries:row.deliveries},deliveryEnabled:env.PERSONAL_DELIVERY_ENABLED==='1'});
 }
 if(demoStatus){
  const row=await db.prepare("SELECT (SELECT count(*) FROM installations) AS devices,(SELECT count(*) FROM pending_tickets WHERE ticket_id=?) AS pending,(SELECT count(*) FROM draw_routes WHERE ticket_id=?) AS routes,(SELECT count(*) FROM notices WHERE ticket_id=?) AS notices,(SELECT count(*) FROM notification_deliveries WHERE state='sent') AS sent").bind(demoId,demoId,demoId).first();
  return result(200,{...common,...before,demo:row,deliveryEnabled:demoDeliveryEnabled(env),arbitraryTicketsEnabled:env.PERSONAL_TICKET_API_ENABLED==='1'});
 }
 if(testStatus)return result(200,{...common,...before,test:await pilotTestStatus(db),testEnabled:env.PERSONAL_TEST_PUSH_ENABLED==='1',deliveryEnabled:env.PERSONAL_DELIVERY_ENABLED==='1'});
 if(testPush){
  if(before.active!==null)return err(409,'publication_pending');
  const attempt=await runPilotTest(env,body.hash,{webcrypto,fetcher,nowSeconds});
  return result(200,{...common,...attempt});
 }
 if(authorizeInvite){
  if(before.active!==null)return err(409,'publication_pending');
  const runtime=await makePersonalRuntime(env,webcrypto,fetcher,nowSeconds);
  const invitation=await runtime.enrollment.setupHash(body.hash);
  return result(invitation.state==='invited'?200:409,{...common,...invitation});
 }
 if(registrationAudit){
  if(before.active!==null)return err(409,'publication_pending');
  let measured;
  try{measured=await measureRegistrationSnapshot(body.case,{db,webcrypto,fetcher,nowSeconds})}catch{return err(503,'publication_unavailable')}
  const after=await planning();
  if(measured.release!==before.checkpoint||JSON.stringify(after)!==JSON.stringify(before)||!await readiness(db))return err(409,'checkpoint_changed');
  const {release,...metrics}=measured;
  console.log('registration-resource-audit',JSON.stringify({case:body.case,release,...metrics}));
  return result(200,{...common,migrationReady:true,...after,case:body.case,readOnly:true,metrics});
 }
 if(tick){
  const progress=before.active===null?{pages:0,failed:0,stale:0,finished:0}:await (await makePublicationRuntime(env,webcrypto,fetcher,nowSeconds)).tick(1);
  return result(200,{...common,migrationReady:true,...await planning(),result:progress});
 }
 if(audit){
  // Read-only, authenticated by the outer HTTP handler. Never accept a new
  // checkpoint or exercise a pending release through the diagnostic route.
  if(before.active!==null)return err(409,'publication_pending');
  let att;try{att=assertAttestation(body.attestation,nowSeconds())}catch{return err(400,'invalid_attestation')}
  if(att.plan.to!==before.checkpoint)return err(409,'checkpoint_changed');
  if(att.plan.events.length>8)return err(409,'staging_event_budget');
  let artifactRequests=0,verifiedBytes=0,artifacts=0;
  try{
   const measured=createAttestedArtifactVerifier({webcrypto,nowSeconds,fetcher:(url,init)=>{artifactRequests++;return fetcher(url,init)},onArtifact:(path,n)=>{artifacts++;verifiedBytes+=n}});
   if(!await measured.verifyArtifacts(att))return err(503,'publication_unavailable');
  }catch{return err(503,'publication_unavailable')}
  const after=await planning();
  if(JSON.stringify(before)!==JSON.stringify(after))return err(409,'checkpoint_changed');
  const metrics={artifactRequests,artifacts,verifiedBytes};
  if(artifactRequests!==artifacts*2)return err(503,'publication_unavailable');
  console.log('publication-resource-audit',JSON.stringify({release:before.checkpoint,events:att.plan.events.length,...metrics}));
  return result(200,{...common,migrationReady:true,...after,verified:true,submitted:false,events:att.plan.events.length,blocked:att.plan.blocked.length,metrics});
 }
 // Bounded until Worker resource measurements. Never truncate a plan.
 if(!Array.isArray(body.plan?.events)||body.plan.events.length>8)return err(409,'staging_event_budget');
 const verifier=createAttestedArtifactVerifier({webcrypto,fetcher,nowSeconds});
 return createAttestedIntake({store,verify,verifyArtifacts:verifier.verifyArtifacts,nowSeconds}).handle({timestamp,signature,bytes});
}
export {generalPublication,readiness};
