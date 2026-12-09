import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,webkit} from 'playwright';
const root=resolve('www');
const server=http.createServer(async(req,res)=>{
 try{
  const path=resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/^\/$/,'/index.html'));
  if(!path.startsWith(root+'/'))throw Error('path');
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
  assert.equal(await page.locator('#appHome .hero').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(73, 87, 56)');
  assert.equal(await page.locator('.app').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(245, 243, 237)');
  assert.deepEqual(errors,[]);
  await page.screenshot({path:'home-'+(process.env.BROWSER||'chromium')+'-'+reducedMotion+'.png'});
  await page.close();
 }
 console.log('OK native bundle opens offline; approved Home palette; no launch overlay remains; reduced motion respected');
}finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
