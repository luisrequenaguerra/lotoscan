'use strict';
const {chromium}=require('playwright');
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
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:414,height:896},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.route('**/*',route=>route.request().url().startsWith('http://127.0.0.1:')?route.continue():route.abort());
  await page.goto('http://127.0.0.1:'+server.address().port+'/integracion-app/index.html');
  await page.locator('#appHome').waitFor({state:'visible'});
  await page.evaluate(()=>localStorage.setItem('lotoscan_tickets_v010','[{"id":"sentinel","game":"bonoloto","date":"2026-11-08"}]'));
  await page.locator('#appHomeGames button').filter({hasText:'Lotería Nacional'}).click();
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
  await page.locator('#appWalletList button').first().click();
  await page.locator('#resultPanel').waitFor({state:'visible'});
  await page.locator('#resultEdit').click();
  await page.locator('#nDate').fill('2027-01-02');
  await page.locator('#nConfirm').click();
  await page.locator('#confirmSummary').click();
  await page.locator('#resultPanel').waitFor({state:'visible'});
  assert.match(await page.locator('#resultHeading').textContent(),/pendiente/i);
  records=await page.evaluate(()=>JSON.parse(localStorage.getItem('lotoscan_integration_wallet_v1')).records);
  assert.equal(records.length,1);assert.equal(records[0].id,id);assert.equal(records[0].receipt.drawDate,'2027-01-02');
  await page.reload();await page.locator('#appHome').waitFor({state:'visible'});
  assert.equal(await page.locator('#appHomeCount').textContent(),'1');
  await page.locator('#appNav button[data-screen="appBalance"]').click();
  await page.locator('#appBalanceContent').getByText(/1 boletos/).waitFor();
  await page.locator('#appNav button[data-screen="appDraws"]').click();
  await page.locator('#appDrawList').getByText('Euromillones',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('lotoscan_tickets_v010')),'[{"id":"sentinel","game":"bonoloto","date":"2026-11-08"}]');
  assert.deepEqual(errors,[]);
  console.log('OK navegador: navegación, guardar, reabrir, editar, persistencia, balance, sorteos y aislamiento legado');
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e);process.exitCode=1;});
