'use strict';
// Local-only migration rehearsal: no Cloudflare account, no production or real tickets.
const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {createHash}=require('node:crypto');
const root=path.resolve(process.env.PREVIEW_DIR);
const publicDir=path.join(root,'public');
const inventory=JSON.parse(fs.readFileSync(path.join(root,'inventory.json'),'utf8'));
const target='http://127.0.0.1:8787/';
const key='lotoscan_integration_wallet_v1';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const allowed=new Set(inventory.files.map(r=>r.path));
const mime={'.html':'text/html','.js':'text/javascript','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.css':'text/css'};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 const name=url.pathname==='/lotoscan/'?'index.html':url.pathname.startsWith('/lotoscan/')?url.pathname.slice(10):'';
 if(!allowed.has(name)){res.writeHead(404);res.end();return;}
 res.setHeader('content-type',mime[path.extname(name)]||'application/octet-stream');
 res.setHeader('cache-control','no-store');
 res.end(fs.readFileSync(path.join(publicDir,name)));
});
(async()=>{
 let browser,context;
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const old='http://127.0.0.1:'+server.address().port+'/lotoscan/';
 try{
  for(const record of inventory.files){
   const response=await fetch(new URL(record.path,target),{redirect:"manual"});
   assert.equal(response.status,200,record.path);
   assert.equal(sha(Buffer.from(await response.arrayBuffer())),record.sha256,record.path);
  }
  const home=await fetch(target,{redirect:'manual'});
  assert.equal(home.status,200,'Root must be served directly');
  assert.equal(home.redirected,false);
  assert.equal(sha(Buffer.from(await home.arrayBuffer())),inventory.files.find(r=>r.path==='index.html').sha256);
  for(const forbidden of ['_redirects','_headers','inventory.json','wrangler.json','scripts/produccion_sondeo_v2.py','datos/lotoscan/control_http/estado.json','notifications/staging/publisher-general-cli.mjs','missing-route']){
   assert.equal((await fetch(new URL(forbidden,target))).status,404,forbidden);
  }
  const response=await fetch(target+'resultados/selae-interfaz.json');
  assert.match(response.headers.get('content-type')||'',/application\/json/);
  assert.equal(response.headers.get('access-control-allow-origin'),'*');
  assert.equal(response.headers.get('access-control-allow-credentials'),null);
  assert.match(response.headers.get('cache-control')||'',/must-revalidate/);
  assert.match(response.headers.get('x-robots-tag')||'',/noindex/);
  console.log('OK all '+inventory.count+' public files match SHA256; internal and absent paths return 404');
  browser=await (process.env.BROWSER==='webkit'?webkit:chromium).launch({headless:true});
  context=await browser.newContext({viewport:{width:414,height:896},isMobile:true,hasTouch:true,deviceScaleFactor:2,acceptDownloads:true});
  // Only test servers; never access external data or analytics.
  await context.route('**/*',route=>{
   const u=new URL(route.request().url());
   return u.origin===new URL(old).origin||u.origin===new URL(target).origin?route.continue():route.abort();
  });
  const errors=[];
  const oldPage=await context.newPage();
  oldPage.on('pageerror',e=>errors.push(e.message));oldPage.on('dialog',d=>d.accept());
  await oldPage.goto(old);
  await oldPage.locator('#appHome').waitFor({state:'visible'});
  await oldPage.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:20000});
  const cors=await oldPage.evaluate(async url=>{
   const r=await fetch(url,{credentials:'omit'});
   return {status:r.status,games:Object.keys((await r.json()).games).sort()};
  },target+'resultados/selae-interfaz.json');
  assert.equal(cors.status,200);
  assert.deepEqual(cors.games,['BONO','EDMS','ELGR','EMIL','LAPR','LAQU','LOTU','QGOL','QUPL']);
  const history=JSON.parse(fs.readFileSync(path.join(publicDir,'resultados/selae-interfaz.json'),'utf8'));
  const draw=history.games.BONO['2026-11-08'];
  assert.ok(draw);
  const receipt={game:'bonoloto',drawDate:draw.draw.date,drawCode:String(draw.draw.id_sorteo).slice(-3),drawCount:1,subscription:0,modality:'several',selections:[{main:draw.result.numbers,extra:[]},{main:[1,2,3,4,5,6],extra:[]}],complements:{reintegro:draw.result.reintegro},amountCents:null,evidence:{}};
  await oldPage.locator('#appNav button[data-screen="scanPanel"]').click();
  await oldPage.evaluate(r=>{if(!applyRecognizedQR({status:'review',receipt:r},revision))throw Error('fixture rejected');},receipt);
  await oldPage.locator('#receiptSummary').waitFor({state:'visible'});
  await oldPage.locator('#confirmSummary').click();
  await oldPage.locator('#resultPanel').waitFor({state:'visible'});
  assert.equal(await oldPage.locator('#resultHeading').textContent(),'Premiado');
  const snapshot=await oldPage.evaluate(k=>localStorage.getItem(k),key);
  assert.equal(JSON.parse(snapshot).records.length,1);
  await oldPage.locator('#appNav button[data-screen="appWallet"]').click();
  const dl=oldPage.waitForEvent('download');
  await oldPage.locator('#appExport').click();
  const backup=JSON.parse(fs.readFileSync(await (await dl).path(),'utf8'));
  assert.deepEqual(backup.wallet,JSON.parse(snapshot));
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.goto(target);
  await page.locator('#appHome').waitFor({state:'visible'});
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:20000});
  assert.equal(await page.evaluate(async()=>(await navigator.serviceWorker.ready).scope),target);
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),null);
  await page.locator('#appNav button[data-screen="appWallet"]').click();
  const put=()=>page.locator('#appImportFile').setInputFiles({name:'lotoscan-synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});
  await put();await page.locator('#appNotice').getByText(/Copia importada: 1 añadidos/).waitFor({timeout:30000});
  assert.deepEqual(JSON.parse(await page.evaluate(k=>localStorage.getItem(k),key)),backup.wallet);
  await page.locator('#allTickets .ticket-entry.state-won').waitFor({timeout:30000});
  await put();await page.locator('#appNotice').getByText(/La copia ya está en tu cartera/).waitFor({timeout:30000});
  assert.deepEqual(JSON.parse(await page.evaluate(k=>localStorage.getItem(k),key)),backup.wallet);
  assert.equal(await oldPage.evaluate(k=>localStorage.getItem(k),key),snapshot);
  await page.reload();await page.locator('#appHome').waitFor({state:'visible'});
  assert.deepEqual(JSON.parse(await page.evaluate(k=>localStorage.getItem(k),key)),backup.wallet);
  const cached=await page.evaluate(async()=>{
   const cache=await caches.open((await caches.keys()).find(k=>k.startsWith('lotoscan-public-shell-')));
   const response=await cache.match(new URL('index.html',location.href).href);
   return response?{status:response.status,redirected:response.redirected}:null;
  });
  assert.deepEqual(cached,{status:200,redirected:false},'Cached navigation must never contain a redirect');
  assert.deepEqual(errors,[]);
  console.log('OK '+process.env.BROWSER+': root-scope PWA, cross-origin JSON, synthetic wallet export/import, duplicate protection, original unchanged and cached shell');
 }finally{
  if(context)await context.close();
  if(browser)await browser.close();
  await new Promise(resolve=>server.close(resolve));
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
