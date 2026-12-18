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
// Literal browser module: never serialize functions transformed by the Worker bundler.
const browserModule="import {createPersonalJournal} from './journal.js';\nimport {createPersonalSync} from './sync.js';\nconst manualId='pilot-manual-bonoloto-v1';\nfunction manualRecord(drawDate,bets,reintegro){\n if(typeof drawDate!=='string'||!/^\\d{4}-\\d{2}-\\d{2}$/.test(drawDate))throw Error('Fecha inválida');\n const day=new Date(drawDate+'T00:00:00Z');\n if(!Number.isFinite(+day)||day.toISOString().slice(0,10)!==drawDate)throw Error('Fecha inválida');\n if(!Array.isArray(bets)||bets.length!==2||!bets.every(b=>Array.isArray(b)&&b.length===6&&b.every(n=>Number.isSafeInteger(n)&&n>=1&&n<=49)&&new Set(b).size===6))throw Error('Introduce dos apuestas de seis números distintos entre 1 y 49');\n if(!Number.isSafeInteger(reintegro)||reintegro<0||reintegro>9)throw Error('Reintegro inválido');\n const evidence=Object.fromEntries(['game','drawDate','modality','selections','complements.reintegro'].map(k=>[k,{source:'manual',state:'confirmed'}]));\n return {kind:'receipt',schemaVersion:1,receipt:{game:'bonoloto',drawDate,drawCode:null,drawCount:1,subscription:0,modality:'several',selections:bets.map(b=>({main:[...b].sort((a,b)=>a-b),extra:[]})),amountCents:null,complements:{reintegro},evidence},drawDates:[drawDate]};\n}\nfunction madridDay(now=Date.now()){\n const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now));\n return ['year','month','day'].map(k=>p.find(x=>x.type===k).value).join('-');\n}\nfunction dateBounds(now=Date.now()){\n const min=madridDay(now),max=new Date(Date.parse(min+'T00:00:00Z')+7*86400000).toISOString().slice(0,10);return {min,max};\n}\nfunction createManualController({storage,installationId,isEnabled,transport,createJournal,createSync}){\n const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':x!==null&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);\n const project=x=>{\n  try{const r=x.receipt,p=manualRecord(r.drawDate,r.selections.map(s=>s.main),r.complements.reintegro);return canonical(p)===canonical(x)?p:null}catch{return null}\n };\n // Preserve the previous three fictitious tests without touching their journal.\n const key='lotoscan_manual_pilot_journal_v1';\n const journal=createJournal({storage:{getItem:()=>storage.getItem(key),setItem:(_,v)=>storage.setItem(key,v)},installationId,project});\n const view=()=>{const entries=journal.list();if(entries.length>1||entries.some(e=>e.ticketId!==manualId))throw Error('wrong pilot journal');return entries[0]??null};\n const sync=createSync({journal,isEnabled,transport:{\n  syncMany:async items=>{\n   if(items.length!==1||items[0].ticketId!==manualId||!project(items[0].record))throw Error('manual scope');\n   const {revision,record:{receipt:r}}=items[0];\n   return [await transport.sync({revision,drawDate:r.drawDate,bets:r.selections.map(s=>s.main),reintegro:r.complements.reintegro})];\n  },\n  status:({ticketId,revision})=>{if(ticketId!==manualId)throw Error('manual scope');return transport.status(revision)},\n  remove:({ticketId,revision})=>{if(ticketId!==manualId)throw Error('manual scope');return transport.remove(revision)}\n }});\n let busy=false;\n async function execute(fn){if(busy||!isEnabled())return {state:'disabled'};busy=true;try{return await fn()}finally{busy=false}}\n const register=(day,bets,reintegro)=>execute(async()=>{\n  view();\n  const r=manualRecord(day,bets,reintegro),old=view();\n  if(old?.state==='blocked')throw Error('Registro bloqueado');\n  journal.stage(manualId,r);\n  await sync.flush();return view();\n });\n const refresh=()=>execute(async()=>{\n  const entry=view();if(!entry)return null;\n  if(['ambiguous','confirmed'].includes(entry.state))journal.observe(manualId,entry.revision,await transport.status(entry.revision));\n  return view();\n });\n const remove=()=>execute(async()=>{if(view())journal.stage(manualId,null);await sync.flush();return view()});\n return Object.freeze({view,register,refresh,remove});\n}\n\nexport {dateBounds};\nexport const createController=opts=>createManualController({...opts,createJournal:createPersonalJournal,createSync:createPersonalSync});\n";
function browserSource(){return browserModule}
export {createManualController,browserSource};
