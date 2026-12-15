// Temporary read-only recovery probe, apart from a single non-personal receipt.
const probeStart=Date.parse('2026-12-15T08:00:00Z'),probeEnd=Date.parse('2026-12-15T12:00:00Z');
function probeWindow(env,now,slot){
 return env?.PUBLICATION_RECOVERY_PROBE==='1'&&env.PUBLICATION_RECOVERY_ENABLED==='0'&&env.PUBLICATION_RECOVERY_SOURCE==='binding'&&Number.isSafeInteger(now)&&now>=probeStart&&now<probeEnd&&Number.isSafeInteger(slot)&&slot>=probeStart&&slot<probeEnd;
}
async function recordRecoveryProbe(env,now,slot){
 if(!probeWindow(env,now,slot)||slot%600000!==0||slot>now+60000||now-slot>300000||env.LOTOSCAN_ENV!=='notifications-staging-v1'||env.PUBLICATION_PILOT_MODE!=='attested-general-staging'||env.PUBLICATION_INTAKE_ENABLED!=='1')return {state:'disabled'};
 const db=env.NOTIFICATIONS_DB;
 if(!db)throw Error('probe unavailable');
 // Only an empty, quiescent, attested staging database is eligible.
 // A single atomic statement prevents a race with registration or publication.
 const result=await db.prepare(`INSERT OR IGNORE INTO publication_recovery_probe(id,slot,observed_at,checkpoint)
 SELECT 1,?,?,c.release FROM publication_checkpoint c JOIN publication_batches b ON b.release=c.release
 JOIN publication_attestations a ON a.release=c.release
 WHERE c.id=1 AND b.state='done' AND b.superseded_by IS NULL
 AND a.base_release=b.base_release AND a.events_json=b.events_json AND a.blocked_json=b.blocked_json
 AND EXISTS(SELECT 1 FROM notification_test_guard WHERE id=1 AND environment='lotoscan-notifications-staging-v1')
 AND NOT EXISTS(SELECT 1 FROM publication_batches WHERE state='active' AND superseded_by IS NULL)
 AND NOT EXISTS(SELECT 1 FROM installations) AND NOT EXISTS(SELECT 1 FROM pending_tickets)
 AND NOT EXISTS(SELECT 1 FROM draw_routes) AND NOT EXISTS(SELECT 1 FROM notices)
 AND NOT EXISTS(SELECT 1 FROM notification_deliveries)`).bind(slot,now).run();
 if(result?.success!==true)throw Error('probe unavailable');
 const receipt=await db.prepare('SELECT slot,observed_at,checkpoint FROM publication_recovery_probe WHERE id=1').first();
 if(!receipt)return {state:'disabled'};
 return {state:'probe_ok'};
}
async function readRecoveryProbe(db){
 const schema=await db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='publication_recovery_probe'").first();
 if(schema?.n!==1)return {migrationReady:false,receipt:null};
 const receipt=await db.prepare('SELECT slot,observed_at,checkpoint FROM publication_recovery_probe WHERE id=1').first();
 if(receipt&&(!Number.isSafeInteger(receipt.slot)||receipt.slot%600000!==0||receipt.slot<probeStart||receipt.slot>=probeEnd||!Number.isSafeInteger(receipt.observed_at)||receipt.observed_at<probeStart||receipt.observed_at>=probeEnd||receipt.observed_at<receipt.slot-60000||receipt.observed_at>receipt.slot+300000||!/^[a-f0-9]{40}$/.test(receipt.checkpoint)))throw Error('invalid probe receipt');
 return {migrationReady:true,receipt:receipt?{slot:receipt.slot,observed_at:receipt.observed_at,checkpoint:receipt.checkpoint}:null};
}
export {probeWindow,recordRecoveryProbe,readRecoveryProbe,probeStart,probeEnd};
