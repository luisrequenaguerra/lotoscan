import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,webkit} from 'playwright';
const root=resolve('www'),productionRoot=resolve('..');
const server=http.createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost');
  const production=url.pathname.startsWith('/reference/');
  const directory=production?productionRoot:root;
  const relative=(production?url.pathname.slice('/reference'.length):url.pathname).replace(/^\/$/,'/index.html');
  if(production&&!/^\/(?:index\.html|integration\/[a-z0-9.-]+|icons\/[a-z0-9.-]+)$/.test(relative))throw Error('reference allowlist');
  const path=resolve(directory,'.'+relative);
  if(!path.startsWith(directory+'/'))throw Error('path');
  res.setHeader('content-type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'})[extname(path)]||'application/octet-stream');
  res.end(await readFile(path));
 }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
 browser=await (process.env.BROWSER==='webkit'?webkit:chromium).launch();
 const base='http://127.0.0.1:'+server.address().port;
 for(const reducedMotion of ['no-preference','reduce']){
  const page=await browser.newPage({viewport:{width:414,height:896},deviceScaleFactor:2,reducedMotion});
  // Browser-only stand-in for the actual native bridge. Native builds never
  // contain this adapter. Simulate durable files across reloads.
  await page.addInitScript(()=>{
   // Observe actual rendered SVG changes and timing, even if navigation
   // has already completed when Playwright starts inspecting the page.
   const probe=window.launchProbe={first:null,changes:0,distinct:0,fade:null,removed:null,ready:null};
   let previous=null;
   window.addEventListener('lotoscan-native-ready',()=>{probe.ready=performance.now();});
   new MutationObserver(records=>{
    for(const record of records){
     if(record.type==='attributes'&&record.target.id==='nativeLaunchBars'){
      const d=record.target.getAttribute('d');
      if(d!==previous){probe.distinct++;previous=d;}
      probe.changes++;if(probe.first===null)probe.first=performance.now();
     }
     if(record.type==='attributes'&&record.target.id==='nativeLaunch'&&record.target.classList.contains('finished')&&probe.fade===null)probe.fade=performance.now();
     if(record.type==='childList'&&Array.from(record.removedNodes).some(n=>n.id==='nativeLaunch'))probe.removed=performance.now();
    }
   }).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['d','class']});
   window.Capacitor={isNativePlatform:()=>true,isPluginAvailable:n=>n==='Filesystem',Plugins:{Filesystem:{
    async readFile({path,directory}){if(directory!=='LIBRARY_NO_CLOUD')throw Error('directory');const data=sessionStorage.getItem('mock-native:'+path);if(data===null)throw {code:'OS-PLUG-FILE-0008'};return {data};},
    async writeFile({path,directory,data}){if(directory!=='LIBRARY_NO_CLOUD')throw Error('directory');if(sessionStorage.getItem('mock-native-fail')==='yes')throw Error('test failure');sessionStorage.setItem('mock-native:'+path,data);}
   }}};
  });
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  // No result service or other external dependency is available.
  await page.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
  await page.goto(base+'/');
  await page.locator('#appHome').waitFor({state:'visible'});
  await page.locator('#nativeLaunch').waitFor({state:'detached',timeout:6500});
  const launch=await page.evaluate(()=>window.launchProbe);
  assert.ok(launch.ready!==null&&launch.removed!==null,'startup ready and overlay removed');
  if(reducedMotion==='no-preference'){
   assert.ok(launch.distinct>=10,'visible rotation must change SVG geometry repeatedly: '+JSON.stringify(launch));
   assert.ok(launch.fade-launch.first>=2900,'show animation for about three seconds before fading: '+JSON.stringify(launch));
   assert.ok(launch.removed-launch.first<4800,'bounded animation: '+JSON.stringify(launch));
  }else{
   assert.equal(launch.changes,0,'reduced motion stays still');
   assert.ok(launch.removed-launch.ready<1000,'no artificial wait with reduced motion');
  }
  console.log('OK launch timing '+reducedMotion+': '+JSON.stringify(launch));
  const reference=await browser.newPage({viewport:{width:414,height:896},deviceScaleFactor:2,reducedMotion,serviceWorkers:'block'});
  try{
   await reference.route('**/*',r=>r.request().url().startsWith(base+'/reference/')?r.continue():r.abort());
   await reference.goto(base+'/reference/');
   await reference.locator('#appHome').waitFor({state:'visible'});
   const styles=async p=>p.evaluate(()=>{
    const selectors=['.app','.app>header','.brand','.subbrand','.brandmark','#appHome h1','#appHome .lead','#appHome .hero','#appHome .hero h2','#appHome .primary','#appHome .sectionhead h3','#appNav'];
    const props=['backgroundColor','color','fontFamily','fontSize','fontWeight','lineHeight','padding','margin','borderRadius','letterSpacing','display','gap'];
    return selectors.map(s=>{const el=document.querySelector(s);if(!el)throw Error('Missing '+s);const css=getComputedStyle(el);return [s,...props.map(k=>css[k])];});
   });
   assert.deepEqual(await styles(page),await styles(reference),'Native interior must match the current production UI');
  }finally{await reference.close();}
  if(reducedMotion==='no-preference'){
   const backup={format:'lotoscan-backup',version:1,storageKey:'lotoscan_tickets_v010',tickets:[{id:'native-test',game:'bonoloto',date:'2026-12-10',number:'1 2 3 4 5 6'}]};
   page.on('dialog',d=>d.accept());
   await page.locator('#appNav button[data-screen="appWallet"]').click();
   await page.locator('#appImportFile').setInputFiles({name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});
   await page.waitForFunction(()=>sessionStorage.getItem('mock-native:lotoscan-wallet-a.json')!==null);
   await page.waitForFunction(()=>document.querySelector('#allTickets')?.textContent.includes('Bonoloto'));
   await page.reload();
   await page.locator('#nativeLaunch').waitFor({state:'detached',timeout:6500});
   await page.locator('#appNav button[data-screen="appWallet"]').click();
   await page.waitForFunction(()=>document.querySelector('#allTickets')?.textContent.includes('Bonoloto'));
   assert.equal(await page.evaluate(()=>localStorage.getItem('lotoscan_integration_wallet_v1')),null);
   const old=await page.evaluate(()=>sessionStorage.getItem('mock-native:lotoscan-wallet-a.json'));
   await page.evaluate(()=>sessionStorage.setItem('mock-native-fail','yes'));
   backup.tickets.push({id:'failed-test',game:'euromillones',date:'2026-12-08',number:'1 2 3 4 5'});
   await page.locator('#appImportFile').setInputFiles({name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});
   await page.waitForTimeout(500);
   assert.equal(await page.evaluate(()=>sessionStorage.getItem('mock-native:lotoscan-wallet-a.json')),old);
   assert.equal(await page.evaluate(()=>sessionStorage.getItem('mock-native:lotoscan-wallet-b.json')),null);
   await page.locator('#appNav button[data-screen="appHome"]').click();
  }
  assert.deepEqual(errors,[]);
  await page.screenshot({path:'home-'+(process.env.BROWSER||'chromium')+'-'+reducedMotion+'.png'});
  await page.close();
 }
 console.log('OK native bundle opens offline; unchanged production UI; no launch overlay remains; reduced motion respected');
}finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
