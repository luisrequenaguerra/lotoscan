// Server-selected retention policy. The client cannot choose a lifetime.
// Keep the laboratory default unchanged until deployment policy is approved.
function createSubscriptionLifetime({days=7,renewWithinDays=2}={}){
 if(!Number.isInteger(days)||days<1||days>180||!Number.isInteger(renewWithinDays)||renewWithinDays<1||renewWithinDays>=days)throw Error('invalid subscription lifetime');
 const lifetime=days*86400,window=renewWithinDays*86400;
 function expiresAt(now,subscription){
  if(!Number.isSafeInteger(now)||now<0||now>Number.MAX_SAFE_INTEGER-lifetime)throw Error('invalid clock');
  const end=subscription?.expirationTime;
  if(end!==null&&(!Number.isSafeInteger(end)||end<=0))throw Error('invalid subscription expiry');
  return Math.min(now+lifetime,end===null?Infinity:Math.floor(end/1000));
 }
 return Object.freeze({lifetime,window,expiresAt});
}
const stagingLifetime=createSubscriptionLifetime();
export {createSubscriptionLifetime,stagingLifetime};
