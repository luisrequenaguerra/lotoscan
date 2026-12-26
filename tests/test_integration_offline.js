'use strict';
const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
(async()=>{
 const root=process.cwd(),production=process.env.APP_ROOT==='1';
 const prefix=production?'/lotoscan':'',entry=production?'/':'/integracion-app/',index=entry+'index.html',worker=entry+'sw.js';
 const shellPrefix=production?'lotoscan-public-shell-':'lotoscan-preview-shell-';
 const history=JSON.parse(fs.readFileSync('resultados/selae-interfaz.json','utf8'));
 const games=history.games,draw=games.BONO['2026-11-08'],later=games.BONO['2026-11-09'];
 for(const code of ['LAQU','QGOL'])for(const date of Object.keys(games[code]))if(date>'2026-12-06')delete games[code][date];
 assert.ok(draw&&later);
 const incomplete=JSON.parse(JSON.stringify(history));delete incomplete.games.BONO[later.draw.date];
 // Fixed sports-calendar fixture, so the test does not depend on the date
 // on which the live rolling advance is regenerated.
 const sportsCalendar={version:1,jornadas:['LAQU','QGOL'].flatMap((code,i)=>[
  {game_id:code,jornada:27+2*i,inicio:'2026-12-05',fin:'2026-12-06',estado:'por_confirmar'},
  {game_id:code,jornada:28+2*i,temporada:'2026-2027',inicio:'2026-12-09',fin:'2026-12-10',fecha_sorteo:'2026-12-09',estado:'horarios_confirmados',fuente_confirmacion:'fechav3',id_sorteo:i?'1331107083':'1331106073',equipos:Array.from({length:i?6:15},(_,j)=>({local:'Local de prueba '+(j+1),visitante:'Visitante de prueba '+(j+1)}))},
  {game_id:code,jornada:29+2*i,inicio:'2026-12-12',fin:'2026-12-13',estado:'por_confirmar'}
 ])};
 let down=false,published=false,upgrade=false;
 const shellVersion=fs.readFileSync('.'+worker,'utf8').match(/const RELEASE='([^']+)'/)[1];
 const nextVersion=shellVersion+'-ci-update';
 const reads=new Map();
 const server=http.createServer((req,res)=>{
  const u=new URL(req.url,'http://127.0.0.1');
  reads.set(u.pathname,(reads.get(u.pathname)||0)+1);
  if(down){
   // WebKit's Linux NetworkProcess repeatedly crashes after abrupt socket
   // destruction (including localStorage disappearing and unrelated navigation
   // failing). Serve an explicit uncacheable origin outage instead for WebKit.
   // No application asset or result is available during the outage. Chromium
   // retains both hard disconnect and browser-level offline emulation.
   if(process.env.BROWSER==='webkit'){
    res.writeHead(503,{'Cache-Control':'no-store','Content-Type':'text/plain','Retry-After':'60'});
    res.end('Test origin unavailable');return;
   }
   req.socket.destroy();return;
  }
  const local=prefix&&u.pathname.startsWith(prefix+'/')?u.pathname.slice(prefix.length):u.pathname;
  if(local==='/resultados/selae-interfaz.json'){
   res.setHeader('content-type','application/json');res.setHeader('cache-control','no-store');
   return res.end(JSON.stringify(published?history:incomplete));
  }
  if(local==='/datos/lotoscan/calendario_variable.json'){
   res.setHeader('content-type','application/json');res.setHeader('cache-control','no-store');return res.end(JSON.stringify(sportsCalendar));
  }
  const name=local===entry?index:local;
  if(name==='/outside-test.html'){res.setHeader('content-type','text/html');return res.end('<!doctype html><title>Outside</title>');}
  const p=path.resolve(root,'.'+name);
  if(!p.startsWith(root+path.sep)){res.writeHead(403);return res.end();}
  fs.readFile(p,(err,data)=>{
   if(err){res.writeHead(404);return res.end();}
   res.setHeader('content-type',p.endsWith('.html')?'text/html':(p.endsWith('.js')||p.endsWith('.mjs'))?'text/javascript':p.endsWith('.json')?'application/json':p.endsWith('.webmanifest')?'application/manifest+json':p.endsWith('.png')?'image/png':p.endsWith('.css')?'text/css':'application/octet-stream');
   // Do not let the HTTP cache substitute an old fixture version for the SW cache.
   if(name===index||name===worker||name.startsWith('/integracion-app/')||name.startsWith('/integration/')||name.startsWith('/notifications/client/'))res.setHeader('cache-control','no-store');
   if(upgrade&&name===worker)data=String(data).replace("const RELEASE='"+shellVersion+"'","const RELEASE='"+nextVersion+"'");
   if(upgrade&&name===index)data=String(data).replace('</head>','<meta name="lotoscan-ci-release" content="next"></head>');
   if(upgrade&&name==='/integration/app-shell.js')data=String(data)+'\n;globalThis.__lotoscanCiRelease="next";\n';
   res.end(data);
  });
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await (process.env.BROWSER==='webkit'?webkit:chromium).launch({headless:true});
  const context=await browser.newContext({viewport:{width:414,height:896},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  const page=await context.newPage(),errors=[];
  let stage='initial online session';
  const recordError=(e)=>{errors.push(e.message);console.error('Uncaught browser error at '+stage,e.stack||e.message);};
  page.on('pageerror',recordError);page.on('dialog',d=>d.accept());
  const base='http://127.0.0.1:'+server.address().port,app=base+prefix+entry;
  await page.goto(app);
  await page.locator('#appHome').waitFor({state:'visible'});
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:20000});
  const info=await page.evaluate(async()=>({scope:(await navigator.serviceWorker.ready).scope,cache:await caches.keys()}));
  assert.equal(info.scope,app);assert.ok(info.cache.some(k=>k.startsWith(shellPrefix)));
  if(production){
   const installation=await page.evaluate(async()=>{
    const link=document.querySelector('link[rel="manifest"]'),apple=document.querySelector('link[rel="apple-touch-icon"]');
    const manifest=await (await fetch(link.href)).json();
    const cache=await caches.open((await caches.keys()).find(k=>k.startsWith('lotoscan-public-shell-')));
    const icons=[apple.href,...manifest.icons.map(icon=>new URL(icon.src,link.href).href)];
    const checks=await Promise.all(icons.map(async url=>{
     const response=await cache.match(url);
     if(!response)return null;
     const bytes=new DataView(await response.arrayBuffer());
     return [bytes.getUint32(16),bytes.getUint32(20),bytes.getUint8(25)];
    }));
    return {start:new URL(manifest.start_url,link.href).href,scope:new URL(manifest.scope,link.href).href,display:manifest.display,id:new URL(manifest.id,link.href).href,checks,manifestCached:!!(await cache.match(link.href))};
   });
   assert.equal(installation.start,app);assert.equal(installation.scope,app);assert.equal(installation.id,app);
   assert.equal(installation.display,'standalone');assert.equal(installation.manifestCached,true);
   assert.deepEqual(installation.checks,[[180,180,2],[192,192,2],[512,512,2]]);
   console.log('OK PWA manifest, relative scope and cached opaque install icons');
   // Settings in the actual production shell, not a separate demo page.
   const settings=await context.newPage();
   try{
    await settings.goto(app);
    await settings.locator('#appHome').waitFor({state:'visible'});
    const before=await settings.evaluate(()=>localStorage.getItem('lotoscan_integration_wallet_v1'));
    const tabs=await settings.locator('#appNav button').count();
    assert.equal(tabs,5);
    assert.equal(await settings.locator('#appSettingsOpen').innerText(),'Ajustes');
    await settings.locator('#appSettingsOpen').evaluate(b=>b.click());
    assert.equal(await settings.locator('#appSettings').isVisible(),true);
    assert.equal(await settings.locator('#appHome').isVisible(),false);
    assert.equal(await settings.locator('#appNav button[data-screen="appHome"]').getAttribute('aria-current'),'page');
    assert.equal(await settings.locator('#appNotificationsSwitch').getAttribute('aria-checked'),'false');
    assert.equal(await settings.locator('#appNotificationsSwitch').isDisabled(),true);
    assert.match(await settings.locator('#appNotificationsDescription').innerText(),/incluso con LotoScan cerrado/);
    assert.doesNotMatch(await settings.locator('#appSettings').innerText(),/Solo recibirás avisos/);
    await settings.locator('#appNotificationsSwitch').evaluate(b=>b.click());
    assert.equal(await settings.locator('#appNotificationsSwitch').getAttribute('aria-checked'),'false');
    assert.equal(await settings.evaluate(()=>localStorage.getItem('lotoscan_notifications_wallet_consent_v1')),null);
    await settings.locator('#appSettingsBack').evaluate(b=>b.click());
    assert.equal(await settings.locator('#appHome').isVisible(),true);
    assert.equal(await settings.locator('#appSettings').isVisible(),false);
    assert.equal(await settings.evaluate(()=>localStorage.getItem('lotoscan_integration_wallet_v1')),before);
    await settings.locator('#appSettingsOpen').evaluate(b=>b.click());
    await settings.locator('#appNav button[data-screen="appWallet"]').evaluate(b=>b.click());
    assert.equal(await settings.locator('#appWallet').isVisible(),true);
    assert.equal(await settings.locator('#appSettings').isVisible(),false);
    console.log('OK main app settings, unchanged five tabs, disabled-by-default notification switch, no consent or wallet mutation');
   }finally{await settings.close();}

   // Apply the actual production standalone rules to a disposable page to
   // simulate nonzero insets on CI, where no physical notch is available.
   const standalonePage=await context.newPage();
   try{
    await standalonePage.goto(app);
    const geometry=await standalonePage.evaluate(()=>{
     const rules=Array.from(document.styleSheets).flatMap(sheet=>{try{return Array.from(sheet.cssRules)}catch{return []}});
     const rule=rules.find(r=>r.conditionText==='(display-mode: standalone), (display-mode: fullscreen)');
     if(!rule)throw Error('Missing installed-mode CSS');
     const style=document.createElement('style');style.textContent=Array.from(rule.cssRules,r=>r.cssText).join('\n')+
       '\n:root{--pwa-safe-top:44px;--pwa-safe-bottom:34px;--pwa-gutter-left:40px;--pwa-gutter-right:40px}';
     document.head.append(style);
     const main=document.querySelector('.app'),header=main.querySelector('header'),nav=document.querySelector('#appNav');
     return {mainTop:getComputedStyle(main).paddingTop,mainLeft:getComputedStyle(main).paddingLeft,mainRight:getComputedStyle(main).paddingRight,mainBottom:getComputedStyle(main).paddingBottom,headerTop:getComputedStyle(header).paddingTop,navBottom:getComputedStyle(nav).paddingBottom,headerSticky:getComputedStyle(header).position,navFixed:getComputedStyle(nav).position};
    });
    assert.deepEqual(geometry,{mainTop:'0px',mainLeft:'40px',mainRight:'40px',mainBottom:'126px',headerTop:'57px',navBottom:'44px',headerSticky:'sticky',navFixed:'fixed'});
    console.log('OK standalone simulated safe-area geometry');
   }finally{await standalonePage.close();}

   // A physical camera is not available in CI. Simulate permission, stream
   // and delayed resolution, but exercise the actual production navigation.
   const cam=await context.newPage();
   try{
    await cam.addInitScript(()=>{
     const t=window.cameraTest={calls:0,stops:0,pending:[],constraints:[],gallery:0};
     // Keep the mock attached to the navigator itself: WebKit may recreate
     // the MediaDevices wrapper after a denied permission.
     const media={getUserMedia:constraints=>{
      t.calls++;t.constraints.push(constraints);return new Promise((resolve,reject)=>t.pending.push({resolve,reject}));
     }};
     Object.defineProperty(navigator,'mediaDevices',{configurable:true,get:()=>media});
     t.manualEvents=0;
     document.addEventListener('click',e=>{if(e.target.id==='takePhoto')t.manualEvents++;},true);
     t.allow=()=>t.pending.shift().resolve({getTracks:()=>[{stop:()=>t.stops++}]});
     t.deny=()=>t.pending.shift().reject(new DOMException('Denied by test','NotAllowedError'));
    });
    await cam.goto(app);
    await cam.bringToFront();
    await cam.locator('#appHome').waitFor({state:'visible'});
    await cam.evaluate(()=>{
     const video=document.getElementById('previewVideo');
     Object.defineProperty(video,'srcObject',{configurable:true,writable:true,value:null});
     video.play=async()=>{};
     // Recognition and contour detection are covered separately.
     startPaperGuide=()=>{};startLiveQR=()=>{};
     document.getElementById('galleryFile').click=()=>window.cameraTest.gallery++;
    });
    // WebKit's synthetic mobile tap can miss a fixed navigation button
    // after an automatic scroll. Exercise the actual bound click handler
    // and verify the resulting pane before proceeding with simulated media.
    const nav=async screen=>{
     await cam.locator('#appNav button[data-screen="'+screen+'"]').evaluate(button=>button.click());
     assert.equal(await cam.locator('#'+screen).isVisible(),true,'navigation to '+screen);
    };
    const counts=()=>cam.evaluate(()=>[window.cameraTest.calls,window.cameraTest.stops]);
    const allow=async()=>{
     try{await cam.waitForFunction(()=>window.cameraTest.pending.length===1,{},{timeout:5000});}
     catch(error){console.error('Camera state',await cam.evaluate(()=>({calls:window.cameraTest.calls,stops:window.cameraTest.stops,pending:cameraPending,blocked:cameraAutoBlocked,stream:!!previewStream,hidden:document.hidden,scannerHidden:el('scanPanel').hidden,buttonDisabled:el('takePhoto').disabled,manualEvents:window.cameraTest.manualEvents,handler:typeof el('takePhoto').onclick,status:el('scanStatus').textContent})));throw error;}
     await cam.evaluate(()=>window.cameraTest.allow());
    };
    // The camera is simulated: dispatch the explicit button action without a
    // WebKit touch/scroll race when stopping the stream changes the layout.
    const open=async()=>{
     await cam.waitForFunction(()=>!cameraPending&&document.visibilityState==='visible');
     assert.equal(await cam.locator('#scanPanel').isVisible(),true,'camera button on scanner');
     assert.equal(await cam.locator('#takePhoto').isEnabled(),true,'manual camera retry enabled');
     // A synthetic dispatch exercises the bound DOM event without WebKit's
     // disabled-button click suppression from the prior permission prompt.
     const dispatched=await cam.locator('#takePhoto').evaluate(button=>{
      const before=window.cameraTest.manualEvents;
      button.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));
      return window.cameraTest.manualEvents-before;
     });
     assert.equal(dispatched,1,'manual retry click reached the DOM');
    };
    const live=()=>cam.locator('#captureLive').waitFor({state:'visible'});
    assert.deepEqual(await counts(),[0,0],'startup must not access the camera');
    await cam.locator('#appHome').getByRole('button',{name:/Escanear boleto/}).click();
    assert.deepEqual(await counts(),[1,0]);
    assert.equal(await cam.evaluate(()=>window.cameraTest.constraints[0].audio),false);
    assert.equal(await cam.evaluate(()=>window.cameraTest.constraints[0].video.facingMode.ideal),'environment');
    await cam.evaluate(()=>window.cameraTest.deny());
    await cam.locator('#nativePhoto').waitFor({state:'visible'});
    await nav('appHome');await nav('scanPanel');
    assert.deepEqual(await counts(),[1,0],'do not repeatedly prompt after denial');
    await open();await allow();await live();
    assert.deepEqual(await counts(),[2,0]);
    await cam.locator('#pickPhoto').click();
    assert.deepEqual(await counts(),[2,1]);
    assert.equal(await cam.evaluate(()=>window.cameraTest.gallery),1);
    await open();await allow();await live();
    await cam.locator('#openManual').click();
    assert.deepEqual(await counts(),[3,2]);
    assert.equal(await cam.locator('#manualGames').isVisible(),true);
    await nav('appHome');await nav('scanPanel');await allow();await live();
    await nav('appWallet');assert.deepEqual(await counts(),[4,3]);
    // Late permission resolution after leaving must release every track.
    await nav('scanPanel');await nav('appHome');await allow();
    await cam.waitForFunction(()=>window.cameraTest.stops===4);
    assert.deepEqual(await counts(),[5,4]);
    await nav('scanPanel');await allow();await live();
    await cam.evaluate(()=>document.dispatchEvent(new Event('pause')));
    assert.deepEqual(await counts(),[6,5]);
    assert.equal(await cam.locator('#captureLive').isVisible(),false);
    await open();await allow();await live();
    await cam.locator('#closeLive').click();assert.deepEqual(await counts(),[7,6]);
    await cam.evaluate(()=>setPreviewScreen('resultPanel'));
    await cam.locator('#resultNew').click();await allow();await live();
    assert.deepEqual(await counts(),[8,6]);
    await nav('appHome');assert.deepEqual(await counts(),[8,7]);
    console.log('OK automatic camera: explicit scan, denied fallback, no repeated prompt, gallery/manual, late stream, pause, next ticket and navigation');
   }finally{await cam.close();}

  }
  // Exact approved vector set rendered in all three game selectors.
  const paths=fs.readFileSync('tests/fixtures/legacy-production-index.txt','utf8').match(/const GAME_ICON_PATHS=Object.freeze\([\s\S]*?\n\}\);/)[0];
  const expected=new Function(paths+';return GAME_ICON_PATHS;')();
  assert.equal(await page.locator('#homeGameGrid svg.lotoscan-game-icon').count(),4);
  await page.locator('#appNav button[data-screen="appWallet"]').click();
  await page.locator('#appWallet .add-top').click();
  assert.equal(await page.locator('#gameChooser svg.lotoscan-game-icon').count(),10);
  await page.locator('#appNav button[data-screen="scanPanel"]').click();
  await page.locator('#openManual').click();
  assert.equal(await page.locator('#manualGames svg.lotoscan-game-icon').count(),10);
  const iconCodes={LNAC:'loteria_nacional',BONO:'bonoloto',LAPR:'primitiva',EMIL:'euromillones',ELGR:'gordo',EDMS:'eurodreams',LAQU:'quiniela',QGOL:'quinigol',LOTU:'lototurf',QUPL:'quintuple_plus'};
  const compareIcons=(tiles,expected)=>tiles.every(tile=>{
   const g=document.createElementNS('http://www.w3.org/2000/svg','g');g.innerHTML=expected[tile.dataset.gameColor];
   return tile.querySelector('svg.lotoscan-game-icon > g')?.innerHTML===g.innerHTML;
  });
  const vectors=Object.fromEntries(Object.entries(iconCodes).map(([code,key])=>[code,expected[key]]));
  assert.equal(await page.locator('#manualGames [data-game-color]').evaluateAll(compareIcons,vectors),true);
  assert.equal(await page.locator('#gameChooser [data-game-color]').evaluateAll(compareIcons,vectors),true);
  if(production){
   // Contextual help is collapsed by default and never changes the receipt.
   await page.evaluate(()=>{window.originalPickerToday=pickerToday;pickerToday=()=> '2026-12-09';});
   await page.locator('#manualQuiniela').click();
   await page.locator('#qMatches .sportsMatchTeams').first().waitFor({state:'visible'});
   assert.equal(await page.locator('#qJornada').inputValue(),'28');
   assert.equal(await page.locator('#qMatches .sportsMatchTeams').count(),14);
   assert.match(await page.locator('#qMatches .sportsMatchTeams').first().textContent(),/Local de prueba 1.*Visitante de prueba 1/);
   assert.match(await page.locator('#qPleno').textContent(),/Local de prueba 15.*Visitante de prueba 15/);
   assert.ok(await page.locator('#qDateTrigger').evaluate(e=>e.getBoundingClientRect().top<document.getElementById('qMatches').getBoundingClientRect().top));
   await page.evaluate(()=>{pickerToday=window.originalPickerToday;delete window.originalPickerToday;});
   console.log('OK automatic upcoming round and official-order fixture teams');
   const helpButton=id=>page.locator('button.infoToggle[aria-controls="'+id+'"]');
   assert.equal(await page.locator('#qModeHelp').isVisible(),false);
   await helpButton('qModeHelp').click();assert.equal(await page.locator('#qModeHelp').isVisible(),true);
   await helpButton('qModeHelp').click();assert.equal(await page.locator('#qModeHelp').isVisible(),false);
   await page.locator('#qModes').getByRole('button',{name:'Reducida',exact:true}).click();
   assert.equal(await page.locator('#qSystemInfo').isVisible(),false);
   await helpButton('qSystemInfo').click();
   assert.deepEqual(await page.locator('#qSystemInfo tbody tr').evaluateAll(rows=>rows.map(r=>Array.from(r.cells,c=>c.textContent))),[['1','4 triples','9'],['2','7 dobles','16'],['3','3 dobles + 3 triples','24'],['4','6 dobles + 2 triples','64'],['5','8 triples','81'],['6','11 dobles','132']]);
   const first=page.locator('#qMatches > .row').first();
   await first.getByRole('button',{name:'1',exact:true}).click();
   await first.getByRole('button',{name:'X',exact:true}).click();
   assert.equal(await page.locator('#qSystemInfo').isVisible(),true,'help remains open while entering receipt');
   await helpButton('qSystemInfo').click();
   assert.equal(await page.locator('#qSystemInfo').isVisible(),false);
   assert.equal(await first.getByRole('button',{name:'1',exact:true}).getAttribute('aria-pressed'),'true');
   assert.equal(await first.getByRole('button',{name:'X',exact:true}).getAttribute('aria-pressed'),'true');
   await page.locator('#qModes').getByRole('button',{name:'Condicionada',exact:true}).click();
   assert.equal(await page.locator('#qSystemInfo').isVisible(),false);
   await helpButton('qSystemInfo').click();
   assert.match(await page.locator('#qSystemInfo').textContent(),/Variantes.*Equis.*Doses/s);
   await helpButton('qPlenoHelp').click();assert.equal(await page.locator('#qPlenoHelp').isVisible(),true);
   await helpButton('qEligeHelp').click();assert.equal(await page.locator('#qEligeHelp').isVisible(),true);
   console.log('OK contextual reduction help, official six rows, mode switching and preserved receipt signs');
   await page.locator('#qDateTrigger').click();
   const qPublished=page.locator('#qDrawCalendar button[data-jornada="27"][data-season="2026-2027"]');
   await qPublished.waitFor({state:'visible'});
   assert.equal(await qPublished.getAttribute('data-date'),'2026-12-06');
   await page.locator('#qDrawCalendar button[data-jornada="29"][data-status="provisional"]').waitFor({state:'visible'});
   await qPublished.click();
   assert.equal(await page.locator('#qDate').inputValue(),'2026-12-06');
   assert.equal(await page.locator('#qJornada').inputValue(),'27');
   assert.equal(await page.locator('#qSeason').inputValue(),'2026-2027');
   assert.match(await page.locator('#qDateLabel').textContent(),/Jornada 27.*2026-2027/);
   assert.equal(await page.locator('#qJornada').isVisible(),false);
   console.log('OK Quiniela single jornada selector: published date and cached advance');

  }
  // Warm the public data by opening draws and saving a synthetic, known winner.
  await page.locator('#appNav button[data-screen="appDraws"]').click();
  await page.locator('#drawsLatestList').getByText('Euromillones',{exact:true}).waitFor();
  assert.equal(await page.locator('#drawsLatestList .draws-name svg.lotoscan-game-icon').count(),10);
  const receipt={game:'bonoloto',drawDate:draw.draw.date,drawCode:String(draw.draw.id_sorteo).slice(-3),drawCount:1,subscription:0,modality:'several',selections:[{main:draw.result.numbers,extra:[]},{main:[1,2,3,4,5,6],extra:[]}],complements:{reintegro:draw.result.reintegro},amountCents:null,evidence:{}};
  const save=async r=>{
   await page.locator('#appNav button[data-screen="scanPanel"]').click();
   await page.evaluate(r=>{if(!applyRecognizedQR({status:'review',receipt:r},revision))throw Error('fixture rejected');},r);
   await page.locator('#receiptSummary').waitFor({state:'visible'});
   await page.locator('#confirmSummary').click();
   await page.locator('#resultPanel').waitFor({state:'visible'});
  };
  await save(receipt);assert.equal(await page.locator('#resultHeading').textContent(),'Premiado');
  const storageKey='lotoscan_integration_wallet_v1';
  const snapshot=await page.evaluate(k=>localStorage.getItem(k),storageKey);
  const publicKeys=await page.evaluate(async()=> (await (await caches.open('lotoscan-preview-public-results-v1')).keys()).map(x=>x.url));
  assert.ok(publicKeys.some(x=>x.endsWith('/resultados/selae-interfaz.json')));
  assert.ok(publicKeys.every(x=>x.includes('/resultados/')||x.endsWith('/datos/lotoscan/calendario_variable.json')||x.endsWith('/datos/lotoscan/hipica/calendario.json')||x.endsWith('/datos/lotoscan/lnac/calendario.json')));
  const dbRows=await page.evaluate(()=>new Promise((resolve,reject)=>{
   const req=indexedDB.open('lotoscan-preview-public-results-db-v1',1);
   req.onerror=()=>reject(req.error);
   req.onsuccess=()=>{const db=req.result,tx=db.transaction('files','readonly'),r=tx.objectStore('files').getAll();
    r.onsuccess=()=>resolve(r.result.map(x=>({url:x.url,chars:x.body.length})));
    tx.oncomplete=()=>db.close();r.onerror=()=>reject(r.error);
   };
  }));
  assert.ok(dbRows.some(x=>x.url.endsWith('/resultados/selae-interfaz.json')));
  assert.ok(dbRows.every(x=>x.chars<=5000000&&(x.url.includes('/resultados/')||x.url.endsWith('/datos/lotoscan/calendario_variable.json')||x.url.endsWith('/datos/lotoscan/hipica/calendario.json')||x.url.endsWith('/datos/lotoscan/lnac/calendario.json'))));
  assert.ok(dbRows.length<=64);
  // Reproduce WebKit losing its public cache, in both engines, without
  // removing the service worker shell or the separately stored wallet.
  assert.equal(await page.evaluate(()=>caches.delete('lotoscan-preview-public-results-v1')),true);
  // Close the original document and create a fresh one without any server.
  // WebKit's offline emulation returned an internal navigation error in CI.
  // Both engines deny all origin assets/results during the outage. Chromium
  // tests disconnected transport; WebKit tests a 503 origin failure without
  // crashing its Linux networking process. Cache and persistence assertions
  // remain identical; a real Safari device test is still needed for hard loss.
  const emulateOffline=process.env.BROWSER!=='webkit';
  stage='first offline cold start';
  down=true;
  const before=reads.get(prefix+entry)||0;
  if(emulateOffline)await context.setOffline(true);
  await page.close();
  console.log('Origin disconnected; cold start: '+process.env.BROWSER);
  const cold=await context.newPage();cold.on('pageerror',recordError);cold.on('dialog',d=>d.accept());
  await cold.goto(app);
  await cold.locator('#appHome').waitFor({state:'visible'});
  assert.equal(await cold.evaluate(()=>!!navigator.serviceWorker.controller),true);
  assert.equal(reads.get(prefix+entry)||0,before,'navigation must come from the cached shell');
  console.log('OK cold start from service worker with origin unavailable ('+(emulateOffline?'disconnected':'HTTP 503')+')');
  await cold.locator('#appNav button[data-screen="appWallet"]').click();
  try{
   await cold.locator('#allTickets .ticket-entry.state-won').waitFor();
  }catch(e){
   // Diagnostic metadata only; never dump ticket contents or result files.
   const diagnostics=await cold.evaluate(async k=>{
    const cache=await caches.open('lotoscan-preview-public-results-v1');
    const keys=await cache.keys();
    const response=await cache.match(new URL((document.documentElement.dataset.lotoscanRelease==='production'?'./':'../')+'resultados/selae-interfaz.json',location.href).href);
    return {online:navigator.onLine,hasWallet:!!localStorage.getItem(k),
     cachedFiles:keys.length,hasHistory:!!response,
     walletStates:[...document.querySelectorAll('#allTickets .ticket-entry')].map(e=>[...e.classList].filter(c=>c.startsWith('state-'))),
     sourceNotice:document.querySelector('#appSourceNotice')?.textContent};
   },storageKey).catch(error=>({diagnosticError:String(error)}));
   console.error('Cold wallet diagnostics',JSON.stringify(diagnostics),'page errors',errors);
   throw e;
  }
  assert.equal(await cold.evaluate(k=>localStorage.getItem(k),storageKey),snapshot);
  await cold.locator('#appSourceNotice').getByText(/últimos datos disponibles/).waitFor();
  await cold.locator('#appNav button[data-screen="appDraws"]').click();
  await cold.locator('#drawsLatestList').getByText('Euromillones',{exact:true}).waitFor();
  if(production){
   const headerGeometry=()=>cold.evaluate(()=>{
    const rect=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return [r.x,r.y,r.width,r.height]};
    return {header:rect('.app>header'),logo:rect('.app>header .brandmark'),brand:rect('.app>header .brand').slice(0,2),bg:getComputedStyle(document.body).backgroundColor,nav:getComputedStyle(document.getElementById('appNav')).backgroundColor};
   });
   const originalHeader=await headerGeometry();
   await cold.locator('#appNav button[data-screen="appArcade"]').click();
   const arcade=cold.frameLocator('#appArcadeFrame');
   await arcade.locator('#openBreak').waitFor({state:'visible'});
   await arcade.locator('#openSnake').waitFor({state:'visible'});
   await cold.locator('.app>header .subbrand').filter({hasText:/^ARCADE\.$/}).waitFor();
   assert.deepEqual(await headerGeometry(),originalHeader,'same header geometry and colors in Arcade');
   assert.equal(await arcade.locator('body').evaluate(b=>getComputedStyle(b).backgroundColor),originalHeader.bg);
   assert.equal(await arcade.locator('#arcadeMenu header').isVisible(),false,'no duplicate embedded header');
   await arcade.locator('#openSnake').click();
   await cold.locator('.app>header .brand').filter({hasText:/^LOTOSNAKE$/}).waitFor();
   assert.deepEqual(await headerGeometry(),originalHeader,'same logo and wordmark positions in game');
   await arcade.locator('#snakeView .backlink').click();
   await cold.locator('.app>header .brand').filter({hasText:/^LOTOSCAN$/}).waitFor();
   await arcade.locator('#openBreak').click();
   await cold.locator('.app>header .brand').filter({hasText:/^LOTOBREAK$/}).waitFor();
   assert.deepEqual(await headerGeometry(),originalHeader,'same logo and wordmark positions in Break');
   await cold.locator('#appNav button[data-screen="appWallet"]').click();
   await cold.locator('.app>header .brand').filter({hasText:/^LOTOSCAN$/}).waitFor();
   assert.deepEqual(await headerGeometry(),originalHeader,'original header restored');
   await cold.locator('#appWallet .wallet-balance-link').click();
   assert.equal(await cold.locator('#appNav button[data-screen="appWallet"]').getAttribute('aria-current'),'page');
  }else await cold.locator('#appNav button[data-screen="appBalance"]').click();
  await cold.locator('#appBalance button[data-period="all"]').click();
  try{
   await cold.locator('#balanceContent .balance-stat').first().getByText('1',{exact:true}).waitFor();
  }catch(e){
   console.error('Offline balance diagnostics',await cold.evaluate(()=>({screenVisible:!document.querySelector('#appBalance').hidden,period:document.querySelector('.balance-filters [aria-pressed="true"]')?.dataset.period,statCount:document.querySelectorAll('#balanceContent .balance-stat').length,firstValue:document.querySelector('#balanceContent .balance-stat strong')?.textContent,loading:document.querySelector('#balanceContent').textContent==='Calculando…'})),errors);
   throw e;
  }
  // Save a future ticket offline, keeping it pending rather than guessing a result.
  await cold.locator('#appNav button[data-screen="scanPanel"]').click();
  await cold.evaluate(r=>{if(!applyRecognizedQR({status:'review',receipt:r},revision))throw Error('fixture rejected');},{...receipt,drawDate:'2027-01-03',drawCode:null});
  await cold.locator('#receiptSummary').waitFor({state:'visible'});
  await cold.locator('#confirmSummary').click();
  await cold.locator('#resultPanel').waitFor({state:'visible'});
  assert.match(await cold.locator('#resultHeading').textContent(),/pendiente/i);
  // A known historical winner whose result was not downloaded yet must
  // also remain pending until the server publishes the missing draw.
  await cold.locator('#appNav button[data-screen="scanPanel"]').click();
  const lateReceipt={...receipt,drawDate:later.draw.date,drawCode:String(later.draw.id_sorteo).slice(-3),selections:[{main:later.result.numbers,extra:[]},{main:[1,2,3,4,5,6],extra:[]}],complements:{reintegro:later.result.reintegro}};
  await cold.evaluate(r=>{if(!applyRecognizedQR({status:'review',receipt:r},revision))throw Error('fixture rejected');},lateReceipt);
  await cold.locator('#receiptSummary').waitFor({state:'visible'});
  await cold.locator('#confirmSummary').click();
  await cold.locator('#resultPanel').waitFor({state:'visible'});
  assert.match(await cold.locator('#resultHeading').textContent(),/pendiente/i);
  const updated=await cold.evaluate(k=>localStorage.getItem(k),storageKey);
  assert.equal(JSON.parse(updated).records.length,3);
  assert.deepEqual(JSON.parse(updated).records[0],JSON.parse(snapshot).records[0]);
  stage='reconnect pending receipt';
  published=true;down=false;
  if(emulateOffline)await context.setOffline(false);
  else await cold.evaluate(()=>window.dispatchEvent(new Event('online')));
  await cold.locator('#appNav button[data-screen="appWallet"]').click();
  await cold.waitForFunction(()=>document.querySelectorAll('#allTickets .ticket-entry.state-won').length===2,{},{timeout:20000});
  assert.equal(await cold.locator('#allTickets .ticket-entry.state-pending').count(),1);
  await cold.waitForFunction(()=>document.querySelector('#appSourceNotice').hidden,{},{timeout:20000});
  assert.equal(await cold.evaluate(k=>localStorage.getItem(k),storageKey),updated);
  console.log('OK new public result resolved the existing pending receipt without rewriting tickets');
  stage='out-of-scope navigation';
  // Keep this uncontrolled page alive until the activation checks below.
  const outside=await context.newPage();
  await outside.goto(base+'/outside-test.html');
  assert.equal(await outside.title(),'Outside');
  assert.equal(await outside.evaluate(()=>!!navigator.serviceWorker.controller),false);
  stage='manual forms offline';
  // Test actual manual form controls for all ten games, not injected QR data.
  down=true;
  if(emulateOffline)await context.setOffline(true);
  const clickNumber=(selector,n)=>cold.locator(selector).getByRole('button',{name:String(n),exact:true}).click();
  const selectDate=async(prefix,weekday=null)=>{
   const trigger=prefix?prefix+'DateTrigger':'dateTrigger',calendar=prefix?prefix+'DrawCalendar':'drawCalendar';
   await cold.locator('#'+trigger).click();
   if(production&&['q','g'].includes(prefix)){
    const jornada=prefix==='q'?'29':'31';
    const choice=cold.locator('#'+calendar+' button[data-jornada="'+jornada+'"][data-season="2026-2027"][data-status="provisional"]');
    await choice.waitFor({state:'visible'});const date=await choice.getAttribute('data-date');
    assert.equal(date,'2026-12-12');await choice.click();
    assert.equal(await cold.locator('#'+prefix+'Jornada').inputValue(),jornada);
    assert.equal(await cold.locator('#'+prefix+'Season').inputValue(),'2026-2027');
    await cold.locator('#'+trigger).click();
    const selected=cold.locator('#'+calendar+' .sportsRoundList button.on[data-jornada="'+jornada+'"]');
    await selected.waitFor({state:'visible'});
    assert.deepEqual(await selected.locator('small').evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).color)),['rgb(255, 255, 255)','rgb(255, 255, 255)']);
    const unselected=cold.locator('#'+calendar+' .sportsRoundList button[data-jornada]:not(.on) small');
    assert.ok(await unselected.count()>0);
    assert.ok((await unselected.evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).color))).every(color=>color==='rgb(113, 121, 106)'));
    await selected.click();
    return date;
   }
   await cold.locator('#'+calendar).getByRole('button',{name:'Mes siguiente'}).click();
   const day=await cold.locator('#'+calendar+' button[data-date]:not([disabled])').evaluateAll((buttons,weekday)=>buttons.find(b=>weekday===null||new Date(b.dataset.date+'T00:00:00Z').getUTCDay()===weekday)?.dataset.date,weekday);
   assert.ok(day,'no selectable date for '+prefix);
   await cold.locator('#'+calendar+' button[data-date="'+day+'"]').click();
   return day;
  };
  const rows=async(numbers)=>{for(const n of numbers)await clickNumber('#mainGrid',n);};
  const scenarios=[
   {id:'manualBono',game:'bonoloto',fill:async()=>{await rows([1,2,3,4,5,6]);await cold.locator('#bets').getByRole('button',{name:'Apuesta 2',exact:true}).click();await rows([7,8,9,10,11,12]);await clickNumber('#refundGrid',3);}},
   {id:'manualPrimitiva',game:'primitiva',fill:async()=>{await rows([1,2,3,4,5,6]);await clickNumber('#refundGrid',3);}},
   {id:'manualEmil',game:'euromillones',fill:async()=>{await rows([1,2,3,4,5]);await clickNumber('#extraGrid',1);await clickNumber('#extraGrid',2);await cold.locator('#million').fill('ABC12345');}},
   {id:'manualDreams',game:'eurodreams',fill:async()=>{await rows([1,2,3,4,5,6]);await clickNumber('#extraGrid',1);}},
   {id:'manualGordo',game:'gordo',fill:async()=>{await rows([1,2,3,4,5]);await clickNumber('#extraGrid',0);}},
   {id:'manualLototurf',game:'lototurf',fill:async()=>{await rows([1,2,3,4,5,6]);await clickNumber('#extraGrid',2);await clickNumber('#refundGrid',3);}},
   {id:'manualQuiniela',game:'quiniela',prefix:'q',fill:async()=>{
    for(let i=0;i<14;i++)await cold.locator('#qMatches > .row').nth(i).getByRole('button',{name:'1',exact:true}).click();
    await cold.locator('#qTabs').getByRole('button',{name:'Apuesta 2',exact:true}).click();
    for(let i=0;i<14;i++)await cold.locator('#qMatches > .row').nth(i).getByRole('button',{name:'X',exact:true}).click();
    for(let i=0;i<2;i++)await cold.locator('#qPleno > .row').nth(i).getByRole('button',{name:'0',exact:true}).click();
   }},
   {id:'manualQuinigol',game:'quinigol',prefix:'g',fill:async()=>{
    for(let i=0;i<6;i++)for(let j=0;j<2;j++)await cold.locator('#gMatches > .gMatch').nth(i).locator('.gGrid').nth(j).getByRole('button',{name:'0',exact:true}).click();
   }},
   {id:'manualQuintuple',game:'quintuple',prefix:'p',fill:async()=>{
    for(let i=0;i<6;i++)await cold.locator('#pRows > .pRace').nth(i).getByRole('button',{name:String(i+1),exact:true}).click();
   }},
   {id:'manualNational',game:'loteria_nacional',prefix:'n',weekday:4,fill:async()=>{
    await cold.locator('#nNumber').fill('01234');await cold.locator('#nSeries').fill('1');await clickNumber('#nFractions',1);
   }}
  ];
  const manualDates={};
  for(const s of scenarios){
   console.log('Manual offline form: '+s.game);
   await cold.locator('#appNav button[data-screen="scanPanel"]').click();
   await cold.locator('#openManual').click();
   await cold.locator('#'+s.id).click();
   await s.fill();
   manualDates[s.game]=await selectDate(s.prefix||'',s.weekday??null);
   await cold.locator('#'+(s.prefix?s.prefix+'Confirm':'confirm')).click();
   await cold.locator('#receiptSummary').waitFor({state:'visible'});
   assert.equal(await cold.locator('#summaryOrigin').textContent(),'RESGUARDO INTRODUCIDO');
   await cold.locator('#confirmSummary').click();
   await cold.locator('#resultPanel').waitFor({state:'visible'});
   assert.match(await cold.locator('#resultHeading').textContent(),/pendiente/i,s.game);
  }
  const manualSnapshot=await cold.evaluate(k=>localStorage.getItem(k),storageKey);
  const manualWallet=JSON.parse(manualSnapshot),priorWallet=JSON.parse(updated);
  assert.equal(manualWallet.records.length,priorWallet.records.length+10);
  assert.deepEqual(manualWallet.records.slice(0,priorWallet.records.length),priorWallet.records);
  const added=manualWallet.records.slice(priorWallet.records.length);
  assert.equal(new Set(added.map(x=>x.receipt.game)).size,10);
  for(const record of added){
   const r=record.receipt;assert.equal(r.drawDate,manualDates[r.game]);
   if(production&&['quiniela','quinigol'].includes(r.game)){
    assert.equal(r.jornada,r.game==='quiniela'?'29':'31');assert.equal(r.season,'2026-2027');
    assert.equal(r.evidence.jornada.source,'manual');
   }
  }
  await cold.close();
  const manualCold=await context.newPage();manualCold.on('pageerror',recordError);
  await manualCold.goto(app);
  await manualCold.locator('#appHome').waitFor({state:'visible'});
  assert.equal(await manualCold.evaluate(k=>localStorage.getItem(k),storageKey),manualSnapshot);
  console.log('OK all ten manual forms saved offline and survived reopening');
  stage='backup export and import';
  // Export using the real button. Transfer the downloaded file to a clean
  // browser context (a different device), with no pre-existing wallet.
  down=false;if(emulateOffline)await context.setOffline(false);
  if(production){
   stage='personal notification targets';
   const {createHash}=require('node:crypto');
   const target=id=>createHash('sha256').update('lotoscan-notification-target-v1:'+id).digest('hex').slice(0,32);
   const one=target(added[0].id),two=target(added[1].id),missing=target('missing-ci-ticket');
   const notified=await context.newPage();notified.on('pageerror',recordError);
   try{
    await notified.goto(app+'#notified='+one);
    await notified.locator('#resultPanel').waitFor({state:'visible',timeout:60000});
    assert.equal(await notified.evaluate(()=>location.hash),'');
    await notified.evaluate(value=>{location.hash='notified='+value;},one+','+two);
    await notified.locator('#appWallet').waitFor({state:'visible'});
    await notified.waitForFunction(()=>document.querySelectorAll('#allTickets .ticket-entry').length===2);
    assert.equal(await notified.getByText('Boletos de esta notificación',{exact:true}).isVisible(),true);
    await notified.locator('#allTickets button.ticket').first().evaluate(b=>b.click());
    await notified.locator('#resultPanel').waitFor({state:'visible',timeout:60000});
    await notified.locator('#resultBack').evaluate(b=>b.click());
    await notified.locator('#appWallet').waitFor({state:'visible'});
    await notified.waitForFunction(()=>document.querySelectorAll('#allTickets .ticket-entry').length===2);
    assert.equal(await notified.getByText('Boletos de esta notificación',{exact:true}).isVisible(),true);
    await notified.locator('#allTickets button.ticket').last().evaluate(b=>b.click());
    await notified.locator('#resultPanel').waitFor({state:'visible',timeout:60000});
    await notified.locator('#appResultWallet').evaluate(b=>b.click());
    await notified.waitForFunction(()=>document.querySelectorAll('#allTickets .ticket-entry').length===2);
    await notified.getByRole('button',{name:'Ver todos mis boletos'}).evaluate(b=>b.click());
    await notified.waitForFunction(n=>document.querySelectorAll('#allTickets .ticket-entry').length===n,manualWallet.records.length);
    await notified.evaluate(value=>{location.hash='notified='+value;},missing);
    await notified.locator('#appNotice').getByText(/ya no están disponibles/).waitFor({timeout:60000});
    assert.equal(await notified.evaluate(k=>localStorage.getItem(k),storageKey),manualSnapshot);
    console.log('OK personal notification cold detail, grouped local filter, missing target and immutable wallet');
   }finally{await notified.close();}
  }
  stage='backup export and import';
  await manualCold.locator('#appNav button[data-screen="appWallet"]').click();
  const downloadEvent=manualCold.waitForEvent('download');
  await manualCold.locator('#appExport').click();
  const download=await downloadEvent,downloadPath=await download.path();
  const backup=JSON.parse(fs.readFileSync(downloadPath,'utf8'));
  assert.equal(backup.format,'lotoscan-integration-backup');
  assert.deepEqual(backup.wallet,manualWallet);
  const target=await browser.newContext({viewport:{width:414,height:896},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  try{
   const restored=await target.newPage();restored.on('pageerror',recordError);restored.on('dialog',d=>d.accept());
   await restored.goto(app);await restored.locator('#appHome').waitFor({state:'visible'});
   await restored.waitForFunction(()=>!!navigator.serviceWorker.controller);
   assert.equal(await restored.evaluate(k=>localStorage.getItem(k),storageKey),null);
   await restored.locator('#appNav button[data-screen="appWallet"]').click();
   // Seed a subset via the same import UI, then merge the full backup offline.
   const put=async(raw)=>restored.locator('#appImportFile').setInputFiles({name:'lotoscan-prueba.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(raw))});
   await put({...backup,wallet:{...backup.wallet,records:backup.wallet.records.slice(0,1)}});
   await restored.locator('#appNotice').getByText(/Copia importada: 1 añadidos/).waitFor();
   down=true;if(emulateOffline)await target.setOffline(true);
   await put(backup);
   await restored.locator('#appNotice').getByText(/Copia importada: 12 añadidos/).waitFor({timeout:90000});
   const restoredRaw=await restored.evaluate(k=>localStorage.getItem(k),storageKey);
   assert.deepEqual(JSON.parse(restoredRaw),manualWallet);
   await put(backup);
   await restored.locator('#appNotice').getByText(/La copia ya está en tu cartera/).waitFor({timeout:90000});
   assert.equal(await restored.evaluate(k=>localStorage.getItem(k),storageKey),restoredRaw);
   // A valid but conflicting version of the same ID must be rejected.
   const conflict=JSON.parse(JSON.stringify(backup));
   conflict.wallet.records[0].createdAt='2020-01-01T00:00:00.000Z';
   await put(conflict);
   await restored.locator('#appNotice').getByText(/mismo identificador y datos diferentes/).waitFor();
   assert.equal(await restored.evaluate(k=>localStorage.getItem(k),storageKey),restoredRaw);
   await put({format:'lotoscan-integration-backup',version:999});
   await restored.locator('#appNotice').getByText(/Copia no compatible/).waitFor();
   assert.equal(await restored.evaluate(k=>localStorage.getItem(k),storageKey),restoredRaw);
   await restored.reload();await restored.locator('#appHome').waitFor({state:'visible'});
   assert.equal(await restored.evaluate(k=>localStorage.getItem(k),storageKey),restoredRaw);
   console.log('OK backup download, independent-device offline merge, duplicate and conflict protection');
  }finally{await target.close();down=false;}
  stage='service worker update';
  // Simulate publishing a new version while an old document is open.
  // The actual worker installs the new shell atomically, without skipWaiting.
  down=false;if(emulateOffline)await context.setOffline(false);
  await manualCold.waitForFunction(()=>!!navigator.serviceWorker.controller);
  assert.equal(await manualCold.locator('meta[name="lotoscan-ci-release"]').count(),0);
  upgrade=true;
  await manualCold.evaluate(async()=>{const r=await navigator.serviceWorker.ready;await r.update();});
  await manualCold.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration())?.waiting,{},{timeout:30000});
  const old=await manualCold.evaluate(async()=>({
   html:(await (await fetch('./index.html')).text()).includes('name="lotoscan-ci-release"'),
   script:(await (await fetch((document.documentElement.dataset.lotoscanRelease==='production'?'./':'../')+'integration/app-shell.js')).text()).includes('__lotoscanCiRelease'),
   keys:await caches.keys()
  }));
  assert.equal(old.html,false);assert.equal(old.script,false);
  assert.ok(old.keys.includes(shellPrefix+shellVersion));
  assert.ok(old.keys.includes(shellPrefix+nextVersion));
  assert.equal(await manualCold.evaluate(k=>localStorage.getItem(k),storageKey),manualSnapshot);
  if(production){
   stage='explicit update controls';
   await manualCold.locator('#appNav button[data-screen="appHome"]').click();
   await manualCold.locator('#pwaUpdate').waitFor({state:'visible'});
   await manualCold.locator('#appNav button[data-screen="scanPanel"]').click();
   assert.equal(await manualCold.locator('#pwaUpdate').isVisible(),false);
   assert.equal(await manualCold.locator('meta[name="lotoscan-ci-release"]').count(),0);
   await manualCold.locator('#appNav button[data-screen="appHome"]').click();
   await manualCold.locator('#pwaUpdate').waitFor({state:'visible'});
   const other=await context.newPage();
   try{
    await other.goto(app);
    await other.locator('#pwaUpdate').waitFor({state:'visible'});
    await other.locator('#pwaUpdateLater').click();
    assert.equal(await other.locator('#pwaUpdate').isVisible(),false);
    assert.equal(await other.locator('meta[name="lotoscan-ci-release"]').count(),0);
    await manualCold.locator('#pwaUpdateNow').click();
    await manualCold.locator('#pwaUpdateMessage').getByText(/Cierra las otras ventanas/).waitFor();
    assert.equal(await manualCold.locator('#pwaUpdateProgress').isVisible(),false);
    assert.equal(await manualCold.locator('meta[name="lotoscan-ci-release"]').count(),0);
    assert.equal(await other.locator('meta[name="lotoscan-ci-release"]').count(),0);
   }finally{await other.close();}
   await manualCold.locator('#pwaUpdateNow').click();
   await manualCold.locator('meta[name="lotoscan-ci-release"]').waitFor({state:'attached',timeout:30000});
   assert.equal(await manualCold.evaluate(()=>globalThis.__lotoscanCiRelease),'next');
   assert.equal(await manualCold.evaluate(k=>localStorage.getItem(k),storageKey),manualSnapshot);
   assert.equal(await manualCold.locator('#pwaUpdate').isVisible(),false);
   console.log('OK update notice, postpone, scanner exclusion, multi-window protection and explicit activation with preserved wallet');
  }
  await manualCold.close();
  // Wait from the existing *uncontrolled* outside page, so opening the
  // next app document cannot race the activation or keep the old worker alive.
  const checkActivatedShell=async ({app,version,shellPrefix,production})=>{
   const r=await navigator.serviceWorker.getRegistration(app);
   const keys=await caches.keys(),name=shellPrefix+version;
   if(r?.active?.state!=='activated'||r.waiting||r.installing||!keys.includes(name)||keys.filter(k=>k.startsWith(shellPrefix)).length!==1)return false;
   const c=await caches.open(name);
   const html=await c.match(new URL('index.html',app).href);
   const script=await c.match(new URL((production?'./':'../')+'integration/app-shell.js',app).href);
   if(!html||!script)return false;
   return (await html.text()).includes('name="lotoscan-ci-release"')&&(await script.text()).includes('__lotoscanCiRelease');
  };
  try{
   // Node-side polling avoids Playwright's in-page waitForFunction wrapper
   // racing a ServiceWorkerRegistration state change with CacheStorage reads.
   // Require three consecutive complete observations before opening the app.
   const args={app,version:nextVersion,shellPrefix,production};
   const deadline=Date.now()+30000;let consecutive=0;
   while(Date.now()<deadline&&consecutive<3){
    const ready=await outside.evaluate(checkActivatedShell,args);
    consecutive=ready?consecutive+1:0;
    if(consecutive<3)await new Promise(resolve=>setTimeout(resolve,250));
   }
   assert.equal(consecutive,3,'Updated shell must be complete and stable');
  }catch(e){
   console.error('Activated shell diagnostics',await outside.evaluate(async ({app,shellPrefix})=>{
    const r=await navigator.serviceWorker.getRegistration(app),keys=await caches.keys();
    return {active:r?.active?.state,waiting:r?.waiting?.state,installing:r?.installing?.state,caches:await Promise.all(keys.filter(k=>k.startsWith(shellPrefix)).map(async k=>({name:k,files:(await (await caches.open(k)).keys()).map(q=>q.url)})))};
   },{app,shellPrefix}).catch(e=>({error:String(e)})));
   throw e;
  }
  await outside.close();
  // The next real document and its subsequent offline reopen must both use
  // the new HTML and JavaScript; those independent assertions remain below.
  const upgraded=await context.newPage();upgraded.on('pageerror',recordError);
  await upgraded.goto(app);
  await upgraded.locator('#appHome').waitFor({state:'visible'});
  assert.equal(await upgraded.locator('meta[name="lotoscan-ci-release"]').getAttribute('content'),'next');
  assert.equal(await upgraded.evaluate(()=>globalThis.__lotoscanCiRelease),'next');
  assert.equal(await upgraded.evaluate(k=>localStorage.getItem(k),storageKey),manualSnapshot);
  await upgraded.locator('#appNav button[data-screen="appWallet"]').click();
  await upgraded.locator('#allTickets .ticket-entry.state-won').first().waitFor({timeout:60000});
  assert.equal(await upgraded.locator('#allTickets .ticket-entry.state-won').count(),2);
  stage='final offline reopen';
  // A fresh start without internet after the upgrade must also retain all tickets and results.
  down=true;if(emulateOffline)await context.setOffline(true);
  await upgraded.close();
  const finalPage=await context.newPage();finalPage.on('pageerror',recordError);
  await finalPage.goto(app);
  await finalPage.locator('#appHome').waitFor({state:'visible'});
  assert.equal(await finalPage.evaluate(()=>globalThis.__lotoscanCiRelease),'next');
  assert.equal(await finalPage.evaluate(k=>localStorage.getItem(k),storageKey),manualSnapshot);
  await finalPage.locator('#appNav button[data-screen="appWallet"]').click();
  await finalPage.locator('#allTickets .ticket-entry.state-won').first().waitFor({timeout:60000});
  assert.equal(await finalPage.locator('#allTickets .ticket-entry.state-won').count(),2);
  assert.equal(await finalPage.locator('#allTickets .ticket-entry').count(),manualWallet.records.length);
  console.log('OK atomic shell update, wallet unchanged, official results retained after offline reopening');
  stage='original wallet recovery';
  assert.equal(await finalPage.locator('#appLegacyRecovery').isVisible(),false);
  const oldKey='lotoscan_tickets_v010';
  const original={id:37,game:'bonoloto',date:draw.draw.date,number:draw.result.numbers.join(' '),entries:[draw.result.numbers.join(' '),'01 02 03 04 05 06'],extra:String(draw.result.reintegro),price:1};
  const legacy=[original,{...original},{...original,id:38,modality:'multiple'}];
  const originalRaw=JSON.stringify(legacy);
  await finalPage.evaluate(({key,value})=>localStorage.setItem(key,value),{key:oldKey,value:originalRaw});
  await finalPage.reload();
  await finalPage.locator('#appHome').waitFor({state:'visible'});
  assert.equal(await finalPage.evaluate(k=>localStorage.getItem(k),storageKey),manualSnapshot,'Modern wallet must survive reload before original wallet recovery');
  assert.equal(await finalPage.evaluate(k=>localStorage.getItem(k),oldKey),originalRaw,'Original wallet must survive reload');
  await finalPage.locator('#appNav button[data-screen="appWallet"]').click();
  await finalPage.locator('#appRecoverLegacy').waitFor({state:'visible'});
  finalPage.on('dialog',d=>d.accept());
  // Match the existing WebKit fixed-tab workaround: invoke the actual bound
  // button handler instead of a potentially misplaced synthetic mobile tap.
  // Keep the real confirmation dialog and all post-write persistence checks.
  await finalPage.locator('#appRecoverLegacy').evaluate(b=>{b.click();});
  try{
   await finalPage.locator('#appNotice').getByText(/Boletos anteriores recuperados: 3/).waitFor({timeout:90000});
  }catch(e){
   console.error('Legacy recovery diagnostic',await finalPage.evaluate(()=>({notice:document.getElementById('appNotice').textContent,legacyPresent:localStorage.getItem('lotoscan_tickets_v010')!==null,walletPresent:localStorage.getItem('lotoscan_integration_wallet_v1')!==null,visibility:document.visibilityState})).catch(e=>({error:String(e)})));
   throw e;
  }
  const combinedRaw=await finalPage.evaluate(k=>localStorage.getItem(k),storageKey);
  assert.ok(combinedRaw!==null,'Storage disappeared after recovery; this must block publication');
  const combined=JSON.parse(combinedRaw);
  assert.deepEqual(combined.records.slice(0,manualWallet.records.length),manualWallet.records);
  const recovered=combined.records.slice(manualWallet.records.length);
  assert.equal(recovered.length,3);
  assert.ok(recovered.every(r=>r.kind==='legacy'));
  assert.deepEqual(recovered.map(r=>r.original),legacy);
  assert.equal(await finalPage.evaluate(k=>localStorage.getItem(k),oldKey),originalRaw);
  await finalPage.locator('#appRecoverLegacy').evaluate(b=>{b.click();});
  await finalPage.locator('#appNotice').getByText(/ya están en tu cartera/).waitFor({timeout:90000});
  assert.equal(await finalPage.evaluate(k=>localStorage.getItem(k),storageKey),combinedRaw);
  const broken='{"incomplete":true}';
  await finalPage.evaluate(({key,value})=>localStorage.setItem(key,value),{key:oldKey,value:broken});
  await finalPage.locator('#appRecoverLegacy').evaluate(b=>{b.click();});
  await finalPage.locator('#appNotice').getByText(/No se han recuperado los boletos/).waitFor();
  assert.equal(await finalPage.evaluate(k=>localStorage.getItem(k),storageKey),combinedRaw);
  assert.equal(await finalPage.evaluate(k=>localStorage.getItem(k),oldKey),broken);
  console.log('OK original wallet recovery preserves old and modern data, intentional repetitions and rejects invalid data');
  assert.deepEqual(errors,[]);
  console.log('OK '+process.env.BROWSER+': shell offline, exact icons, results retained, pending save, reconnection and scope isolation');
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e);process.exitCode=1;});
