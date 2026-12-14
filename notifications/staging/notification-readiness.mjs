// One read-only SQL statement for idle recovery. No provider/SELAE requests.
async function notificationReadiness(db,now,deliveryEnabled){
 if(!Number.isSafeInteger(now)||now<120)throw Error('clock');
 const sql=`WITH active AS (SELECT release FROM publication_batches WHERE state='active' AND superseded_by IS NULL LIMIT 1)
 SELECT
 EXISTS(SELECT 1 FROM active) AS active,
 EXISTS(SELECT 1 FROM active b WHERE NOT EXISTS(SELECT 1 FROM publication_jobs j WHERE j.release=b.release AND j.state<>'done')
 OR EXISTS(SELECT 1 FROM publication_jobs j WHERE j.release=b.release AND ((j.state='queued' AND j.available_at<=?) OR (j.state='leased' AND j.lease_until<=?)))) AS publication_due,
 CASE WHEN ?=0 OR EXISTS(SELECT 1 FROM active) THEN 0 ELSE
 (EXISTS(SELECT 1 FROM notification_deliveries WHERE state='prepared' AND available_at<=? AND attempts<4)
 OR EXISTS(SELECT 1 FROM notification_deliveries WHERE state='dispatching' AND dispatch_until<=?)
 OR EXISTS(SELECT 1 FROM notices n JOIN installations i ON i.id=n.installation_id JOIN ticket_heads h ON h.installation_id=n.installation_id AND h.ticket_id=n.ticket_id AND h.revision=n.revision
 WHERE n.status='queued' AND n.delivery_id IS NULL AND n.ready_at<=? AND n.expires_at>? AND i.expires_at>? AND i.platform='web' AND h.state='closed'
 AND NOT EXISTS(SELECT 1 FROM notification_deliveries d WHERE d.installation_id=n.installation_id AND d.state IN ('prepared','dispatching')))) END AS delivery_due
 FROM notification_test_guard WHERE id=1 AND environment='lotoscan-notifications-staging-v1'`;
 const row=await db.prepare(sql).bind(now,now,deliveryEnabled?1:0,now,now,now-120,now,now).first();
 if(!row||![row.active,row.publication_due,row.delivery_due].every(v=>v===0||v===1))throw Error('guard or readiness');
 return {active:row.active===1,publicationDue:row.publication_due===1,deliveryDue:row.delivery_due===1};
}
export {notificationReadiness};
