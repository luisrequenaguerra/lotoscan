function installLabReceiver(self){
 const path='/lab/';
 self.addEventListener('push',event=>{
  // Safari expects a visible notification on each received push.
  // Fixed text: never display arbitrary payload, personal selections or amounts.
  event.waitUntil(self.registration.showNotification('LotoScan · Prueba',{body:'La notificación de prueba funciona.',tag:'lotoscan-lab-test'}));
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
