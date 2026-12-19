// All production delivery work requires the isolated database and an attested,
// completed checkpoint. No caller option can disable this boundary.
const productionGuard="EXISTS(SELECT 1 FROM notification_production_guard WHERE id=1 AND environment='lotoscan-notifications-production-v1')";
const publicationClear=productionGuard+" AND EXISTS(SELECT 1 FROM publication_checkpoint c JOIN publication_batches b ON b.release=c.release JOIN publication_attestations a ON a.release=c.release WHERE c.id=1 AND b.state='done' AND b.superseded_by IS NULL AND a.base_release=b.base_release AND a.events_json=b.events_json AND a.blocked_json=b.blocked_json) AND NOT EXISTS(SELECT 1 FROM publication_batches WHERE state='active' AND superseded_by IS NULL)";
export {productionGuard,publicationClear};
