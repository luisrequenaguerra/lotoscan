/* LotoScan experimental offline shell. Bump RELEASE for every shell publication.
   The worker scope is integracion-app/ only. Never intercept results or private data. */
'use strict';
const RELEASE='2026-12-19-preview-activation-21';
const PREFIX='lotoscan-preview-shell-';
const CACHE=PREFIX+RELEASE,LIBS='lotoscan-preview-decoders-v1';
const root=new URL(self.registration.scope);
const index=new URL('index.html',root).href;
const shell=[index,...['wallet-v1.js','prize-engine.js','wallet-service.js','app-shell.js','game-selector-colors.css'].map(p=>new URL('../integration/'+p,root).href)];
const shellSet=new Set(shell);
const decoders=new Set([
 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js',
 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js'
]);
self.addEventListener('install',event=>{
 event.waitUntil((async()=>{
  // All required assets must be present before the new version is activated.
  const cache=await caches.open(CACHE);
  await cache.addAll(shell.map(url=>new Request(url,{cache:'reload',credentials:'omit'})));
 })());
 // Do not skipWaiting: an open document must not mix two shell versions.
});
self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  const keys=await caches.keys();
  const previous=keys.filter(key=>key.startsWith(PREFIX)&&key!==CACHE);
  for(const key of previous)await caches.delete(key);
  // On first install, claim the initial document. On a natural update the
  // old controlled documents have already closed, so new navigations are
  // controlled automatically. Avoid the unnecessary claim during upgrade:
  // WebKit can leave activation pending after deleting the previous cache.
  if(previous.length===0)await self.clients.claim();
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
self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.method!=='GET')return;
 const url=new URL(request.url);
 if(request.mode==='navigate'&&url.origin===root.origin&&(url.pathname===root.pathname||url.pathname===new URL(index).pathname)){
  event.respondWith(shellResponse(index,request));return;
 }
 if(shellSet.has(url.href)){event.respondWith(shellResponse(url.href,request));return;}
 if(request.destination==='script'&&request.mode==='cors'&&decoders.has(url.href))event.respondWith(decoderResponse(request));
 // Other URLs, including result JSON, always pass through to the normal fetch.
});
