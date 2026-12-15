-- One irreversible attempt for the isolated transport-only test. No personal data.
CREATE TABLE personal_pilot_push_test (
 slot INTEGER PRIMARY KEY CHECK(slot=1),
 attempted_at INTEGER NOT NULL,
 outcome TEXT NOT NULL CHECK(outcome IN ('attempted','accepted','invalid_endpoint','transient','configuration','permanent','unknown')),
 http_status INTEGER
);
