import {drawQuality} from './publication-quality.mjs';
// Independent verification after the receiving intake authenticates the
// complete v2 payload. Never use an unsigned request as deployment evidence.
import {assertAttestation} from './publication-attestation.mjs';
import {createPagesPublicationReader} from './pages-publication-reader.mjs';
import {publicationArtifactLimit} from './publication-artifact-limits.mjs';
import {nationalArtifactPath,nationalArtifactIdentity} from './national-publication-path.mjs';
const root='resultados/selae-interfaz.json',hip='resultados/hipica-complementaria.json',manifest='resultados/lnac/manifest.json';
const codes=['BONO','LAPR','EMIL','EDMS','ELGR','LAQU','QGOL','LOTU','QUPL'];
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
function createAttestedArtifactVerifier({webcrypto=crypto,fetcher,nowSeconds=()=>Math.floor(Date.now()/1000),onArtifact=()=>{}}){
 async function verifyArtifacts(input){
  // Snapshot before async work; caller authenticated the exact payload.
  const body=structuredClone(input);
  assertAttestation(body,nowSeconds());
  const {plan,proof}=body;
  // Production subrequest budget. Large backfills require an explicit design,
  // not silent partial acceptance or a forced checkpoint.
  if(plan.events.filter(e=>e.draft.code==='LNAC').length>8)throw Error('national verification budget exceeded');
  const reader=createPagesPublicationReader({release:proof.release,fetcher,verifyDeployment:async r=>r===proof.release});
  async function checked(path,digest){
   const bytes=await reader.readPublishedArtifact(proof.release,path,publicationArtifactLimit(path));
   if(hex(new Uint8Array(await webcrypto.subtle.digest('SHA-256',bytes)))!==digest)throw Error('attested artifact mismatch');
   onArtifact(path,bytes.length);
   const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
   if(!object(data))throw Error('attested artifact invalid');
   return data;
  }
  // All shared files are verified once, even for an empty plan.
  const normal=await checked(root,proof.artifacts.normal);
  const horses=await checked(hip,proof.artifacts.hipica);
  const national=await checked(manifest,proof.artifacts.national);
  if(normal.provider!=='SELAE'||normal.schema_version!=='1'||!object(normal.games)||Object.keys(normal.games).sort().join(',')!==[...codes].sort().join(',')||codes.some(c=>!object(normal.games[c])||!Object.keys(normal.games[c]).length)||national.version!==1||!Array.isArray(national.draws)||!national.draws.length)throw Error('attested archive contract');
  for(const {draft:d} of plan.events){
   if(d.code==='LNAC'){
    const entries=national.draws.filter(e=>e?.date===d.date);
    if(entries.length!==1)throw Error('national manifest mismatch');
    const path=nationalArtifactPath(entries[0],d.date,d.drawId),row=await checked(path,d.supplementDigest);
    if(!nationalArtifactIdentity(row,path,d.date,d.drawId))throw Error('national identity mismatch');
    continue;
   }
   const row=normal.games[d.code]?.[d.date];
   const reason=drawQuality(d.code,d.date,row,horses[d.date]);
   if(reason==='horse_complement_missing')throw Error('attested horse complement missing');
   if(reason==='sports_identity')throw Error('attested sports identity');
   if(reason!==null||row.draw.id_sorteo!==d.drawId)throw Error('attested draw quality or identity');
   if(['LAQU','QGOL'].includes(d.code)&&(row.draw.jornada!==d.round||row.draw.temporada!==d.season))throw Error('attested sports identity');
   if(['LOTU','QUPL'].includes(d.code)&&(!object(horses[d.date])||horses[d.date].date!==d.date))throw Error('attested horse complement missing');
  }
  return true;
 }
 return Object.freeze({verifyArtifacts});
}
export {createAttestedArtifactVerifier};
