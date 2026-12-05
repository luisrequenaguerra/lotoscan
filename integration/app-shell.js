/* Independent browser shell. Never reads or writes production localStorage. */
'use strict';
(()=>{
 const W=LotoScanIntegrationWallet, E=LotoScanPrizeEngine, S=LotoScanWalletService;
 const names={euromillones:'Euromillones',bonoloto:'Bonoloto',primitiva:'La Primitiva',eurodreams:'EuroDreams',gordo:'El Gordo de la Primitiva',quiniela:'La Quiniela',quinigol:'El Quinigol',lototurf:'Lototurf',quintuple:'Quíntuple Plus',quintuple_plus:'Quíntuple Plus',loteria_nacional:'Lotería Nacional'};
 const codes={euromillones:'EMIL',bonoloto:'BONO',primitiva:'LAPR',eurodreams:'EDMS',gordo:'ELGR',quiniela:'LAQU',quinigol:'QGOL',lototurf:'LOTU',quintuple:'QUPL'};
 const screens=['appHome','appWallet','appDraws','appBalance'];
 const nativeScreen=setPreviewScreen;
 let view='appHome',generation=0,editId=null,detailId=null,dirty=false,restored=null,busy=false,period='all',archive=null,archivePromise=null;
 const national={}, nationalRequests=new Map();
 const money=c=>euro.format(c/100),clone=x=>JSON.parse(JSON.stringify(x));
 const message=s=>{el('appNotice').textContent=s||'';};
 const label=g=>names[g]||g;
 const plain=(tag,v,cls='')=>resultNode(tag,cls,v);
 const action=(v,fn)=>{const b=button(v,fn);b.classList.add('appTicket');return b;};
 const keyDate=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
 const service=()=>S.createWalletService(W,E.createPrizeEngine({games:OFFICIAL_DRAWS_UI,hipica:archive,national}));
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
 function refreshHome(){
  try{const w=W.read(localStorage).wallet;el('appHomeCount').textContent=String(w.records.length);el('appHomeInfo').textContent='Cartera experimental independiente.';}catch{el('appHomeCount').textContent='—';el('appHomeInfo').textContent='No se ha podido abrir la cartera; no se ha modificado.';}
 }
 function navHighlight(id){
  const active=screens.includes(id)?id:id==='resultPanel'&&detailId?'appWallet':'scanPanel';
  for(const b of document.querySelectorAll('#appNav button')){if(b.dataset.screen===active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}
 }
 // Preserve the preview navigation and editors; add shell panes to the same document.
 setPreviewScreen=function(id){
  if(!['appHome','appWallet','appDraws','appBalance','scanPanel','receiptSummary','manualEditor','quinielaEditor','quinigolEditor','quintupleEditor','nationalEditor','resultPanel'].includes(id))throw Error('Pantalla desconocida');
  view=id;generation++;
  nativeScreen(id);
  for(const name of screens)el(name).hidden=name!==id;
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
 function navigate(id,manual=false){
  if(busy||!canLeave())return;
  reset();message('');setPreviewScreen(id);
  if(id==='appHome')refreshHome();
  if(id==='appWallet')void refreshWallet();
  if(id==='appDraws')void refreshDraws();
  if(id==='appBalance')void refreshBalance();
  if(manual)openManualGames();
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
 async function getArchive(){
  if(!archivePromise)archivePromise=fetch('../resultados/hipica-complementaria.json',{cache:'no-store',credentials:'omit'}).then(async r=>{if(!r.ok)throw Error('archivo');archive=await r.json();mergeHipicaArchive(archive,OFFICIAL_DRAWS_UI);}).catch(()=>{archivePromise=null;});
  return archivePromise;
 }
 async function getNational(date){
  if(!nationalRequests.has(date))nationalRequests.set(date,loadNational(date).then(d=>{if(d)national[date]=d;return d;}).catch(()=>{nationalRequests.delete(date);return null;}));
  return nationalRequests.get(date);
 }
 async function loadFor(records){
  const list=records.map(x=>x.kind==='legacy'?{game:x.original.game,drawDate:x.original.date}:x.receipt);
  if(list.some(x=>x.game!=='loteria_nacional'))await loadHistory().catch(()=>{});
  if(list.some(x=>['lototurf','quintuple','quintuple_plus'].includes(x.game)))await getArchive();
  const dates=[...new Set(list.filter(x=>x.game==='loteria_nacional'&&/^\d{4}-\d{2}-\d{2}$/.test(x.drawDate)).map(x=>x.drawDate))];
  for(const d of dates)await getNational(d);
 }
 const stateLabel=x=>x?.state==='won'?'Premiado':x?.state==='lost'?'No premiado':x?.state==='matched_unpaid'?'Coincidencia sin premio abonable':'Pendiente de comprobar';
 function renderReceipt(r,result){
  el('resultWinning').hidden=true;el('winningBalls').replaceChildren();el('winningMillion').hidden=true;
  const renderer={primitiva:renderPrimitivaPassResult,gordo:renderDreamsResult,eurodreams:renderDreamsResult,quiniela:renderQuinielaResult,quinigol:renderQuinigolResult,lototurf:renderLototurfResult,quintuple:renderQuintupleResult,loteria_nacional:renderNationalResult}[r.game];
  if(renderer)renderer(r,result);
  else displayResult(r,result,false,OFFICIAL_DRAWS_UI[codes[r.game]]?.[r.drawDate]);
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
 async function openRecord(id){
  const token=++generation;message('Cargando boleto…');
  try{
   const record=W.read(localStorage).wallet.records.find(x=>x.id===id);if(!record)throw Error('El boleto ya no está en la cartera.');
   await loadFor([record]);if(token!==generation)return;
   const svc=service(),result=svc.checkRecord(record),a=record.kind==='legacy'?svc.adaptLegacy(record.original):{ready:E.createPrizeEngine().validate(record.receipt).ready,receipt:record.receipt};
   if(a.ready){renderReceipt(a.receipt,result);if(record.kind==='legacy')el('resultTicket').append(plain('small','Boleto anterior conservado sin cambios.'));}
   else if(record.kind==='legacy')renderLegacy(record,result);
   else throw Error('Resguardo guardado incompatible; se conserva sin modificar.');
   detailId=id;editId=null;dirty=false;setPreviewScreen('resultPanel');
   el('resultEdit').hidden=record.kind==='legacy';el('appResultDelete').hidden=record.kind==='legacy';
   message(record.kind==='legacy'?'Registro anterior conservado. La edición de estos boletos aún no está habilitada.':'Boleto guardado en la cartera experimental.');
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
  }catch(e){message(e.message||'No se ha podido guardar el boleto.');}
  finally{el('confirmSummary').disabled=false;}
 }
 async function refreshWallet(){
  const token=++generation,box=el('appWalletList');box.replaceChildren();el('appWalletInfo').textContent='Cargando cartera…';
  try{
   const w=W.read(localStorage).wallet;await loadFor(w.records);if(token!==generation||view!=='appWallet')return;
   const svc=service();el('appWalletInfo').textContent=w.records.length?w.records.length+' boletos guardados':'Todavía no tienes boletos en esta cartera de pruebas.';
   for(const record of w.records.slice().reverse()){
    const t=record.kind==='legacy'?record.original:record.receipt,result=svc.checkRecord(record),b=action('',()=>void openRecord(record.id));
    b.replaceChildren(plain('strong',label(t.game)),plain('small',(t.drawDate??t.date)+' · '+stateLabel(result)+(record.kind==='legacy'?' · Anterior':'')));
    if(result.state==='won'&&Number.isFinite(result.prize)&&result.prize>0)b.append(plain('strong',euro.format(result.prize)));
    if(result.state==='won'&&result.periodic?.length)b.append(plain('small',result.periodic.map(p=>euro.format(p.monthly)+'/mes').join(' · ')));
    box.append(b);
   }
  }catch(e){if(token===generation)el('appWalletInfo').textContent=e.message||'Cartera no disponible.';}
 }
 function combination(draw,game){
  const r=draw?.result;if(!r)return 'Resultado pendiente';
  if(game==='quiniela')return (r.quiniela_signs||[]).join(' · ')+' / '+(r.pleno_15||'—');
  if(game==='quinigol')return (r.quinigol_scores||[]).join(' · ');
  if(game==='quintuple')return (r.races||[]).join(' · ')+' / '+(r.second_fifth_race??'—');
  return (r.numbers||[]).join(' · ')+(r.stars?.length?' ★ '+r.stars.join(' · '):'')+(r.complementary!=null?' · C '+r.complementary:'')+(r.reintegro!=null?' · R '+r.reintegro:'')+(r.key_number!=null?' · Clave '+r.key_number:'')+(r.dream!=null?' · Sueño '+r.dream:'');
 }
 async function refreshDraws(){
  const token=++generation,box=el('appDrawList');box.replaceChildren(plain('p','Cargando histórico…'));
  try{
   await loadHistory();if(token!==generation||view!=='appDraws')return;
   box.replaceChildren();
   for(const [game,code] of Object.entries(codes)){
    const row=plain('div','','appDrawRow panel'),latest=Object.entries(OFFICIAL_DRAWS_UI[code]||{}).filter(([date,d])=>d?.source?.provider==='SELAE'&&d.draw?.date===date&&d.draw?.game_id===code&&Array.isArray(d.issues)&&!d.issues.length).sort(([a],[b])=>b.localeCompare(a))[0];
    row.append(plain('strong',label(game)),plain('p',latest?latest[0]+' · '+combination(latest[1],game):'Sin resultado completo disponible'));box.append(row);
   }
   const row=plain('div','','appDrawRow panel');row.append(plain('strong','Lotería Nacional'),plain('p','Cargando último sorteo archivado…'));box.append(row);
   try{
    if(!nManifestPromise)nManifestPromise=fetch('../resultados/lnac/manifest.json',{cache:'no-store',credentials:'omit'}).then(async response=>{if(!response.ok)throw Error('manifiesto');const m=await response.json();if(!Array.isArray(m.draws))throw Error('manifiesto');return m.draws;}).catch(e=>{nManifestPromise=null;throw e;});
    const rows=await nManifestPromise;
    const latest=rows.filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x.date)&&x.date<=keyDate()).sort((a,b)=>b.date.localeCompare(a.date))[0];
    const d=latest?await getNational(latest.date):null;
    if(token!==generation||view!=='appDraws')return;
    if(!d||!nationalIdentity({drawDate:latest.date},d))throw Error('sorteo');
    NationalEngine.register(d);
    row.replaceChildren(plain('strong','Lotería Nacional'),plain('p',latest.date+' · Primer premio: '+d.primerPremio.decimo),plain('small','Segundo premio: '+d.segundoPremio.decimo));
   }catch{if(token===generation)row.replaceChildren(plain('strong','Lotería Nacional'),plain('p','Sin resultado completo disponible'));}

  }catch{if(token===generation)box.replaceChildren(plain('p','No se pudo cargar el histórico.'));}
 }
 async function refreshBalance(){
  const token=++generation,box=el('appBalanceContent');box.replaceChildren(plain('p','Calculando…'));
  try{
   const w=W.read(localStorage).wallet;await loadFor(w.records);if(token!==generation||view!=='appBalance')return;
   const x=service().balance(w.records,period,keyDate());
   box.replaceChildren(plain('small','Importe registrado y estimado'),plain('div',money(x.spentCents),'appMoney'),plain('small','Premios en metálico calculados'),plain('div',money(x.cashPrizesCents),'appMoney'),plain('small','Balance en metálico'+(x.provisional?' · provisional':'')),plain('div',money(x.netCashCents),'appMoney'));
   box.append(plain('p',x.count+' boletos · '+x.pending+' pendientes · '+x.won+' premiados'),plain('small',x.missingPrice+' sin importe · '+x.estimatedPrice+' con tarifa estimada'));
   if(x.partialCashCents)box.append(plain('p','Premios parciales excluidos del balance: '+money(x.partialCashCents)));
   if(x.periodic.length){box.append(plain('h2','Premios periódicos'));for(const p of x.periodic)box.append(plain('p',money(p.monthlyCents)+'/mes · '+p.months+' meses'));}
  }catch(e){if(token===generation)box.replaceChildren(plain('p',e.message||'No se pudo calcular el balance.'));}
 }
 el('confirmSummary').onclick=save;
 el('resultBack').onclick=()=>navigate('appWallet');
 el('resultEdit').onclick=()=>{try{const r=W.read(localStorage).wallet.records.find(x=>x.id===detailId);if(r?.kind==='receipt')restore(r);}catch(e){message(e.message);}};
 el('appResultWallet').onclick=()=>navigate('appWallet');
 el('appResultDelete').onclick=async()=>{if(!detailId||!window.confirm('¿Eliminar este boleto de la cartera de pruebas?'))return;try{const id=detailId;await mutate(w=>({wallet:W.remove(w,id)}));navigate('appWallet');}catch(e){message(e.message);}};
 for(const b of document.querySelectorAll('#appNav button'))b.onclick=()=>navigate(b.dataset.screen);
 for(const id of ['appHomeScan','appWalletScan'])el(id).onclick=()=>navigate('scanPanel');
 for(const id of ['appHomeManual','appWalletManual'])el(id).onclick=()=>navigate('scanPanel',true);
 el('appHomeWallet').onclick=()=>navigate('appWallet');
 for(const g of ['euromillones','primitiva','bonoloto','loteria_nacional'])el('appHomeGames').append(button(label(g),()=>{if(!canLeave())return;reset();beginManualGame(g);}));
 for(const b of document.querySelectorAll('#appPeriods button'))b.onclick=()=>{period=b.dataset.period;for(const x of document.querySelectorAll('#appPeriods button'))x.classList.toggle('on',x===b);void refreshBalance();};
 el('appImport').onclick=()=>el('appImportFile').click();
 el('appImportFile').onchange=async()=>{const input=el('appImportFile'),file=input.files?.[0];input.value='';if(!file)return;try{
  if(file.size>10000000)throw Error('Copia demasiado grande.');
  const w=service().restoreBackup(JSON.parse(await file.text()));
  if(!window.confirm('Importar '+w.records.length+' boletos en la cartera de pruebas vacía?'))return;
  await mutate(current=>{if(current.records.length)throw Error('La cartera de pruebas ya contiene boletos. La mezcla de copias aún no está habilitada.');return {wallet:w};});await refreshWallet();message('Copia importada sin modificar la cartera de producción.');
 }catch(e){message(e.message||'No se pudo importar la copia.');}};
 el('appExport').onclick=()=>{try{const w=W.read(localStorage).wallet;if(w.records.some(x=>x.kind==='legacy')&&!window.confirm('La copia conserva todos los campos originales, incluidos posibles códigos privados. Guárdala solo en tu dispositivo. ¿Exportar?'))return;const url=URL.createObjectURL(new Blob([JSON.stringify(service().exportBackup(w))],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='lotoscan-integracion-'+keyDate()+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);}catch(e){message(e.message);}};
 window.addEventListener('storage',e=>{if(e.key===W.KEY){if(view==='appWallet')void refreshWallet();else if(view==='appBalance')void refreshBalance();else if(view==='appHome')refreshHome();else message('La cartera cambió en otra pestaña. Se comprobará antes de guardar.');}});
 setPreviewScreen('appHome');refreshHome();
})();
