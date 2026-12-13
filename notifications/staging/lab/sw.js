function installLabReceiver(self){
 const path='/lab/';
 self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
 self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
 self.addEventListener('message',event=>{if(event.data==='lab-version'&&event.ports?.[0])event.ports[0].postMessage('grouped-v1')});
 self.addEventListener('push',event=>{
  // Safari expects a visible notification on each received push.
  // Only a fixed, bounded test payload may choose another fixed message.
  let grouped=false;try{const p=event.data?.json();grouped=p?.type==='lotoscan-grouped-test'&&p.count===2&&Object.keys(p).length===2}catch{}
  event.waitUntil(self.registration.showNotification('LotoScan · Prueba',grouped?{body:'Tienes 2 boletos de prueba comprobados. Abre LotoScan Lab.',tag:'lotoscan-lab-grouped'}:{body:'La notificación de prueba funciona.',tag:'lotoscan-lab-test'}));
 });
 self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
   const all=await self.clients.matchAll({type:'window',includeUncontrolled:true});
   const target=self.location.origin+path;
   const existing=all.find(c=>c.url===target);
   if(existing&&typeof existing.focus==='function')return existing.focus();
   return self.clients.openWindow(target);
  })());
 });
}
installLabReceiver(self);
