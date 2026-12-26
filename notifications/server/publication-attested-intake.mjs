// General v2 receiver core. No HTTP route or deployment flag here.
// The publisher authenticates exact bytes, successful deployment and ancestry;
// the independent verifier must check actual served artifact digests.
import {assertAttestation} from './publication-attestation.mjs';
function createAttestedIntake({store,verify,verifyArtifacts,nowSeconds}){
 const result=(status,body)=>({status,body}),err=(status,error)=>result(status,{ok:false,error});
 async function handle({timestamp,signature,bytes}){
  const now=nowSeconds();
  if(!Number.isSafeInteger(now)||now<0||typeof timestamp!=='string'||!/^[1-9]\d{0,12}$/.test(timestamp)||Math.abs(now-Number(timestamp))>300||typeof signature!=='string'||!/^[a-f0-9]{64}$/.test(signature)||!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>98304)return err(401,'unauthorized');
  if(await verify(timestamp,bytes,signature)!==true)return err(401,'unauthorized');
  let body;try{body=assertAttestation(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),now)}catch{return err(400,'invalid_attestation')}
  try{
   const replay=await store.replay(body,now);
   if(replay)return result(200,{ok:true,...replay});
   const active=await store.active(),supersedes=body.proof.supersedes??null;
   if(active!==supersedes)return err(409,active===null?'replacement_stale':'publication_pending');
   if(await store.checkpoint()!==body.plan.from)return err(409,'checkpoint_changed');
   try{if(await verifyArtifacts(body)!==true)return err(503,'publication_unavailable')}catch{return err(503,'publication_unavailable')}
   const submitted=await store.submit(body,nowSeconds());
   return submitted?result(submitted.duplicate?200:202,{ok:true,...submitted}):err(409,'checkpoint_changed');
  }catch{return err(409,'attestation_conflict')}
 }
 return Object.freeze({handle});
}
export {createAttestedIntake};
