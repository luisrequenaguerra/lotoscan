// Signed read-only staging pilot. No general submit, processing or delivery.
import {target as baseline} from './publication-queue-pilot.mjs';
import {processProof} from './publication-process-pilot.mjs';
import {assertAttestation} from './publication-attestation.mjs';
import {createAttestedArtifactVerifier} from './publication-attested-artifacts.mjs';
async function readiness(db){
 const prior=await processProof(db);
 if(prior.checkpoint!==baseline||prior.active!==null||prior.proof.done!==2||prior.proof.errors!==0)throw Error('previous pilot incomplete');
 const schema=await db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE (type='table' AND name='publication_attestations') OR (type='trigger' AND name IN ('publication_attestation_guard','publication_attestation_batch','publication_attestation_immutable','publication_attestation_no_delete'))").first();
 const migrationReady=schema?.n===5;
 let attestations=null;
 if(migrationReady){
  const row=await db.prepare('SELECT count(*) AS n FROM publication_attestations').first();
  if(row?.n!==0)throw Error('unexpected attestation state');
  attestations=0;
 }
 return {checkpoint:prior.checkpoint,active:null,migrationReady,attestations,installations:0,notices:0,deliveries:0};
}
async function attestedReadPilot(body,env,webcrypto,fetcher,nowSeconds){
 const err=(status,error)=>({status,body:{ok:false,error}});
 const status=body&&Object.keys(body).sort().join(',')==='op,v'&&body.v===1&&body.op==='status';
 const check=body&&Object.keys(body).sort().join(',')==='attestation,op,v'&&body.v===1&&body.op==='verify';
 if(!status&&!check)return err(403,'read_only_pilot');
 const before=await readiness(env.NOTIFICATIONS_DB),common={ok:true,pilot:'attested-read-pilot',diagnosticVersion:5};
 if(status)return {status:200,body:{...common,...before}};
 if(!before.migrationReady)return err(503,'migration_required');
 let attestation;try{attestation=assertAttestation(body.attestation,nowSeconds())}catch{return err(400,'invalid_attestation')}
 if(attestation.plan.from!==before.checkpoint)return err(409,'checkpoint_changed');
 try{
  const verifier=createAttestedArtifactVerifier({webcrypto,fetcher,nowSeconds});
  if(await verifier.verifyArtifacts(attestation)!==true)return err(503,'publication_unavailable');
 }catch{return err(503,'publication_unavailable')}
 const after=await readiness(env.NOTIFICATIONS_DB);
 if(JSON.stringify(before)!==JSON.stringify(after))return err(409,'checkpoint_changed');
 return {status:200,body:{...common,...after,verified:true,release:attestation.proof.release,events:attestation.plan.events.length,blocked:attestation.plan.blocked.length,submitted:false}};
}
export {attestedReadPilot,readiness};
