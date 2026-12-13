import authModule from '../installation-auth.js';
import cryptoModule from '../crypto.js';
import {createSubscriptionValidator,createRegistry,createD1RegistryStore} from './registry.mjs';

// Fixed synthetic fixture only: no caller-supplied subscription, no network.
// The encryption key exists only for this invocation; never use for real devices.
function createRegistrySmoke(webcrypto,nowSeconds){
 const b64=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
 return async function registrySmoke(db){
  const guard=await db.prepare("SELECT environment FROM notification_test_guard WHERE id=1").first();
  if(guard?.environment!=='lotoscan-notifications-staging-v1')throw Error('Missing staging guard');
  const now=nowSeconds();
  if(!Number.isSafeInteger(now)||now<0)throw Error('Invalid clock');
  const auth=authModule.createInstallationAuth(webcrypto);
  const cipher=cryptoModule.createCrypto(webcrypto,new Map([['fixture',webcrypto.getRandomValues(new Uint8Array(32))]]),'fixture');
  const validator=createSubscriptionValidator({importPublicKey:raw=>webcrypto.subtle.importKey('raw',raw,{name:'ECDH',namedCurve:'P-256'},false,[])});
  const base=createD1RegistryStore(db);
  const tracked=[];
  const store={...base,async insert(row){tracked.push({id:row.id,hash:row.credential_hash});await base.insert(row)}};
  const registry=createRegistry({auth,cipher,validateSubscription:validator.validate,store,nowSeconds});
  const key=await webcrypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const sub={endpoint:'https://web.push.apple.com/lotoscan-synthetic-fixture',expirationTime:(now+600)*1000,keys:{p256dh:b64(new Uint8Array(await webcrypto.subtle.exportKey('raw',key.publicKey))),auth:b64(webcrypto.getRandomValues(new Uint8Array(16)))}};
  let checks;
  try{
   const a=await registry.register(sub),b=await registry.register(sub);
   const row=await db.prepare("SELECT id,credential_hash,endpoint_cipher,expires_at,platform FROM installations WHERE id=?").bind(a.installationId).first();
   if(!row)throw Error('Fixture missing');
   const recovered=await cipher.open(row.endpoint_cipher,{installationId:a.installationId,purpose:'endpoint'});
   let wrongContextRejected=false;
   try{await cipher.open(row.endpoint_cipher,{installationId:b.installationId,purpose:'endpoint'})}catch{wrongContextRejected=true}
   const blocked=!(await registry.revoke(a.installationId,b.token));
   const aStill=await base.get(a.installationId),bStill=await base.get(b.installationId);
   const revoked=await registry.revoke(a.installationId,a.token);
   checks={
    registered:a.installationId!==b.installationId&&row.platform==='web'&&!!aStill&&!!bStill,
    credentialHashed:row.credential_hash!==a.token&&await auth.verify(row,a.installationId,a.token,now),
    encrypted:row.endpoint_cipher.startsWith('v1.fixture.')&&!row.endpoint_cipher.includes(sub.endpoint)&&JSON.stringify(recovered)===JSON.stringify(sub),
    contextBound:wrongContextRejected,
    crossDeviceBlocked:blocked&&!!aStill,
    ownerRevoked:revoked&&(await base.get(a.installationId))===null&&!!(await base.get(b.installationId)),
    boundedExpiry:a.expiresAt===now+600&&row.expires_at===now+600
   };
  }finally{
   // Remove only synthetic rows created by this invocation, even after errors.
   for(const r of tracked){
    const removed=await db.prepare("DELETE FROM installations WHERE id=? AND credential_hash=?").bind(r.id,r.hash).run();
    if(removed.success!==true)throw Error('Fixture cleanup failed');
   }
  }
  let clean=tracked.length===2;
  for(const r of tracked)if(await base.get(r.id))clean=false;
  checks.cleanup=clean;
  return {ok:Object.values(checks).every(Boolean),checks};
 };
}
export {createRegistrySmoke};
