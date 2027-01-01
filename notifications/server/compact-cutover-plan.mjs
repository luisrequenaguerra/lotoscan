// Internal migration adapter. No routes, storage mutations or sends.
// Group only compatible single-date receipts; preserve each original
// revision and expiry. Multi-date, sports round, oversized and invalid
// groups stay in the current production registry, not a second sender.
import prize from '../../integration/prize-engine.js';
import {createProjection} from '../client/receipt-projection.mjs';
import {createRouting} from './routing.mjs';
import {publicationClear} from './delivery-fence.mjs';
const dateKey=/^[A-Z]{4}:date:\d{4}-\d{2}-\d{2}$/;
const id=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const ctx=(owner,route,revision)=>({installationId:owner,ticketId:'compact-cutover-v1-'+route.replaceAll(':','-'),revision,purpose:'receipt'});
const sourceContext=(owner,row)=>({installationId:owner,ticketId:row.ticket_id,revision:row.revision,purpose:'receipt'});
const fingerprint=rows=>JSON.stringify(rows);
function createCompactCutoverPlan({db,sourceCipher,compactCipher,nowSeconds}){
 if(sourceCipher===compactCipher)throw Error('distinct compact cipher required');
 const engine=prize.createPrizeEngine({strictHorseEvidence:true}),project=createProjection(engine).project,routing=createRouting(engine);
 async function read(owner,t){
  const r=await db.prepare(`SELECT p.ticket_id,p.revision,p.receipt_cipher,p.expires_at,i.expires_at AS installation_expiry,(SELECT release FROM publication_checkpoint WHERE id=1) AS release,
  (SELECT json_group_array(draw_key) FROM (SELECT draw_key FROM draw_routes r WHERE r.installation_id=p.installation_id AND r.ticket_id=p.ticket_id AND r.revision=p.revision ORDER BY draw_key)) AS routes
  FROM pending_tickets p JOIN installations i ON i.id=p.installation_id
  JOIN ticket_heads h ON h.installation_id=p.installation_id AND h.ticket_id=p.ticket_id AND h.revision=p.revision
  WHERE p.installation_id=? AND i.platform='web' AND h.state='pending' AND p.expires_at>? AND i.expires_at>? AND ${publicationClear}
  ORDER BY p.ticket_id LIMIT 101`).bind(owner,t,t).all();
  if(r.success!==true||!Array.isArray(r.results)||r.results.length>100)throw Error('cutover scope');
  return r.results;
 }
 async function prepare(owner,revision){
  if(!id(owner)||!Number.isSafeInteger(revision)||revision<1)throw Error('cutover identity');
  const t=nowSeconds();if(!Number.isSafeInteger(t)||t<1)throw Error('clock');
  const rows=await read(owner,t),groups=new Map(),legacy=[];
  for(const row of rows){
   const keys=JSON.parse(row.routes);
   if(!Array.isArray(keys)||keys.length!==1||!dateKey.test(keys[0])){legacy.push(row.ticket_id);continue}
   const group=groups.get(keys[0])??[];group.push(row);groups.set(keys[0],group);
  }
  const compact=[];
  for(const [route,group] of groups){
   // Never silently split a draw or exceed the compact payload bound.
   if(group.length>10){legacy.push(...group.map(r=>r.ticket_id));continue}
   try{
    const members=[];
    for(const row of group){
     const record=project(await sourceCipher.open(row.receipt_cipher,sourceContext(owner,row)));
     if(!record||JSON.stringify(routing.ticketKeys(record))!==JSON.stringify([route]))throw Error('route mismatch');
     members.push({ticketId:row.ticket_id,revision:row.revision,expiresAt:row.expires_at,record});
    }
    const value={v:1,route,members},context=ctx(owner,route,revision);
    const envelope=await compactCipher.seal(value,context);
    if(JSON.stringify(await compactCipher.open(envelope,context))!==JSON.stringify(value))throw Error('compact roundtrip');
    compact.push({route,revision,envelope,count:members.length,expiresAt:Math.min(...members.map(m=>m.expiresAt)),members:members.map(({ticketId,revision,expiresAt})=>({ticketId,revision,expiresAt}))});
   }catch{legacy.push(...group.map(r=>r.ticket_id))}
  }
  const after=nowSeconds();
  if(!Number.isSafeInteger(after)||after<t||fingerprint(rows)!==fingerprint(await read(owner,after)))return {state:'stale',compact:[],legacyCount:0,authorized:false};
  if(compact.reduce((n,g)=>n+g.count,0)+legacy.length!==rows.length)throw Error('cutover accounting');
  return {state:'prepared',compact,legacyCount:legacy.length,total:rows.length,authorized:false};
 }
 return Object.freeze({prepare});
}
export {createCompactCutoverPlan};
