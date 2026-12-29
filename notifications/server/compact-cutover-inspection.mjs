// Read-only compatibility gate for a future production cutover.
// Never reads ciphertext, keys, IDs in results, or alters dispatch state.
// Does not authorize migration: route equivalence, expiry, replay, correction,
// and exclusive ownership still require an integrated cutover test.
async function inspectCompactCutover({db,nowSeconds}){
 const now=nowSeconds();
 if(!Number.isSafeInteger(now)||now<1)throw Error('clock');
 const sql=`WITH live AS (
 SELECT p.installation_id,p.ticket_id,p.revision
 FROM pending_tickets p JOIN installations i ON i.id=p.installation_id
 JOIN ticket_heads h ON h.installation_id=p.installation_id AND h.ticket_id=p.ticket_id AND h.revision=p.revision
 WHERE p.expires_at>? AND i.expires_at>? AND i.platform='web' AND h.state='pending'
 ), shapes AS (
 SELECT l.installation_id,l.ticket_id,l.revision,count(r.draw_key) n,
 sum(CASE WHEN r.draw_key LIKE '____:date:____-__-__' THEN 1 ELSE 0 END) dates,
 min(r.draw_key) first_key
 FROM live l LEFT JOIN draw_routes r ON r.installation_id=l.installation_id AND r.ticket_id=l.ticket_id AND r.revision=l.revision
 GROUP BY l.installation_id,l.ticket_id,l.revision
 ), oversized AS (
 SELECT count(*) n FROM shapes WHERE n=1 AND dates=1 GROUP BY installation_id,first_key HAVING count(*)>10
 )
 SELECT (SELECT count(*) FROM notification_production_guard WHERE id=1 AND environment='lotoscan-notifications-production-v1') guard,
 (SELECT count(*) FROM live) pending,
 (SELECT count(*) FROM shapes WHERE n=1 AND dates=1) ordinary,
 (SELECT count(*) FROM shapes WHERE n>1 AND n=dates) passes,
 (SELECT count(*) FROM shapes WHERE n=0 OR n<>dates) other,
 (SELECT count(*) FROM oversized) oversized_groups,
 (SELECT count(*) FROM notices WHERE status='queued') queued,
 (SELECT count(*) FROM notification_deliveries WHERE state IN('prepared','dispatching')) deliveries,
 (SELECT count(*) FROM publication_batches WHERE state='active' AND superseded_by IS NULL) active_publications`;
 const row=await db.prepare(sql).bind(now,now).first();
 if(!row||row.guard!==1||['pending','ordinary','passes','other','oversized_groups','queued','deliveries','active_publications'].some(k=>!Number.isSafeInteger(row[k])||row[k]<0)||row.pending!==row.ordinary+row.passes+row.other)throw Error('cutover inspection');
 const {guard,...counts}=row;
 return {counts,state:counts.queued||counts.deliveries||counts.active_publications?'drain_required':counts.other||counts.oversized_groups?'legacy_required':'shape_compatible',authorized:false};
}
export {inspectCompactCutover};
