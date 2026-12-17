// Browser-side manual pilot, emitted as an ES module by the isolated PWA.
import {manualId,manualRecord,dateBounds,madridDay} from './personal-manual-record.mjs';
function createManualController({storage,installationId,isEnabled,transport,createJournal,createSync}){
 const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':x!==null&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
 const project=x=>{
  try{const r=x.receipt,p=manualRecord(r.drawDate,r.selections.map(s=>s.main),r.complements.reintegro);return canonical(p)===canonical(x)?p:null}catch{return null}
 };
 // Preserve the previous three fictitious tests without touching their journal.
 const key='lotoscan_manual_pilot_journal_v1';
 const journal=createJournal({storage:{getItem:()=>storage.getItem(key),setItem:(_,v)=>storage.setItem(key,v)},installationId,project});
 const view=()=>{const entries=journal.list();if(entries.length>1||entries.some(e=>e.ticketId!==manualId))throw Error('wrong pilot journal');return entries[0]??null};
 const sync=createSync({journal,isEnabled,transport:{
  syncMany:async items=>{
   if(items.length!==1||items[0].ticketId!==manualId||!project(items[0].record))throw Error('manual scope');
   const {revision,record:{receipt:r}}=items[0];
   return [await transport.sync({revision,drawDate:r.drawDate,bets:r.selections.map(s=>s.main),reintegro:r.complements.reintegro})];
  },
  status:({ticketId,revision})=>{if(ticketId!==manualId)throw Error('manual scope');return transport.status(revision)},
  remove:({ticketId,revision})=>{if(ticketId!==manualId)throw Error('manual scope');return transport.remove(revision)}
 }});
 let busy=false;
 async function execute(fn){if(busy||!isEnabled())return {state:'disabled'};busy=true;try{return await fn()}finally{busy=false}}
 const register=(day,bets,reintegro)=>execute(async()=>{
  view();
  const r=manualRecord(day,bets,reintegro),old=view();
  if(old?.state==='blocked')throw Error('Registro bloqueado');
  journal.stage(manualId,r);
  await sync.flush();return view();
 });
 const refresh=()=>execute(async()=>{
  const entry=view();if(!entry)return null;
  if(['ambiguous','confirmed'].includes(entry.state))journal.observe(manualId,entry.revision,await transport.status(entry.revision));
  return view();
 });
 const remove=()=>execute(async()=>{if(view())journal.stage(manualId,null);await sync.flush();return view()});
 return Object.freeze({view,register,refresh,remove});
}
function browserSource(){
 return [`import {createPersonalJournal} from './journal.js';`,`import {createPersonalSync} from './sync.js';`,`const manualId=${JSON.stringify(manualId)};`,manualRecord.toString(),madridDay.toString(),dateBounds.toString(),createManualController.toString(),`export {dateBounds}; export const createController=opts=>createManualController({...opts,createJournal:createPersonalJournal,createSync:createPersonalSync});`].join('\n');
}
export {createManualController,browserSource};
