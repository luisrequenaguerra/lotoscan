import {createNativeWalletStore} from './native-wallet-store.mjs';
/* Use the private native Filesystem proxy. Never fall back to WebView storage. */
export function createNativeWalletSession(cap,W){
 let store=null,raw=null,status='loading',failure=null,writing=false;
 const readOnly='La cartera está en modo recuperación. Conserva una copia de los boletos disponibles; no se modificará.';
 const unavailable='No se puede abrir la cartera nativa. No se ha modificado.';
 const ready=Promise.resolve().then(async()=>{
  if(cap?.isNativePlatform?.()!==true||!cap.isPluginAvailable?.('Filesystem')||!cap.Plugins?.Filesystem)throw Error(unavailable);
  store=createNativeWalletStore(cap.Plugins.Filesystem,W);
  const x=await store.open();raw=x.raw;status=x.status;
 }).catch(e=>{status='unavailable';failure=e?.message||unavailable;});
 function snapshot(){
  if(status==='loading')throw Error('Abriendo la cartera…');
  if(status==='unavailable')throw Error(failure||unavailable);
  return W.read({getItem:key=>{if(key!==W.KEY)throw Error('Clave incorrecta');return raw;}});
 }
 async function mutate(fn){
  if(writing)throw Error('Ya hay una operación en curso.');
  writing=true;
  try{
   await ready;
   const before=snapshot();
   if(status==='recovery_readonly')throw Error(readOnly);
   const result=fn(before.wallet);
   if(result?.wallet&&JSON.stringify(result.wallet)!==JSON.stringify(before.wallet)){
    try{const saved=await store.save(before.raw,result.wallet);raw=saved.raw;status='ready';}
    catch(e){status='recovery_readonly';throw e;}
   }
   return result;
  }finally{writing=false;}
 }
 return Object.freeze({ready,snapshot,mutate,get status(){return status;},get warning(){return status==='recovery_readonly'?readOnly:status==='unavailable'?failure:null;}});
}
