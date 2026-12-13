import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const engine=readFileSync(new URL('../../integration/prize-engine.js',import.meta.url),'utf8');
// Embedded receipt modules are initialized on a local root; no sibling modules are needed.
assert.doesNotMatch(engine,/\brequire\s*\(\s*['"]\.\//);
for(const property of ['LotoScanReceipt','LotoScanEuromillonesEntries','LotoScanBonolotoReceipt'])assert.ok(engine.includes('factory(root.'+property+')'));
console.log('Shared engine bundling guard: all three embedded dependencies resolve via local root');
