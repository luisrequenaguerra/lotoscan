import {readFile} from 'node:fs/promises';
const store=await readFile(new URL('./native-wallet-store.mjs',import.meta.url),'utf8');
const session=await readFile(new URL('./native-wallet-session.mjs',import.meta.url),'utf8');
function once(text,old,replacement){
 if(text.indexOf(old)<0||text.indexOf(old)!==text.lastIndexOf(old))throw Error('Native wallet source changed: '+old);
 return text.replace(old,()=>replacement);
}
export function attachNativeWallet(shell){
 const marker=' const W=LotoScanIntegrationWallet, E=LotoScanPrizeEngine, S=LotoScanWalletService;';
 const runtime=store.replace(/^export /gm,'')+'\n'+session.replace(/^import .*\n/gm,'').replace(/^export /gm,'');
 shell=once(shell,marker,marker+'\n'+runtime+'\n const nativeWallet=createNativeWalletSession(globalThis.Capacitor,W);');
 // The old origin may contain browser prototypes. Do not silently use,
 // migrate, overwrite or delete those keys. Import remains explicit.
 shell=once(shell,"  try{const raw=localStorage.getItem(W.LEGACY_KEY);el('appLegacyRecovery').hidden=raw===null||raw==='[]';}\n  catch{el('appLegacyRecovery').hidden=false;}","  el('appLegacyRecovery').hidden=true;");
 const old="  const perform=()=>{const snapshot=W.read(localStorage),result=fn(snapshot.wallet);if(result?.wallet)W.write(localStorage,snapshot.raw,result.wallet);return result;};\n  try{\n   if(navigator.locks?.request)return await navigator.locks.request(W.KEY,{mode:'exclusive'},perform);\n   // Experimental fallback; compare-before-write is not an atomic inter-tab transaction.\n   return perform();\n  }finally{busy=false;}";
 shell=once(shell,old,"  try{return await nativeWallet.mutate(fn);}finally{busy=false;}");
 const matches=shell.match(/W\.read\(localStorage\)/g)||[];
 if(matches.length!==8)throw Error('Unexpected wallet read count '+matches.length);
 shell=shell.replaceAll('W.read(localStorage)','nativeWallet.snapshot()');
 // Reads for asynchronous views wait for initialization, but unrelated
 // screens and the launch overlay are never blocked by storage.
 shell=shell.replaceAll('try{const w=nativeWallet.snapshot().wallet;await loadFor(w.records);','try{await nativeWallet.ready;const w=nativeWallet.snapshot().wallet;await loadFor(w.records);');
 shell=once(shell,'  try{const w=nativeWallet.snapshot().wallet,records=notificationFilter?', '  try{await nativeWallet.ready;const w=nativeWallet.snapshot().wallet,records=notificationFilter?');
 shell=once(shell,'   const record=nativeWallet.snapshot().wallet.records.find','   await nativeWallet.ready;\n   const record=nativeWallet.snapshot().wallet.records.find');
 shell=once(shell,"  catch{if(token===generation)el('homeTickets').textContent='No se ha podido abrir la cartera; no se ha modificado.';}","  catch(e){if(token===generation)el('homeTickets').textContent=e.message||'No se ha podido abrir la cartera; no se ha modificado.';}");
 // Add a warning only when storage is degraded, using the existing notice
 // mechanism; normal-state UI remains the original design.
 shell=once(shell,"ui.renderHome();}","ui.renderHome();if(nativeWallet.warning)el('homeTickets').prepend(plain('p',nativeWallet.warning,'notice'));}");
 shell=once(shell,"ui.renderWallet();notificationListBanner.hidden=!notificationFilter;}","ui.renderWallet();notificationListBanner.hidden=!notificationFilter;if(nativeWallet.warning)box.prepend(plain('p',nativeWallet.warning,'notice'));}");
 // The explicit legacy recovery is not available in a fresh native origin.
 shell=once(shell," el('appRecoverLegacy').onclick=async()=>{"," el('appRecoverLegacy').onclick=async()=>{message('Importa una copia de tus boletos para trasladarlos a la aplicación.');return;");
 if(/W\.(?:read|write)\(localStorage/.test(shell))throw Error('Unexpected browser wallet fallback');
 return shell;
}
