// Internal registration snapshot reader; no route, enrollment or writes.
import prize from '../../integration/prize-engine.js';
import {createProjection} from '../client/receipt-projection.mjs';
import {assertAttestation} from './publication-attestation.mjs';
import {createPagesPublicationReader} from './pages-publication-reader.mjs';
import {publicationArtifactLimit} from './publication-artifact-limits.mjs';
import {nationalArtifactPath,nationalArtifactIdentity} from './national-publication-path.mjs';
import {drawQuality} from './publication-quality.mjs';
const root='resultados/selae-interfaz.json',hip='resultados/hipica-complementaria.json',manifest='resultados/lnac/manifest.json';
const codes=Object.freeze({bonoloto:'BONO',primitiva:'LAPR',euromillones:'EMIL',eurodreams:'EDMS',gordo:'ELGR',quiniela:'LAQU',quinigol:'QGOL',lototurf:'LOTU',quintuple:'QUPL',loteria_nacional:'LNAC'});
const sha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const hex=b=>Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
const checkpointSql=`SELECT c.release,a.base_release,a.events_json,a.blocked_json,a.proof_json
 FROM publication_checkpoint c JOIN publication_batches b ON b.release=c.release
 JOIN publication_attestations a ON a.release=c.release
 WHERE c.id=1 AND b.state='done' AND b.superseded_by IS NULL
 AND a.base_release=b.base_release AND a.events_json=b.events_json AND a.blocked_json=b.blocked_json
 AND EXISTS(SELECT 1 FROM notification_production_guard WHERE id=1 AND environment='lotoscan-notifications-production-v1')
 AND NOT EXISTS(SELECT 1 FROM publication_batches WHERE state='active' AND superseded_by IS NULL)`;
function createRegistrationSnapshotReader({db,webcrypto=crypto,fetcher,nowSeconds=()=>Math.floor(Date.now()/1000),onArtifact=()=>{}}){
 // The caller MUST authenticate the installation before using this reader.
 // No caller-supplied snapshot, release, URLs, paths or unchecked dates.
 const project=createProjection(prize.createPrizeEngine()).project;
 async function loadMany(records){
  // One bounded invocation, never an isolate/global cache. A caller must
  // authenticate every record before using this internal method.
  if(!Array.isArray(records)||records.length<1||records.length>8)throw Error('registration batch limit');
  const projectedRecords=records.map(record=>project(record));
  const outcomes=state=>projectedRecords.map(p=>({state:p?state:'unsupported'}));
  if(!projectedRecords.some(Boolean))return outcomes('unsupported');
  const row=await db.prepare(checkpointSql).first();
  if(!row)return outcomes('retry_publication');
  if(!sha(row.release))throw Error('registration checkpoint invalid');
  const release=row.release,att=assertAttestation({v:2,op:'submit',plan:{from:row.base_release,to:release,events:JSON.parse(row.events_json),blocked:JSON.parse(row.blocked_json),conflicts:[]},proof:JSON.parse(row.proof_json)},nowSeconds());
  const reader=createPagesPublicationReader({release,fetcher,verifyDeployment:async v=>v===att.proof.release});
  const artifacts=new Map();
  async function checked(path,digest=null){
   const key=path+':'+(digest??'');
   if(artifacts.has(key))return artifacts.get(key);
   const bytes=await reader.readPublishedArtifact(release,path,publicationArtifactLimit(path));
   if(digest!==null&&hex(new Uint8Array(await webcrypto.subtle.digest('SHA-256',bytes)))!==digest)throw Error('registration artifact digest mismatch');
   onArtifact(path,bytes.length);
   const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
   if(!object(data))throw Error('registration artifact invalid');
   artifacts.set(key,data);
   return data;
  }
  async function scoped(projected){
   if(!projected)return {state:'unsupported'};
   const r=projected.receipt,code=codes[r.game],dates=new Set(projected.drawDates);
   if(!code||dates.size===0)return {state:'unsupported'};
   const snapshot={games:{},national:{}};
  if(code==='LNAC'){
   // National receipts cover one draw. Manifest is attested; the detail
   // must match immutable bytes and current public bytes at that release.
   if(dates.size!==1)throw Error('national date scope');
   const m=await checked(manifest,att.proof.artifacts.national);
   if(m.version!==1||!Array.isArray(m.draws)||!m.draws.length)throw Error('registration manifest invalid');
   const entries=m.draws.filter(e=>e?.date===r.drawDate);
   if(entries.length>1)throw Error('registration national ambiguity');
   if(entries.length===1){
    const path=nationalArtifactPath(entries[0],r.drawDate);
    const detail=await checked(path);
    if(!nationalArtifactIdentity(detail,path,r.drawDate,detail.drawIdSorteo))throw Error('registration national identity');
    snapshot.national[r.drawDate]=detail;
   }
  }else{
   const data=await checked(root,att.proof.artifacts.normal);
   if(data.provider!=='SELAE'||data.schema_version!=='1'||!object(data.games)||Object.keys(data.games).sort().join(',')!==Object.values(codes).filter(c=>c!=='LNAC').sort().join(',')||!object(data.games[code])||!Object.keys(data.games[code]).length)throw Error('registration archive invalid');
   const history=data.games[code],horse=['LOTU','QUPL'].includes(code),sport=['LAQU','QGOL'].includes(code);
   const extra=horse?await checked(hip,att.proof.artifacts.hipica):null;
   // Include all matching round dates, plus the receipt date to preserve
   // the engine's date/round contradiction check. Reject ambiguity rather
   // than hiding an invalid matching row by filtering it out.
   if(sport&&r.jornada&&r.season){
    const matches=Object.entries(history).filter(([,v])=>v?.draw?.temporada===r.season&&Number(v.draw.jornada)===Number(r.jornada));
    if(matches.length>1)throw Error('registration sports ambiguity');
    for(const [date] of matches)dates.add(date);
   }
   const selected={};if(horse)snapshot.hipica={};
   for(const date of dates){
    const item=history[date];
    if(drawQuality(code,date,item,extra?.[date])!==null)continue;
    selected[date]=item;if(horse)snapshot.hipica[date]=extra[date];
   }
   snapshot.games[code]=selected;
  }
   return {state:'ready',snapshotRelease:release,trustedSnapshot:structuredClone(snapshot),projected};
  }
  // Sequential reads cap concurrency and reuse the verified JSON per batch.
  const result=[];
  for(const p of projectedRecords)result.push(await scoped(p));
  // The actual registry also fences every write with this exact release.
  const after=await db.prepare(checkpointSql).first();
  if(!after||after.release!==release||after.proof_json!==row.proof_json)return outcomes('retry_publication');
  return result;
 }
 async function load(record){return (await loadMany([record]))[0]}
 return Object.freeze({load,loadMany});
}
export {createRegistrationSnapshotReader};
