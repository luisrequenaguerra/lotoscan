// RFC 8291 / 8188 single-record encryption and RFC 8292 VAPID.
// Only Web Crypto primitives; no network during encryption.
const enc = new TextEncoder();
const concat = (...parts) => {const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let i=0;for(const p of parts){out.set(p,i);i+=p.length}return out};
const b64 = b => btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
function unb64(s,n){
 if(typeof s!=='string'||!/^[A-Za-z0-9_-]+$/.test(s)||s.length!==Math.ceil(n*8/6))throw Error('invalid key');
 const b=Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
 if(b.length!==n||b64(b)!==s)throw Error('invalid key');return b;
}
async function hkdf(c,ikm,salt,info,n){
 const key=await c.subtle.importKey('raw',ikm,'HKDF',false,['deriveBits']);
 return new Uint8Array(await c.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},key,n*8));
}
// Separate deterministic helper for the published RFC test vector.
// Production callers MUST use encryptPush(), which always generates fresh key and salt.
async function encryptRecord(c,sub,plaintext,pair,salt){
 if(!(plaintext instanceof Uint8Array)||plaintext.length>3993||!(salt instanceof Uint8Array)||salt.length!==16)throw Error('invalid payload');
 const ua=unb64(sub.keys.p256dh,65),auth=unb64(sub.keys.auth,16);
 if(ua[0]!==4)throw Error('invalid key');
 const peer=await c.subtle.importKey('raw',ua,{name:'ECDH',namedCurve:'P-256'},false,[]);
 const as=new Uint8Array(await c.subtle.exportKey('raw',pair.publicKey));
 if(as.length!==65||as[0]!==4)throw Error('invalid sender key');
 const shared=new Uint8Array(await c.subtle.deriveBits({name:'ECDH',public:peer},pair.privateKey,256));
 const ikm=await hkdf(c,shared,auth,concat(enc.encode('WebPush: info\0'),ua,as),32);
 const cek=await hkdf(c,ikm,salt,enc.encode('Content-Encoding: aes128gcm\0'),16);
 const nonce=await hkdf(c,ikm,salt,enc.encode('Content-Encoding: nonce\0'),12);
 const key=await c.subtle.importKey('raw',cek,'AES-GCM',false,['encrypt']);
 const ciphertext=new Uint8Array(await c.subtle.encrypt({name:'AES-GCM',iv:nonce,tagLength:128},key,concat(plaintext,new Uint8Array([2]))));
 return concat(salt,new Uint8Array([0,0,16,0,65]),as,ciphertext);
}
async function encryptPush(c,sub,plaintext){
 const pair=await c.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 return encryptRecord(c,sub,plaintext,pair,c.getRandomValues(new Uint8Array(16)));
}
async function createVapid(c,jwk,subject){
 if(jwk?.kty!=='EC'||jwk.crv!=='P-256'||typeof jwk.d!=='string'||typeof subject!=='string'||!(/^mailto:[^@\s]+@[^@\s]+$/.test(subject)||subject==='https://luisrequenaguerra.github.io/lotoscan/'))throw Error('invalid VAPID configuration');
 const x=unb64(jwk.x,32),y=unb64(jwk.y,32);unb64(jwk.d,32);
 const key=await c.subtle.importKey('jwk',{kty:'EC',crv:'P-256',x:jwk.x,y:jwk.y,d:jwk.d},{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
 const publicKey=b64(concat(new Uint8Array([4]),x,y));
 async function authorization(endpoint,now){
  if(!Number.isSafeInteger(now)||now<0)throw Error('invalid clock');
  const aud=new URL(endpoint).origin;
  const jwt=b64(enc.encode(JSON.stringify({typ:'JWT',alg:'ES256'})))+'.'+b64(enc.encode(JSON.stringify({aud,exp:now+3600,sub:subject})));
  const sig=new Uint8Array(await c.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,enc.encode(jwt)));
  if(sig.length!==64)throw Error('unexpected signature format');
  return 'vapid t='+jwt+'.'+b64(sig)+', k='+publicKey;
 }
 return Object.freeze({publicKey,authorization});
}
function classifyPush(status){
 if(status===201||status===202||status===200)return 'accepted';
 if(status===404||status===410)return 'invalid_endpoint';
 if(status===429||status===408||status>=500&&status<=599)return 'transient';
 if(status===401||status===403)return 'configuration';
 return 'permanent';
}
async function sendPayload({webcrypto,validateSubscription,vapid,fetcher,nowSeconds,beforeSend},subscription,payload){
 const sub=await validateSubscription(subscription),now=nowSeconds();
 if(!Number.isSafeInteger(now)||now<0||sub.expirationTime!==null&&sub.expirationTime<=now*1000)throw Error('expired subscription');
 const url=new URL(sub.endpoint);
 if(url.protocol!=='https:'||url.port||url.username||url.password||url.hash||!url.hostname.endsWith('.push.apple.com'))throw Error('unsupported transport');
 const body=await encryptPush(webcrypto,sub,enc.encode(JSON.stringify(payload)));
 const authorization=await vapid.authorization(sub.endpoint,now);
 if(beforeSend&&await beforeSend()!==true)return {outcome:'not_authorized',status:null};
 try{
  // Workers compatibility dates before 2026-12-22 can reject redirect:'error'
  // before making any network request. Manual never follows a redirect.
  // A device can be temporarily offline; request a longer provider retention
  // window for real alerts, but keep the immediate diagnostic short-lived.
  const ttl=payload.type==='lotoscan-diagnostic-v1'?'300':'43200';
  const result=await fetcher(sub.endpoint,{method:'POST',redirect:'manual',headers:{Authorization:authorization,'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:ttl,Urgency:'normal'},body});
  const outcome=classifyPush(result.status);
  if((payload.type==='lotoscan-personal-v1'||payload.type==='lotoscan-personal-v2')&&result.status===429){
   const after=result.headers?.get('retry-after');
   const delay=after==null?0:/^\d+$/.test(after)?Number(after):Math.max(0,Math.ceil(Date.parse(after)/1000-nowSeconds()));
   return {outcome,status:result.status,retryAfterSeconds:Number.isSafeInteger(delay)?delay:86401};
  }
  return {outcome,status:result.status};
 }catch{return {outcome:'unknown',status:null}}
}
async function sendPersonalPush(deps,subscription,count,ticketIds=null){
 if(!Number.isInteger(count)||count<1||count>100)throw Error('invalid notice count');
 if(typeof deps.beforeSend!=='function')throw Error('missing final authorization');
 const valid=Array.isArray(ticketIds)&&ticketIds.length===count&&new Set(ticketIds).size===count&&ticketIds.every(id=>typeof id==='string'&&/^(?:[A-Za-z0-9_-]{1,128}|receipt:[A-Za-z0-9_-]{1,120})$/.test(id));
 const targets=valid?await Promise.all(ticketIds.map(async id=>Array.from(new Uint8Array(await deps.webcrypto.subtle.digest('SHA-256',enc.encode('lotoscan-notification-target-v1:'+id))).slice(0,16),b=>b.toString(16).padStart(2,'0')).join(''))):[];
 const targeted=valid&&new Set(targets).size===count;
 const payload={type:targeted?'lotoscan-personal-v2':'lotoscan-personal-v1',title:'LotoScan',body:count===1?'Tienes un boleto comprobado.':'Tienes boletos comprobados.'};
 if(targeted)payload.ticketIds=targets;
 const result=await sendPayload(deps,subscription,payload);
 // Only an explicit rate-limit rejection is retried for personal alerts.
 // A timeout or server error can be ambiguous after receipt by the provider.
 return result.outcome==='transient'&&result.status!==429?{...result,outcome:'unknown'}:result;
}
async function sendTestPush(deps,subscription){
 if(typeof deps.beforeSend!=='function')throw Error('missing final authorization');
 return sendPayload(deps,subscription,{type:'lotoscan-diagnostic-v1',title:'LotoScan',body:'Notificación de prueba. Todo listo si puedes leer este aviso.'});
}
export {sendTestPush,sendPersonalPush,encryptRecord,encryptPush,createVapid,classifyPush};
