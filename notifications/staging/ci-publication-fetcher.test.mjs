import assert from 'node:assert/strict';
import {createCiPublicationFetcher} from './ci-publication-fetcher.mjs';
const api='https://api.github.com/repos/luisrequenaguerra/lotoscan/actions/runs?head_sha=a',raw='https://raw.githubusercontent.com/luisrequenaguerra/lotoscan/a/resultados/selae-interfaz.json',pages='https://luisrequenaguerra.github.io/lotoscan/resultados/selae-interfaz.json';
const opts={method:'GET',redirect:'manual',headers:{Accept:'application/json'}};
const response=(status,headers={})=>new Response('fixture',{status,headers});
function fixture(sequence){let calls=[],waits=[],reports=[];const read=createCiPublicationFetcher({token:'synthetic-token',wait:async ms=>waits.push(ms),report:s=>reports.push(s),fetcher:async(url,init)=>{calls.push({url,init});const item=sequence.shift();if(item instanceof Error)throw item;return item}});return {read,calls,waits,reports}}
let f=fixture([response(503),response(200)]);assert.equal((await f.read(api,opts)).status,200);assert.deepEqual(f.waits,[1000]);assert.equal(f.calls[0].init.headers.Authorization,'Bearer synthetic-token');
for(const u of [raw,pages]){f=fixture([response(200)]);await f.read(u,opts);assert.equal(f.calls[0].init.headers.Authorization,undefined)}
f=fixture([response(429,{'retry-after':'2'}),response(200)]);assert.equal((await f.read(api,opts)).status,200);assert.deepEqual(f.waits,[2000]);
for(const r of [response(403),response(404),response(302),response(429,{'retry-after':'60'})]){f=fixture([r]);assert.equal(await f.read(api,opts),r);assert.equal(f.calls.length,1)}
f=fixture([response(503),response(503),response(503)]);assert.equal((await f.read(pages,opts)).status,503);assert.deepEqual(f.waits,[1000,2000]);
f=fixture([new Error('network'),response(200)]);assert.equal((await f.read(raw,opts)).status,200);assert.equal(f.calls.length,2);
f=fixture([]);await assert.rejects(f.read('https://example.com/',opts));assert.equal(f.calls.length,0);
console.log('CI publication fetch: scoped authentication, bounded retries and fail-closed behavior verified');
