'use strict';
function createDispatchPolicy(){
 const MAX_ATTEMPTS=5, WINDOW=120, MAX_GROUP=100;
 const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
 const time=x=>Number.isSafeInteger(x)&&x>=0;
 const key=r=>JSON.stringify([r.installation_id,r.ticket_id,r.revision]);
 // Only a planning helper. The storage adapter must claim each group atomically,
 // persist its delivery ID and exact membership, and recheck consent before send.
 function plan(rows,now){
  if(!time(now)||!Array.isArray(rows)||rows.length>10000)throw Error('Invalid planning input');
  const seen=new Set(), byDevice=new Map();
  for(const r of rows){
   if(!r||!id(r.installation_id)||!id(r.ticket_id)||!Number.isSafeInteger(r.revision)||r.revision<1||!time(r.ready_at)||!time(r.expires_at)||r.expires_at<=r.ready_at||!['queued','sent','cancelled'].includes(r.status))throw Error('Invalid notice');
   const k=key(r);if(seen.has(k))throw Error('Duplicate notice');seen.add(k);
   if(r.status!=='queued'||r.expires_at<=now||r.ready_at>now)continue;
   if(!byDevice.has(r.installation_id))byDevice.set(r.installation_id,[]);
   byDevice.get(r.installation_id).push(r);
  }
  const groups=[];
  for(const [installationId,list] of byDevice){
   list.sort((a,b)=>a.ready_at-b.ready_at||(a.ticket_id<b.ticket_id?-1:a.ticket_id>b.ticket_id?1:0)||a.revision-b.revision);
   let i=0;
   while(i<list.length){
    const cutoff=list[i].ready_at+WINDOW;
    if(now<cutoff)break;
    const batch=[];
    while(i<list.length&&list[i].ready_at<=cutoff&&batch.length<MAX_GROUP){
     const r=list[i++];batch.push({ticketId:r.ticket_id,revision:r.revision});
    }
    groups.push({installationId,members:batch});
   }
  }
  return groups;
 }
 // attempts includes the attempt just made. Unknown outcomes can duplicate;
 // the same persisted delivery ID must be reused, never generate a new one.
 function afterAttempt({attempts,outcome,now,expiresAt,retryAfterSeconds=0}){
  if(!Number.isSafeInteger(attempts)||attempts<1||attempts>MAX_ATTEMPTS||!time(now)||!time(expiresAt)||!time(retryAfterSeconds)||!['accepted','transient','unknown','invalid_endpoint','permanent','configuration'].includes(outcome))throw Error('Invalid attempt');
  if(outcome==='accepted')return {action:'sent'};
  if(outcome==='invalid_endpoint')return {action:'revoke_endpoint'};
  if(outcome==='configuration')return {action:'pause_transport'};
  if(outcome==='permanent'||attempts===MAX_ATTEMPTS)return {action:'stop'};
  const delay=Math.max(30*2**(attempts-1),retryAfterSeconds);
  if(!Number.isSafeInteger(now+delay)||now+delay>=expiresAt)return {action:'stop'};
  return {action:'retry',at:now+delay};
 }
 return Object.freeze({plan,afterAttempt});
}
module.exports={createDispatchPolicy};
