'use strict';
const {chromium,webkit}=require('playwright');
const browserType=process.env.BROWSER==='webkit'?webkit:chromium;
const assert=require('node:assert/strict');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
(async()=>{
 const root=process.cwd();
 const server=http.createServer((req,res)=>{
  const p=path.resolve(root,'.'+new URL(req.url,'http://127.0.0.1').pathname);
  if(!p.startsWith(root+path.sep)){res.writeHead(403);return res.end();}
  fs.readFile(p,(err,data)=>{if(err){res.writeHead(404);return res.end();}res.setHeader('content-type',p.endsWith('.html')?'text/html':p.endsWith('.js')?'text/javascript':p.endsWith('.json')?'application/json':'application/octet-stream');res.end(data);});
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await browserType.launch({headless:true});
  const page=await browser.newPage({viewport:{width:414,height:896},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.route('**/*',route=>route.request().url().startsWith('http://127.0.0.1:')?route.continue():route.abort());
  await page.goto('http://127.0.0.1:'+server.address().port+'/integracion-app/index.html');
  await page.locator('#appHome').waitFor({state:'visible'});
  assert.match(await page.locator('#appHome h1').textContent(),/La suerte,más cerca\./);
  assert.equal(await page.locator('#appHome .hero h2').textContent(),'¿Tienes un boleto?');
  assert.deepEqual(await page.locator('#appNav button b').allTextContents(),['⌂','⌗','▤','◷','▥']);
  assert.equal(await page.locator('#homeGameGrid .gameicon').count(),4);
  const verifyTab=async id=>{
   const active=page.locator('#appNav button[aria-current="page"]');
   assert.equal(await active.count(),1);
   assert.equal(await active.getAttribute('data-screen'),id);
   assert.equal(await active.evaluate(x=>getComputedStyle(x).color),'rgb(82, 97, 72)');
   assert.equal(await active.locator('b').evaluate(x=>getComputedStyle(x).backgroundColor),'rgb(101, 113, 92)');
   assert.equal(await active.locator('b').evaluate(x=>getComputedStyle(x).borderRadius),'8px');
   assert.equal(await page.locator('#appNav button:not([aria-current]) b').evaluateAll(xs=>xs.every(x=>getComputedStyle(x).backgroundColor==='rgba(0, 0, 0, 0)')),true);
  };
  await verifyTab('appHome');
  for(const id of ['appWallet','appDraws','appBalance','scanPanel','appHome']){
   await page.locator('#appNav button[data-screen="'+id+'"]').click();
   await page.locator('#'+id).waitFor({state:'visible'});
   await verifyTab(id);
   if(['appWallet','appDraws','appBalance'].includes(id))assert.equal(await page.locator('#'+id+' > button.back').count(),0);
  }
  assert.equal(await page.locator('#gameFormsBack').count(),1);
  console.log('OK navegación principal: pestaña activa visible y sin retorno redundante');
  await page.evaluate(()=>localStorage.setItem('lotoscan_tickets_v010','[{"id":"sentinel","game":"bonoloto","date":"2026-11-08"}]'));
  await page.locator('#homeGameGrid button').filter({hasText:'Lotería Nacional'}).click();
  await page.locator('#nNumber').fill('53683');
  await page.locator('#nDate').fill('2026-12-03');
  await page.locator('#nPrice').fill('3');
  await page.locator('#nFractions button').filter({hasText:/^1$/}).click();
  await page.locator('#nConfirm').click();
  await page.locator('#confirmSummary').click();
  await page.locator('#resultPanel').waitFor({state:'visible'});
  assert.equal(await page.locator('#resultHeading').textContent(),'Premiado');
  let records=await page.evaluate(()=>JSON.parse(localStorage.getItem('lotoscan_integration_wallet_v1')).records);
  assert.equal(records.length,1);const id=records[0].id;
  await page.locator('#appResultWallet').click();
  await page.locator('#allTickets button').first().click();
  await page.locator('#resultPanel').waitFor({state:'visible'});
  await page.locator('#resultEdit').click();
  await page.locator('#nDate').fill('2027-01-02');
  await page.locator('#nConfirm').click();
  await page.locator('#confirmSummary').click();
  await page.locator('#resultPanel').waitFor({state:'visible'});
  assert.match(await page.locator('#resultHeading').textContent(),/pendiente/i);
  assert.equal(await page.locator('#resultWinning').isVisible(),false);
  records=await page.evaluate(()=>JSON.parse(localStorage.getItem('lotoscan_integration_wallet_v1')).records);
  assert.equal(records.length,1);assert.equal(records[0].id,id);assert.equal(records[0].receipt.drawDate,'2027-01-02');
  await page.reload();await page.locator('#appHome').waitFor({state:'visible'});
  await page.locator('#homeTickets .ticket').waitFor({state:'visible'});
  await page.locator('#appNav button[data-screen="appBalance"]').click();
  await page.locator('#appBalance button[data-period="all"]').click();
  await page.locator('#balanceContent .balance-stat').first().getByText('1',{exact:true}).waitFor();
  await page.locator('#appNav button[data-screen="appDraws"]').click();
  await page.locator('#drawsLatestList').getByText('Euromillones',{exact:true}).waitFor();
  const lotu=page.locator('.draws-card[data-game="LOTU"]');
  assert.match(await lotu.textContent(),/29\/11\/2026/);
  assert.deepEqual(await lotu.locator('.draws-ball').allTextContents(),['01','02','04','10','22','29']);
  assert.match(await lotu.textContent(),/Caballo ganador:\s*05/);
  assert.match(await lotu.textContent(),/Reintegro:\s*3/);
  // An unrelated issue or inconsistent raw C/R must still exclude the row.
  await page.evaluate(()=>{OFFICIAL_DRAWS_UI.LOTU['2026-11-29'].issues.push('test_other_issue');});
  await page.locator('#appNav button[data-screen="appDraws"]').click();
  await page.locator('.draws-card[data-game="LOTU"] .draws-date').waitFor();
  assert.notEqual(await page.locator('.draws-card[data-game="LOTU"] .draws-date').textContent(),'29/11/2026');
  await page.evaluate(()=>{OFFICIAL_DRAWS_UI.LOTU['2026-11-29'].issues.pop();});
  console.log('OK Lototurf: resultado publicado, C/R corroborados y otros avisos no ignorados');
  assert.equal(await page.evaluate(()=>localStorage.getItem('lotoscan_tickets_v010')),'[{"id":"sentinel","game":"bonoloto","date":"2026-11-08"}]');

  // Synthetic decoded receipts exercise the complete UI bridge after recognition,
  // not camera decoding. No real codes or ticket images are used.
  const games=JSON.parse(fs.readFileSync('resultados/selae-interfaz.json','utf8')).games;
  const draw=(code,date)=>games[code][date],select=(main,extra=[])=>({main,extra});
  const base=(game,d)=>({game,drawDate:d.draw.date,drawCode:String(d.draw.id_sorteo).slice(-3),drawCount:1,subscription:0,modality:'simple',amountCents:null,complements:{},evidence:{}});
  const em=draw('EMIL','2026-11-10'),bo=draw('BONO','2026-11-08'),pr=draw('LAPR','2026-11-09'),go=draw('ELGR','2026-11-08'),ed=draw('EDMS','2026-11-09'),qu=draw('LAQU','2026-11-08'),qg=draw('QGOL','2026-11-08'),lo=draw('LOTU','2026-11-08'),qp=draw('QUPL','2026-11-08');
  const more=(a,max)=>Array.from({length:max},(_,i)=>i+1).find(n=>!a.includes(n));
  const qbase={...base('quiniela',qu),modality:'several',columns:[qu.result.quiniela_signs,Array(14).fill('1')],pleno:[...qu.result.pleno_15],elige:null,marked:[],conditions:{},jornada:qu.draw.jornada,season:qu.draw.temporada};
  const gbase={...base('quinigol',qg),columns:[qg.result.quinigol_scores.map(x=>[x])],jornada:qg.draw.jornada,season:qg.draw.temporada};
  const specialDream=draw('EDMS','2026-12-03');
  const fixtures=[
   {...base('eurodreams',specialDream),selections:[select(specialDream.result.numbers,[specialDream.result.dream])],combinationCount:1},
   {...base('euromillones',em),selections:[select(em.result.numbers,em.result.stars)],complements:{elMillon:em.result.millon.combinacion}},
   {...base('euromillones',em),modality:'multiple',selections:[select([...em.result.numbers,more(em.result.numbers,50)].sort((a,b)=>a-b),em.result.stars)],complements:{elMillon:Array.from({length:6},(_,i)=>'ZZZ'+String(10000+i))}},
   {...base('bonoloto',bo),modality:'several',selections:[select(bo.result.numbers),select([1,2,3,4,5,6])],complements:{reintegro:bo.result.reintegro}},
   {...base('bonoloto',bo),modality:'multiple',multipleSize:7,selections:[select([...bo.result.numbers,more(bo.result.numbers,49)].sort((a,b)=>a-b))],complements:{reintegro:bo.result.reintegro}},
   {...base('primitiva',pr),modality:'several',selections:[select([...pr.result.numbers.slice(0,5),pr.result.complementary].sort((a,b)=>a-b)),select([1,2,3,4,5,6])],combinationCount:2,complements:{reintegro:pr.result.reintegro,joker:null}},
   {...base('primitiva',pr),subscription:1,drawCount:3,selections:[select(pr.result.numbers)],combinationCount:1,complements:{reintegro:pr.result.reintegro,joker:String(pr.result.joker.combinacion).padStart(7,'0')}},
   {...base('gordo',go),selections:[select(go.result.numbers,[(go.result.key_number+1)%10])],combinationCount:1},
   {...base('eurodreams',ed),selections:[select(ed.result.numbers,[ed.result.dream%5+1])],combinationCount:1},
   qbase,
   {...qbase,modality:'reduced',columns:[Array.from({length:14},(_,i)=>i<4?'1X2':qu.result.quiniela_signs[i])],marked:[1,2,3,4]},
   {...qbase,modality:'conditioned',columns:[Array.from({length:14},(_,i)=>i<2?'1X2':qu.result.quiniela_signs[i])],marked:[1,2],conditions:{V:[1,2]}},
   gbase,
   {...gbase,modality:'teams',columns:[gbase.columns[0].map((x,i)=>i===0?['00','01','10','11']:x)]},
   {...gbase,modality:'scores',columns:[gbase.columns[0].map((x,i)=>i===0?['00','11']:x)]},
   {...base('lototurf',lo),selections:[select(lo.result.numbers,[lo.result.complementary])],combinationCount:1,complements:{reintegro:lo.result.reintegro}},
   {...base('quintuple',qp),picks:[...qp.result.races,qp.result.second_fifth_race].map(x=>[x])},
   {game:'loteria_nacional',drawDate:'2026-12-03',drawCode:'097',productId:null,drawCount:1,subscription:0,number:'53683',fractionCount:2,series:null,fractions:[1,2],amountCents:null,selections:[],complements:{},evidence:{}}
  ];
  // Multi-bet preview: a winning second row must be visible first, without changing stored order.
  const secondBono={...base('bonoloto',bo),modality:'several',selections:[select([1,3,4,5,6,7]),select([...bo.result.numbers.slice(0,5),1].sort((a,b)=>a-b)),select([1,3,4,5,6,8]),select([1,3,4,5,6,9]),select([1,3,4,5,6,11]),select([1,3,4,5,6,12])],complements:{reintegro:(bo.result.reintegro+1)%10}};
  await page.locator('#appNav button[data-screen="scanPanel"]').click();
  await page.evaluate(r=>{if(!applyRecognizedQR({status:'review',receipt:r},revision))throw Error('preview fixture rejected');},secondBono);
  await page.locator('#receiptSummary').waitFor({state:'visible'});
  await page.locator('#confirmSummary').click();
  await page.locator('#resultPanel').waitFor({state:'visible'});
  await page.locator('#appResultWallet').click();
  const winner=page.locator('#allTickets .ticket').filter({hasText:'BONOLOTO'}).first();
  await winner.waitFor();
  assert.match(await winner.locator('.ticket-preview-row').first().textContent(),/Apuesta 2 · Premiada/);
  assert.equal(await winner.locator('.ticket-preview-row').count(),2);
  assert.match(await winner.locator('.ticket-preview-more').textContent(),/\+ 4 apuestas más/);
  const savedPreview=await page.evaluate(()=>JSON.parse(localStorage.getItem('lotoscan_integration_wallet_v1')).records.at(-1));
  assert.deepEqual(savedPreview.receipt.selections[0].main,secondBono.selections[0].main);
  await page.locator('#appNav button[data-screen="appHome"]').click();
  await page.locator('#homeTickets .ticket-preview-row.is-prized').first().waitFor();
  console.log('OK resumen de apuestas: premiada primero, máximo dos, Inicio/Boletos y orden persistido');
  const refundOnly={...secondBono,selections:[select([1,3,4,5,6,7]),select([1,3,4,5,6,8])],complements:{reintegro:bo.result.reintegro}};
  await page.locator('#appNav button[data-screen="scanPanel"]').click();
  await page.evaluate(r=>{if(!applyRecognizedQR({status:'review',receipt:r},revision))throw Error('refund fixture rejected');},refundOnly);
  await page.locator('#receiptSummary').waitFor({state:'visible'});
  await page.locator('#confirmSummary').click();
  await page.locator('#resultPanel').waitFor({state:'visible'});
  await page.locator('#appResultWallet').click();
  const refund=page.locator('#allTickets .ticket').filter({hasText:'Premio adicional: Reintegro'});
  await refund.waitFor();
  assert.equal(await refund.locator('.ticket-preview-row').count(),2);
  assert.equal(await refund.locator('.ticket-preview-row.is-prized').count(),0);
  assert.equal(await refund.locator('.ticket-preview-more').count(),0);
  console.log('OK reintegro común: dos apuestas sin falsa atribución');

  const store=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('lotoscan_integration_wallet_v1')).records);
  const editButton={quiniela:'qConfirm',quinigol:'gConfirm',quintuple:'pConfirm',loteria_nacional:'nConfirm'};
  const compareFields=['game','drawDate','drawCode','modality','selections','complements','columns','pleno','elige','marked','conditions','picks','number','series','fractions','fractionCount','drawCount','subscription','combinationCount','multipleSize'];
  for(const fixture of fixtures){
   console.log('Testing '+fixture.game+' '+fixture.modality);
   await page.locator('#appNav button[data-screen="scanPanel"]').click();
   await page.evaluate(r=>{if(!applyRecognizedQR({status:'review',receipt:r},revision))throw Error('recognition bridge rejected');},fixture);
   await page.locator('#receiptSummary').waitFor({state:'visible'});
   const previousCount=(await store()).length;
   await page.locator('#confirmSummary').click();
   await page.locator('#resultPanel').waitFor({state:'visible'});
   let saved=await store();assert.equal(saved.length,previousCount+1,fixture.game);const record=saved.at(-1),first=record.receipt;
   const displayed=await page.locator('#resultHeading').textContent();
   // All ten games use the official combination card before the monetary breakdown.
   const winning=page.locator('#resultWinning');
   assert.equal(await winning.isVisible(),true,fixture.game+' winning card');
   assert.equal(await page.locator('#winningHeading').textContent(),fixture.game==='loteria_nacional'?'Números premiados':'Combinación ganadora');
   assert.equal(await winning.evaluate(x=>getComputedStyle(x).backgroundColor),'rgb(237, 240, 231)');
   assert.equal(await page.evaluate(()=>!!(document.querySelector('#resultWinning').compareDocumentPosition(document.querySelector('#resultBreakdown'))&Node.DOCUMENT_POSITION_FOLLOWING)),true);
   if(['primitiva','gordo','eurodreams'].includes(fixture.game)){
    const code={primitiva:'LAPR',gordo:'ELGR',eurodreams:'EDMS'}[fixture.game];
    const expected=record.drawDates.map(date=>games[code][date].result.numbers.map(String));
    const actual=await winning.locator('.winning-draw > .summaryBalls').evaluateAll(rows=>rows.map(row=>[...row.querySelectorAll('.summaryBall')].map(b=>b.textContent)));
    assert.deepEqual(actual,expected,fixture.game+' official combinations by date');
    assert.equal(await page.locator('#resultComponents .passDraw > .summaryBalls').count(),0);
    assert.equal(await page.locator('#resultComponents .passDraw > .passSpecial').count(),0);
    assert.match(await winning.textContent(),fixture.game==='primitiva'?/Complementario.*Reintegro/s:fixture.game==='gordo'?/Clave/:/Sueño/);
    if(fixture.drawCount>1){
     assert.equal(await winning.locator('.winning-draw > strong').count(),fixture.drawCount);
     assert.equal(await page.locator('#resultComponents .passDraw > .row').evaluateAll(rows=>rows.filter(row=>row.querySelectorAll('strong').length===2).length),fixture.drawCount);
    }else{
     assert.doesNotMatch(await page.locator('#resultTicket > small').first().textContent(),/1 sorteos|1 combinaciones/);
     assert.equal(await page.locator('#resultComponents .passDraw > .row').evaluateAll(rows=>rows.filter(row=>row.querySelectorAll('strong').length===2).length),0,fixture.game+' redundant date and subtotal');
     assert.equal(await page.locator('#resultComponents .passDraw > .row').count()>0,true,fixture.game+' award rows retained');
    }
   }
   assert.equal(first.game,fixture.game);assert.equal(first.drawDate,fixture.drawDate);assert.equal(first.drawCode,fixture.drawCode);
   assert.equal(record.origin,'qr');assert.equal(record.price.cents>0,true,fixture.game+' price');
   assert.equal(JSON.stringify(record).includes('qrPayload073'),false);
   if(['euromillones','bonoloto','primitiva','gordo','eurodreams','lototurf'].includes(fixture.game)){
    const wins={euromillones:em,bonoloto:bo,primitiva:pr,gordo:go,eurodreams:fixture.drawDate==='2026-12-03'?specialDream:ed,lototurf:lo};
    if(fixture.drawCount===1){
     const rows=page.locator('#resultTicket .summaryBet');
     for(const [i,s] of first.selections.entries()){
      const main=rows.nth(i).locator('.summaryBalls').first().locator('.summaryBall');
      const expected=s.main.filter(n=>wins[fixture.game].result.numbers.includes(n)).map(String);
      assert.equal(await main.count(),s.main.length);
      const actual=await rows.nth(i).locator('.summaryBalls').first().locator('.summaryBall.hit').allTextContents();
      assert.deepEqual(actual,expected,fixture.game+' main hits');
      if(expected.length){const color=await rows.nth(i).locator('.summaryBalls').first().locator('.summaryBall.hit').first().evaluate(x=>getComputedStyle(x).backgroundColor);assert.equal(color,'rgb(101, 113, 92)');}
      if(['primitiva','bonoloto'].includes(fixture.game))assert.deepEqual(await rows.nth(i).locator('.summaryBalls').first().locator('.summaryBall.complement-hit').allTextContents(),s.main.filter(n=>n===wins[fixture.game].result.complementary).map(String));
     }
    }else{
     assert.equal(await page.locator('#resultTicket .summaryBall.hit').count(),0);
     assert.ok(await page.locator('#resultComponents .receipt-day-comparison .summaryBall.hit').count()>0);
    }
   }
   if(fixture.game==='eurodreams')assert.match(await page.locator('#resultAmount').textContent(),/mes/);
   if(fixture.game==='eurodreams'&&fixture.drawDate==='2026-12-03'){
    const prize=await page.locator('#resultAmount').textContent();
    assert.match(prize,/50[.\s]?000,00\s*€\/mes/);assert.match(prize,/30 años/);
   }
   if(fixture.modality==='reduced'||fixture.modality==='conditioned'){assert.deepEqual(first.marked,fixture.marked);assert.deepEqual(first.conditions,fixture.conditions);}
   await page.locator('#resultEdit').click();
   await page.locator('#'+(editButton[fixture.game]||'confirm')).click();
   await page.locator('#receiptSummary').waitFor({state:'visible'});
   await page.locator('#confirmSummary').click();
   await page.locator('#resultPanel').waitFor({state:'visible'});
   saved=await store();assert.equal(saved.length,previousCount+1);const after=saved.find(x=>x.id===record.id);
   for(const key of compareFields)assert.deepEqual(after.receipt[key],first[key],fixture.game+' '+fixture.modality+' '+key);
   assert.deepEqual(after.price,record.price);assert.deepEqual(after.drawDates,record.drawDates);assert.equal(await page.locator('#resultHeading').textContent(),displayed);
  }
  // Real parser with a deliberately fabricated identifier; no genuine ticket.
  await page.locator('#appNav button[data-screen="scanPanel"]').click();
  const fake='A=123456789;P=2;S=31208NOV26:1;W=0;.1=101314242533.2=010203040506;T=12345-67890;R=2';
  await page.evaluate(raw=>{const parsed=parseUniversalQR(raw);if(parsed.status!=='review'||!applyRecognizedQR(parsed,revision))throw Error('synthetic parser fixture rejected');},fake);
  await page.locator('#receiptSummary').waitFor({state:'visible'});
  await page.locator('#confirmSummary').click();
  await page.locator('#resultPanel').waitFor({state:'visible'});
  assert.equal(JSON.stringify(await store()).includes('12345-67890'),false);
  assert.equal(JSON.stringify(await store()).includes('123456789'),false);
  assert.equal(await page.evaluate(()=>localStorage.getItem('lotoscan_tickets_v010')),'[{"id":"sentinel","game":"bonoloto","date":"2026-11-08"}]');
  // Backups use the same local wallet; no automatic reads or writes of the old key.
  await page.locator('#appNav button[data-screen="appWallet"]').click();
  await page.locator('#allTickets .ticket').first().waitFor();
  const original=await store();
  const copy=await page.evaluate(()=>JSON.parse(localStorage.getItem('lotoscan_integration_wallet_v1')));
  const extra={...copy.records[0],id:'receipt:backup-test'};
  const incoming={format:'lotoscan-integration-backup',version:1,wallet:{...copy,records:[...copy.records,extra]}};
  const upload=async(raw)=>page.locator('#appImportFile').setInputFiles({name:'synthetic-backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(raw))});
  await upload(incoming);
  await page.locator('#appNotice').getByText(/Copia importada: 1 añadidos/).waitFor();
  assert.equal((await store()).length,original.length+1);
  await upload(incoming);
  await page.locator('#appNotice').getByText(/La copia ya está en tu cartera/).waitFor();
  assert.equal((await store()).length,original.length+1);
  const old={format:'lotoscan-backup',version:1,storageKey:'lotoscan_tickets_v010',tickets:[{id:1,game:'loteria_nacional',date:'2026-12-03',number:'53683',price:3}]};
  await upload(old);
  await page.locator('#appNotice').getByText(/Copia importada: 1 añadidos/).waitFor();
  assert.equal((await store()).length,original.length+2);
  const conflicting={...incoming,wallet:{...incoming.wallet,records:[{...copy.records[0],createdAt:'2020-01-01T00:00:00Z'},{...extra,id:'receipt:must-not-be-added'}]}};
  const before=await store();
  await upload(conflicting);
  await page.locator('#appNotice').getByText(/mismo identificador y datos diferentes/).waitFor();
  assert.deepEqual(await store(),before);
  await upload({format:'invalid'});
  await page.locator('#appNotice').getByText(/Copia no compatible/).waitFor();
  assert.deepEqual(await store(),before);
  assert.equal(await page.evaluate(()=>localStorage.getItem('lotoscan_tickets_v010')),'[{"id":"sentinel","game":"bonoloto","date":"2026-11-08"}]');
  await page.reload();await page.locator('#appNav button[data-screen="appWallet"]').click();
  await page.locator('#allTickets .ticket').first().waitFor();assert.deepEqual(await store(),before);
  console.log('OK copias: mezclar, reimportar, legado opcional, conflicto atómico, archivo inválido y recarga');

  // Fase 6a: cancelación y borrado en la interfaz real, no solo en el servicio.
  // El handler general acepta diálogos; este bloque lo sustituye temporalmente.
  page.removeAllListeners('dialog');
  let dialogAction='dismiss',dialogCount=0;
  page.on('dialog',d=>{dialogCount++;return dialogAction==='dismiss'?d.dismiss():d.accept();});
  // The imported backup deliberately contains a second identical receipt.
  // Either physical receipt may be selected; only one of those two may disappear.
  const candidates=before.filter(x=>x.kind==='receipt'&&x.receipt.game==='loteria_nacional'&&x.receipt.drawDate==='2027-01-02');
  assert.equal(candidates.length,2);
  const ticket=page.locator('#allTickets .ticket').filter({hasText:'02/01/27'}).first();
  await ticket.waitFor({state:'visible'});
  await ticket.click();
  await page.locator('#resultPanel').waitFor({state:'visible'});
  await page.locator('#appResultDelete').click();
  assert.equal(dialogCount,1);assert.deepEqual(await store(),before);
  await page.locator('#resultEdit').click();
  await page.locator('#nPrice').fill('12');
  await page.locator('#appNav button[data-screen="appWallet"]').click();
  assert.equal(dialogCount,2);
  await page.locator('#nationalEditor').waitFor({state:'visible'});
  assert.deepEqual(await store(),before);
  dialogAction='accept';
  await page.locator('#appNav button[data-screen="appWallet"]').click();
  await ticket.waitFor({state:'visible'});
  assert.equal(dialogCount,3);assert.deepEqual(await store(),before);
  await ticket.click();
  await page.locator('#resultPanel').waitFor({state:'visible'});
  await page.locator('#appResultDelete').click();
  await page.locator('#appWallet').waitFor({state:'visible'});
  assert.equal(dialogCount,4);
  const afterDelete=await store(),removed=before.filter(x=>!afterDelete.some(y=>y.id===x.id));
  assert.equal(removed.length,1);assert.ok(candidates.some(x=>x.id===removed[0].id));
  assert.deepEqual(afterDelete,before.filter(x=>x.id!==removed[0].id));
  await page.reload();
  await page.locator('#appNav button[data-screen="appWallet"]').click();
  await page.locator('#allTickets .ticket').first().waitFor();
  assert.deepEqual(await store(),afterDelete);
  assert.equal(await page.evaluate(()=>localStorage.getItem('lotoscan_tickets_v010')),'[{"id":"sentinel","game":"bonoloto","date":"2026-11-08"}]');
  console.log('OK ciclo UI: cancelar edición, cancelar borrado, borrar y recargar sin alterar producción');

  // Fase 6b: new publication during an already-open session, with local fixtures.
  const live=await browser.newPage({viewport:{width:414,height:896},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  try{
   live.on('pageerror',e=>errors.push(e.message));live.on('dialog',d=>d.accept());
   const history=JSON.parse(fs.readFileSync('resultados/selae-interfaz.json','utf8'));
   const missing=JSON.parse(JSON.stringify(history));delete missing.games.BONO['2026-11-08'];delete missing.games.LOTU['2026-11-08'];
   const manifest=JSON.parse(fs.readFileSync('resultados/lnac/manifest.json','utf8'));
   const missingManifest={...manifest,draws:manifest.draws.filter(x=>x.date!=='2026-12-03')};
   let published=false,transportFailure=false,incomplete=false,historyReads=0,manifestReads=0,archiveReads=0;
   await live.route('**/*',async route=>{
    const url=route.request().url();
    if(!url.startsWith('http://127.0.0.1:'))return route.abort();
    const p=new URL(url).pathname;
    const json=data=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
    if(transportFailure&&p.includes('/resultados/'))return route.abort();
    if(p.endsWith('/resultados/selae-interfaz.json')){historyReads++;if(incomplete){const broken=JSON.parse(JSON.stringify(history));broken.games.BONO['2026-11-08'].prizes.pop();return json(broken);}return json(published?history:missing);}
    if(p.endsWith('/resultados/lnac/manifest.json')){manifestReads++;return json(published?manifest:missingManifest);}
    if(p.endsWith('/resultados/hipica-complementaria.json')){archiveReads++;if(!published)return json({});}
    return route.continue();
   });
   await live.goto('http://127.0.0.1:'+server.address().port+'/integracion-app/index.html');
   await live.locator('#appHome').waitFor({state:'visible'});
   const lostBono={...refundOnly,complements:{reintegro:(bo.result.reintegro+1)%10}};
   const horse=fixtures.find(x=>x.game==='lototurf');
   const nationalFixture=fixtures.find(x=>x.game==='loteria_nacional');
   for(const receipt of [secondBono,lostBono,horse,nationalFixture]){
    await live.locator('#appNav button[data-screen="scanPanel"]').click();
    await live.evaluate(r=>{if(!applyRecognizedQR({status:'review',receipt:r},revision))throw Error('fixture rejected');},receipt);
    await live.locator('#receiptSummary').waitFor({state:'visible'});
    await live.locator('#confirmSummary').click();
    await live.locator('#resultPanel').waitFor({state:'visible'});
    assert.match(await live.locator('#resultHeading').textContent(),/pendiente/i,receipt.game);
   }
   const snapshot=await live.evaluate(()=>localStorage.getItem('lotoscan_integration_wallet_v1'));
   assert.equal(historyReads,1);assert.equal(manifestReads,1);assert.equal(archiveReads,1);
   published=true;
   // Focus within the freshness window must not create another request.
   await live.evaluate(()=>window.dispatchEvent(new Event('focus')));
   assert.equal(manifestReads,1);assert.match(await live.locator('#resultHeading').textContent(),/pendiente/i);
   // Advance only Date.now; the actual document, storage and browser remain live.
   await live.evaluate(()=>{const now=Date.now.bind(Date);Date.now=()=>now()+121000;window.dispatchEvent(new Event('focus'));});
   await live.locator('#resultHeading').getByText('Premiado',{exact:true}).waitFor();
   assert.equal(manifestReads,2);
   await live.locator('#appResultWallet').click();
   await live.locator('#allTickets .ticket-entry.state-won').nth(2).waitFor();
   assert.equal(await live.locator('#allTickets .ticket-entry.state-won').count(),3);
   assert.equal(await live.locator('#allTickets .ticket-entry.state-lost').count(),1);
   assert.equal(historyReads,2);assert.equal(archiveReads,2);
   assert.equal(await live.evaluate(()=>localStorage.getItem('lotoscan_integration_wallet_v1')),snapshot);
   await live.locator('#appNav button[data-screen="appBalance"]').click();
   await live.locator('#appBalance button[data-period="all"]').click();
   await live.locator('#balanceContent .balance-stat').first().getByText('4',{exact:true}).waitFor();
   assert.equal(historyReads,2);assert.equal(manifestReads,2);assert.equal(archiveReads,2);
   // Published National price is now derivable although the stored price remains unknown.
   const nPanel=live.locator('#balanceContent .balance-game').filter({hasText:'Lotería Nacional'});
   await nPanel.waitFor({state:'visible'});
   assert.match(await nPanel.locator('.balance-game-label').first().textContent(),/6,00\s*€/);
   assert.match(await nPanel.locator('.balance-game-net').textContent(),/Balance provisional/);
   assert.equal(await live.evaluate(()=>localStorage.getItem('lotoscan_integration_wallet_v1')),snapshot);
   console.log('OK publicación en sesión: Nacional en detalle, Bonoloto premiado/no premiado, Lototurf, Balance y almacenamiento intacto');
   // Fase 6d: simulate a transport interruption while the page remains loaded.
   await live.locator('#appNav button[data-screen="appWallet"]').click();
   await live.locator('#allTickets .ticket-entry.state-won').nth(2).waitFor();
   transportFailure=true;
   await live.evaluate(()=>window.dispatchEvent(new Event('online')));
   await live.locator('#appSourceNotice').getByText(/No se han podido actualizar/).waitFor();
   await live.locator('#allTickets .ticket-entry.state-won').nth(2).waitFor();
   assert.equal(await live.locator('#allTickets .ticket-entry.state-lost').count(),1);
   assert.equal(await live.evaluate(()=>localStorage.getItem('lotoscan_integration_wallet_v1')),snapshot);
   // Reload the application files but with all result files unavailable.
   await live.reload();
   await live.locator('#appNav button[data-screen="appWallet"]').click();
   await live.locator('#allTickets .ticket-entry.state-pending').nth(3).waitFor();
   assert.equal(await live.locator('#allTickets .ticket-entry.state-won').count(),0);
   assert.equal(await live.evaluate(()=>localStorage.getItem('lotoscan_integration_wallet_v1')),snapshot);
   transportFailure=false;incomplete=true;
   await live.evaluate(()=>window.dispatchEvent(new Event('online')));
   await live.locator('#allTickets .ticket-entry.state-won').nth(1).waitFor();
   assert.equal(await live.locator('#allTickets .ticket-entry.state-pending').count(),2);
   assert.equal(await live.locator('#allTickets .ticket-entry.state-lost').count(),0);
   assert.equal(await live.evaluate(()=>localStorage.getItem('lotoscan_integration_wallet_v1')),snapshot);
   incomplete=false;
   await live.evaluate(()=>window.dispatchEvent(new Event('online')));
   await live.locator('#allTickets .ticket-entry.state-won').nth(2).waitFor();
   assert.equal(await live.locator('#allTickets .ticket-entry.state-lost').count(),1);
   await live.locator('#appSourceNotice').waitFor({state:'hidden'});
   assert.equal(await live.evaluate(()=>localStorage.getItem('lotoscan_integration_wallet_v1')),snapshot);
   console.log('OK interrupción de resultados, recarga sin histórico, categorías incompletas y recuperación');

   // Browser storage failure must leave the reviewed draft open and allow retry.
   await live.locator('#appNav button[data-screen="scanPanel"]').click();
   await live.evaluate(r=>{if(!applyRecognizedQR({status:'review',receipt:r},revision))throw Error('fixture rejected');},nationalFixture);
   await live.locator('#receiptSummary').waitFor({state:'visible'});
   await live.evaluate(()=>{window.originalSetItem=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='lotoscan_integration_wallet_v1')throw new DOMException('Full','QuotaExceededError');return window.originalSetItem.call(this,k,v);};});
   await live.locator('#confirmSummary').click();
   await live.locator('#appNotice').getByText(/No se ha guardado el boleto/).waitFor();
   await live.locator('#receiptSummary').waitFor({state:'visible'});
   assert.equal(await live.evaluate(()=>localStorage.getItem('lotoscan_integration_wallet_v1')),snapshot);
   await live.evaluate(()=>{Storage.prototype.setItem=window.originalSetItem;});
   await live.locator('#confirmSummary').click();
   await live.locator('#resultPanel').waitFor({state:'visible'});
   const retried=await live.evaluate(()=>JSON.parse(localStorage.getItem('lotoscan_integration_wallet_v1')));
   assert.equal(retried.records.length,5);
   // A damaged wallet is not replaced by an empty one.
   const corrupt='{invalid JSON';
   await live.evaluate(raw=>localStorage.setItem('lotoscan_integration_wallet_v1',raw),corrupt);
   await live.reload();
   await live.locator('#appNav button[data-screen="appWallet"]').click();
   await live.locator('#allTickets').getByText(/datos incompatibles/).waitFor();
   assert.equal(await live.evaluate(()=>localStorage.getItem('lotoscan_integration_wallet_v1')),corrupt);
   console.log('OK fallo de cuota, reintento sin pérdida y cartera dañada preservada');
  }finally{await live.close();}
  assert.deepEqual(errors,[]);
  console.log('OK '+browserType.name()+': '+fixtures.length+' recibos decodificados sintéticos, guardado/edición, parser sintético y privacidad');
  console.log('OK navegador: navegación, guardar, reabrir, editar, persistencia, balance, sorteos y aislamiento legado');
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e);process.exitCode=1;});
