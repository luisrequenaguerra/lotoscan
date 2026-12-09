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
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  // No result service or other external dependency is available.
  await page.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
  await page.goto(base+'/');
  await page.locator('#appHome').waitFor({state:'visible'});
  await page.locator('#nativeLaunch').waitFor({state:'detached',timeout:3000});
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
  assert.deepEqual(errors,[]);
  await page.screenshot({path:'home-'+(process.env.BROWSER||'chromium')+'-'+reducedMotion+'.png'});
  await page.close();
 }
 console.log('OK native bundle opens offline; unchanged production UI; no launch overlay remains; reduced motion respected');
}finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
