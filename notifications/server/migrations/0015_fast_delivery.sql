-- Candidate additive migration for the fast notification rollout only.
-- Sequence 0015 on this candidate; coordinate founder migration #293 before merge.
-- Existing receipt registry, revision heads, outbox and checkpoint unchanged.
-- Opt-in daily reservation ledger; inert unless enabled.
-- Conservative reservations, not a Cloudflare billing counter.
CREATE TABLE notification_tick_budget(
 day TEXT PRIMARY KEY NOT NULL CHECK(length(day)=10),
 reserved_writes INTEGER NOT NULL CHECK(reserved_writes>=0),
 reserved_reads INTEGER NOT NULL CHECK(reserved_reads>=0)
) WITHOUT ROWID;

-- Durable activation slots; inert unless the queue is enabled.
-- A wake contains no user data. The existing notice outbox remains authoritative.
CREATE TABLE notification_delivery_wake (
 slot INTEGER PRIMARY KEY CHECK(slot BETWEEN 1 AND 5),
 token TEXT NOT NULL UNIQUE CHECK(length(token)=32),
 started_at INTEGER NOT NULL,
 due_at INTEGER NOT NULL,
 lease_until INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN('queued','running'))
);
CREATE TABLE notification_wake_budget (
 day TEXT PRIMARY KEY NOT NULL CHECK(length(day)=10),
 reserved_ops INTEGER NOT NULL CHECK(reserved_ops>=0)
) WITHOUT ROWID;
