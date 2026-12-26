// Explicit production-only transport. No built-in endpoint, no automatic retry,
// no cookies, no logging. Callers keep credentials out of URLs and UI.
function createNotificationTransport({apiOrigin,owner,fetcher=globalThis.fetch,timeoutMs=25000}){
 if(typeof apiOrigin!=='string'||!/^https:\/\/[^/]+$/.test(apiOrigin)||new URL(apiOrigin).origin!==apiOrigin||apiOrigin.includes('staging')||typeof owner!=='function'||typeof fetcher!=='function'||!Number.isInteger(timeoutMs)||timeoutMs<100||timeoutMs>30000)throw Error('invalid notification transport');
 const call=async(op,input)=>{
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
   const r=await fetcher(apiOrigin+'/v1/notifications/'+op,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input),cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   if(!r.ok||!/^application\/json(?:;|$)/i.test(r.headers.get('Content-Type')??''))throw Error('notification request not confirmed');
   const d=await r.json();if(!d||!Object.hasOwn(d,'result'))throw Error('notification response not confirmed');
   return d.result;
  }finally{clearTimeout(timer)}
 };
 const credentials=()=>{
  const x=owner();
  if(!x||!/^[a-f0-9]{32}$/.test(x.installationId)||!/^[a-f0-9]{64}$/.test(x.token))throw Error('notification credentials unavailable');
  return {installationId:x.installationId,token:x.token};
 };
 return Object.freeze({
  config:invite=>call('config',{invite}),
  enroll:(invite,subscription)=>call('enroll',{...credentials(),invite,subscription}),
  syncMany:items=>call('sync',{...credentials(),items}),
  status:({ticketId,revision})=>call('status',{...credentials(),ticketId,revision}),
  remove:({ticketId,revision})=>call('remove',{...credentials(),ticketId,revision}),
  renew:subscription=>call('renew',{...credentials(),subscription}),
  capability:subscription=>call('capability',{...credentials(),subscription}),
  test:subscription=>call('test',{...credentials(),subscription}),
  revoke:()=>call('revoke',credentials())
 });
}
export {createNotificationTransport};
