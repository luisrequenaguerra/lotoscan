import {normalizedQuality,qualityHistory} from './publication-quality.mjs';
import {publicationArtifactLimit} from './publication-artifact-limits.mjs';
import {nationalArtifactPath,nationalArtifactIdentity} from './national-publication-path.mjs';
function createPublicationGate({verifySignature,hashBytes,decodeJson,readPublishedArtifact,publicationKeys,nowSeconds}){
 const codes=new Set(['BONO','LAPR','EMIL','EDMS','ELGR','LAQU','QGOL','LOTU','QUPL','LNAC']);
 const hex=(x,n)=>typeof x==='string'&&x.length===n&&/^[a-f0-9]+$/.test(x);
 const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
 const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 const sports=c=>c==='LAQU'||c==='QGOL';
 const horses=c=>c==='LOTU'||c==='QUPL';
 const fields='code,date,digest,drawId,issuedAt,release,round,season,supplementDigest,v';
 function valid(e){
  if(!object(e)||Object.keys(e).sort().join(',')!==fields||e.v!==1||!codes.has(e.code)||!date(e.date)||!hex(e.release,40)||typeof e.drawId!=='string'||!/^\d{10}$/.test(e.drawId)||!hex(e.digest,64)||!Number.isSafeInteger(e.issuedAt)||e.issuedAt<0)return false;
  if(sports(e.code)){if(typeof e.round!=='string'||!/^[1-9]\d{0,2}$/.test(e.round)||typeof e.season!=='string'||!/^\d{4}-\d{4}$/.test(e.season)||Number(e.season.slice(5))!==Number(e.season.slice(0,4))+1)return false}
  else if(e.round!==null||e.season!==null)return false;
  return (horses(e.code)||e.code==='LNAC')?hex(e.supplementDigest,64):e.supplementDigest===null;
 }
 function signedText(e){
  if(!valid(e))throw Error('invalid publication event');
  // Fixed field order, not caller JSON order; no arbitrary URLs or paths.
  return JSON.stringify(['lotoscan-published-result-v1',e.v,e.release,e.code,e.date,e.drawId,e.round,e.season,e.digest,e.supplementDigest,e.issuedAt]);
 }
 async function checkedArtifact(release,path,digest,max){
  // The trusted adapter MUST verify the immutable release was actually published,
  // not merely committed or present in a preview. No user-provided location.
  const bytes=await readPublishedArtifact(release,path,max);
  if(!(bytes instanceof Uint8Array)||bytes.length===0||bytes.length>max||await hashBytes(bytes)!==digest)throw Error('published artifact mismatch');
  const data=decodeJson(bytes);if(!object(data))throw Error('invalid artifact');return data;
 }
 async function accept(input,signature){
  // Copy primitives before any async operation to avoid changing signed metadata.
  const text=signedText(input),e={...input};
  const now=nowSeconds();
  if(!Number.isSafeInteger(now)||now<0||e.issuedAt<now-86400||e.issuedAt>now+60||!hex(signature,64)||!await verifySignature(text,signature))throw Error('publication authentication failed');
  const keys=publicationKeys(e);
  if(!Array.isArray(keys)||keys.length!==(sports(e.code)?2:1))throw Error('invalid publication routing');
  let snapshot;
  if(e.code==='LNAC'){
   const manifest=await checkedArtifact(e.release,'resultados/lnac/manifest.json',e.digest,262144);
   const entries=Array.isArray(manifest.draws)?manifest.draws.filter(d=>d?.date===e.date):[];
   if(entries.length!==1)throw Error('national draw not published');
   const path=nationalArtifactPath(entries[0],e.date,e.drawId);
   const row=await checkedArtifact(e.release,path,e.supplementDigest,publicationArtifactLimit(path));
   if(!nationalArtifactIdentity(row,path,e.date,e.drawId))throw Error('national identity mismatch');
   snapshot={games:{},national:{[e.date]:row}};
  }else{
   const data=await checkedArtifact(e.release,'resultados/selae-interfaz.json',e.digest,4194304);
   const row=data.games?.[e.code]?.[e.date],d=row?.draw;
   if(data.provider!=='SELAE'||data.schema_version!=='1'||!object(data.games)||normalizedQuality(e.code,e.date,row)!==null||d?.id_sorteo!==e.drawId)throw Error('normalized draw identity or quality mismatch');
   if(sports(e.code)&&(d.jornada!==e.round||d.temporada!==e.season))throw Error('sports identity mismatch');
   // Every day of a pass must meet the same quality boundary as its trigger.
   // Incomplete historical rows cannot settle a ticket indirectly.
   const hipica=horses(e.code)?await checkedArtifact(e.release,'resultados/hipica-complementaria.json',e.supplementDigest,1048576):null;
   const history=qualityHistory(e.code,data.games[e.code],hipica);
   if(!Object.hasOwn(history,e.date))throw Error('publication complement incomplete');
   snapshot={games:{[e.code]:history},national:{}};
   if(hipica)snapshot.hipica=Object.fromEntries(Object.keys(history).map(day=>[day,hipica[day]]));
  }
  // An ID for future durable idempotency, not itself a replay database.
  return {id:e.release+':'+e.code+':'+e.drawId,keys,snapshot};
 }
 return Object.freeze({accept,signedText});
}
// Separate publisher credential: never use the lab admin or device secret.
async function publicationCrypto(webcrypto,rawKey){
 if(!(rawKey instanceof Uint8Array)||rawKey.length!==32)throw Error('invalid publication key');
 const enc=new TextEncoder(),hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
 const key=await webcrypto.subtle.importKey('raw',rawKey.slice(),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 return {verifySignature:async(text,signature)=>/^[a-f0-9]{64}$/.test(signature)&&webcrypto.subtle.verify('HMAC',key,Uint8Array.from(signature.match(/../g),s=>parseInt(s,16)),enc.encode(text)),hashBytes:async bytes=>hex(new Uint8Array(await webcrypto.subtle.digest('SHA-256',bytes))),decodeJson:bytes=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))};
}
export {createPublicationGate,publicationCrypto};
