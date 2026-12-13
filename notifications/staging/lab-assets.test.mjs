import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assets} from './lab-assets.mjs';
for(const [path,item] of Object.entries(assets)){const file=path==='/lab/'?'lab/index.html':path.slice(1);assert.equal(item.body,readFileSync(new URL(file,import.meta.url),'utf8'));}
console.log('Lab assets match source files');
