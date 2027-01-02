# El Niño 2027 — isolated capture pilot
Not a prize calculator. No UI, production writes, or push notifications. The draw identity and gate fields are hypotheses carried from the Christmas investigation, not verified against a live El Niño payload.

## Before deployment
- Confirm permitted use, access, polling rate and retention with source terms. No evasion or session replay.
- Create dedicated D1 `lotoscan-lnac-pilot-db`, initialize using schema.sql. Do not bind a production database.
- Copy wrangler.example.toml to local wrangler.toml and insert the actual database ID. Keep PILOT_ENABLED=0 until authorized; RETAIN_RAW=0 until retention is permitted. If raw retention is not permitted, only hashes, sizes and metadata are retained and later replay may be impossible.
- Run a local scheduled smoke test with mocked clock/network/database before activation. Test the real Cloudflare deployment preflight independently.
- Deploy from this directory using Wrangler or configure an isolated Worker manually. No public HTTP endpoint.

## Schedule (Europe/Madrid)
- Jan 3–5 at 11:00: one preflight (configuration + state only).
- Jan 6, 11:50 to 13:58: once every two minutes. Outside the window, no outbound calls, even if an old cron remains. Max 65 live slots; the provisional endpoint is requested only if both gates are explicitly true and both observed IDs match.
- No retry on refusal or rate limiting (401/403/429); persistent halt. To stop manually disable PILOT_ENABLED or set control.halt=1. Investigate rather than clearing automatically.
- If config/state schema differs, inspect private evidence; never loosen the draw gate without confirming identity.
- No automatic promotion of snapshots, and no "not winning" conclusion from missing records.

## Inspection
```sql
SELECT scheduled_at, mode, status, details FROM observations ORDER BY scheduled_at;
SELECT kind, sha, first_seen, bytes FROM snapshots ORDER BY first_seen;
SELECT * FROM control;
```
Keep original snapshots private and do not commit them. Compare the first valid provisional observation with the first verified definitive publication captured by the existing system. Once the actual El Niño schema is known, implement rules specific to model 114 and independently reconcile all 100,000 numbers against official results. A structure-only pass never authorizes publication.

## Remaining
Cloudflare access and D1 integration have not been tested; no resource has been created/deployed by this commit. The preflight tests configuration/state access only, not the conditional provisional endpoint. The original Python capture remains a fallback, not a simultaneous poller. Do not run both concurrently.
