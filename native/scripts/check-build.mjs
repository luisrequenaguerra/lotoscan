import assert from 'node:assert/strict';
import {readFile,readdir,access} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=resolve(dirname(fileURLToPath(import.meta.url)),'..'),root=resolve(here,'..'),out=join(here,'www');
const html=await readFile(join(out,'index.html'),'utf8'),shell=await readFile(join(out,'integration/app-shell.js'),'utf8');
assert.match(html,/data-lotoscan-native="true"/);
assert.doesNotMatch(html,/rel="manifest"|cdn\.jsdelivr\.net/);
assert.equal((html.match(/fetch\('https:\/\/luisrequenaguerra\.github\.io\/lotoscan\//g)||[]).length,5);
assert.match(shell,/const resultUrl=p=>new URL\(p,'https:\/\/luisrequenaguerra\.github\.io\/lotoscan\/'\)/);
assert.match(shell,/dataset\.lotoscanNative!=='true'&&'serviceWorker' in navigator/);
assert.match(html,/Permite el acceso a la cámara en los ajustes de LotoScan/);
assert.match(html,/getUserMedia\(\{video:\{facingMode:\{ideal:'environment'\},width:\{ideal:1920\},height:\{ideal:1080\}\},audio:false\}\)/);
assert.match(html,/visibilitychange',\(\)=>\{if\(document\.hidden\)\{scanSequence\+\+;stopPreviewCamera\(\)/);
new Function(shell);
for(const script of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new Function(script[1]);
for(const name of ['wallet-v1.js','wallet-service.js','prize-engine.js','game-selector-colors.css']){
 assert.deepEqual(await readFile(join(out,'integration',name)),await readFile(join(root,'integration',name)));
}
for(const path of ['vendor/jsQR.js','vendor/zxing.js','vendor/LICENSE-jsqr.txt','vendor/LICENSE-zxing.txt','icons/icon-512.png'])await access(join(out,path));
assert.deepEqual((await readdir(out)).sort(),['icons','index.html','integration','vendor']);
assert.doesNotMatch(await readFile(join(root,'index.html'),'utf8'),/data-lotoscan-native="true"/);
assert.match(html,/id="nativeLaunch" aria-hidden="true"/);
assert.match(html,/period=10000/);
assert.match(shell,/dispatchEvent\(new Event\('lotoscan-native-ready'\)\)/);
assert.doesNotMatch(await readFile(join(root,'index.html'),'utf8'),/id="nativeLaunch"/);
console.log('OK native bundle: local decoders, production engines unchanged, remote public data, approved launch, PWA isolated');
