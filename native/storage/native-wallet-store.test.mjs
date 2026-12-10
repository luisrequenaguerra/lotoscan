import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createNativeWalletStore,digest} from './native-wallet-store.mjs';
const require=createRequire(import.meta.url),W=require('../../integration/wallet-v1.js');
function disk(){
 const files=new Map();let failure=null;
 return {files,fail(mode){failure=mode;},async readFile({path,directory}){
  assert.equal(directory,'LIBRARY_NO_CLOUD');
  if(failure==='read')throw {code:'OS-PLUG-FILE-0013'};
  if(!files.has(path))throw {code:'OS-PLUG-FILE-0008'};
  return {data:files.get(path)};
 },async writeFile({path,directory,data}){
  assert.equal(directory,'LIBRARY_NO_CLOUD');
  if(failure==='torn'){files.set(path,data.slice(0,20));throw Error('interrupted');}
  if(failure==='after'){files.set(path,data);throw Error('interrupted');}
  files.set(path,data);
 }};
}
const wallet=id=>W.fromLegacyBackup({format:'lotoscan-backup',version:1,storageKey:W.LEGACY_KEY,tickets:[{id,game:'bonoloto',date:'2026-12-10'}]});
test('new wallet, save, reopen, edit and delete persist without localStorage',async()=>{
 const fs=disk(),s=createNativeWalletStore(fs,W);
 assert.equal((await s.open()).status,'empty');
 const a=await s.save(null,wallet('a'));
 assert.equal(a.revision,1);
 const b=await s.save(a.raw,wallet('b'));
 assert.equal(b.revision,2);
 const r=createNativeWalletStore(fs,W);
 assert.equal((await r.open()).raw,b.raw);
 const c=await r.save(b.raw,W.empty());
 assert.equal((await createNativeWalletStore(fs,W).open()).raw,c.raw);
 assert.equal(fs.files.size,2);
});
test('torn write preserves previous wallet and forces read-only recovery',async()=>{
 const fs=disk(),s=createNativeWalletStore(fs,W);await s.open();
 const a=await s.save(null,wallet('a'));fs.fail('torn');
 await assert.rejects(s.save(a.raw,wallet('b')),/confirmar/);
 await assert.rejects(s.save(a.raw,wallet('c')),/disponible/);
 fs.fail(null);
 const r=createNativeWalletStore(fs,W),old=await r.open();
 assert.equal(old.status,'recovery_readonly');assert.equal(old.raw,a.raw);
 await assert.rejects(r.save(old.raw,wallet('c')),/disponible/);
});
test('uncertain completed write is detected on reopening',async()=>{
 const fs=disk(),s=createNativeWalletStore(fs,W);await s.open();
 const a=await s.save(null,wallet('a'));fs.fail('after');
 await assert.rejects(s.save(a.raw,wallet('b')));
 fs.fail(null);const r=await createNativeWalletStore(fs,W).open();
 assert.equal(r.status,'ready');assert.deepEqual(r.wallet,wallet('b'));
});
test('unexpected read failure never initializes an empty wallet',async()=>{
 const fs=disk();fs.fail('read');const s=createNativeWalletStore(fs,W);
 await assert.rejects(s.open(),/acceder/);await assert.rejects(s.save(null,W.empty()));
 assert.equal(fs.files.size,0);
});
test('corrupt sole copy is not overwritten',async()=>{
 const fs=disk();fs.files.set('lotoscan-wallet-a.json','broken');
 const s=createNativeWalletStore(fs,W);await assert.rejects(s.open(),/recuperar/);
 await assert.rejects(s.save(null,W.empty()));assert.equal(fs.files.get('lotoscan-wallet-a.json'),'broken');
});
test('stale or invalid wallet does not overwrite disk',async()=>{
 const fs=disk(),s=createNativeWalletStore(fs,W);await s.open();const a=await s.save(null,wallet('a'));
 await assert.rejects(s.save(null,wallet('b')),/cambió/);
 await assert.rejects(s.save(a.raw,{invalid:true}));
 assert.equal((await createNativeWalletStore(fs,W).open()).raw,a.raw);
});
test('concurrent saves cannot both commit from the same snapshot',async()=>{
 const fs=disk(),s=createNativeWalletStore(fs,W);await s.open();
 const results=await Promise.allSettled([s.save(null,wallet('a')),s.save(null,wallet('b'))]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(fs.files.size,1);
});
test('missing slot after more than one revision is treated as degraded',async()=>{
 const fs=disk(),s=createNativeWalletStore(fs,W);await s.open();
 const a=await s.save(null,wallet('a'));await s.save(a.raw,wallet('b'));
 fs.files.delete('lotoscan-wallet-a.json');
 assert.equal((await createNativeWalletStore(fs,W).open()).status,'recovery_readonly');
});

test('SHA-256 fallback agrees with Web Crypto, including Unicode and multiple blocks',async()=>{for(const x of ['', 'abc','LotoScan · €'.repeat(1000)])assert.equal(await digest(x,null),await digest(x));assert.equal(await digest('abc',null),'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');});
