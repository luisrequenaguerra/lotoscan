function createSubscriptionValidator({importPublicKey}){
 // Only the audited Apple Web Push transport is admitted initially.
 // No network access here; a sender must revalidate and disallow redirects.
 const isObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
 function decode(s,n){
  if(typeof s!=='string'||s.length!==Math.ceil(n*8/6)||!/^[A-Za-z0-9_-]+$/.test(s))throw Error('invalid subscription key');
  let bits=0,acc=0;const out=[];
  for(const c of s){acc=(acc<<6)|alphabet.indexOf(c);bits+=6;if(bits>=8){bits-=8;out.push((acc>>>bits)&255);acc&=(1<<bits)-1}}
  if(out.length!==n||acc!==0)throw Error('invalid subscription key');
  return new Uint8Array(out);
 }
 async function validate(input){
  if(!isObject(input)||Object.keys(input).some(k=>!['endpoint','expirationTime','keys'].includes(k))||!isObject(input.keys)||Object.keys(input.keys).sort().join(',')!=='auth,p256dh')throw Error('invalid subscription');
  const endpoint=input.endpoint;
  // Strict ASCII HTTPS URL grammar, no credentials, ports, fragments, redirects,
  // encoded hostname or arbitrary destinations. Apple owns *.push.apple.com.
  if(typeof endpoint!=='string'||endpoint.length>2048||!/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+push\.apple\.com\/[A-Za-z0-9._~!$&'()*+,;=:@%/?-]+$/.test(endpoint))throw Error('unsupported push endpoint');
  if(input.expirationTime!=null&&(!Number.isSafeInteger(input.expirationTime)||input.expirationTime<=0))throw Error('invalid subscription expiry');
  const publicKey=decode(input.keys.p256dh,65);decode(input.keys.auth,16);
  if(publicKey[0]!==4)throw Error('invalid subscription key');
  // Validate the actual point on P-256 using the runtime, not only its length.
  await importPublicKey(publicKey);
  return {endpoint,expirationTime:input.expirationTime??null,keys:{p256dh:input.keys.p256dh,auth:input.keys.auth}};
 }
 return Object.freeze({validate});
}

export {createSubscriptionValidator};
