import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
for(const [a,b] of [['../storage.sql','migrations/0001_storage.sql'],['../revision.sql','migrations/0002_revision.sql'],['guard.sql','migrations/0003_guard.sql']]){
 assert.deepEqual(readFileSync(new URL(a,import.meta.url)),readFileSync(new URL(b,import.meta.url)),b+' differs from audited schema');
}
const config=readFileSync(new URL('wrangler.toml',import.meta.url),'utf8');
assert.match(config,/^name = "lotoscan-notifications-staging"$/m);
assert.match(config,/^workers_dev = true$/m);
assert.match(config,/^main = "publisher-status-worker.mjs"$/m);
assert.match(config,/^preview_urls = false$/m);
assert.match(config,/^binding = "NOTIFICATIONS_DB"$/m);
assert.match(config,/^database_id = "3f1c9228-54b0-43d0-b73a-82744cb19a7b"$/m);
assert.match(config,/^database_name = "lotoscan-notifications-staging-notifications-db"$/m);
assert.equal((config.match(/^\s*database_id\s*=/gm)||[]).length,1);
assert.doesNotMatch(config,/^\s*(routes?|crons?|triggers)\s*=/m);
assert.match(config,/^PUBLICATION_PILOT_MODE = "attested-general-staging"$/m);
assert.match(config,/^PUBLICATION_INTAKE_ENABLED = "1"$/m);
const worker=readFileSync(new URL('worker.mjs',import.meta.url),'utf8');
assert.doesNotMatch(worker,/pilot-key-generation|pilotKeyGeneration/);
assert.match(worker,/PUBLICATION_PILOT_MODE==='status'/);
const entry=readFileSync(new URL('publisher-status-worker.mjs',import.meta.url),'utf8');
assert.doesNotMatch(entry,/lab-runtime|core\.mjs|delivery-runtime|pilot-key-generation/);
assert.match(entry,/async scheduled\(event,env\)\{return recover\.run\(event,env\)\}/);
assert.match(config,/^PUBLICATION_RECOVERY_ENABLED = "0"$/m);
assert.match(entry,/\['status','queue-pilot','process-pilot','attested-read-pilot','attested-queue-pilot','attested-process-pilot','attested-general-staging'\]\.includes\(env\.PUBLICATION_PILOT_MODE\)/);
console.log('Staging migration copies and isolation settings verified');
