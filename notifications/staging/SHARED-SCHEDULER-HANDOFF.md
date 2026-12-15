# Shared scheduler handoff (prepared, not enabled)
Target scheduler inspected at d826096e96c22e64a2da8eceea387d9e4c062fba on despliegue/cloudflare-lnac-observacion. Its dashboard-worker.mjs already has */5 * * * * and independent LNAC/V2 recurring dispatch. Do not edit that live branch from the notifications feature work without coordinating the integration.

The notifications Worker now exports named internal RPC entrypoint PublicationRecovery. Its sole recoverPending(scheduledTime) capability can only ask the existing guarded recovery engine to process at most one eligible page. It accepts a fresh ten-minute UTC slot, not arbitrary job or ticket data. No public recovery HTTP path, no new Cron, no scheduler access to D1 or publisher signing key. Both switches must explicitly be enabled before use; notification switch remains 0 in wrangler.toml. The cron path is mutually exclusive with binding mode.

After the named entrypoint is successfully deployed, copy scheduler-recovery-adapter.mjs to infra/cloudflare-lnac-shadow/ (or equivalent path in current scheduler). Add to the existing scheduler's Wrangler config, not the notification config:

```toml
[[services]]
binding = "NOTIFICATIONS_RECOVERY"
service = "lotoscan-notifications-staging"
entrypoint = "PublicationRecovery"
```

Add NOTIFICATIONS_RECOVERY_ENABLED = "0" under its existing [vars]. Import recoverNotifications from the copied adapter and invoke independently inside scheduled(event,env,ctx), using the actual ScheduledController event. Prefer a separate ctx.waitUntil task with error handling, not a dependency of LNAC or V2. Log only the returned bounded state, no credentials. Keep the existing five-minute cron unchanged. Verify with switches off, then enable scheduler-side and target-side only after reviewing live CPU, binding metrics, and the empty-ticket D1 guard. Revert via either switch. Calls are due only on even ten-minute slots (144/day max under normal scheduling, not a guarantee under platform retries). Concurrent requests rely on existing lease fencing; this adapter does not guarantee per-slot deduplication. No immediate reattempt for a binding error; next slot recovers. No change to source polling or missed-initial-publication fallback.

References: https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/rpc/
