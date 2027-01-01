// Research adapter. Reuses production receipt projection, routing, AES-GCM
// and prize policy, without accepting real registrations or sending pushes.
// Use a dedicated test keyring; the synthetic context must not share live keys.
import wallet from '../../integration/wallet-v1.js';
import prize from '../../integration/prize-engine.js';
import service from '../../integration/wallet-service.js';
import {createProjection} from '../client/receipt-projection.mjs';
import {createRouting} from '../server/routing.mjs';
import {createNotificationPolicy} from '../client/policy.mjs';
function createCompactSnapshot({cipher,projectionSnapshot={},maxMembers=10}){
 if(!Number.isInteger(maxMembers)||maxMembers<1||maxMembers>20)throw Error('member limit');
 const engine=prize.createPrizeEngine({...projectionSnapshot,strictHorseEvidence:true});
 const project=createProjection(engine),routes=createRouting(engine),policy=createNotificationPolicy();
 const validId=s=>typeof s==='string'&&/^(?:[A-Za-z0-9_-]{1,128}|receipt:[A-Za-z0-9_-]{1,120})$/.test(s);
 function context(owner,draw,revision){
  if(typeof owner!=='string'||!/^[a-f0-9]{32}$/.test(owner)||typeof draw!=='string'||!/^[A-Z]{4}:\d{4}-\d{2}-\d{2}$/.test(draw)||!Number.isSafeInteger(revision)||revision<1)throw Error('invalid snapshot identity');
  return {installationId:owner,ticketId:'compact-lab-'+draw.replace(':','-'),revision,purpose:'receipt'};
 }
 function validated(draw,items){
  if(!Array.isArray(items)||items.length<1||items.length>maxMembers)throw Error('invalid members');
  const ids=new Set();
  return items.map(x=>{
   if(!x||Object.keys(x).sort().join(',')!=='record,revision,ticketId'||!validId(x.ticketId)||ids.has(x.ticketId)||!Number.isSafeInteger(x.revision)||x.revision<1)throw Error('invalid member');
   ids.add(x.ticketId);
   const record=project.project(x.record);
   // Deliberately only single-date, non-sports routes at this stage.
   const keys=record?routes.ticketKeys(record):[];
   if(keys.length!==1||keys[0]!==draw.replace(':',':date:'))throw Error('route mismatch');
   return {ticketId:x.ticketId,revision:x.revision,record};
  });
 }
 async function seal(owner,draw,revision,items){
  const ctx=context(owner,draw,revision),members=validated(draw,items);
  // createCrypto enforces a 16000 byte plaintext limit. Never truncate receipts.
  return cipher.seal({v:1,members},ctx);
 }
 async function open(owner,draw,revision,envelope){
  const data=await cipher.open(envelope,context(owner,draw,revision));
  if(!data||Object.keys(data).sort().join(',')!=='members,v'||data.v!==1)throw Error('invalid snapshot payload');
  return validated(draw,data.members);
 }
 function evaluator(trustedSnapshot,{reuseDates=false}={}){
  const checker=prize.createPrizeEngine({...trustedSnapshot,strictHorseEvidence:true});
  const svc=service.createWalletService(wallet,checker);
  return members=>members.map(m=>{
   let state=null;
   try{
    if(reuseDates&&m.record?.kind==='receipt'&&m.record.schemaVersion===1){
     // dates() itself validates the receipt. check() validates again.
     // Preserve the saved calendar comparison from checkRecord and use
     // the same dates for classifyCheck, not a second dates() call.
     // No cross-receipt or cross-invocation cache, no result reuse.
     const dates=checker.dates(m.record.receipt);
     if(Array.isArray(dates)&&(m.record.drawDates===null||JSON.stringify(m.record.drawDates)===JSON.stringify(dates))){
      state=policy.classifyCheck(checker.check(m.record.receipt),dates);
     }
    }else if(checker.validate(m.record.receipt).ready)state=policy.classifyCheck(svc.checkRecord({...m.record,id:m.ticketId}),checker.dates(m.record.receipt));
   }catch{}
   return {ticketId:m.ticketId,revision:m.revision,state};
  });
 }
 return Object.freeze({seal,open,evaluator});
}
export {createCompactSnapshot};
