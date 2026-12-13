function createLabStore(db){
 const q=(s,...p)=>db.prepare(s).bind(...p);
 async function change(s,...p){const r=await q(s,...p).run();if(r.success!==true)throw Error('storage error');return r.meta?.changes===1}
 return {
  get:()=>db.prepare('SELECT * FROM push_lab_trial WHERE slot=1').first(),
  create:r=>change("INSERT INTO push_lab_trial(slot,id,invite_hash,public_key,private_cipher,expires_at,state) VALUES(1,?,?,?,?,?,'invited') ON CONFLICT(slot) DO UPDATE SET id=excluded.id,invite_hash=excluded.invite_hash,public_key=excluded.public_key,private_cipher=excluded.private_cipher,subscription_cipher=NULL,expires_at=excluded.expires_at,state='invited' WHERE push_lab_trial.expires_at<=?",r.id,r.hash,r.publicKey,r.privateCipher,r.expires,r.now),
  enroll:(id,hash,cipher,now)=>change("UPDATE push_lab_trial SET subscription_cipher=?,invite_hash='',state='enrolled' WHERE slot=1 AND id=? AND invite_hash=? AND state='invited' AND expires_at>?",cipher,id,hash,now),
  claim:(id,now)=>change("UPDATE push_lab_trial SET state='claimed',private_cipher='',subscription_cipher=NULL,invite_hash='' WHERE slot=1 AND id=? AND state='enrolled' AND expires_at>?",id,now),
  finish:id=>change("UPDATE push_lab_trial SET state='finished' WHERE slot=1 AND id=? AND state='claimed'",id),
  clear:()=>change("DELETE FROM push_lab_trial WHERE slot=1")
 };
}
function createTrial({store,nowSeconds,randomHex,digest,makeKeys,cipher,validateSubscription,send,prepareGrouped}){
 const result=(status,body)=>({status,body});
 const same=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==64||b.length!==64)return false;let d=0;for(let i=0;i<64;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0};
 const validInvite=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
 const ctx=(id,purpose)=>({installationId:id,purpose});
 function now(){const t=nowSeconds();if(!Number.isSafeInteger(t)||t<0)throw Error('clock');return t}
 async function invited(code,t){
  if(!validInvite(code))return null;
  const r=await store.get();
  if(!r||r.state!=='invited'||r.expires_at<=t||!same(r.invite_hash,await digest(code)))return null;
  return r;
 }
 async function setup(){
  const t=now(),old=await store.get();
  if(old&&old.expires_at>t)return result(409,{ok:false,error:'trial_exists'});
  const id=randomHex(16),invite=randomHex(16),keys=await makeKeys(),expires=t+1800;
  const privateCipher=await cipher.seal(keys.privateJwk,ctx(id,'endpoint'));
  const created=await store.create({id,hash:await digest(invite),publicKey:keys.publicKey,privateCipher,expires,now:t});
  return created?result(200,{ok:true,invite,expiresAt:expires}):result(409,{ok:false,error:'trial_exists'});
 }
 async function config(code){
  const r=await invited(code,now());
  return r?result(200,{ok:true,publicKey:r.public_key}):result(403,{ok:false,error:'invalid_invitation'});
 }
 async function enroll(code,subscription){
  const t=now(),r=await invited(code,t);
  if(!r)return result(403,{ok:false,error:'invalid_invitation'});
  let clean;try{clean=await validateSubscription(subscription)}catch{return result(400,{ok:false,error:'invalid_subscription'})}
  if(clean.expirationTime!==null&&clean.expirationTime<=t*1000)return result(400,{ok:false,error:'expired_subscription'});
  // Different authenticated context for subscription and VAPID key.
  const sealed=await cipher.seal(clean,{installationId:r.id,ticketId:'lab-subscription',revision:1,purpose:'receipt'});
  const ok=await store.enroll(r.id,r.invite_hash,sealed,now());
  return ok?result(200,{ok:true}):result(409,{ok:false,error:'invitation_used'});
 }
 async function deliver(grouped=false){
  if(grouped&&typeof prepareGrouped!=='function')return result(503,{ok:false,error:'grouped_unavailable'});
  const t=now(),r=await store.get();
  if(!r||r.state!=='enrolled'||r.expires_at<=t)return result(409,{ok:false,error:'no_enrolled_trial'});
  // Claim once BEFORE any network call. No automatic retry after uncertain outcome.
  if(!await store.claim(r.id,t))return result(409,{ok:false,error:'already_claimed'});
  let delivery={outcome:'configuration',status:null},count=null;
  try{
   const privateJwk=await cipher.open(r.private_cipher,ctx(r.id,'endpoint'));
   const sub=await cipher.open(r.subscription_cipher,{installationId:r.id,ticketId:'lab-subscription',revision:1,purpose:'receipt'});
   if(grouped){
    const checked=await prepareGrouped();
    if(checked?.ok!==true||checked.groupedCount!==2)throw Error('grouped fixture rejected');
    count=checked.groupedCount;
   }
   if(now()>=r.expires_at)throw Error('trial expired');
   // A concurrent administrator clear invalidates the claimed slot.
   const active=await store.get();
   if(active?.id!==r.id||active.state!=='claimed')throw Error('trial revoked');
   delivery=await send(privateJwk,sub,count);
  }catch{}
  await store.finish(r.id);
  return result(200,{ok:delivery.outcome==='accepted',outcome:delivery.outcome,providerStatus:delivery.status,...(grouped?{groupedCount:count}: {})});
 }
 async function clear(){await store.clear();return result(200,{ok:true})}
 return Object.freeze({setup,config,enroll,deliver,deliverGrouped:()=>deliver(true),clear});
}
export {createLabStore,createTrial};
