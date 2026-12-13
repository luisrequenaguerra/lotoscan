function createSubscriptionValidator({importPublicKey}){
 // Only the Apple transport is enabled in the first physical-device trial.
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
function createRegistry({auth,cipher,validateSubscription,store,nowSeconds}){
 const maxLifetime=7*86400;
 const validId=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
 const validToken=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
 function clock(){const n=nowSeconds();if(!Number.isSafeInteger(n)||n<0)throw Error('invalid clock');return n}
 // Only call after a trusted enrollment gate; no public registration route.
 async function register(subscription){
  const now=clock(),clean=await validateSubscription(subscription);
  const expiresAt=Math.min(now+maxLifetime,clean.expirationTime===null?Infinity:Math.floor(clean.expirationTime/1000));
  if(expiresAt<=now)throw Error('expired subscription');
  const issued=await auth.issue();
  if(!validId(issued.id)||!validToken(issued.token)||!validToken(issued.credentialHash))throw Error('invalid credential');
  const endpointCipher=await cipher.seal(clean,{installationId:issued.id,purpose:'endpoint'});
  await store.insert({id:issued.id,credential_hash:issued.credentialHash,platform:'web',endpoint_cipher:endpointCipher,expires_at:expiresAt});
  return {installationId:issued.id,token:issued.token,expiresAt};
 }
 async function revoke(id,token){
  if(!validId(id)||!validToken(token))return false;
  const now=clock(),row=await store.get(id);
  if(!await auth.verify(row,id,token,now))return false;
  // A conditional delete prevents removing a row changed since authorization.
  return await store.remove(id,row.credential_hash,clock());
 }
 return Object.freeze({register,revoke});
}
function createD1RegistryStore(db){
 return Object.freeze({
  async insert(row){
   const r=await db.prepare("INSERT INTO installations(id,credential_hash,platform,endpoint_cipher,expires_at) VALUES (?,?,?,?,?)").bind(row.id,row.credential_hash,row.platform,row.endpoint_cipher,row.expires_at).run();
   if(r.success!==true||r.meta?.changes!==1)throw Error('registration failed');
  },
  async get(id){return db.prepare("SELECT id,credential_hash,expires_at FROM installations WHERE id=?").bind(id).first()},
  async remove(id,hash,now){
   const r=await db.prepare("DELETE FROM installations WHERE id=? AND credential_hash=? AND expires_at>?").bind(id,hash,now).run();
   if(r.success!==true)throw Error('revocation failed');
   return r.meta?.changes===1;
  }
 });
}
export {createSubscriptionValidator,createRegistry,createD1RegistryStore};
