// HMAC over domain, timestamp and exact UTF-8 bytes; no JSON canonicalization.
const enc=new TextEncoder();
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
function message(timestamp,bytes){
 const head=enc.encode('lotoscan-production-publication-intake-v1\n'+timestamp+'\n');
 const out=new Uint8Array(head.length+bytes.length);out.set(head);out.set(bytes,head.length);return out;
}
async function intakeCrypto(webcrypto,secret){
 if(typeof secret!=='string'||!/^[a-f0-9]{64}$/.test(secret))throw Error('invalid intake key');
 const key=await webcrypto.subtle.importKey('raw',Uint8Array.from(secret.match(/../g),s=>parseInt(s,16)),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
 return Object.freeze({
  sign:async(t,b)=>hex(new Uint8Array(await webcrypto.subtle.sign('HMAC',key,message(t,b)))),
  verify:async(t,b,s)=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)&&webcrypto.subtle.verify('HMAC',key,Uint8Array.from(s.match(/../g),x=>parseInt(x,16)),message(t,b))
 });
}
async function readIntakeBytes(body){
 if(!body)throw Error('missing body');
 const reader=body.getReader(),out=new Uint8Array(98304);let n=0,done=false;
 try{
  for(let i=0;i<512;i++){
   const r=await reader.read();
   if(r.done){done=true;return out.slice(0,n)}
   if(!(r.value instanceof Uint8Array)||n+r.value.length>out.length)throw Error('body too large');
   out.set(r.value,n);n+=r.value.length;
  }
  throw Error('too many chunks');
 }finally{if(!done){try{await reader.cancel()}catch{}}reader.releaseLock()}
}
export {intakeCrypto,readIntakeBytes};
