-- Opt-in integration rehearsal; not yet part of deployed migrations.
-- Conservative reservations, not a Cloudflare billing counter.
CREATE TABLE notification_tick_budget(
 day TEXT PRIMARY KEY NOT NULL CHECK(length(day)=10),
 reserved_writes INTEGER NOT NULL CHECK(reserved_writes>=0),
 reserved_reads INTEGER NOT NULL CHECK(reserved_reads>=0)
) WITHOUT ROWID;
