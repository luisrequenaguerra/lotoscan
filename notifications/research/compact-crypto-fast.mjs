// LAB ONLY. Experimental equivalent codec; production crypto.mjs untouched.
'use strict';
// Web Crypto only: usable in Workers and modern runtimes. No keys in source.
function createCrypto(webcrypto, keyring, activeKeyId) {
 const enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
 const id=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(s);
 const keyId=s=>id(s)&&s.length<=32;
 const b64=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
 function unb64(s){
  if(typeof s!=='string'||!/^[A-Za-z0-9_-]+$/.test(s)||s.length>100000||s.length%4===1)throw Error('Invalid encoding');
  // Canonical unpadded base64url: unused final bits must be zero.
  // Equivalent to decoding and encoding again, without the second full pass.
  const remainder=s.length%4;
  if(remainder){
   const last='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'.indexOf(s[s.length-1]);
   if((remainder===2&&(last&15)!==0)||(remainder===3&&(last&3)!==0))throw Error('Invalid encoding');
  }
  if(typeof Uint8Array.fromBase64==='function')return Uint8Array.fromBase64(s,{alphabet:'base64url'});
  const binary=atob(s.replace(/-/g,'+').replace(/_/g,'/'));
  const bytes=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  return bytes;
 }
 if(!(keyring instanceof Map)||!keyId(activeKeyId)||!keyring.has(activeKeyId))throw Error('Invalid keyring');
 const keys=new Map();
 for(const [kid,raw] of keyring){
  if(!keyId(kid)||!(raw instanceof Uint8Array)||raw.length!==32)throw Error('Invalid key');
  keys.set(kid,webcrypto.subtle.importKey('raw',raw.slice(),{name:'AES-GCM'},false,['encrypt','decrypt']));
 }
 function aad(ctx,kid){
  if(!ctx||!id(ctx.installationId)||!['receipt','endpoint'].includes(ctx.purpose))throw Error('Invalid context');
  if(ctx.purpose==='receipt'&&(!(typeof ctx.ticketId==='string'&&/^(?:[A-Za-z0-9_-]{1,128}|receipt:[A-Za-z0-9_-]{1,120})$/.test(ctx.ticketId))||!Number.isSafeInteger(ctx.revision)||ctx.revision<1))throw Error('Invalid context');
  if(ctx.purpose==='endpoint'&&(ctx.ticketId!==undefined||ctx.revision!==undefined))throw Error('Invalid context');
  return enc.encode(JSON.stringify(['lotoscan-notifications-v1',kid,ctx.purpose,ctx.installationId,ctx.ticketId??null,ctx.revision??null]));
 }
 async function seal(value,ctx){
  const data=enc.encode(JSON.stringify(value));
  if(value===undefined||data.length>16000)throw Error('Invalid payload');
  const iv=webcrypto.getRandomValues(new Uint8Array(12));
  const cipher=new Uint8Array(await webcrypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(ctx,activeKeyId),tagLength:128},await keys.get(activeKeyId),data));
  return ['v1',activeKeyId,b64(iv),b64(cipher)].join('.');
 }
 async function open(envelope,ctx){
  try{
   if(typeof envelope!=='string'||envelope.length>24000)throw Error();
   const parts=envelope.split('.');if(parts.length!==4||parts[0]!=='v1'||!keys.has(parts[1]))throw Error();
   const [,kid,nonce,body]=parts,iv=unb64(nonce),cipher=unb64(body);
   if(iv.length!==12||cipher.length<16||cipher.length>16016)throw Error();
   const plain=await webcrypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad(ctx,kid),tagLength:128},await keys.get(kid),cipher);
   return JSON.parse(dec.decode(plain));
  }catch{throw Error('Encrypted payload rejected');}
 }
 return Object.freeze({seal,open});
}
export {createCrypto};
