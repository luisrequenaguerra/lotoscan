function createDispatchPolicy({store,send,nowSeconds,randomToken,canSend=()=>true}){
 async function tick(){
  if(!canSend(nowSeconds()))return 'idle';
  const job=await store.reserve(randomToken(),nowSeconds());
  if(!job)return 'idle';
  // Authorization is conditional on current consent and exact membership.
  const authorized=await store.authorize(job,nowSeconds());
  if(!authorized)return 'cancelled';
  let used=false,result;
  const beforeSend=async()=>{
   if(used||typeof store.beforeSend!=='function')return false;
   used=true;
   if(!canSend(nowSeconds()))return false;
   const allowed=await store.beforeSend(job,authorized,nowSeconds());
   return allowed===true&&canSend(nowSeconds());
  };
  try{result=await send(authorized,beforeSend)}catch{result={outcome:'unknown'}}
  const outcome=result?.outcome;
  const now=nowSeconds();
  if(outcome==='not_authorized')return await store.cancelBeforeSend(job,now)?'cancelled':'unconfirmed';
  // Ambiguous transport outcomes are not retried: avoiding duplicate visible
  // alerts is preferred over guaranteed delivery.
  const delay=Math.max(60*2**(job.attempts-1),result?.retryAfterSeconds??0);
  const retry=outcome==='transient'&&result?.status===429&&job.attempts<4&&Number.isSafeInteger(delay)&&delay<=86400;
  const state=outcome==='accepted'?'sent':retry?'retry':outcome==='invalid_endpoint'?'invalid_endpoint':'stopped';
  const committed=await store.settle(job,state,now,retry?now+delay:null,authorized);
  return committed===true?state:'unconfirmed';
 }
 return Object.freeze({tick});
}
export {createDispatchPolicy};
