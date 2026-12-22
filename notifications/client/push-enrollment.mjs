// Production PWA enrollment controller. Internal only: no prompt on load,
// no staging storage, no native permission calls, no timer or public invite UI.
// Instantiate only for the exact main-app service worker and authorized rollout.
import {createPersonalConsent,KEY as consentKey} from './personal-consent.mjs';
import {KEY as journalKey} from './personal-journal.mjs';
const deviceKey='lotoscan_notifications_wallet_device_v1';
const hex=b=>Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
const id=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
const token=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
function createPushEnrollment({storage,registration,expectedScope,transportFor,makeWallet,available=()=>false,webcrypto=crypto,decodeKey=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0)),nowSeconds=()=>Math.floor(Date.now()/1000),supportsTargets=async()=>false}){
 if(!registration||registration.scope!==expectedScope||!registration.pushManager||typeof transportFor!=='function'||typeof makeWallet!=='function')throw Error('invalid main-app push scope');
 const push=registration.pushManager,day=86400,renewWindow=14*day;
 let renewalRetryAt=0,capabilityRetryAt=0;
 let busy=false,prepared=null,wallet=null,walletOwner=null;
 const read=()=>{
  const raw=storage.getItem(deviceKey);
  if(raw===null)return {raw,value:null};
  const x=JSON.parse(raw);
  if(x?.v!==1||!id(x.installationId)||!token(x.token)||!(x.invite===null||id(x.invite))||(x.expiresAt!==undefined&&(!Number.isSafeInteger(x.expiresAt)||x.expiresAt<=0))||(x.renewAfter!==undefined&&(!Number.isSafeInteger(x.renewAfter)||x.renewAfter<0))||(x.renewalBlocked!==undefined&&typeof x.renewalBlocked!=='boolean'))throw Error('invalid device state');
  return {raw,value:x};
 };
 function save(before,value){
  const raw=JSON.stringify(value);
  if(storage.getItem(deviceKey)!==before.raw)throw Error('device changed');
  storage.setItem(deviceKey,raw);
  if(storage.getItem(deviceKey)!==raw)throw Error('device persistence unverified');
  return {raw,value};
 }
 const active=()=>available()===true;
 const credentials=x=>({installationId:x.installationId,token:x.token});
 const transport=x=>transportFor(credentials(x));
 const unsubscribe=async()=>{const sub=await push.getSubscription();return !sub||await sub.unsubscribe()===true};
 const consent=x=>createPersonalConsent({storage,installationId:x.installationId,transport:transport(x),unsubscribe});
 function walletFor(x){
  if(walletOwner!==x.installationId){wallet=makeWallet({installationId:x.installationId,transport:transport(x),unsubscribe,available:active});walletOwner=x.installationId}
  return wallet;
 }
 function view(){
  try{
   const x=read().value;
   if(!x)return {state:active()?'disabled':'unavailable',ready:!!prepared&&!busy,busy};
   const state=consent(x).state();
   return {state:state==='disabled'&&x.invite?'enrollment_pending':state,ready:!!prepared&&!busy,busy,renewalDue:state==='enabled'&&nowSeconds()>=Math.max(x.renewAfter??0,renewalRetryAt)};
  }catch{return {state:'unavailable',ready:false,busy}}
 }
 function retire(before){
  const x=before.value;
  if(!x||consent(x).state()!=='revoked')throw Error('revocation not confirmed');
  // Only erase notification-specific records belonging to the retired owner.
  for(const key of [journalKey,consentKey]){
   const raw=storage.getItem(key);
   if(raw!==null&&JSON.parse(raw)?.installationId!==x.installationId)throw Error('notification owner mismatch');
  }
  // Clear journal first. If interrupted, the revoked marker still blocks sync.
  storage.removeItem(journalKey);
  if(storage.getItem(journalKey)!==null)throw Error('journal cleanup unverified');
  if(storage.getItem(deviceKey)!==before.raw)throw Error('device changed');
  // Clear device before consent, so an interrupted cleanup cannot reuse an old
  // credential. A leftover consent marker prevents fresh activation.
  storage.removeItem(deviceKey);
  if(storage.getItem(deviceKey)!==null)throw Error('device cleanup unverified');
  storage.removeItem(consentKey);
  if(storage.getItem(consentKey)!==null)throw Error('consent cleanup unverified');
  wallet=null;walletOwner=null;renewalRetryAt=0;capabilityRetryAt=0;
 }
 // Only prepare a supplied private rollout invitation. No permission request.
 async function prepare(invite){
  if(busy||!active()||!id(invite))return {state:'unavailable'};
  busy=true;prepared=null;
  try{
   let before=read();
   if(before.value){
    const state=consent(before.value).state();
    if(state==='revoked'){retire(before);before=read()}
    else if(state!=='disabled'||before.value.invite!==invite)return {state:'unavailable'};
   }
   if(!before.value&&(storage.getItem(consentKey)!==null||storage.getItem(journalKey)!==null))throw Error('orphan notification state');
   const existing=await push.getSubscription();
   if(existing)return {state:before.value?'recover':'subscription_exists'};
   const x=before.value??{v:1,installationId:hex(webcrypto.getRandomValues(new Uint8Array(16))),token:hex(webcrypto.getRandomValues(new Uint8Array(32))),invite};
   const conf=await transport(x).config(invite);
   if(conf?.state!=='ready'||typeof conf.publicKey!=='string'||!/^B[A-Za-z0-9_-]{86}$/.test(conf.publicKey))return {state:'unavailable'};
   const key=decodeKey(conf.publicKey);
   if(!(key instanceof Uint8Array)||key.length!==65||key[0]!==4||!active())return {state:'unavailable'};
   const saved=before.value?before:save(before,x);
   if(read().raw!==saved.raw)throw Error('device changed');
   prepared={raw:saved.raw,key};return {state:'ready'};
  }catch{return {state:'unavailable'}}finally{busy=false}
 }
 async function finish(before,sub){
  const x=before.value;
  if(!active()||read().raw!==before.raw||!sub||typeof sub.toJSON!=='function')return {state:'enrollment_pending'};
  const r=await transport(x).enroll(x.invite,sub.toJSON());
  if(!active()||read().raw!==before.raw||r?.state!=='enrolled'||r.installationId!==x.installationId||!Number.isSafeInteger(r.expiresAt)||r.expiresAt<=nowSeconds())return {state:'enrollment_pending'};
  // Keep the durable invitation until consent is confirmed. An interrupted
  // response can be replayed with the same device credentials and subscription.
  walletFor(x).activate(r);
  save(before,{...x,invite:null,expiresAt:r.expiresAt,renewAfter:Math.min(r.expiresAt,Math.max(nowSeconds()+day,r.expiresAt-renewWindow)),renewalBlocked:false});
  return {state:'enabled'};
 }
 // This function must be called directly from the switch click. subscribe()
 // happens synchronously before the first await, preserving iOS user activation.
 async function activate(){
  if(busy||!active()||!prepared)return {state:'unavailable'};
  busy=true;
  const config=prepared;prepared=null;
  try{
   const before=read(),x=before.value;
   if(!x?.invite||before.raw!==config.raw||consent(x).state()!=='disabled')return {state:'unavailable'};
   const sub=await push.subscribe({userVisibleOnly:true,applicationServerKey:config.key});
   return await finish(before,sub);
  }catch{return {state:'enrollment_pending'}}finally{busy=false}
 }
 // No permission dialog or blind subscription on launch; explicit retry only.
 async function recover(){
  if(busy||!active())return {state:'unavailable'};
  busy=true;prepared=null;
  try{
   const before=read(),x=before.value;
   if(!x?.invite)return {state:'unavailable'};
   if(consent(x).state()==='enabled'){save(before,{...x,invite:null});return {state:'enabled'}}
   if(consent(x).state()!=='disabled')return {state:'unavailable'};
   const sub=await push.getSubscription();
   if(!sub)return {state:'needs_permission'};
   return await finish(before,sub);
  }catch{return {state:'enrollment_pending'}}finally{busy=false}
 }
 async function reconcile(){
  if(busy||!active())return {state:'disabled',requests:0};
  busy=true;
  try{
   let before=read(),x=before.value;
   if(!x||!consent(x).isEnabled())return {state:'disabled',requests:0};
   const sub=await push.getSubscription();
   if(!sub)return {state:'needs_subscription',requests:0};
   // Only an already consenting device, on an existing foreground sync.
   // Persist the next check; no new timers or permission prompts.
   if(nowSeconds()>=Math.max(x.renewAfter??0,renewalRetryAt)){
    if(!active()||!consent(x).isEnabled()||read().raw!==before.raw)return {state:'disabled',requests:0};
    renewalRetryAt=nowSeconds()+900;
    const r=await transport(x).renew(sub.toJSON());
    if(!active()||!consent(x).isEnabled()||read().raw!==before.raw)return {state:'disabled',requests:0};
    if(['subscription_changed','unavailable'].includes(r?.state)){
     save(before,{...x,renewalBlocked:true,renewAfter:nowSeconds()+day});
     return {state:'needs_reenrollment',requests:0};
    }
    const now=nowSeconds();
    if(!['renewed','current'].includes(r?.state)||!Number.isSafeInteger(r.expiresAt)||r.expiresAt<=now)return {state:'interrupted',requests:0};
    before=save(before,{...x,expiresAt:r.expiresAt,renewAfter:Math.min(r.expiresAt,Math.max(now+day,r.expiresAt-renewWindow)),renewalBlocked:false});
    x=before.value;renewalRetryAt=0;
   }
   if(x.renewalBlocked||x.expiresAt!==undefined&&x.expiresAt<=nowSeconds())return {state:'needs_reenrollment',requests:0};
   if(x.expiresAt===undefined)return {state:'interrupted',requests:0};
   // Only once per registered installation; an unavailable acknowledgement
   // never blocks normal ticket synchronization or legacy push.
   if(x.targetedVersion!==2&&nowSeconds()>=capabilityRetryAt){
    capabilityRetryAt=nowSeconds()+900;
    try{
     if(await supportsTargets()&&active()&&consent(x).isEnabled()&&read().raw===before.raw){
      const ack=await transport(x).capability(sub.toJSON());
      if(ack?.state==='registered'&&active()&&consent(x).isEnabled()&&read().raw===before.raw){
       before=save(before,{...x,targetedVersion:2});x=before.value;
      }
     }
    }catch{/* Retry at the next ordinary foreground reconciliation. */}
   }
   return await walletFor(x).reconcile();
  }catch{return {state:'interrupted',requests:0}}finally{busy=false}
 }
 async function deactivate(){
  if(busy)return {state:'busy'};
  busy=true;prepared=null;
  try{
   const before=read(),x=before.value;
   if(!x)return {state:'disabled'};
   // Even after a lost enrollment response or a disabled enrollment switch,
   // cancel both browser subscription and server device before reporting off.
   return await consent(x).deactivate();
  }catch{return {state:'revoking'}}finally{busy=false}
 }
 async function prepareStored(){
  try{const x=read().value;return x?.invite?await prepare(x.invite):{state:'unavailable'}}catch{return {state:'unavailable'}}
 }
 async function testPush(){
  if(busy||!active())return {state:'unavailable'};
  busy=true;
  let device='';
  try{
   const before=read(),x=before.value;
   if(!x||!consent(x).isEnabled())return {state:'unavailable'};
   device=x.installationId.slice(0,6);
   const sub=await push.getSubscription();
   if(!sub||typeof sub.toJSON!=='function')return {state:'needs_subscription',device};
   if(!active()||!consent(x).isEnabled()||read().raw!==before.raw)return {state:'unavailable',device};
   const result=await transport(x).test(sub.toJSON());
   return {state:result?.state??'unknown',status:result?.status,device};
  }catch{return {state:'unknown',device}}finally{busy=false}
 }
 return Object.freeze({view,prepare,prepareStored,activate,recover,reconcile,deactivate,testPush});
}
export {createPushEnrollment,deviceKey};
