const {webkit,chromium}=require('playwright');
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=process.cwd();
const games=JSON.parse(fs.readFileSync('resultados/selae-interfaz.json')).games;
const hipica=JSON.parse(fs.readFileSync('resultados/hipica-complementaria.json'));
const {createPrizeEngine}=require('../integration/prize-engine.js');
const engine=createPrizeEngine({games,hipica}),date='2026-12-06';
const mk=(picks,modality='simple')=>({game:'quintuple',drawDate:date,drawCount:1,subscription:0,modality,amountCents:null,picks:picks.map(n=>Array.isArray(n)?n:[n])});
const server=http.createServer((req,res)=>{
 const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
 try{const type={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.json':'application/json','.css':'text/css'}[path.extname(file)]||'application/octet-stream';res.writeHead(200,{'Content-Type':type});res.end(fs.readFileSync(file));}catch{res.writeHead(404).end();}
});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 try{
  for(const [name,browserType] of [['WebKit',webkit],['Chromium',chromium]]){
   const browser=await browserType.launch({headless:true});
   try{
    for(const dir of ['integracion-app','preview-reconocimiento']){
     const page=await browser.newPage({viewport:{width:414,height:896},deviceScaleFactor:2,isMobile:true,hasTouch:true});
     await page.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
     await page.goto(origin+'/'+dir+'/index.html',{waitUntil:'domcontentloaded'});
     await page.waitForFunction(()=>typeof renderQuintupleResult==='function');
     await page.evaluate(({games,hipica})=>{OFFICIAL_DRAWS_UI=games;mergeHipicaArchive(hipica,games);},{games,hipica});
     const render=async(r,result)=>page.evaluate(({r,result})=>{renderQuintupleResult(r,result);setPreviewScreen('resultPanel');},{r,result});
     const receipt=mk([1,5,7,10,2,1]);
     await render(receipt,engine.check(receipt));
     assert.equal(await page.locator('#resultHeading').textContent(),'Premiado');
     assert.equal(await page.locator('#resultTicket .hipicaSlot').count(),6);
     assert.equal(await page.locator('#winningBalls .hipicaSlot').count(),6);
     assert.equal(await page.locator('#resultTicket .hipicaSlot').nth(1).locator('.hit').textContent(),'5');
     assert.match(await page.locator('#resultTicket .hipicaSlot').nth(1).locator('.hit').getAttribute('aria-label'),/sustitución/);
     assert.deepEqual(await page.locator('#resultComponents .hipicaWithdrawals small').allTextContents(),['Carrera 2: 5','Carrera 3: 3','Carrera 4: 6']);
     assert.equal(await page.locator('#resultComponents a').count(),0);
     assert.equal(await page.locator('#resultTicket .hipicaSlot').nth(4).locator('small').textContent(),'C.5-1º');
     assert.equal(await page.locator('#resultTicket .hipicaSlot').nth(5).locator('small').textContent(),'C.5-2º');
     assert.equal(await page.evaluate(()=>new Set([...document.querySelectorAll('#resultTicket .hipicaSlot')].map(e=>Math.round(e.getBoundingClientRect().top))).size),1);
     for(const width of [414,375,320]){
      await page.setViewportSize({width,height:896});
      const labels=await page.evaluate(()=>{
       return ['#resultTicket','#winningBalls'].map(sel=>{
        const slots=[...document.querySelectorAll(sel+' .hipicaSlot')],first=slots[0].querySelector('small'),second=slots[5].querySelector('small');
        return {size:parseFloat(getComputedStyle(first).fontSize),color:getComputedStyle(first).color,secondColor:getComputedStyle(second).backgroundColor,firstColor:getComputedStyle(first).backgroundColor,overflow:slots.some(s=>{const l=s.querySelector('small');return l.scrollWidth>l.clientWidth+1;}),aligned:new Set(slots.map(s=>Math.round(s.querySelector('.summaryBall').getBoundingClientRect().top))).size};
       });
      });
      for(const row of labels){assert(row.size>=12);assert.equal(row.color,'rgb(68, 77, 63)');assert.equal(row.firstColor,'rgba(0, 0, 0, 0)');assert.equal(row.secondColor,row.firstColor);assert.equal(row.overflow,false);assert.equal(row.aligned,1);}
      assert.equal(await page.locator('#winningBalls .is-fifth-second .summaryBall').evaluate(b=>getComputedStyle(b).backgroundColor),'rgb(243, 237, 221)');
      assert.equal(await page.locator('#resultTicket .hipicaSlot').nth(1).locator('.hit').evaluate(b=>getComputedStyle(b).backgroundColor),'rgb(101, 113, 92)');
     }
     await page.setViewportSize({width:414,height:896});
     const bad=mk([20,4,7,10,3,19]);await render(bad,engine.check(bad));
     assert.equal(await page.locator('#resultHeading').textContent(),'Revisar boleto');
     assert.match(await page.locator('#resultDetail').textContent(),/carrera 1, dorsal 20/);
     assert.match(await page.locator('#resultDetail').textContent(),/carrera 5 \(2.º\), dorsal 19/);
     assert.equal(await page.locator('#resultTicket .review-dorsal').count(),2);
     assert.equal(await page.locator('#resultAmount').isVisible(),false);
     assert.equal(await page.locator('#resultEdit').isVisible(),true);
     await render(bad,createPrizeEngine({games}).check(bad));
     assert.equal(await page.locator('#resultHeading').textContent(),'Pendiente de comprobar');
     const lost=mk([2,1,1,1,2,4]);await render(lost,engine.check(lost));
     assert.equal(await page.locator('#resultHeading').textContent(),'No premiado');
     const multi=mk([[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20],4,7,10,2,1],'multiple');
     for(const width of [414,375,320]){
      await page.setViewportSize({width,height:896});
      await render(multi,engine.check(multi));
      const layout=await page.evaluate(()=>{
       const grid=document.querySelector('#resultTicket .hipicaGrid'),g=grid.getBoundingClientRect();
       return {cols:getComputedStyle(grid).gridTemplateColumns.split(' ').length,overflow:[...grid.querySelectorAll('.summaryBall')].some(b=>{const r=b.getBoundingClientRect();return r.left<g.left-1||r.right>g.right+1;}),pageOverflow:document.documentElement.scrollWidth>innerWidth+1};
      });
      assert.equal(layout.cols,3);assert.equal(layout.overflow,false);assert.equal(layout.pageOverflow,false);
     }
     await page.evaluate(()=>{const n=document.createElement('div');appendHipicaWithdrawals(n,'2026-12-06',[1,5]);if(n.childNodes.length)throw Error('empty withdrawals block');});
     if(dir==='integracion-app'){
      // Verify the live wallet/edit flow using a new local receipt, not just the renderer.
      await page.setViewportSize({width:414,height:896});
      await page.reload({waitUntil:'domcontentloaded'});
      await page.evaluate(()=>{openGameForm('quintuple_plus');pState.picks=[[20],[4],[7],[10],[3],[19]];el('pDate').value='2026-12-06';renderQuintuple();if(!showQuintupleSummary())throw Error('summary invalid');});
      await page.locator('#confirmSummary').click();
      await page.waitForFunction(()=>el('resultHeading').textContent==='Revisar boleto'&&!el('resultPanel').hidden);
      await page.locator('#resultEdit').click();
      await page.waitForFunction(()=>!el('quintupleEditor').hidden);
      assert.deepEqual(await page.evaluate(()=>pState.picks),[[20],[4],[7],[10],[3],[19]]);
      await page.evaluate(()=>{pState.picks=[[1],[5],[7],[10],[2],[1]];renderQuintuple();showQuintupleSummary();});
      await page.locator('#confirmSummary').click();
      await page.waitForFunction(()=>el('resultHeading').textContent==='Premiado'&&!el('resultPanel').hidden);
     }
     await page.close();
     console.log(name+' '+dir+' mobile 414/375/320: verified states, official withdrawals, horizontal layout and edit flow');
    }
   }finally{await browser.close();}
  }
 }finally{server.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
