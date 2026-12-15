'use strict';
// Credentials are random bearer secrets, not user accounts. Store only digest.
function createInstallationAuth(webcrypto){
 const enc=new TextEncoder();
 const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
 const validId=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
 const validToken=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
 async function digest(id,token){
  if(!validId(id)||!validToken(token))throw Error('Invalid credentials');
  return hex(new Uint8Array(await webcrypto.subtle.digest('SHA-256',enc.encode('lotoscan-installation-v1:'+id+':'+token))));
 }
 function equal(a,b){
  if(!validToken(a)||!validToken(b))return false;
  let diff=0;for(let i=0;i<64;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
 }
 async function issue(){
  const id=hex(webcrypto.getRandomValues(new Uint8Array(16)));
  const token=hex(webcrypto.getRandomValues(new Uint8Array(32)));
  return {id,token,credentialHash:await digest(id,token)};
 }
 // Fetch row by ID server-side; do not accept expiry, hash or ID from client body.
 async function verify(row,id,token,now){
  if(!row||!validId(id)||row.id!==id||!validToken(token)||!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(row.expires_at)||row.expires_at<=now)return false;
  return equal(row.credential_hash,await digest(id,token));
 }
 return Object.freeze({issue,verify,digest});
}
module.exports={createInstallationAuth};
