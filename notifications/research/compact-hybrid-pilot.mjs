// LAB ONLY. Explicit authenticated pilot setup, called after the existing
// atomic measurement gate. Additive and idempotent; never drop old indexes.
import {schema as cohortSchema} from './compact-pass-cohort.mjs';
import {hybridRecoverySchema} from './compact-mixed-queue.mjs';
const definitions=cohortSchema+hybridRecoverySchema;
// Split only these reviewed schema definitions. Trigger bodies are complete
// single statements, not semicolon-separated D1 exec() fragments.
const statements=definitions.match(/CREATE (?:TRIGGER[\s\S]*?\nEND;|(?:TABLE|INDEX)[\s\S]*?;)/g)?.map(s=>s.replace(/^CREATE (TABLE|INDEX|TRIGGER) /,'CREATE $1 IF NOT EXISTS '));
if(!statements||statements.length!==5)throw Error('pilot schema statements');
async function prepareHybridPilot(db,run){
 if(!Number.isInteger(run)||run<1||run>20)throw Error('pilot run');
 const marker=await db.prepare("SELECT environment,calls FROM lab_meter_guard WHERE id=1").first();
 if(marker?.environment!=='synthetic-meter-v1'||marker.calls!==run)throw Error('pilot guard');
 // Older experiments may leave terminal or pending fixtures. Only a
 // live reservation can interfere with global recovery. Never clean it
 // up as a side effect of this pilot.
 const active=await db.prepare("SELECT EXISTS(SELECT 1 FROM lab_mixed_jobs) OR EXISTS(SELECT 1 FROM lab_owner_draw WHERE state='dispatching') OR EXISTS(SELECT 1 FROM lab_pass WHERE state='dispatching') AS busy").first();
 if(!active||active.busy!==0)throw Error('pilot busy');
 const results=await db.batch(statements.map(s=>db.prepare(s)));
 if(!Array.isArray(results)||results.length!==5||results.some(x=>x.success!==true))throw Error('pilot schema');
 const schema=await db.prepare("SELECT count(*) n FROM sqlite_master WHERE name IN('lab_expired_work','lab_pass_cohort_routes','lab_pass_cohort_pending','lab_cohort_insert','lab_cohort_revision','lab_ordinary_global_expiry')").first();
 if(schema?.n!==6)throw Error('pilot index layout');
 return {layout:'additive-two-expiry-indexes',setupQueries:8,setupCalls:4,note:'Schema setup and preflight separate from delivery metadata. Existing legacy expiry index preserved. No backfill or cleanup of earlier fixtures.'};
}
export {prepareHybridPilot,statements};
