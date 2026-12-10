import {readFile,writeFile,mkdir,copyFile,rm,rename} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {decorateStartup,signalReady} from '../design/startup.mjs';
import {attachNativeWallet} from '../storage/attach-wallet.mjs';
const here=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const root=resolve(here,'..'),temp=join(here,'www.tmp'),out=join(here,'www');
const endpoint='https://luisrequenaguerra.github.io/lotoscan/';
const files=['index.html','integration/app-shell.js','integration/wallet-v1.js','integration/prize-engine.js','integration/wallet-service.js','integration/game-selector-colors.css','icons/apple-touch-icon.png','icons/icon-192.png','icons/icon-512.png'];
function once(text,old,replacement){
 if(text.indexOf(old)<0||text.indexOf(old)!==text.lastIndexOf(old))throw Error('Production source changed: '+old);
 return text.replace(old,()=>replacement);
}
function nativeHtml(text){
 text=once(text,'data-lotoscan-release="production"','data-lotoscan-release="production" data-lotoscan-native="true"');
 text=once(text,'<link rel="manifest" href="./manifest.webmanifest">','');
 for(const path of ['resultados/selae-interfaz.json','resultados/hipica-complementaria.json','resultados/lnac/manifest.json']){
  text=once(text,"fetch('./"+path+"',","fetch('"+endpoint+path+"',");
 }
 text=once(text,"fetch('./'+path,","fetch('"+endpoint+"'+path,");
 text=once(text,"fetch('./'+file.slice(2),","fetch('"+endpoint+"'+file.slice(2),");
 text=once(text,'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js','./vendor/jsQR.js');
 text=once(text,'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js','./vendor/zxing.js');
 text=once(text,"}catch{if(request!==cameraRequest)return;stopPreviewCamera();el('nativePhoto').hidden=false;scanStatus('No se ha podido abrir la cámara integrada. Puedes usar la cámara del iPhone o elegir una imagen.');}","}catch(error){if(request!==cameraRequest)return;stopPreviewCamera();el('nativePhoto').hidden=false;scanStatus(['NotAllowedError','PermissionDeniedError','SecurityError'].includes(error?.name)?'Permite el acceso a la cámara en los ajustes de LotoScan. También puedes elegir una foto o introducir el boleto manualmente.':'No se ha podido abrir la cámara. Puedes hacer una foto, elegir una imagen o introducir el boleto manualmente.');}");
 return text;
}
function nativeShell(text){
 text=once(text,'const resultUrl=p=>new URL(p,siteRoot).href;',"const resultUrl=p=>new URL(p,'"+endpoint+"').href;");
 text=once(text,"if('serviceWorker' in navigator&&","if(document.documentElement.dataset.lotoscanNative!=='true'&&'serviceWorker' in navigator&&");
 return text;
}
await rm(temp,{recursive:true,force:true});
await mkdir(temp,{recursive:true});
try{
 for(const file of files){
  const from=join(root,file),to=join(temp,file);await mkdir(dirname(to),{recursive:true});
  if(file==='index.html'||file==='integration/app-shell.js'){
   const source=await readFile(from,'utf8');await writeFile(to,file==='index.html'?decorateStartup(nativeHtml(source),await readFile(join(root,'icons/icon-512.png'))):signalReady(attachNativeWallet(nativeShell(source))));
  }else await copyFile(from,to);
 }
 await mkdir(join(temp,'vendor'));
 await copyFile(join(here,'node_modules/jsqr/dist/jsQR.js'),join(temp,'vendor/jsQR.js'));
 await copyFile(join(here,'node_modules/@zxing/library/umd/index.min.js'),join(temp,'vendor/zxing.js'));
 for(const packageName of ['jsqr','@zxing/library']){
  const license=join(here,'node_modules',packageName,'LICENSE');
  await copyFile(license,join(temp,'vendor',packageName==='jsqr'?'LICENSE-jsqr.txt':'LICENSE-zxing.txt'));
 }
 await rm(out,{recursive:true,force:true});await rename(temp,out);
 console.log('Native web bundle created from production source.');
}catch(error){await rm(temp,{recursive:true,force:true});throw error;}
