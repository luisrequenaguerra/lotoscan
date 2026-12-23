// LAB ONLY. A bounded, per-owner/per-draw ledger. Persist encrypted, never
// store raw combinations in the closed/deleted entries. A complete snapshot
// must come from an authenticated sync, not an untrusted partial list.
const validId=s=>typeof s==='string'&&/^(?:[A-Za-z0-9_-]{1,128}|receipt:[A-Za-z0-9_-]{1,120})$/.test(s);
const positive=n=>Number.isSafeInteger(n)&&n>0;
const canonical=x=>JSON.stringify(x);
function planLateSnapshot(previous,revision,members){
 if(!positive(revision)||!Array.isArray(members)||members.length>10||new Set(members.map(m=>m?.ticketId)).size!==members.length||members.some(m=>!validId(m?.ticketId)||!positive(m.revision)||!m.record||typeof m.record!=='object'))throw Error('invalid snapshot');
 const old=previous??{revision:0,heads:[]};
 if(revision<=old.revision)return {state:'stale'};
 const incoming=new Map(members.map(m=>[m.ticketId,m])),heads=[];
 for(const h of old.heads){
  const m=incoming.get(h.ticketId);incoming.delete(h.ticketId);
  if(!m){
   heads.push({ticketId:h.ticketId,revision:h.revision,state:h.state==='closed'?'closed':'deleted'});
   continue;
  }
  if(m.revision<h.revision)return {state:'stale_member'};
  // An accepted or ambiguous attempt suppresses that receipt identity
  // within this draw, even if an unchanged full snapshot is uploaded again.
  // An edit to a closed receipt does not create another late push in this lab.
  if(h.state==='closed'){heads.push({ticketId:h.ticketId,revision:m.revision,state:'closed'});continue}
  if(h.state==='deleted'&&m.revision===h.revision)return {state:'stale_member'};
  if(h.state==='pending'&&m.revision===h.revision&&canonical(h.record)!==canonical(m.record))return {state:'revision_conflict'};
  heads.push({ticketId:m.ticketId,revision:m.revision,state:'pending',record:m.record});
 }
 for(const m of incoming.values())heads.push({ticketId:m.ticketId,revision:m.revision,state:'pending',record:m.record});
 if(heads.length>100)return {state:'capacity'};
 heads.sort((a,b)=>a.ticketId.localeCompare(b.ticketId));
 return {state:'ready',ledger:{revision,heads},pending:heads.filter(h=>h.state==='pending').map(({ticketId,revision,record})=>({ticketId,revision,record}))};
}
function closeLateSnapshot(ledger,selected,outcome){
 if(!['accepted','unknown','unsent'].includes(outcome)||!Array.isArray(selected)||!selected.length||new Set(selected.map(m=>m.ticketId)).size!==selected.length)throw Error('invalid settlement');
 const ids=new Map(selected.map(m=>[m.ticketId,m.revision]));
 if(!selected.every(m=>ledger.heads.some(h=>h.state==='pending'&&h.ticketId===m.ticketId&&h.revision===m.revision)))return null;
 if(outcome==='unsent')return ledger;
 return {revision:ledger.revision,heads:ledger.heads.map(h=>ids.has(h.ticketId)?{ticketId:h.ticketId,revision:h.revision,state:'closed'}:h)};
}
export {planLateSnapshot,closeLateSnapshot};
