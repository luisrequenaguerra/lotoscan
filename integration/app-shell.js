/* Shared browser shell. Legacy storage is read only after explicit recovery; never overwritten. */
'use strict';
(()=>{
 const W=LotoScanIntegrationWallet, E=LotoScanPrizeEngine, S=LotoScanWalletService;
 const siteRoot=new URL('../',document.currentScript.src),production=document.documentElement.dataset.lotoscanRelease==='production';
 const names={euromillones:'Euromillones',bonoloto:'Bonoloto',primitiva:'La Primitiva',eurodreams:'EuroDreams',gordo:'El Gordo de la Primitiva',quiniela:'La Quiniela',quinigol:'El Quinigol',lototurf:'Lototurf',quintuple:'Quíntuple Plus',quintuple_plus:'Quíntuple Plus',loteria_nacional:'Lotería Nacional'};
 const codes={euromillones:'EMIL',bonoloto:'BONO',primitiva:'LAPR',eurodreams:'EDMS',gordo:'ELGR',quiniela:'LAQU',quinigol:'QGOL',lototurf:'LOTU',quintuple:'QUPL'};
 const screens=['appHome','appWallet','appDraws','appBalance','appGameForms'];
 const arcadeFrame=production?document.getElementById('appArcadeFrame'):null;
 if(arcadeFrame)screens.push('appArcade');
 const arcadeBrands={menu:['LOTOSCAN','ARCADE.'],lotobreak:['LOTOBREAK','JUEGA. ROMPE. AVANZA.'],lotosnake:['LOTOSNAKE','GIRA. RECOGE. AVANZA.']};
 const headerBrand=arcadeFrame?document.querySelector('.app>header .brand'):null,headerSubbrand=arcadeFrame?document.querySelector('.app>header .subbrand'):null;
 const originalBrand=[headerBrand?.textContent,headerSubbrand?.textContent];
 let arcadeRoute='menu';
 function fitArcade(){
  if(!arcadeFrame||!document.body.classList.contains('arcade-active'))return;
  const bottom=document.getElementById('appNav').getBoundingClientRect().top,top=arcadeFrame.getBoundingClientRect().top;
  arcadeFrame.style.setProperty('--arcade-viewport',Math.max(180,Math.floor(bottom-top))+'px');
 }
 function showArcadeBrand(active){
  if(!headerBrand||!headerSubbrand)return;
  const labels=active?arcadeBrands[arcadeRoute]:originalBrand;
  headerBrand.textContent=labels[0];headerSubbrand.textContent=labels[1];
 }
 function arcadeVisibility(active){
  if(!arcadeFrame)return;
  document.body.classList.toggle('arcade-active',active);
  showArcadeBrand(active);
  if(active&&!arcadeFrame.hasAttribute('src'))arcadeFrame.src=arcadeFrame.dataset.src;
  if(arcadeFrame.hasAttribute('src'))arcadeFrame.contentWindow?.postMessage({type:'LOTOSCAN_ARCADE_VISIBILITY',active},window.location.origin);
  if(active){fitArcade();requestAnimationFrame(fitArcade)}
 }
 arcadeFrame?.addEventListener('load',()=>arcadeVisibility(view==='appArcade'));
 if(arcadeFrame){
  window.addEventListener('message',e=>{
   if(e.source!==arcadeFrame.contentWindow||e.origin!==window.location.origin||e.data?.type!=='LOTOSCAN_ARCADE_ROUTE'||!Object.hasOwn(arcadeBrands,e.data.route))return;
   arcadeRoute=e.data.route;
   if(view==='appArcade'){showArcadeBrand(true);fitArcade()}
  });
  window.addEventListener('resize',fitArcade);
  window.visualViewport?.addEventListener('resize',fitArcade);
 }
 // The recognition laboratory shares this shell but not production settings.
 const hasSettings=production&&!!document.getElementById('appSettings');
 if(hasSettings)screens.push('appSettings');
 // Invitation-only production PWA. Server enrollment and delivery retain independent gates.
 const NOTIFICATIONS_ROLLOUT=true;
 let notificationsBridge=null;
 let notificationFilter=null,pendingNotification=null;
 const nativeScreen=setPreviewScreen;
 let view='appHome',generation=0,editId=null,detailId=null,dirty=false,restored=null,busy=false,period='year',archive=null,activeReads=0;
 const national={}, sources=new Map();
 let nationalDrawDates=[];
 const REFRESH_MS=120000,TRANSPORT_COOLDOWN_MS=10000;
 let transportRetryAt=0,leavingPage=false;
 window.addEventListener('pagehide',()=>{leavingPage=true;});
 window.addEventListener('pageshow',()=>{leavingPage=false;});
 // Only public results are persisted, never ticket contents, images or QR data.
 const PUBLIC_CACHE='lotoscan-preview-public-results-v1',MAX_PUBLIC_FILES=64,MAX_PUBLIC_CHARS=5000000;
 const publicPath=p=>p==='datos/lotoscan/calendario_variable.json'||p==='datos/lotoscan/hipica/calendario.json'||p==='datos/lotoscan/lnac/calendario.json'||p==='resultados/selae-interfaz.json'||p==='resultados/hipica-complementaria.json'||/^resultados\/lnac\/[A-Za-z0-9_-]+\.json$/.test(p);
 const resultUrl=p=>new URL(p,siteRoot).href;
 // WebKit can evict window Cache Storage between documents. Keep an
 // independent, bounded copy of validated public files in IndexedDB.
 const PUBLIC_DB='lotoscan-preview-public-results-db-v1',PUBLIC_STORE='files';
 // A stalled browser storage operation must not hold up the other copy.
 function boundedStorage(work,ms=3000){
  let timer;
  return Promise.race([Promise.resolve().then(work).catch(()=>null),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),ms);})]).finally(()=>clearTimeout(timer));
 }
 function publicDb(mode,work){
  return new Promise(resolve=>{
   let db,done=false,value=null;
   const finish=v=>{if(done)return;done=true;clearTimeout(timer);if(db)db.close();resolve(v);};
   const timer=setTimeout(()=>finish(null),3000);
   try{
    if(!window.indexedDB){finish(null);return;}
    const req=indexedDB.open(PUBLIC_DB,1);
    req.onupgradeneeded=()=>{
     const store=req.result.createObjectStore(PUBLIC_STORE,{keyPath:'url'});
     store.createIndex('savedAt','savedAt');
    };
    req.onerror=()=>finish(null);req.onblocked=()=>finish(null);
    req.onsuccess=()=>{
     db=req.result;if(done){db.close();return;}
     try{
      const tx=db.transaction(PUBLIC_STORE,mode);
      tx.oncomplete=()=>finish(value);tx.onabort=()=>finish(null);tx.onerror=()=>finish(null);
      work(tx.objectStore(PUBLIC_STORE),v=>{value=v;});
     }catch{finish(null);}
    };
   }catch{finish(null);}
  });
 }
 function decodePublic(row,valid){
  try{
   if(typeof row?.body!=='string'||row.body.length>MAX_PUBLIC_CHARS)return null;
   const data=JSON.parse(row.body);return valid(data)?{data,savedAt:Number(row.savedAt)||0}:null;
  }catch{return null;}
 }
 async function cachedPublic(path,valid){
  if(!publicPath(path))return null;
  const url=resultUrl(path);
  const fromDb=publicDb('readonly',(store,set)=>{const r=store.get(url);r.onsuccess=()=>set(r.result||null);});
  const fromCache=boundedStorage(async()=>{
   try{
    if(!window.caches)return null;
    const cache=await caches.open(PUBLIC_CACHE),response=await cache.match(url);
    if(!response)return null;
    return {body:await response.text(),savedAt:Date.parse(response.headers.get('X-LotoScan-Cached-At'))||0};
   }catch{return null;}
  });
  const candidates=(await Promise.all([fromDb,fromCache])).map(row=>decodePublic(row,valid)).filter(Boolean);
  candidates.sort((a,b)=>b.savedAt-a.savedAt);
  return candidates[0]?.data??null;
 }
 async function persistPublic(path,data){
  if(!publicPath(path))return;
  try{
   const body=JSON.stringify(data);if(body.length>MAX_PUBLIC_CHARS)return;
   const url=resultUrl(path),savedAt=Date.now();
   const toDb=publicDb('readwrite',(store,set)=>{
    store.put({url,body,savedAt});
    // Evict the oldest entries within the same transaction, never ticket data.
    let count=0;const cursor=store.index('savedAt').openCursor(null,'prev');
    cursor.onsuccess=()=>{const c=cursor.result;if(!c){set(true);return;}if(++count>MAX_PUBLIC_FILES)c.delete();c.continue();};
   });
   const toCache=boundedStorage(async()=>{
    try{
     if(!window.caches)return;
     const cache=await caches.open(PUBLIC_CACHE);
     await cache.put(url,new Response(body,{headers:{'Content-Type':'application/json','X-LotoScan-Cached-At':new Date(savedAt).toISOString()}}));
     const keys=await cache.keys();
     const excess=keys.length-MAX_PUBLIC_FILES;
     if(excess>0)for(const key of keys.filter(k=>k.url!==url).slice(0,excess))await cache.delete(key);
    }catch{/* An unavailable cache must not invalidate an official result. */}
   });
   await Promise.all([toDb,toCache]);
  }catch{/* Storage denial or quota must never prevent using a valid result. */}
 }
 let lastAuto=Date.now();
 const money=c=>euro.format(c/100),clone=x=>JSON.parse(JSON.stringify(x));
 const message=s=>{el('appNotice').textContent=s||'';};
 const label=g=>names[g]||g;
 const sourceNotice=document.createElement('p');
 sourceNotice.id='appSourceNotice';sourceNotice.setAttribute('role','status');
 sourceNotice.style.cssText='font-size:12px;line-height:1.5;color:#777b70;margin:8px 0 14px';
 sourceNotice.hidden=true;document.querySelector('main > header').after(sourceNotice);
 function updateSourceNotice(){
  const failed=[...sources.values()].filter(e=>e.failed);
  const offline=navigator.onLine===false;
  const text=offline||failed.length?'No se han podido actualizar todos los resultados. '+(offline?'Sin conexión. ':'')+(failed.some(e=>e.value)||[...sources.values()].some(e=>e.value)?'Se usan los últimos datos disponibles; las comprobaciones sin resultados siguen pendientes.':'Los boletos sin resultados quedan pendientes.'):'';
  sourceNotice.textContent=text;sourceNotice.hidden=!text;
 }
 const plain=(tag,v,cls='')=>resultNode(tag,cls,v);
 const action=(v,fn)=>{const b=button(v,fn);b.classList.add('appTicket');return b;};
 const keyDate=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
 const service=()=>S.createWalletService(W,E.createPrizeEngine({games:OFFICIAL_DRAWS_UI,hipica:archive,national}));
 let gameFormsOrigin='appHome';
 const begin=game=>{if(busy||!canLeave())return;reset();message('');beginManualGame(game);};
 const DELETE_CONFIRM_KEY='lotoscan_wallet_skip_delete_confirmation_v1';
 let deletePromptOpen=false;
 function skipDeleteConfirmation(){
  try{return hasSettings&&localStorage.getItem(DELETE_CONFIRM_KEY)==='1';}catch{return false;}
 }
 function renderDeletePreference(){
  const toggle=document.getElementById('appDeleteConfirmSwitch');
  if(toggle)toggle.setAttribute('aria-checked',String(!skipDeleteConfirmation()));
 }
 function saveDeletePreference(skip){
  if(!hasSettings)return false;
  try{
   if(skip)localStorage.setItem(DELETE_CONFIRM_KEY,'1');
   else localStorage.removeItem(DELETE_CONFIRM_KEY);
   renderDeletePreference();return true;
  }catch{renderDeletePreference();message('No se pudo guardar la preferencia de eliminación.');return false;}
 }
 async function requestTicketDeletion(){
  if(deletePromptOpen)return null;
  if(skipDeleteConfirmation())return {skip:false};
  const dialog=document.getElementById('ticketDeleteDialog'),checkbox=document.getElementById('ticketDeleteSkip');
  const fallback=()=>window.confirm('¿Eliminar este boleto? Se quitará también de tu balance. No se puede deshacer.')?{skip:false}:null;
  if(!hasSettings||!dialog||!checkbox||typeof dialog.showModal!=='function')return fallback();
  if(dialog.open)return null;
  checkbox.checked=false;dialog.returnValue='';
  deletePromptOpen=true;
  return new Promise(resolve=>{
   const closed=()=>{
    deletePromptOpen=false;
    const choice=dialog.returnValue==='delete'?{skip:checkbox.checked}:null;
    checkbox.checked=false;resolve(choice);
   };
   dialog.addEventListener('close',closed,{once:true});
   try{dialog.showModal();}
   catch{dialog.removeEventListener('close',closed);deletePromptOpen=false;resolve(fallback());}
  });
 }
 let activeSwipe=null;
 // Only one personal ticket can expose its action at a time. The gesture
 // never writes to the wallet; deletion uses the existing locked mutation.
 function decorateTicket(card,item){
  if(!item.deletable||typeof item.recordId!=='string')return;
  const row=card.parentElement,width=88;
  row.classList.add('swipe-ticket');
  const del=document.createElement('button');
  del.type='button';del.className='swipe-delete';del.tabIndex=-1;
  del.setAttribute('aria-hidden','true');
  del.setAttribute('aria-label','Eliminar boleto: '+(card.getAttribute('aria-label')||''));
  del.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3m4 0-1 15H6L5 6m5 4v7m4-7v7"/></svg><span>Eliminar</span>';
  row.append(del);
  card.setAttribute('aria-keyshortcuts','ArrowLeft Delete');
  let offset=0,gesture=null,suppressClick=false,closingTimer;
  const setOffset=value=>{
   offset=Math.max(-width,Math.min(0,value));
   clearTimeout(closingTimer);
   row.style.setProperty('--swipe-offset',offset+'px');
   if(offset<0)row.classList.add('swipe-revealed');
   else if(row.classList.contains('swipe-revealed'))closingTimer=setTimeout(()=>{
    if(offset===0)row.classList.remove('swipe-revealed');
   },220);
  };
  const expose=open=>{
   row.classList.remove('swipe-dragging');
   if(open){
    if(activeSwipe&&activeSwipe!==api)activeSwipe.close();
    activeSwipe=api;
   }else if(activeSwipe===api)activeSwipe=null;
   setOffset(open?-width:0);
   del.tabIndex=open?0:-1;
   del.setAttribute('aria-hidden',String(!open));
   del.style.pointerEvents=open?'auto':'none';
  };
  const api={row,close:()=>{gesture=null;expose(false);}};
  del.style.pointerEvents='none';
  // Touch Events are the primary mobile path: Safari can cancel Pointer
  // Events when its native scrolling recognizer claims a touch sequence.
  function beginGesture(id,x,y,source){
   suppressClick=false;
   gesture={id,x,y,start:offset<0?-width:0,axis:null,source};
  }
  function moveGesture(id,x,y,source,event){
   const g=gesture;if(!g||g.id!==id||g.source!==source)return;
   const dx=x-g.x,dy=y-g.y;
   if(g.axis===null){
    if(Math.max(Math.abs(dx),Math.abs(dy))<8)return;
    if(Math.abs(dy)>=Math.abs(dx)){g.axis='vertical';return;}
    g.axis='horizontal';suppressClick=true;
    if(activeSwipe&&activeSwipe!==api)activeSwipe.close();
    activeSwipe=api;
    row.classList.add('swipe-dragging');
    if(source==='pointer')try{card.setPointerCapture(id);}catch{}
   }
   if(g.axis!=='horizontal')return;
   if(event.cancelable)event.preventDefault();
   setOffset(g.start+dx);
  }
  function finishGesture(id,x,source,cancelled=false){
   const g=gesture;if(!g||g.id!==id||g.source!==source)return;
   gesture=null;
   if(g.axis==='horizontal'){
    const dx=x-g.x;
    expose(cancelled?g.start<0:g.start===0?dx<=-30:dx<30);
   }
  }
  const findTouch=(list,id)=>Array.from(list||[]).find(t=>t.identifier===id);
  card.addEventListener('touchstart',e=>{
   if(e.touches.length!==1){if(gesture?.source==='touch')finishGesture(gesture.id,gesture.x,'touch',true);return;}
   const t=e.changedTouches[0];if(t)beginGesture(t.identifier,t.clientX,t.clientY,'touch');
  },{passive:true});
  card.addEventListener('touchmove',e=>{
   if(gesture?.source!=='touch')return;
   if(e.touches.length!==1){finishGesture(gesture.id,gesture.x,'touch',true);return;}
   const t=findTouch(e.touches,gesture.id);
   if(t)moveGesture(t.identifier,t.clientX,t.clientY,'touch',e);
  },{passive:false});
  card.addEventListener('touchend',e=>{
   if(gesture?.source!=='touch')return;
   const t=findTouch(e.changedTouches,gesture.id);
   if(t){if(gesture.axis==='horizontal'&&e.cancelable)e.preventDefault();finishGesture(t.identifier,t.clientX,'touch');}
  },{passive:false});
  card.addEventListener('touchcancel',e=>{
   if(gesture?.source==='touch')finishGesture(gesture.id,gesture.x,'touch',true);
  },{passive:true});
  card.addEventListener('pointerdown',e=>{
   if(e.pointerType==='touch'||!e.isPrimary||e.button!==0)return;
   beginGesture(e.pointerId,e.clientX,e.clientY,'pointer');
  });
  card.addEventListener('pointermove',e=>moveGesture(e.pointerId,e.clientX,e.clientY,'pointer',e),{passive:false});
  card.addEventListener('pointerup',e=>finishGesture(e.pointerId,e.clientX,'pointer'));
  const cancel=e=>finishGesture(e.pointerId,e.clientX,'pointer',true);
  card.addEventListener('pointercancel',cancel);
  card.addEventListener('lostpointercapture',cancel);
  card.addEventListener('pointerleave',e=>{if(gesture?.axis!=='horizontal')cancel(e);});
  card.addEventListener('click',e=>{
   if(suppressClick||offset<0){
    e.preventDefault();e.stopImmediatePropagation();
    if(!suppressClick)expose(false);
    suppressClick=false;
   }
  },true);
  card.addEventListener('keydown',e=>{
   suppressClick=false;
   if(e.key==='ArrowLeft'||e.key==='Delete'){
    e.preventDefault();expose(true);del.focus({preventScroll:true});
   }else if(e.key==='ArrowRight'||e.key==='Escape'){if(offset<0){e.preventDefault();expose(false);}}
  });
  del.addEventListener('keydown',e=>{
   if(e.key==='Escape'||e.key==='ArrowRight'){e.preventDefault();card.focus({preventScroll:true});expose(false);}
  });
  del.addEventListener('click',async()=>{
   if(busy||deletePromptOpen||offset!==-width)return;
   del.disabled=true;
   try{
    const choice=await requestTicketDeletion();
    if(!choice||view!=='appWallet'||!row.isConnected)return;
    await mutate(w=>({wallet:W.remove(w,item.recordId)}));
    const preferenceSaved=!choice.skip||saveDeletePreference(true);
    api.close();
    if(view==='appWallet'){await refreshWallet();message(preferenceSaved?'Boleto eliminado.':'Boleto eliminado. No se pudo guardar la preferencia.');}
   }catch(e){message(e.message||'No se pudo eliminar el boleto.');}
   finally{del.disabled=false;}
  });
 }
 const closeOutsideSwipe=e=>{if(!deletePromptOpen&&activeSwipe&&!activeSwipe.row.contains(e.target))activeSwipe.close();};
 document.addEventListener('pointerdown',closeOutsideSwipe,true);
 document.addEventListener('touchstart',closeOutsideSwipe,{capture:true,passive:true});
 const ui=createOriginalUI({decorateTicket,getGames:()=>OFFICIAL_DRAWS_UI,getNational:()=>national,getNationalDates:()=>nationalDrawDates,requestNational:async date=>getNational(date,await getManifest()),open:id=>void openRecord(id),begin,labels:names});

 function cardPreview(r,result,legacyRaw=null,verifiedCount=null){
  if(r.game==='loteria_nacional')return null;
  const ordinary=Array.isArray(r.selections)&&r.selections.length?r.selections.map(s=>({number:s.main.map(n=>String(n).padStart(2,'0')).join(' '),extra:s.extra?.length?s.extra.join(' · '):''})):
   Array.isArray(r.columns)&&r.columns.length?r.columns.map(c=>({number:c.map(x=>Array.isArray(x)?x.join('/'):x).join(' '),extra:''})):
   Array.isArray(r.picks)&&r.picks.length?[{number:r.picks.map(x=>x.join('/')).join(' '),extra:''}]:
   Array.isArray(legacyRaw?.entries)&&legacyRaw.entries.length?legacyRaw.entries.map(x=>({number:Array.isArray(x)?x.join(' '):String(x),extra:''})):[];
  if(!ordinary.length)return null;
  const extraLabel={euromillones:'Estrellas',gordo:'Clave',eurodreams:'Sueño',lototurf:'Caballo'}[r.game]||'';
  const multi=['multiple','teams','scores','reduced','conditioned'].includes(r.modality);
  const scores=Array(ordinary.length).fill(0),shared=new Set();
  const complete=result?.state==='won'&&!result.partialTotal&&!result.jokerPending&&!result.mainPending&&!result.days?.some(d=>d.state==='pending');
  if(complete){
   const parts=result.days?.length?result.days:[result];
   for(const p of parts){
    for(const c of p.components||[]){
     const cash=Number.isFinite(c.amount)&&c.amount>0?Math.round(c.amount*100):0;
     const periodic=Number.isFinite(c.monthly)&&c.monthly>0&&Number.isInteger(c.months)&&c.months>0?Math.round(c.monthly*100)*c.months:0;
     if(!cash&&!periodic)continue;
     const m=/^Apuesta (\d+) · /.exec(c.label||'');
     if(m&&!multi&&Number(m[1])>=1&&Number(m[1])<=ordinary.length)scores[Number(m[1])-1]+=cash+periodic;
     else if(/^Reintegro\b/i.test(c.label))shared.add('Reintegro');
     else if(/^Joker\b/i.test(c.label))shared.add('Joker');
     else if(/^El Millón\b/i.test(c.label))shared.add('El Millón');
     else if(/^Elige8\b/i.test(c.label))shared.add('Elige8');
    }
    for(const x of p.rowPrizes||[])if(!multi&&Number.isInteger(x.index)&&x.index>=1&&x.index<=ordinary.length&&Number.isSafeInteger(x.cents)&&x.cents>0)scores[x.index-1]+=x.cents;
   }
  }
  const order=ordinary.map((x,i)=>({...x,index:i+1,prize:scores[i]>0,rank:scores[i]}));
  if(!multi)order.sort((a,b)=>b.rank-a.rank||a.index-b.index);
  return {rows:order.slice(0,multi?1:2),hidden:multi?0:Math.max(0,ordinary.length-2),count:ordinary.length,extraLabel,multi,combinationCount:multi&&Number.isSafeInteger(verifiedCount)&&verifiedCount>0?verifiedCount:null,drawCount:Number.isSafeInteger(r.drawCount)&&r.drawCount>1?r.drawCount:null,shared:[...shared]};
 }
 function presentationRecords(records){
  const svc=service(),validate=E.createPrizeEngine().validate;
  return records.map((record,i)=>{
   const legacy=record.kind==='legacy',r=legacy?record.original:record.receipt,game=r.game==='quintuple'?'quintuple_plus':r.game;
   let number=legacy?String(r.number??'Apuesta'):r.number;
   if(number==null){if(r.selections?.length)number=r.selections[0].main.map(n=>String(n).padStart(2,'0')).join(' ');else if(r.columns?.length)number=r.columns[0].map(x=>Array.isArray(x)?x.join('/'):x).join(' ');else if(r.picks?.length)number=r.picks.map(x=>x.join('/')).join(' ');else number='Apuesta';}
   const result=svc.checkRecord(record),adapted=legacy?svc.adaptLegacy(r):null;
   const display=legacy?(adapted.ready?adapted.receipt:{game:r.game,modality:r.modality}):r;
   const v=validate(display),combinations=cardPreview(display,result,legacy?r:null,v.ready?(v.combinationCount??v.count):null);
   return {id:i+1,recordId:record.id,deletable:!legacy,combinations,game,nationalName:game==='loteria_nacional'?nationalEditionName(display,national[display.drawDate]??null):'',date:String(r.drawDate??r.date??''),number,entries:legacy?r.entries:r.selections?.length?r.selections:r.columns,series:Number.isInteger(Number(r.series))&&r.series!=null?Number(r.series):null,fraction:legacy&&Number.isInteger(Number(r.fraction))&&r.fraction!=null?Number(r.fraction):!legacy&&r.fractions?.length===1?r.fractions[0]:null,code:String(r.drawCode??r.code??''),result};
  });
 }
 async function mutate(fn){
  if(busy)throw Error('Ya hay una operación en curso.');
  busy=true;
  const perform=()=>{const snapshot=W.read(localStorage),result=fn(snapshot.wallet);if(result?.wallet)W.write(localStorage,snapshot.raw,result.wallet);return result;};
  try{
   if(navigator.locks?.request)return await navigator.locks.request(W.KEY,{mode:'exclusive'},perform);
   // Experimental fallback; compare-before-write is not an atomic inter-tab transaction.
   return perform();
  }finally{busy=false;}
 }
 const mutateWallet=mutate;
 mutate=async fn=>{const r=await mutateWallet(fn);if(r?.wallet)notificationsBridge?.changed();return r;};
 async function refreshHome(){
  const token=++generation;
  try{const w=W.read(localStorage).wallet;await loadFor(w.records);if(token!==generation||view!=='appHome')return;ui.setRecords(presentationRecords(w.records));ui.renderHome();}
  catch{if(token===generation)el('homeTickets').textContent='No se ha podido abrir la cartera; no se ha modificado.';}
 }
 function navHighlight(id){
  const active=id==='appSettings'?'appHome':id==='appBalance'&&arcadeFrame?'appWallet':id==='appGameForms'?gameFormsOrigin:screens.includes(id)?id:id==='resultPanel'&&detailId?'appWallet':'scanPanel';
  for(const b of document.querySelectorAll('#appNav button')){b.classList.toggle('active',b.dataset.screen===active);if(b.dataset.screen===active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}
 }
 // Preserve the preview navigation and editors; add shell panes to the same document.
 setPreviewScreen=function(id){
  if(![...screens,'scanPanel','receiptSummary','manualEditor','quinielaEditor','quinigolEditor','quintupleEditor','nationalEditor','resultPanel'].includes(id))throw Error('Pantalla desconocida');
  if(production&&id!=='scanPanel'&&(previewStream||cameraPending))stopPreviewCamera();
  view=id;generation++;
  nativeScreen(id);
  for(const name of screens)el(name).hidden=name!==id;
  arcadeVisibility(id==='appArcade');
  navHighlight(id);
 };
 function reset(){
  scanSequence++;stopPreviewCamera();scanBusy(false);qrReceipt=null;restored=null;qState=null;gState=null;pState=null;nState=null;currentGame='euromillones';state=F.create();active=0;
  editId=null;detailId=null;dirty=false;
  for(const id of ['date','million','refund','price','primiJoker'])el(id).value='';
  el('scanDraw').hidden=true;el('openManual').hidden=false;clearReview();render();
  scanStatus('Enfoca un nuevo boleto o elige una fotografía.');
 }
 function canLeave(){return !dirty||window.confirm('¿Salir de este boleto sin guardar los cambios?');}
 function navigate(id,manual=false,keepNotificationFilter=false){
  if(busy||!canLeave())return;
  if(id==='appGameForms'){gameFormsOrigin=view==='appWallet'?'appWallet':'appHome';el('gameFormsBack').textContent=gameFormsOrigin==='appHome'?'← Volver a Inicio':'← Volver a mis boletos';}
  if(!keepNotificationFilter)notificationFilter=null;reset();message('');setPreviewScreen(id);
  if(id==='appHome')refreshHome();
  if(id==='appWallet')void refreshWallet();
  if(id==='appDraws')void refreshDraws();
  if(id==='appBalance')void refreshBalance();
  if(id==='appSettings'){renderDeletePreference();el('appSettingsTitle').focus({preventScroll:true});}
  if(manual)openManualGames();
  else if(production&&id==='scanPanel')void startPreviewCamera(true);
 }
 // Any draft/editor visit can be dirty; explicit confirmation is always required to save.
 const originalBegin=beginManualGame;
 beginManualGame=function(game){dirty=true;detailId=null;originalBegin(game);};
 const originalRecognize=applyRecognizedQR;
 applyRecognizedQR=function(parsed,rev){const ok=originalRecognize(parsed,rev);if(ok){dirty=true;detailId=null;restored=null;}return ok;};
 const originalOpen=openEditor;
 openEditor=function(){dirty=true;originalOpen();};
 newPreviewReceipt=function(){navigate('scanPanel');};
 for(const id of ['summaryNew','manualNew','qNew','gNew','pNew','nNew','resultNew'])el(id).onclick=newPreviewReceipt;
 const draft=()=>{
  const {r,v}=({quiniela:quinielaDraft,quinigol:quinigolDraft,quintuple:quintupleDraft,loteria_nacional:nationalDraft}[currentGame]||currentDraft)();
  if(r.game==='loteria_nacional'&&r.modality==null)r.modality='simple';
  if(r.drawCode===undefined)r.drawCode=null;
  if(r.game==='quintuple'&&qrReceipt?.game==='quintuple'&&r.drawDate!==qrReceipt.drawDate)r.drawCode=null;
  if(r.game==='loteria_nacional'&&r.printed&&r.evidence){
   for(const k of ['number','series','fractions','drawDate']){
    const old=r.evidence[k];
    const unchanged=qrReceipt&&JSON.stringify(qrReceipt[k])===JSON.stringify(r[k]);
    r.evidence[k]={source:unchanged&&old?.source==='Code128'?'Code128':'manual',state:'confirmed'};
   }
  }
  if(restored&&r.evidence){
   // A previous record supplies identity, not a fresh QR observation.
   for(const k of Object.keys(r.evidence))if(r.evidence[k]?.source==='QR'&&restored.origin==='manual')r.evidence[k]={source:'manual',state:'confirmed'};
  }
  return {r,v};
 };
 // Expiring, single-flight cache of our own repository files; never queries SELAE.
 // Keep the last successfully downloaded snapshot on a transport failure.
 function readSource(path,valid){
  let entry=sources.get(path);
  if(!entry){entry={checkedAt:-Infinity,value:null,promise:null,failed:false,valid};sources.set(path,entry);}
  if(entry.promise)return entry.promise;
  if(Date.now()-entry.checkedAt<REFRESH_MS)return Promise.resolve(entry.value);
  entry.promise=Promise.resolve().then(async()=>{
   let timer;
   try{
    if(navigator.onLine===false||Date.now()<transportRetryAt||leavingPage){entry.failed=true;}
    else{
     // Resolve transport failures as data immediately, rather than allowing
     // rejected fetch promises to cross async boundaries during page teardown.
     const controller=new AbortController();
     const failed=()=>{transportRetryAt=Date.now()+TRANSPORT_COOLDOWN_MS;return null;};
     const request=fetch(resultUrl(path),{cache:'no-cache',credentials:'omit',signal:controller.signal}).then(response=>{
      if(!response.ok)return null;
      return response.json().then(data=>valid(data)?data:null,()=>null);
     },failed).catch(()=>null);
     const deadline=new Promise(resolve=>{timer=setTimeout(()=>{resolve(failed());controller.abort();},8000);});
     const data=await Promise.race([request,deadline]);
     entry.failed=data===null;
     if(!entry.failed){entry.value=data;await persistPublic(path,data);}
    }
    if(entry.failed&&entry.value===null)entry.value=await cachedPublic(path,valid);
   }catch{entry.failed=true;if(entry.value===null)entry.value=await cachedPublic(path,valid);}
   finally{clearTimeout(timer);entry.checkedAt=Date.now();entry.promise=null;updateSourceNotice();}
   return entry.value;
  });
  return entry.promise;
 }
 const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
 async function getHistory(){
  const data=await readSource('resultados/selae-interfaz.json',d=>object(d?.games)&&Object.values(codes).every(code=>object(d.games[code])));
  if(!data)throw Error('Histórico no disponible');
  OFFICIAL_DRAWS_UI=data.games;
 }
 async function getArchive(){
  archive=await readSource('resultados/hipica-complementaria.json',object);
  if(archive)mergeHipicaArchive(archive,OFFICIAL_DRAWS_UI);
 }
 async function getManifest(){
  const data=await readSource('resultados/lnac/manifest.json',d=>Array.isArray(d?.draws)&&d.draws.every(x=>object(x)&&/^\d{4}-\d{2}-\d{2}$/.test(x.date)&&typeof x.file==='string'&&/^\.\/resultados\/lnac\/[a-zA-Z0-9_-]+\.json$/.test(x.file))&&new Set(d.draws.map(x=>x.date)).size===d.draws.length);
  return data?.draws??null;
 }
 async function getNational(date,rows){
  const entries=rows?.filter(x=>x.date===date)??[];
  const file=entries.length===1?entries[0].file:null;
  if(typeof file!=='string'||!/^\.\/resultados\/lnac\/[a-zA-Z0-9_-]+\.json$/.test(file)){delete national[date];return null;}
  const d=await readSource(file.slice(2),object);
  if(d)national[date]=d;else delete national[date];
  return d;
 }
 // The preview summary also looks up National tariffs. Share the same cache
 // with the integrated wallet rather than keeping two independent manifests.
 window.loadCalendarSources=async game=>{
  if(game==='loteria_nacional'){
   const [manifest,national]=await Promise.all([getManifest(),readSource('datos/lotoscan/lnac/calendario.json',d=>object(d?.draws)&&Object.values(d.draws).every(x=>object(x)&&LotoScanRules.dateOf(x.date)))]);
   return {manifest,national};
  }
  const [,variable]=await Promise.all([getHistory().catch(()=>{}),readSource('datos/lotoscan/calendario_variable.json',d=>Array.isArray(d?.jornadas)&&d.jornadas.every(x=>object(x)&&typeof x.game_id==='string'))]);
  const hipica=game==='lototurf'||game==='quintuple'?await readSource('datos/lotoscan/hipica/calendario.json',d=>d?.version===1&&Array.isArray(d.jornadas)&&d.jornadas.every(x=>object(x)&&LotoScanRules.dateOf(x.fecha)&&x.estado==='programada_anual')):null;
  return {variable,hipica};
 };
 loadHistory=getHistory;
 loadHipica=getArchive;
 loadNational=async date=>getNational(date,await getManifest());
 async function loadFor(records){
  activeReads++;
  try{
   const list=records.map(x=>x.kind==='legacy'?{game:x.original.game,drawDate:x.original.date}:x.receipt);
   if(list.some(x=>x.game!=='loteria_nacional'))await getHistory().catch(()=>{});
   if(list.some(x=>['lototurf','quintuple','quintuple_plus'].includes(x.game)))await getArchive();
   const dates=[...new Set(list.filter(x=>x.game==='loteria_nacional'&&/^\d{4}-\d{2}-\d{2}$/.test(x.drawDate)).map(x=>x.drawDate))];
   if(dates.length){await loadPickerSources('loteria_nacional').catch(()=>{});const rows=await getManifest();for(let i=0;i<dates.length;i+=4)await Promise.all(dates.slice(i,i+4).map(d=>getNational(d,rows)));}
  }finally{activeReads--;}
 }
 const stateLabel=x=>x?.state==='won'?'Premiado':x?.state==='lost'?'No premiado':x?.state==='matched_unpaid'?'Coincidencia sin premio abonable':x?.state==='review'?'Revisar boleto':'Pendiente de comprobar';

 // Visual comparison only: use a verified engine result, never infer a win from a colour.
 function highlightReceipt(r,result){
  if(!['primitiva','bonoloto','euromillones','gordo','eurodreams','lototurf'].includes(r.game))return;
  const ticket=el('resultTicket'),settled=x=>['won','lost','matched_unpaid'].includes(x?.state)&&!x.partialTotal&&!x.jokerPending&&!x.mainPending;
  const days=Array.isArray(result?.days)?result.days:null;
  const mark=(ball,kind,label)=>{
   if(!ball)return;
   ball.classList.remove('hit','complement-hit','special-hit');
   if(kind){ball.classList.add(kind);ball.setAttribute('aria-label',ball.textContent+', '+label);}
  };
  const neutralize=container=>{for(const b of container.querySelectorAll('.summaryBall')){b.classList.remove('hit','complement-hit','special-hit');if(b.hasAttribute('aria-label'))b.setAttribute('aria-label',b.textContent);}};
  function mainBall(ball,n,w){
   mark(ball,w.numbers.includes(n)?'hit':['primitiva','bonoloto'].includes(r.game)&&n===w.complementary?'complement-hit':null,w.numbers.includes(n)?'acertado':'coincide con el complementario');
  }
  function extras(block,s,w){
   const b=[...block.querySelectorAll('.summaryBall')].slice(s.main.length);
   if(r.game==='euromillones')b.forEach((ball,i)=>mark(ball,w.stars?.includes(s.extra[i])?'hit':null,'estrella acertada'));
   if(r.game==='gordo'||r.game==='eurodreams')mark(b[0],s.extra[0]===(r.game==='gordo'?w.key_number:w.dream)?'special-hit':null,r.game==='gordo'?'clave acertada':'sueño acertado');
   if(r.game==='lototurf')b.forEach((ball,i)=>mark(ball,s.extra[i]===w.complementary?'special-hit':null,'dorsal ganador publicado'));
  }
  function paint(container,w){
   if(!Array.isArray(w?.numbers))return;
   const rows=container.querySelectorAll('.summaryBet');
   for(const [i,s] of r.selections.entries()){
    const block=rows[i];if(!block)continue;
    const balls=block.querySelectorAll('.summaryBalls:first-of-type .summaryBall');
    // First group is the original selection, even for multiple bets.
    const main=block.querySelectorAll('.summaryBall');
    s.main.forEach((n,j)=>mainBall(main[j],n,w));
    extras(block,s,w);
   }
   for(const row of container.querySelectorAll('.summaryMeta .row')){
    if(row.querySelector('small')?.textContent==='Reintegro')mark(row.querySelector('.summaryBall'),Number.isInteger(w.reintegro)&&r.complements?.reintegro===w.reintegro?'special-hit':null,'reintegro acertado');
   }
  }
  neutralize(ticket);
  if(days&&r.drawCount>1){
   // A global union of hits would mix dates. Keep the receipt neutral; show each original row by date.
   ticket.insertBefore(plain('small','Los aciertos se indican por separado en cada sorteo del abono.'),ticket.querySelector('.summaryBet'));
   const blocks=el('resultComponents').querySelectorAll('.passDraw');
   for(const [i,day] of days.entries()){
    const block=blocks[i];if(!block)continue;
    const w=day.draw?.result;
    if(!settled(day)||!Array.isArray(w?.numbers))continue;
    const comparison=plain('div','','receipt-day-comparison');
    comparison.append(plain('small','Tus apuestas en este sorteo'));
    for(const [j,s] of r.selections.entries()){
     const row=plain('div','','summaryBet');
     row.append(plain('small',r.modality==='multiple'?'Selección múltiple':'Apuesta '+(j+1)));
     const balls=plain('div','','summaryBalls');
     for(const n of s.main){const b=plain('span',String(n),'summaryBall');mainBall(b,n,w);balls.append(b);}
     row.append(balls);
     if(r.game==='gordo'||r.game==='eurodreams'){const extra=specialBall(r.game==='gordo'?'Clave':'Sueño',s.extra[0]);row.append(extra);extras(row,s,w);}
     comparison.append(row);
    }
    if(r.game==='primitiva'){const refund=specialBall('Tu reintegro',r.complements.reintegro);mark(refund.querySelector('.summaryBall'),r.complements.reintegro===w.reintegro?'special-hit':null,'reintegro acertado');comparison.append(refund);}
    block.append(comparison);
   }
   return;
  }
  const verified=days?days.length===1&&settled(days[0]):settled(result);
  const w=days?days[0]?.draw?.result:r.game==='lototurf'?result?.draw?.result:OFFICIAL_DRAWS_UI[codes[r.game]]?.[r.drawDate]?.result;
  if(verified)paint(ticket,w);
 }
 // Present official winning numbers independently of the monetary breakdown.
 // Passes retain a separate dated result for each verified draw.
 function renderPassWinning(r,result){
  const card=el('resultWinning'),container=el('winningBalls'),meta=el('winningMillion');
  card.hidden=true;container.replaceChildren();meta.replaceChildren();meta.hidden=true;
  const days=result?.days||[],multi=r.drawCount>1;
  const blocks=[...el('resultComponents').querySelectorAll('.passDraw')];
  for(const [i,day] of days.entries()){
   const detail=blocks[i],w=day.draw?.result;
   if(detail)for(const child of [...detail.children]){
    if(child.classList.contains('summaryBalls')||child.classList.contains('passSpecial')||
       child.classList.contains('row')&&(child.querySelector('.summaryBall')||child.querySelector('small')?.textContent==='Joker ganador'))child.remove();
   }
   // A single draw already has its date on the ticket and its total in the hero.
   // Keep the award rows, and keep an explanatory message for pending checks.
   if(detail&&!multi&&days.length===1){
    const header=detail.firstElementChild;
    if(header?.classList.contains('row')&&header.querySelectorAll('strong').length===2)header.remove();
    if(['won','lost','matched_unpaid'].includes(day.state)){
     for(const child of [...detail.children])if(child.tagName==='SMALL'&&['Premiado','No premiado','Coincidencia sin premio abonable'].includes(child.textContent))child.remove();
    }
    if(!detail.childNodes.length)detail.remove();
   }
   if(!['won','lost','matched_unpaid'].includes(day.state)||day.partialTotal||day.jokerPending||day.mainPending||!Array.isArray(w?.numbers))continue;
   const section=plain('div','','winning-draw');
   if(multi)section.append(plain('strong',calendarDayFormat.format(new Date(day.date+'T00:00:00Z'))));
   section.append(plain('small','Números'));
   const balls=plain('div','','summaryBalls');balls.setAttribute('aria-label','Combinación ganadora · '+day.date);
   for(const n of w.numbers)balls.append(plain('span',String(n),'summaryBall'));
   section.append(balls);
   const extra=plain('div','','summaryMeta');
   if(r.game==='primitiva'){
    extra.append(specialBall('Complementario',w.complementary,'secondary'),specialBall('Reintegro',w.reintegro));
    if(r.complements.joker!==null){
     const raw=String(w.joker?.combinacion??'');
     if(/^[0-9]{1,7}$/.test(raw)){const row=plain('div','','row');row.append(plain('small','Joker ganador'),plain('strong',raw.padStart(7,'0')));extra.append(row);}
    }
   }else extra.append(specialBall(r.game==='gordo'?'Clave':'Sueño',r.game==='gordo'?w.key_number:w.dream,'secondary'));
   section.append(extra);
   if(container.childNodes.length){section.style.borderTop='1px solid #dbe0d3';section.style.paddingTop='16px';section.style.marginTop='16px';}
   container.append(section);
  }
  card.hidden=!container.childNodes.length;
  el('resultBreakdown').hidden=!el('resultComponents').childNodes.length;
  const sub=el('resultTicket').querySelector('small');
  if(sub)sub.textContent=multi?r.drawCount+' sorteos · '+r.combinationCount+(r.combinationCount===1?' combinación':' combinaciones')+' por sorteo':calendarDayFormat.format(new Date(r.drawDate+'T00:00:00Z'))+' · '+r.combinationCount+(r.combinationCount===1?' combinación':' combinaciones');
 }
 function renderReceipt(r,result){
  el('resultWinning').hidden=true;el('winningBalls').replaceChildren();el('winningMillion').hidden=true;
  const renderer={primitiva:renderPrimitivaPassResult,gordo:renderDreamsResult,eurodreams:renderDreamsResult,quiniela:renderQuinielaResult,quinigol:renderQuinigolResult,lototurf:renderLototurfResult,quintuple:renderQuintupleResult,loteria_nacional:renderNationalResult}[r.game];
  if(renderer)renderer(r,result);
  else displayResult(r,result,false,OFFICIAL_DRAWS_UI[codes[r.game]]?.[r.drawDate]);
  highlightReceipt(r,result);
  el('winningHeading').textContent=r.game==='loteria_nacional'?'Números premiados':'Combinación ganadora';
  if(['primitiva','gordo','eurodreams'].includes(r.game))renderPassWinning(r,result);
  if(r.game==='lototurf')for(const small of el('winningBalls').querySelectorAll('small'))if(small.textContent==='Caballo')small.textContent='Caballo ganador';
  if(result?.state==='matched_unpaid'){
   el('resultHeading').textContent='Coincidencia sin premio abonable';el('resultHero').dataset.tone='lost';el('resultSymbol').textContent='×';
  }
 }
 function renderLegacy(record,result){
  const t=record.original,p=resultPresentation(result);
  el('resultHero').dataset.tone=p.tone;el('resultSymbol').textContent=p.symbol;el('resultHeading').textContent=stateLabel(result);el('resultAmount').hidden=p.amount===null;el('resultAmount').textContent=p.amount===null?'':euro.format(p.amount);el('resultDetail').textContent=p.detail;
  const box=el('resultTicket');box.replaceChildren(plain('h2',label(t.game)),plain('small',t.date||'Fecha no indicada'),plain('p','Boleto de la cartera anterior'));
  for(const v of (Array.isArray(t.entries)&&t.entries.length?t.entries:[t.number]))box.append(plain('p',Array.isArray(v)?v.join(' · '):String(v??'—')));
  for(const [k,v] of [['Datos adicionales',t.extra],['Reintegro',t.reintegro],['Joker',t.joker],['El Millón',t.elMillon],['Serie',t.series],['Fracción',t.fraction],['Elige8',Array.isArray(t.elige8)?t.elige8.map(n=>n+1).join(', '):null],['Importe anterior',t.price==null?null:String(t.price)+' €']])if(v!=null&&v!=='')box.append(plain('p',k+': '+v));
  el('resultWinning').hidden=true;el('resultBreakdown').hidden=true;el('resultComponents').replaceChildren();el('review').textContent=result.message||'';
 }
 async function openRecord(id,automatic=false){
  const token=++generation;if(!automatic)message('Cargando boleto…');
  try{
   const record=W.read(localStorage).wallet.records.find(x=>x.id===id);if(!record)throw Error('El boleto ya no está en la cartera.');
   await loadFor([record]);if(token!==generation)return;
   const svc=service(),result=svc.checkRecord(record),a=record.kind==='legacy'?svc.adaptLegacy(record.original):{ready:E.createPrizeEngine().validate(record.receipt).ready,receipt:record.receipt};
   if(a.ready){renderReceipt(a.receipt,result);if(record.kind==='legacy')el('resultTicket').append(plain('small','Boleto anterior conservado sin cambios.'));}
   else if(record.kind==='legacy')renderLegacy(record,result);
   else throw Error('Resguardo guardado incompatible; se conserva sin modificar.');
   detailId=id;editId=null;dirty=false;if(!automatic)setPreviewScreen('resultPanel');
   el('resultEdit').hidden=record.kind==='legacy';el('appResultDelete').hidden=record.kind==='legacy';
   if(!automatic)message(record.kind==='legacy'?'Registro anterior conservado. La edición de estos boletos aún no está habilitada.':'Boleto guardado.');
  }catch(e){if(token===generation)message(e.message||'No se pudo abrir el boleto.');}
 }
 function restore(record){
  const r=clone(record.receipt);
  reset();restored=record;editId=record.id;currentGame=r.game;qrReceipt={...r,drawCode:r.drawCode??null};active=0;
  if(r.game==='loteria_nacional'){nState=r;fillNationalFields(r);renderNational();}
  else if(r.game==='quintuple'){pState=r;fillQuintupleFields(r);renderQuintuple();}
  else if(r.game==='quiniela'){qState=r;fillQuinielaFields(r);renderQuiniela();}
  else if(r.game==='quinigol'){gState=r;fillQuinigolFields(r);renderQuinigol();}
  else{
   state={modality:r.modality,selections:clone(r.selections),targetCount:r.multipleSize??r.selections[0].main.length,subscription:r.subscription??0,drawCount:r.drawCount??1,jokerEnabled:r.complements?.joker!=null};
   el('date').value=r.drawDate;el('price').value=r.amountCents==null?'':String(r.amountCents/100);el('refund').value=r.complements?.reintegro??'';el('primiJoker').value=r.complements?.joker??'';
   const m=r.complements?.elMillon;el('million').value=Array.isArray(m)?millionCodeRanges(m).map(x=>x.first+'-'+x.last).join('\n'):m??'';
   render();
  }
  dirty=true;openEditor();message('Editando el boleto guardado. Confirma los datos para actualizarlo.');
 }
 async function save(){
  if(busy)return;
  message('');
  try{
   const {r,v}=draft();if(!v.ready)throw Error('Revisa los datos del resguardo.');
   const token=++generation;el('confirmSummary').disabled=true;
   // Load only repository data, not SELAE. Failure leaves a valid receipt pending.
   await loadFor([{kind:'receipt',receipt:r}]);
   if(token!==generation)return;
   const id=editId||('receipt:'+ (crypto.randomUUID?.()??Array.from(crypto.getRandomValues(new Uint32Array(4)),x=>x.toString(16)).join('-')));
   const svc=service(),origin=restored?.origin??(qrReceipt?(r.printed?'barcode':'qr'):'manual');
   const record=svc.make({id,receipt:r,origin,createdAt:restored?.createdAt??new Date().toISOString()});
   const result=await mutate(w=>{
    if(editId){
     const old=w.records.find(x=>x.id===editId);
     if(!old||JSON.stringify(old)!==JSON.stringify(restored))throw Error('El boleto cambió en otra pestaña. Vuelve a abrirlo antes de editar.');
     return {wallet:W.replace(w,editId,record),status:'edited'};
    }
    const a=W.append(w,record);
    if(a.status==='review_duplicate'){
     if(!window.confirm('Hay un boleto similar en tu cartera. ¿Es otro resguardo distinto y quieres guardarlo también?'))return {status:'cancelled'};
     return W.append(w,record,{allowSimilar:true});
    }
    return a;
   });
   if(result.status==='cancelled')return;
   dirty=false;detailId=id;editId=null;restored=null;
   await openRecord(id);
  }catch(e){message('No se ha guardado el boleto. '+(e.message||'Revisa el almacenamiento y vuelve a intentarlo.'));}
  finally{el('confirmSummary').disabled=false;}
 }
 async function refreshWallet(quiet=false){
  if(quiet&&activeSwipe)return;
  if(activeSwipe)activeSwipe.close();
  const token=++generation,box=el('allTickets');if(!quiet)box.textContent='Cargando cartera…';
  try{const w=W.read(localStorage).wallet,records=notificationFilter?w.records.filter(r=>notificationFilter.has(r.id)):w.records;await loadFor(records);if(token!==generation||view!=='appWallet'||quiet&&activeSwipe)return;ui.setRecords(presentationRecords(records));ui.renderWallet();notificationListBanner.hidden=!notificationFilter;}
  catch(e){if(token===generation)box.textContent=e.message||'Cartera no disponible.';}
 }
 async function refreshDraws(quiet=false){
  const token=++generation,box=el('drawsLatestList');if(!quiet&&!box.querySelector('.draws-card[data-game]'))box.textContent='Cargando histórico…';
  activeReads++;
  try{
   await getHistory();
   const rows=await getManifest(),latest=rows?.filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x.date)&&x.date<=keyDate()).sort((a,b)=>b.date.localeCompare(a.date))[0];
   if(rows)nationalDrawDates=rows.filter(x=>x.date<=keyDate()).map(x=>x.date).sort().reverse();
   if(latest)await getNational(latest.date,rows);
   if(token!==generation||view!=='appDraws')return;ui.renderDraws('Resultados del archivo oficial');
   // Load the same cached, validated horse archive even if no ticket is saved.
   // Render ordinary results first; do not make them wait for this complement.
   await getArchive().catch(()=>{});
   if(token!==generation||view!=='appDraws')return;ui.renderDraws('Resultados del archivo oficial');
  }catch{if(token===generation)box.textContent='No se pudo cargar el histórico.';}
  finally{activeReads--;}
 }
 async function refreshBalance(quiet=false){
  const token=++generation,box=el('balanceContent');if(!quiet)box.textContent='Calculando…';
  try{const w=W.read(localStorage).wallet;await loadFor(w.records);if(token!==generation||view!=='appBalance')return;
   const svc=service(),today=keyDate(),x=svc.balance(w.records,period,today),groups={};
   for(const g of Object.keys(names).filter(k=>k!=='quintuple')){const list=w.records.filter(r=>{const game=r.kind==='legacy'?r.original.game:r.receipt.game;return (game==='quintuple'?'quintuple_plus':game)===g;});const s=svc.balance(list,period,today);if(s.count)groups[g]={count:s.count,spent:s.spentCents,prizes:s.cashPrizesCents,missing:s.missingPrice,pending:s.pending,review:s.review,provisional:s.provisional};}
   // Reuse the same settlement and price rules for every chart. No estimates
   // of future winnings; periodic and partial prizes remain separate.
   const dated=new Map();let highest=0;
   for(const record of w.records){
    const t=record.kind==='legacy'?record.original:record.receipt;
    const date=record.kind==='legacy'?t.date:t.drawDate;
    const single=svc.balance([record],period,today);
    if(!single.count)continue;
    highest=Math.max(highest,single.cashPrizesCents);
    if(single.undated)continue;
    const key=period==='month'?date:date.slice(0,7);
    const v=dated.get(key)||{count:0,spent:0,prizes:0};
    v.count+=single.count;v.spent+=single.spentCents;v.prizes+=single.cashPrizesCents;dated.set(key,v);
   }
   const chart=new Map();
   // Aggregate long histories by calendar year; never silently truncate.
   const keys=[...dated.keys()].sort(),annual=period==='all'&&keys.length&&((Number(keys.at(-1).slice(0,4))-Number(keys[0].slice(0,4)))*12+Number(keys.at(-1).slice(5,7))-Number(keys[0].slice(5,7))>=12);
   for(const [key,v] of dated){
    const label=annual?key.slice(0,4):period==='month'?key.slice(0,7)+' · '+(Math.floor((Number(key.slice(8))-1)/7)*7+1):key;
    const row=chart.get(label)||{count:0,spent:0,prizes:0};row.count+=v.count;row.spent+=v.spent;row.prizes+=v.prizes;chart.set(label,row);
   }
   const timeline=[...chart].sort(([a],[b])=>a.localeCompare(b,undefined,{numeric:true})).map(([key,v])=>({label:key.includes(' · ')?(()=>{const d=Number(key.split(' · ')[1]);const end=new Date(Number(today.slice(0,4)),Number(today.slice(5,7)),0).getDate();return d+'–'+Math.min(d+6,end);})():key.length===4?key:key.slice(5,7)+'/'+key.slice(0,4),...v}));
   ui.renderBalance(box,{...x,spent:x.spentCents,prizes:x.cashPrizesCents,net:x.netCashCents,missing:x.missingPrice,groups,highest,timeline},period);
   box.append(plain('p','Los abonos se contabilizan íntegramente en la fecha del primer sorteo. Los premios periódicos y parciales no forman parte del balance monetario mostrado.','notice'));
   if(x.estimatedPrice)box.append(plain('p',x.estimatedPrice+' boletos con tarifa estimada.','notice'));
   if(x.partialCashCents)box.append(plain('p','Premios parciales excluidos del balance: '+money(x.partialCashCents),'notice'));
   for(const [title,items] of [['Premios periódicos',x.periodic],['Premios periódicos de abonos pendientes',x.partialPeriodic]])if(items.length){const panel=plain('div','','panel');panel.append(plain('h3',title));for(const p of items)panel.append(plain('p',money(p.monthlyCents)+'/mes · '+p.months+' meses'));box.append(panel);}
  }catch(e){if(token===generation)box.textContent=e.message||'No se pudo calcular el balance.';}
 }
 el('confirmSummary').onclick=save;
 el('resultBack').onclick=()=>navigate('appWallet',false,!!notificationFilter);
 el('resultEdit').onclick=()=>{try{const r=W.read(localStorage).wallet.records.find(x=>x.id===detailId);if(r?.kind==='receipt')restore(r);}catch(e){message(e.message);}};
 el('appResultWallet').onclick=()=>navigate('appWallet',false,!!notificationFilter);
 el('appResultDelete').onclick=async()=>{
  if(busy||deletePromptOpen||!detailId)return;
  const id=detailId,button=el('appResultDelete');button.disabled=true;
  try{
   const choice=await requestTicketDeletion();
   if(!choice||view!=='resultPanel'||detailId!==id)return;
   await mutate(w=>({wallet:W.remove(w,id)}));
   const preferenceSaved=!choice.skip||saveDeletePreference(true);
   navigate('appWallet');
   if(!preferenceSaved)message('Boleto eliminado. No se pudo guardar la preferencia.');
  }catch(e){message(e.message||'No se pudo eliminar el boleto.');}
  finally{button.disabled=false;}
 };
 for(const b of document.querySelectorAll('#appNav button'))b.onclick=()=>navigate(b.dataset.screen);
 const mapping={home:'appHome',scan:'scanPanel',tickets:'appWallet',draws:'appDraws',results:'appBalance',arcade:'appArcade',gameForms:'appGameForms'};
 window.go=id=>navigate(mapping[id]||id);
 if(hasSettings){
  const deleteToggle=document.getElementById('appDeleteConfirmSwitch');
  if(deleteToggle){renderDeletePreference();deleteToggle.onclick=()=>saveDeletePreference(!skipDeleteConfirmation());}
  el('appSettingsOpen').onclick=()=>navigate('appSettings');
  el('appSettingsBack').onclick=()=>{navigate('appHome');if(view==='appHome')el('appSettingsOpen').focus({preventScroll:true});};
  // The disabled default remains until the verified rollout is enabled.
  // No permission prompt or remote request on navigation.
 }
 window.openGameForm=game=>begin(game==='quintuple_plus'?'quintuple':game);
 window.renderTickets=()=>void refreshWallet();
 window.setBalancePeriod=value=>{period=value;void refreshBalance();};
 function expireSources(){for(const e of sources.values())if(!e.promise)e.checkedAt=-Infinity;}
 window.loadOfficialUi=()=>{transportRetryAt=0;expireSources();void refreshDraws();};
 function refreshVisible(force=false,expire=force){
  if(document.visibilityState!=='visible'||dirty||busy||deletePromptOpen||activeReads)return;
  if(!['appHome','appWallet','appDraws','appBalance','resultPanel'].includes(view)||view==='resultPanel'&&!detailId)return;
  if(!force&&(Date.now()-lastAuto<30000||![...sources.values()].some(e=>!e.promise&&Date.now()-e.checkedAt>=REFRESH_MS)))return;
  lastAuto=Date.now();if(expire)expireSources();
  if(view==='appHome')void refreshHome();
  else if(view==='appWallet')void refreshWallet(true);
  else if(view==='appDraws')void refreshDraws(true);
  else if(view==='appBalance')void refreshBalance(true);
  else if(view==='resultPanel')void openRecord(detailId,true);
 }
 window.addEventListener('focus',()=>{refreshVisible();notificationsBridge?.resumed();});
 document.addEventListener('visibilitychange',()=>{refreshVisible();if(document.visibilityState==='visible')notificationsBridge?.resumed();});
 window.addEventListener('offline',()=>{updateSourceNotice();notificationsBridge?.render();});
 let reconnecting=null;
 window.addEventListener('online',()=>{
  notificationsBridge?.resumed();
  transportRetryAt=0;updateSourceNotice();if(reconnecting)return;
  // Revalidate all public files previously consulted, even if the user
  // is currently viewing only one game or is in the middle of a draft.
  expireSources();
  const prior=[...sources.entries()];
  reconnecting=(async()=>{
   for(let i=0;i<prior.length;i+=4)await Promise.all(prior.slice(i,i+4).map(async([path,entry])=>{
    if(entry.promise){await entry.promise;if(entry.failed)entry.checkedAt=-Infinity;}
    return readSource(path,entry.valid);
   }));
  })().catch(()=>{}).finally(()=>{
   reconnecting=null;updateSourceNotice();refreshVisible(true,false);
  });
 });
 setInterval(()=>{refreshVisible();notificationsBridge?.refresh();},30000);
 el('gameFormsBack').onclick=()=>navigate(gameFormsOrigin);
 ui.renderGames();
 // Explicit, additive recovery of the original same-origin wallet. Never
 // overwrite or delete the original key, even if the new wallet is corrupt.
 function updateLegacyRecovery(){
  try{const raw=localStorage.getItem(W.LEGACY_KEY);el('appLegacyRecovery').hidden=raw===null||raw==='[]';}
  catch{el('appLegacyRecovery').hidden=false;}
 }
 updateLegacyRecovery();
 el('appRecoverLegacy').onclick=async()=>{
  try{
   const result=await mutate(current=>{
    const original=localStorage.getItem(W.LEGACY_KEY);
    if(original===null)return {status:'empty'};
    if(original.length>10000000)throw Error('La cartera anterior es demasiado grande. Conserva su copia.');
    const raw={format:'lotoscan-backup',version:1,storageKey:W.LEGACY_KEY,tickets:JSON.parse(original)};
    const plan=service().mergeBackup(current,raw);
    if(plan.status==='conflict')throw Error('Hay datos incompatibles. No se ha modificado ninguna cartera.');
    if(plan.status==='unchanged')return {status:'unchanged'};
    if(!window.confirm('Recuperar '+plan.added+' boletos anteriores sin borrar los actuales? Se conservarán como registros de consulta, sin edición.'))return {status:'cancelled'};
    if(localStorage.getItem(W.LEGACY_KEY)!==original)throw Error('La cartera anterior ha cambiado. Vuelve a intentarlo.');
    return plan;
   });
   if(result.status==='cancelled')return;
   await refreshWallet();
   // Verify the exact recovered snapshot after the asynchronous refresh too.
   // Storage can become unavailable between a write and the next rendering.
   if(result.status==='merged'){
    const persisted=W.read(localStorage);
    if(persisted.raw===null||JSON.stringify(persisted.wallet)!==JSON.stringify(result.wallet))throw Error('No se pudo confirmar la conservación de la cartera. Mantén la copia original y no borres los datos del navegador.');
   }
   message(result.status==='merged'?'Boletos anteriores recuperados: '+result.added+'. Los originales se conservan.':result.status==='empty'?'No hay boletos anteriores en este navegador.':'Los boletos anteriores ya están en tu cartera.');
  }catch(e){message('No se han recuperado los boletos. '+(e.message||'Conserva la copia original.'));}
 };
 window.addEventListener('storage',e=>{if(e.key===W.LEGACY_KEY||e.key===null)updateLegacyRecovery();});
 el('appImport').onclick=()=>el('appImportFile').click();
 el('appImportFile').onchange=async()=>{const input=el('appImportFile'),file=input.files?.[0];input.value='';if(!file)return;try{
  if(file.size>10000000)throw Error('Copia demasiado grande.');
  const raw=JSON.parse(await file.text());
  const result=await mutate(current=>{
   const plan=service().mergeBackup(current,raw);
   if(plan.status==='conflict')throw Error('La copia contiene '+plan.conflictCount+' boletos con el mismo identificador y datos diferentes. No se ha importado nada; conserva ambas copias.');
   if(plan.status==='unchanged')return {...plan,wallet:undefined};
   const legacyNotice=plan.legacyAdded?' '+plan.legacyAdded+' son boletos anteriores: se conservan como registros de consulta, sin edición.':'';
   if(!window.confirm('Añadir '+plan.added+' boletos a tu cartera y conservar los existentes? '+plan.unchanged+' ya estaban guardados.'+legacyNotice))return {status:'cancelled'};
   return plan;
  });
  if(result.status==='cancelled')return;
  await refreshWallet();
  message(result.status==='unchanged'?'La copia ya está en tu cartera. No se ha añadido ningún boleto.':'Copia importada: '+result.added+' añadidos y '+result.unchanged+' ya guardados. Se conservan todos los anteriores.');
 }catch(e){message(e.message||'No se pudo importar la copia.');}};
 el('appExport').onclick=()=>{try{const w=W.read(localStorage).wallet;if(w.records.some(x=>x.kind==='legacy')&&!window.confirm('La copia conserva todos los campos originales, incluidos posibles códigos privados. Guárdala solo en tu dispositivo. ¿Exportar?'))return;const url=URL.createObjectURL(new Blob([JSON.stringify(service().exportBackup(w))],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='lotoscan-integracion-'+keyDate()+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);}catch(e){message(e.message);}};
 window.addEventListener('storage',e=>{if(e.key===W.KEY){notificationsBridge?.changed();if(view==='appWallet')void refreshWallet();else if(view==='appBalance')void refreshBalance();else if(view==='appHome')refreshHome();else message('La cartera cambió en otra pestaña. Se comprobará antes de guardar.');}});
 // A notification identifies only opaque local wallet IDs, never a remote URL.
 const notificationListBanner=plain('div','','notice');
 notificationListBanner.hidden=true;
 notificationListBanner.append(plain('p','Boletos de esta notificación'),button('Ver todos mis boletos',()=>{notificationFilter=null;notificationListBanner.hidden=true;void refreshWallet();}));
 el('allTickets').before(notificationListBanner);
 const notificationDeferred=plain('div','','notice');
 notificationDeferred.hidden=true;
 notificationDeferred.append(plain('p','Tienes una notificación pendiente de abrir.'),button('Ver boleto(s) de la notificación',()=>{if(pendingNotification)void openNotification(pendingNotification);}));
 el('appNotice').after(notificationDeferred);
 function validNotificationIds(ids){return Array.isArray(ids)&&ids.length>=1&&ids.length<=100&&ids.every(id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id))&&new Set(ids).size===ids.length;}
 async function openNotification(ids){
  if(!production||!validNotificationIds(ids))return;
  pendingNotification=ids.slice();
  if(busy){notificationDeferred.hidden=false;return;}
  pendingNotification=null;notificationDeferred.hidden=true;
  let found=[];
  const startGeneration=generation;
  try{const wanted=new Set(ids),records=W.read(localStorage).wallet.records.filter(r=>r.kind==='receipt');
   const tokens=await Promise.all(records.map(async r=>({id:r.id,target:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('lotoscan-notification-target-v1:'+r.id))).slice(0,16),b=>b.toString(16).padStart(2,'0')).join('')})));
   found=tokens.filter(r=>wanted.has(r.target)).map(r=>r.id);
  }catch{}
  if(startGeneration!==generation||busy||!canLeave()){pendingNotification=ids.slice();notificationDeferred.hidden=false;return;}
  reset();notificationFilter=null;message('');
  if(ids.length===1&&found.length===1){setPreviewScreen('appWallet');await openRecord(found[0]);return;}
  notificationFilter=found.length?new Set(found):null;
  el('gameFilter').value='all';setPreviewScreen('appWallet');
  await refreshWallet();
  if(!found.length)message('Los boletos de la notificación ya no están disponibles en esta cartera.');
  else if(found.length<ids.length)message('Algunos boletos de la notificación ya no están disponibles.');
 }
 setPreviewScreen('appHome');updateSourceNotice();void refreshHome();
 if(production){
  const consumeNotificationHash=()=>{
   if(!location.hash.startsWith('#notified='))return;
   const ids=location.hash.slice(10).split(',');
   history.replaceState(history.state,'',location.pathname+location.search);
   if(validNotificationIds(ids))void openNotification(ids);
  };
  if('serviceWorker' in navigator)navigator.serviceWorker.addEventListener('message',e=>{
   if(e.source!==navigator.serviceWorker.controller||e.data?.type!=='LOTOSCAN_OPEN_NOTIFIED_TICKETS')return;
   if(validNotificationIds(e.data.ticketIds))void openNotification(e.data.ticketIds);
  });
  window.addEventListener('hashchange',consumeNotificationHash);
  consumeNotificationHash();
 }
 // Keep the preview's nested scope separate; the production root has its own shell.
 const appRoot=production?siteRoot:new URL('integracion-app/',siteRoot);
 // Coarse local diagnostic only: no IDs, wallet data, secrets or telemetry.
 const notificationScopes=Object.freeze(['https://luisrequenaguerra.github.io/lotoscan/','https://lotoscan-web-preview.luis-requena-guerra.workers.dev/']);
 const publicAddress=value=>{try{const u=new URL(value);return u.origin+u.pathname;}catch{return 'desconocido';}};
 const notificationDiagnostic=(code,scope)=>{
  if(NOTIFICATIONS_ROLLOUT&&hasSettings&&!notificationsBridge){
   const detail=code==='origen'||code==='ambito'?' Aplicación: '+publicAddress(location.href)+'. Raíz: '+publicAddress(siteRoot.href)+(scope?' · Ámbito: '+publicAddress(scope):''):'';
   el('appNotificationsStatus').textContent='Las notificaciones todavía no están disponibles. ['+code+' · v31]'+detail;
  }
 };
 if(NOTIFICATIONS_ROLLOUT&&hasSettings)notificationDiagnostic(
  !notificationScopes.includes(siteRoot.href)?'origen':
  document.documentElement.dataset.lotoscanNative==='true'?'nativa':
  !('serviceWorker' in navigator)?'sin-worker':'inicio');
 if('serviceWorker' in navigator&&(location.pathname===appRoot.pathname||location.pathname===new URL('index.html',appRoot).pathname)){
  const sw=navigator.serviceWorker;
  navigator.serviceWorker.register(new URL('sw.js',appRoot).href,{scope:appRoot.href,updateViaCache:'none'}).then(reg=>{
   // The shared preview retains its previous passive update behaviour.
   if(!production)return;
   if(NOTIFICATIONS_ROLLOUT&&hasSettings&&document.documentElement.dataset.lotoscanNative!=='true'){
    const attach=async()=>{
     if(notificationsBridge)return;
     if(!notificationScopes.includes(siteRoot.href)){notificationDiagnostic('origen',reg.scope);return;}
     if(reg.scope!==siteRoot.href){notificationDiagnostic('ambito',reg.scope);return;}
     if(!(navigator.standalone===true||window.matchMedia?.('(display-mode: standalone)').matches)){notificationDiagnostic('no-instalada');return;}
     if(!reg.active||reg.active.state!=='activated'){notificationDiagnostic('activando');return;}
     if(!sw.controller||sw.controller.scriptURL!==new URL('sw.js',siteRoot).href){notificationDiagnostic('controlador');return;}
     if(!reg.pushManager){notificationDiagnostic('sin-push');return;}
     notificationDiagnostic('cargando');
     try{
      const {mountProductionSettings}=await import(new URL('notifications/client/settings-bridge.mjs',siteRoot).href);
      if(!notificationsBridge)notificationsBridge=mountProductionSettings({rollout:NOTIFICATIONS_ROLLOUT,registration:reg,scope:siteRoot.href,storage:localStorage,wallet:W,makeEngine:()=>E.createPrizeEngine({games:OFFICIAL_DRAWS_UI,hipica:archive,national}),button:el('appNotificationsSwitch'),status:el('appNotificationsStatus'),document,window,navigator});
      if(!notificationsBridge)notificationDiagnostic('montaje');
     }catch{notificationDiagnostic('modulo');}
    };
    // The controller can change while its worker is still activating.
    // Retry on worker state changes and foreground entry, not by network polling.
    const seen=new WeakSet();
    const watchNotifications=worker=>{
     if(!worker||seen.has(worker))return;
     seen.add(worker);worker.addEventListener('statechange',()=>void attach());
    };
    const tryAttach=()=>{
     if(notificationsBridge)return;
     watchNotifications(reg.active);watchNotifications(reg.waiting);watchNotifications(reg.installing);
     void attach();
    };
    sw.addEventListener('controllerchange',tryAttach);
    reg.addEventListener('updatefound',tryAttach);
    window.addEventListener('focus',tryAttach);
    window.addEventListener('pageshow',tryAttach);
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')tryAttach();});
    void sw.ready.then(tryAttach).catch(()=>{});
    tryAttach();
   }
   const box=el('pwaUpdate'),dialog=el('pwaUpdateProgress');
   let dismissed=false,requested=false,lastCheck=-Infinity,checking=false,activationTimer=null;
   const notice=()=>{box.hidden=!(sw.controller&&reg.waiting?.state==='installed'&&!dismissed&&!requested);};
   function watch(worker){if(!worker)return;worker.addEventListener('statechange',notice);notice();}
   reg.addEventListener('updatefound',()=>watch(reg.installing));
   watch(reg.installing);watch(reg.waiting);notice();
   const check=async()=>{
    notice();
    if(document.visibilityState!=='visible'||navigator.onLine===false||checking||Date.now()-lastCheck<120000)return;
    lastCheck=Date.now();checking=true;
    try{await reg.update();}catch{}finally{checking=false;notice();}
   };
   window.addEventListener('focus',check);
   window.addEventListener('pageshow',check);
   window.addEventListener('online',check);
   document.addEventListener('visibilitychange',check);
   setInterval(check,120000);
   // A standalone iOS PWA may already be visible when registration resolves;
   // do not rely on a later foreground event or the first interval.
   void check();
   el('pwaUpdateLater').onclick=()=>{dismissed=true;notice();};
   dialog.addEventListener('cancel',e=>e.preventDefault());
   const fail=reason=>{
    requested=false;clearTimeout(activationTimer);if(dialog.open)dialog.close();
    el('pwaUpdateMessage').textContent=reason==='other-windows'?'Cierra las otras ventanas de LotoScan y vuelve a intentarlo.':'No se ha podido actualizar ahora. Vuelve a intentarlo o abre de nuevo LotoScan.';
    notice();
   };
   // Do not reload on initial installation or in a passive tab.
   sw.addEventListener('controllerchange',()=>{if(requested)location.reload();else notice();});
   el('pwaUpdateNow').onclick=()=>{
    if(view!=='appHome'||dirty||busy||requested)return;
    const waiting=reg.waiting;
    if(!waiting||waiting.state!=='installed'){notice();return;}
    // Modal prevents new camera/editor actions until activation or rejection.
    if(typeof dialog.showModal!=='function'){el('pwaUpdateMessage').textContent='Cierra y vuelve a abrir LotoScan para actualizar.';return;}
    try{dialog.showModal();}catch{return;}
    requested=true;notice();
    el('pwaUpdateProgressMessage').textContent='Tus boletos guardados se conservan.';
    const channel=new MessageChannel();
    channel.port1.onmessage=e=>{channel.port1.close();if(!e.data?.ok)fail(e.data?.reason);};
    activationTimer=setTimeout(()=>{if(requested)el('pwaUpdateProgressMessage').textContent='Si no se completa, cierra LotoScan y vuelve a abrirlo. Tus boletos guardados se conservan.';},12000);
    try{waiting.postMessage({type:'LOTOSCAN_ACTIVATE_UPDATE'},[channel.port2]);}catch{channel.port1.close();fail('error');}
   };
  }).catch(()=>{notificationDiagnostic('registro-worker');});
 }
})();
