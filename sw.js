/* LotoScan public offline shell. Bump RELEASE for every shell publication.
   The worker scope is the repository root; only the main app shell is intercepted. */
'use strict';
const RELEASE='2026-12-19-notification-settings-24';
const PREFIX='lotoscan-public-shell-';
const CACHE=PREFIX+RELEASE,LIBS='lotoscan-public-decoders-v1';
const root=new URL(self.registration.scope);
const index=new URL('index.html',root).href;
const shell=[index,...['wallet-v1.js','prize-engine.js','wallet-service.js','app-shell.js','game-selector-colors.css'].map(p=>new URL('integration/'+p,root).href)];
const installAssets=['manifest.webmanifest','icons/apple-touch-icon.png','icons/icon-192.png','icons/icon-512.png'].map(p=>new URL(p,root).href);
const installSet=new Set(installAssets);
const shellSet=new Set(shell);
const decoders=new Set([
 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js',
 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js'
]);
self.addEventListener('install',event=>{
 event.waitUntil((async()=>{
  // All required assets must be present before the new version is activated.
  const cache=await caches.open(CACHE);
  await cache.addAll([...shell,...installAssets].map(url=>new Request(url,{cache:'reload',credentials:'omit'})));
 })());
 // Never skipWaiting automatically: an open document must not mix two shell versions.
});
self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(PREFIX)&&key!==CACHE)await caches.delete(key);
  await self.clients.claim();
 })());
});
// A waiting worker accepts activation only from the sole open main-app window.
// Other open app windows may contain unsaved tickets; let them close naturally.
self.addEventListener('message',event=>{
 if(event.data?.type!=='LOTOSCAN_ACTIVATE_UPDATE')return;
 const port=event.ports?.[0],source=event.source;
 if(!port)return;
 event.waitUntil((async()=>{
  try{
   if(!source?.id||!source.url||!isMain(new URL(source.url))){port.postMessage({ok:false,reason:'invalid'});return;}
   const windows=(await self.clients.matchAll({type:'window',includeUncontrolled:true})).filter(c=>isMain(new URL(c.url)));
   if(windows.length!==1||windows[0].id!==source.id){port.postMessage({ok:false,reason:'other-windows'});return;}
   await self.skipWaiting();
   port.postMessage({ok:true});
  }catch{port.postMessage({ok:false,reason:'error'});}
 })());
});
async function shellResponse(key,request){
 try{const cache=await caches.open(CACHE),hit=await cache.match(key);if(hit)return hit;}catch{}
 return fetch(request);
}
async function decoderResponse(request){
 let cache;
 try{cache=await caches.open(LIBS);const hit=await cache.match(request);if(hit)return hit;}catch{}
 const response=await fetch(request);
 if(cache&&response.ok&&response.type==='cors'&&/javascript|ecmascript/i.test(response.headers.get('Content-Type')||'')){
  try{await cache.put(request,response.clone());}catch{}
 }
 return response;
}
function isMain(url){return url.origin===root.origin&&(url.pathname===root.pathname||url.pathname===new URL(index).pathname);}
async function mainClientResponse(event,respond){
 // A root registration also controls subdirectories. Never serve cached
 // scripts to the recognition laboratory or any other non-main document.
 const client=event.clientId?await self.clients.get(event.clientId):null;
 if(client&&isMain(new URL(client.url)))return respond();
 return fetch(event.request);
}
self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.method!=='GET')return;
 const url=new URL(request.url);
 if(request.mode==='navigate'&&url.origin===root.origin&&(url.pathname===root.pathname||url.pathname===new URL(index).pathname)){
  event.respondWith(shellResponse(index,request));return;
 }
 if(installSet.has(url.href)){event.respondWith(shellResponse(url.href,request));return;}
 if(shellSet.has(url.href)){event.respondWith(mainClientResponse(event,()=>shellResponse(url.href,request)));return;}
 if(request.destination==='script'&&request.mode==='cors'&&decoders.has(url.href))event.respondWith(mainClientResponse(event,()=>decoderResponse(request)));
 // Other URLs, including result JSON, always pass through to the normal fetch.
});
