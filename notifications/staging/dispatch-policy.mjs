function createDispatchPolicy({store,send,nowSeconds,randomToken}){
 async function tick(){
  const job=await store.reserve(randomToken(),nowSeconds());
  if(!job)return 'idle';
  // Authorization is conditional on current consent and exact membership.
  const authorized=await store.authorize(job,nowSeconds());
  if(!authorized)return 'cancelled';
  let outcome;
  try{outcome=(await send(authorized)).outcome}catch{outcome='unknown'}
  const now=nowSeconds();
  // Ambiguous transport outcomes are not retried: avoiding duplicate visible
  // alerts is preferred over guaranteed delivery.
  const retry=outcome==='transient'&&job.attempts<4;
  const state=outcome==='accepted'?'sent':retry?'retry':outcome==='invalid_endpoint'?'invalid_endpoint':'stopped';
  const committed=await store.settle(job,state,now,retry?now+Math.min(900,60*2**(job.attempts-1)):null,authorized);
  return committed===true?state:'unconfirmed';
 }
 return Object.freeze({tick});
}
export {createDispatchPolicy};
