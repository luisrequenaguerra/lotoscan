import {drawQuality} from './publication-quality.mjs';
import {publicationArtifactLimit} from './publication-artifact-limits.mjs';
function createPublicationPlanner({hashBytes,decodeJson,encodeText,nationalArtifactPath,nationalArtifactIdentity}){
 const codes=['BONO','LAPR','EMIL','EDMS','ELGR','LAQU','QGOL','LOTU','QUPL'];
 const root='resultados/selae-interfaz.json',hip='resultados/hipica-complementaria.json',manifest='resultados/lnac/manifest.json';
 const horses=c=>c==='LOTU'||c==='QUPL',sports=c=>c==='LAQU'||c==='QGOL';
 const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
 const hex=(x,n)=>typeof x==='string'&&x.length===n&&/^[a-f0-9]+$/.test(x);
 function canonical(x){
  if(Array.isArray(x))return '['+x.map(canonical).join(',')+']';
  if(object(x))return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';
  return JSON.stringify(x);
 }
 async function digest(bytes){const h=await hashBytes(bytes);if(!hex(h,64))throw Error('invalid digest');return h}
 async function read(reader,path,limit){
  const bytes=await reader(path);
  if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>limit)throw Error('invalid publication artifact');
  const data=decodeJson(bytes);if(!object(data))throw Error('invalid publication JSON');
  return {data,digest:await digest(bytes)};
 }
 // Run on a trusted publisher checkout, not on request-provided file paths.
 // A complete index is necessary; missing/invalid archives must not become
 // a wave of apparently new draws.
 async function index(release,reader){
  if(!hex(release,40)||typeof reader!=='function')throw Error('invalid index source');
  const normal=await read(reader,root,4194304),horse=await read(reader,hip,1048576),national=await read(reader,manifest,262144);
  if(normal.data.provider!=='SELAE'||normal.data.schema_version!=='1'||!object(normal.data.games)||Object.keys(normal.data.games).sort().join(',')!==[...codes].sort().join(',')||national.data.version!==1||!Array.isArray(national.data.draws))throw Error('invalid index contract');
  const rows=new Map();
  async function add(code,day,drawId,round,season,content,digestValue,supplementDigest,reason){
   const key=code+':'+day;
   if(rows.has(key)||!date(day)||!hex(release,40)||typeof drawId!=='string'||!/^\d{10}$/.test(drawId))throw Error('invalid draw identity');
   const fingerprint=await digest(encodeText(canonical(content)));
   rows.set(key,{code,date:day,drawId,round,season,fingerprint,digest:digestValue,supplementDigest,reason});
  }
  for(const code of codes){
   const game=normal.data.games[code];
   if(!object(game)||Object.keys(game).length===0)throw Error('empty game archive');
   for(const [day,row] of Object.entries(game)){
    const d=row?.draw;
    if(d?.date!==day||d?.game_id!==code)throw Error('normalized identity mismatch');
    const round=sports(code)?d.jornada:null,season=sports(code)?d.temporada:null;
    const extra=horses(code)?horse.data[day]??null:null;
    const reason=drawQuality(code,day,row,extra);
    // The historical C/R diagnostic was explicitly accepted by normalizedQuality
    // even before its removal. It is not a change to the checked result.
    // Normalize ONLY that exact LOTU marker; retain all other fields/issues,
    // the quality decision, full artifact digest and supplemental evidence.
    const semanticRow=code==='LOTU'&&Array.isArray(row.issues)?{...row,issues:row.issues.filter(issue=>issue!=='lototurf_C_R_semantics_pending_validation')}:row;
    await add(code,day,d.id_sorteo,round,season,[semanticRow,extra],normal.digest,horses(code)?horse.digest:null,reason);
   }
  }
  if(!national.data.draws.length)throw Error('empty national archive');
  for(const entry of national.data.draws){
   const day=entry?.date;if(!date(day))throw Error('invalid national date');
   const path=nationalArtifactPath(entry,day);
   const item=await read(reader,path,publicationArtifactLimit(path)),d=item.data;
   if(!nationalArtifactIdentity(d,path,day,d.drawIdSorteo))throw Error('national identity mismatch');
   await add('LNAC',day,d.drawIdSorteo,null,null,d,national.digest,item.digest,null);
  }
  return {release,rows};
 }
 function plan(previous,current,carry=[]){
  if(!previous||!(previous.rows instanceof Map)||!current||!(current.rows instanceof Map)||!hex(previous.release,40)||!hex(current.release,40))throw Error('explicit baseline required');
  if(!Array.isArray(carry)||carry.length>256)throw Error('invalid blocked carry');
  const required=new Map();
  for(const item of carry){if(!item||typeof item.key!=='string'||typeof item.drawId!=='string'||!/^\d{10}$/.test(item.drawId)||!['result_quality','sports_identity','horse_complement_missing'].includes(item.reason)||required.has(item.key)&&required.get(item.key)!==item.drawId)throw Error('invalid blocked carry');required.set(item.key,item.drawId);}
  const events=[],blocked=[],conflicts=[];
  for(const [key,old] of previous.rows){
   const next=current.rows.get(key);
   if(!next||next.drawId!==old.drawId)conflicts.push({key,reason:next?'identity_changed':'draw_removed'});
  }
  for(const [key,ident] of required){const row=current.rows.get(key);if(!row||row.drawId!==ident){if(!conflicts.some(c=>c.key===key))conflicts.push({key,reason:row?'identity_changed':'draw_removed'});}}
  for(const [key,row] of current.rows){
   const old=previous.rows.get(key);
   if(old&&old.drawId!==row.drawId)continue;
   if(old&&old.fingerprint===row.fingerprint&&!required.has(key))continue;
   if(row.reason){blocked.push({key,drawId:row.drawId,reason:row.reason});continue}
   const {code,date,drawId,round,season,digest,supplementDigest}=row;
   events.push({key,kind:old?'updated':'new',draft:{v:1,release:current.release,code,date,drawId,round,season,digest,supplementDigest}});
  }
  // An archive loss or identity replacement blocks the entire release.
  return {from:previous.release,to:current.release,events:conflicts.length?[]:events,blocked,conflicts};
 }
 // Sign only immediately before each dispatch; the gate permits a 24h event age.
 async function signDraft(draft,issuedAt,signedText,sign){
  if(!Number.isSafeInteger(issuedAt)||issuedAt<0||Object.hasOwn(draft,'issuedAt'))throw Error('invalid signing time');
  const event={...draft,issuedAt};const signature=await sign(signedText(event));
  if(!hex(signature,64))throw Error('invalid signature');
  return {event,signature};
 }
 return Object.freeze({index,plan,signDraft});
}
export {createPublicationPlanner};
