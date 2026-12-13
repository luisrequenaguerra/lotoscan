import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
for(const [a,b] of [['../storage.sql','migrations/0001_storage.sql'],['../revision.sql','migrations/0002_revision.sql'],['guard.sql','migrations/0003_guard.sql']]){
 assert.deepEqual(readFileSync(new URL(a,import.meta.url)),readFileSync(new URL(b,import.meta.url)),b+' differs from audited schema');
}
const config=readFileSync(new URL('wrangler.toml',import.meta.url),'utf8');
assert.match(config,/^name = "lotoscan-notifications-staging"$/m);
assert.match(config,/^workers_dev = false$/m);
assert.match(config,/^preview_urls = false$/m);
assert.match(config,/^binding = "NOTIFICATIONS_DB"$/m);
assert.doesNotMatch(config,/^\s*(routes?|crons?|database_id|database_name)\s*=/m);
console.log('Staging migration copies and isolation settings verified');
