import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createCrypto as oldCrypto} from '../server/crypto.mjs';
import {createCrypto as fastCrypto} from './compact-crypto-fast.mjs';
const key=webcrypto.getRandomValues(new Uint8Array(32)),ring=new Map([['lab1',key]]);
const old=oldCrypto(webcrypto,ring,'lab1'),fast=fastCrypto(webcrypto,ring,'lab1');
const ctx={installationId:'a'.repeat(32),ticketId:'receipt:test',revision:1,purpose:'receipt'};
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
for(const length of [0,1,2,3,4,5,16,31,128,1000,4000,15000]){
 const value={data:'x'.repeat(length)};
 const envelope=await old.seal(value,ctx);
 assert.deepEqual(await fast.open(envelope,ctx),value);
 assert.deepEqual(await old.open(await fast.seal(value,ctx),ctx),value);
 const parts=envelope.split('.');
 const body=parts[3],mod=body.length%4;
 if(mod){
  const n=alphabet.indexOf(body.at(-1));assert.equal(n&(mod===2?15:3),0);
  const bad=[...parts.slice(0,3),body.slice(0,-1)+alphabet[n+1]].join('.');
  for(const c of [old,fast])await assert.rejects(c.open(bad,ctx),/Encrypted payload rejected/);
 }
 for(const c of [old,fast]){
  await assert.rejects(c.open(envelope,{...ctx,revision:2}),/Encrypted payload rejected/);
  await assert.rejects(c.open(envelope,{...ctx,installationId:'b'.repeat(32)}),/Encrypted payload rejected/);
  await assert.rejects(c.open(envelope+'=',ctx),/Encrypted payload rejected/);
  const changed=parts.slice();changed[3]=(body[0]==='A'?'B':'A')+body.slice(1);
  await assert.rejects(c.open(changed.join('.'),ctx),/Encrypted payload rejected/);
 }
}
console.log('FAST_CRYPTO: canonical encoding, round-trip interoperability, tampering and AAD checks passed');
