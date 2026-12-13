# Storage and encryption prototype — 2026-12-13

Not deployed. No live credentials, device tokens or ticket data. Only synthetic tests.

- storage.sql: proposed D1 schema, foreign-key cascading deletion, unique pending revision, indexed draw lookup, and transactional handoff from pending receipt to minimal notice. A repeated settlement cannot create a second notice for that revision while its tombstone remains. All clocks are intended to be server-controlled Unix seconds. D1 enables foreign-key enforcement by default.
- crypto.js: AES-256-GCM via Web Crypto; random 96-bit nonce, authenticated context binds installation, purpose, ticket and revision; key version allows decrypting previous ciphertext during rotation. No key material in GitHub. Worker-side encryption is not end-to-end encryption: the authorized checker needs plaintext transiently. Draw routing metadata remains visible to the database.
- Local tests: 14 crypto assertions under Node Web Crypto and 10 SQLite assertions. No D1 deployment or push provider tested.
- Outstanding before any live enrollment: per-game minimum-data projection and strict schema validation; installation authentication and credential generation; server-controlled expiry; monotonic revision/anti-replay protocol beyond tombstone lifetime, deletion and edit handling; transactional registration and route update; cancellation of queued notices on edits; grouped outbox claims with leases, bounded retries and recovery, push endpoint validation, trusted publication authentication, correction handling, key custody/rotation and backups/retention. A unique database row is not a guarantee of exactly-once delivery.
- Only a separate staging database with synthetic data may be used for next tests. Do not attach this schema to current production data or enable billing.

References: https://developers.cloudflare.com/d1/sql-api/foreign-keys/ ; https://developers.cloudflare.com/d1/worker-api/d1-database/ ; https://developers.cloudflare.com/workers/runtime-apis/web-crypto/ .
