import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {geometry,pathsAt,svgMark,decorateStartup,signalReady,colors,periodMs,minimumMs,maximumMs,fadeMs} from './startup.mjs';
const png=await readFile(new URL('../../icons/icon-512.png',import.meta.url));
test('approved icon geometry: nine front and nine back slats',()=>{
 const g=geometry(png);
 assert.equal(g.bands.length,18);
 assert.ok(g.fixed.startsWith('M'));
 assert.equal(periodMs,10000);
 assert.deepEqual(colors,{background:'#f5f3ed',olive:'#495738'});
 for(let i=0;i<720;i++){
  const a=i*Math.PI/360,d=pathsAt(a,g.bands);
  assert.ok(d.length>100&&!/NaN|Infinity/.test(d));
  const visible=(d.match(/M/g)||[]).length;
  assert.ok(visible>=14&&visible<=22);
 }
 assert.equal(pathsAt(0,g.bands),pathsAt(2*Math.PI,g.bands));
 assert.ok(svgMark(g).includes('fill="#495738"'));
});
test('native-only overlay includes fail-safe, motion preference and synchronous readiness signal',()=>{
 const html=decorateStartup('<html><head></head><body><main>Home</main></body></html>',png);
 assert.equal(minimumMs,3000);assert.equal(maximumMs,4000);assert.equal(fadeMs,280);
 assert.match(html,/pointer-events:auto/);
 assert.match(html,/#nativeLaunch\.finished\{opacity:0;pointer-events:none\}/);
 assert.match(html,/prefers-reduced-motion/);
 assert.match(html,/minimum=3000,maximum=4000,fade=280/);
 assert.match(html,/deadline=setTimeout\(close,motion.matches\?900:maximum\)/);
 assert.match(html,/ready&&\(minimumReached\|\|motion.matches\)/);
 assert.match(html,/nativeLaunchFailsafe 1ms 4400ms/);
 assert.match(html,/period=10000/);
 assert.match(html,/id="nativeLaunchBars"/);
 // Every injected style selector must be scoped to the launch overlay.
 const css=html.match(/<style>([\s\S]*?)<\/style>/)[1];
 assert.doesNotMatch(css,/data-lotoscan-native|#appHome|\.app\b|\.brand\b|--bg\s*:/);
 const base='<html><head><style>.app{background:red}</style></head><body><main id="appHome">Home</main></body></html>';
 const decorated=decorateStartup(base,png);
 assert.ok(decorated.includes('<style>.app{background:red}</style>'));
 assert.ok(decorated.includes('<main id="appHome">Home</main>'));
 for(const script of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new Function(script[1]);
 assert.match(signalReady("setPreviewScreen('appHome');updateSourceNotice();void refreshHome();"),/lotoscan-native-ready/);
 assert.throws(()=>signalReady('different shell'));
});
