import {deploymentEvidence,makeAttestation} from './publication-attestation.mjs';
import {publicationArtifactLimit} from './publication-artifact-limits.mjs';
function createPagesPlanBuilder({planner,readCommitArtifact,isAncestor,makeReader,hashBytes,decodeJson,nationalArtifactPath}){
 const hex=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
 const root='resultados/selae-interfaz.json',hip='resultados/hipica-complementaria.json',manifest='resultados/lnac/manifest.json';
 async function buildVerified(from,to,attested=false,nowSeconds=null,supersedes=null,carry=[]){
  if(!hex(from)||!hex(to)||from===to||!await isAncestor(from,to))throw Error('invalid publication ancestry');
  if(supersedes!==null&&(!attested||!hex(supersedes)||supersedes===from||supersedes===to||!await isAncestor(from,supersedes)||!await isAncestor(supersedes,to)))throw Error('invalid replacement ancestry');
  const reader=makeReader(to);const deployment=await reader.assertPublished();
  const evidence=attested?deploymentEvidence(deployment,to):null;
  const previous=await planner.index(from,p=>readCommitArtifact(from,p));
  const current=await planner.index(to,p=>readCommitArtifact(to,p));
  const plan=planner.plan(previous,current,carry);
  if(plan.conflicts.length)throw Error('publication conflicts require review');
  if(plan.events.length>128||plan.blocked.length>128)throw Error('publication work exceeds production bound');
  // Validate exactly the bytes served, once per shared artifact, even for
  // a no-op publication. National files are checked only for changed draws.
  const seen=new Map();
  async function verified(path,max){
   if(!seen.has(path))seen.set(path,(async()=>{
    const bytes=await reader.readPublishedArtifact(to,path,max);
    const local=await readCommitArtifact(to,path);
    if(!(bytes instanceof Uint8Array)||!(local instanceof Uint8Array)||bytes.length!==local.length||await hashBytes(bytes)!==await hashBytes(local))throw Error('publication checkout mismatch');
    return bytes;
   })());
   return seen.get(path);
  }
  await verified(root,4194304);await verified(hip,1048576);
  const m=decodeJson(await verified(manifest,262144));
  for(const item of plan.events){
   const d=item.draft;
   if(d.code==='LNAC'){
    const entries=m.draws.filter(x=>x.date===d.date);
    if(entries.length!==1)throw Error('national manifest mismatch');
    const path=nationalArtifactPath(entries[0],d.date,d.drawId);
    const bytes=await verified(path,publicationArtifactLimit(path));
    if(await hashBytes(bytes)!==d.supplementDigest||await hashBytes(await verified(manifest,262144))!==d.digest)throw Error('national digest mismatch');
   }else{
    if(await hashBytes(await verified(root,4194304))!==d.digest)throw Error('draw digest mismatch');
    if(d.supplementDigest!==null&&await hashBytes(await verified(hip,1048576))!==d.supplementDigest)throw Error('horse digest mismatch');
   }
  }
  if(!attested)return plan;
  const artifacts={normal:await hashBytes(await verified(root,4194304)),hipica:await hashBytes(await verified(hip,1048576)),national:await hashBytes(await verified(manifest,262144))};
  return makeAttestation(plan,supersedes===null?evidence:{...evidence,supersedes},artifacts,nowSeconds);
 }
 return Object.freeze({build:(from,to)=>buildVerified(from,to),buildAttested:(from,to,nowSeconds,supersedes=null,carry=[])=>buildVerified(from,to,true,nowSeconds,supersedes,carry)});
}
export {createPagesPlanBuilder};
