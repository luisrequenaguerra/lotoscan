import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createNativeWalletSession} from './native-wallet-session.mjs';
const W=createRequire(import.meta.url)('../../integration/wallet-v1.js');
const wallet=id=>W.fromLegacyBackup({format:'lotoscan-backup',version:1,storageKey:W.LEGACY_KEY,tickets:[{id,game:'bonoloto',date:'2026-12-10'}]});
function fake(){
 const data=new Map();let reject=false,hold=null;
 const plugin={async readFile({path}){if(!data.has(path))throw {code:'OS-PLUG-FILE-0008'};return {data:data.get(path)};},async writeFile({path,data:raw}){if(hold)await hold;if(reject)throw Error('disk');data.set(path,raw);}};
 return {data,fail:()=>{reject=true;},delay:p=>{hold=p;},cap:{isNativePlatform:()=>true,isPluginAvailable:n=>n==='Filesystem',Plugins:{Filesystem:plugin}}};
}
test('missing bridge is not an empty wallet and never runs mutation',async()=>{
 const s=createNativeWalletSession(undefined,W);await s.ready;assert.equal(s.status,'unavailable');assert.throws(()=>s.snapshot());
 let called=false;await assert.rejects(s.mutate(()=>{called=true;}));assert.equal(called,false);
});
test('confirm only after verified save, restore on reopening',async()=>{
 const f=fake(),s=createNativeWalletSession(f.cap,W);await s.ready;
 let release;f.delay(new Promise(r=>release=r));
 let done=false;const p=s.mutate(()=>({wallet:wallet('one')})).then(()=>{done=true;});
 await new Promise(r=>setTimeout(r,10));assert.equal(done,false);assert.equal(s.snapshot().wallet.records.length,0);
 release();await p;assert.equal(s.snapshot().wallet.records.length,1);
 const r=createNativeWalletSession(f.cap,W);await r.ready;assert.deepEqual(r.snapshot().wallet,wallet('one'));
});
test('failed write retains confirmed snapshot and blocks writes',async()=>{
 const f=fake(),s=createNativeWalletSession(f.cap,W);await s.ready;await s.mutate(()=>({wallet:wallet('one')}));f.fail();
 await assert.rejects(s.mutate(()=>({wallet:wallet('two')})));assert.equal(s.status,'recovery_readonly');assert.deepEqual(s.snapshot().wallet,wallet('one'));await assert.rejects(s.mutate(()=>({wallet:W.empty()})));
});
