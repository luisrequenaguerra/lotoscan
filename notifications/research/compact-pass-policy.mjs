// Lab only: full dependency vector for multi-date receipts.
import prize from '../../integration/prize-engine.js';
import {createProjection} from '../client/receipt-projection.mjs';
import {createRouting} from '../server/routing.mjs';
import {createNotificationPolicy} from '../client/policy.mjs';
function createPassPolicy(){
 const engine=prize.createPrizeEngine({strictHorseEvidence:true});
 const project=createProjection(engine),routing=createRouting(engine),policy=createNotificationPolicy();
 function dependencies(record){
  const projected=project.project(record);
  if(!projected)return null;
  const keys=routing.ticketKeys(projected);
  return keys.length?{record:projected,keys:[...keys].sort()}:null;
 }
 function vector(keys,epochs){
  const out=[];
  for(const key of keys){
   const row=epochs.get(key);
   if(!row||row.ready!==true||!Number.isSafeInteger(row.epoch)||row.epoch<1)return null;
   out.push({key,epoch:row.epoch});
  }
  return out;
 }
 function check({record,ticketId,revision,epochs,trustedSnapshot}){
  const dep=dependencies(record);
  if(!dep)return {state:'unsupported'};
  const evidence=vector(dep.keys,epochs);
  if(!evidence)return {state:'pending'};
  const checker=prize.createPrizeEngine({...trustedSnapshot,strictHorseEvidence:true});
  const state=policy.classifyCheck(checker.check(dep.record.receipt),checker.dates(dep.record.receipt));
  return state?{state:'ready',ticketId,revision,resultState:state,evidence}:{state:'pending'};
 }
 function stillCurrent(plan,record,revision,epochs){
  if(plan?.state!=='ready'||plan.revision!==revision)return false;
  const dep=dependencies(record);
  if(!dep)return false;
  const fresh=vector(dep.keys,epochs);
  return !!fresh&&JSON.stringify(fresh)===JSON.stringify(plan.evidence);
 }
 return Object.freeze({dependencies,check,stillCurrent});
}
export {createPassPolicy};
