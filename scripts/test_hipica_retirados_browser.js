const {webkit,chromium}=require('playwright');
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=process.cwd();
const archive=JSON.parse(fs.readFileSync('resultados/hipica-complementaria.json'));
const server=http.createServer((req,res)=>{
 let file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
 try{if(fs.statSync(file).isDirectory())file=path.join(file,'index.html');
 const type={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.mjs':'application/javascript; charset=utf-8','.json':'application/json','.css':'text/css'}[path.extname(file)]||'application/octet-stream';
 res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});res.end(fs.readFileSync(file));}catch{res.writeHead(404).end();}
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 try{
 for(const [name,type] of [['WebKit',webkit],['Chromium',chromium]]){
 const browser=await type.launch({headless:true});
 try{for(const entry of ['/index.html','/integracion-app/index.html']){
 const page=await browser.newPage({viewport:{width:414,height:896},deviceScaleFactor:2,isMobile:true,hasTouch:true,serviceWorkers:'block'});
 await page.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
 await page.goto(origin+entry,{waitUntil:'domcontentloaded'});
 await page.locator('[data-tab="draws"]').click();
 const q=page.locator('.draws-card[data-game="QUPL"]'),l=page.locator('.draws-card[data-game="LOTU"]');
 const d=card=>card.locator('.draws-withdrawals');
 await page.waitForFunction(()=>document.querySelector('.draws-card[data-game="QUPL"] .draws-withdrawals summary')?.textContent.includes('2'));
 await d(q).locator('summary').click();
 assert.match(await d(q).innerText(),/04 · 08/);
 assert.equal(await d(q).locator('.draws-match').count(),1);
 assert.match(await d(q).innerText(),/C\.4/);
 await d(l).locator('summary').click();
 assert.match(await d(l).innerText(),/04 · 08/);
 for(const width of [414,375,320]){
 await page.setViewportSize({width,height:896});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
 for(const card of [q,l])assert.equal(await d(card).evaluate(e=>e.scrollWidth>e.clientWidth+1),false);
 }
 await q.locator('.draws-card-date').selectOption('2026-12-13');
 assert.equal(await d(q).evaluate(e=>e.open),true);
 assert.match(await d(q).innerText(),/07 · 09/);assert.match(await d(q).innerText(),/06/);
 assert.equal(await d(q).locator('.draws-match').count(),2);
 await l.locator('.draws-card-date').selectOption('2026-12-13');
 assert.match(await d(l).innerText(),/Sin retirados confirmados en la cuarta carrera/);
 await q.locator('.draws-prizes:not(.draws-withdrawals) summary').click();
 assert.equal(await d(q).evaluate(e=>e.open),true);
 assert.equal(await q.locator('.draws-prizes:not(.draws-withdrawals)').evaluate(e=>e.open),true);
 await page.locator('.draws-refresh').click();
 await page.waitForFunction(()=>document.querySelector('.draws-card[data-game="QUPL"] .draws-card-date')?.value==='2026-12-13');
 assert.equal(await d(q).evaluate(e=>e.open),true);
 await page.close();
 console.log(name+' '+entry+': archived withdrawals, date synchronization, independent details, 320/375/414 px');
 }}finally{await browser.close();}
 }
 }finally{server.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
