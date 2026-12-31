-- Compatibility acknowledgement, no receipt or notification data.
CREATE TABLE IF NOT EXISTS notification_capabilities (
 installation_id TEXT PRIMARY KEY NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
 endpoint_fingerprint TEXT NOT NULL CHECK(length(endpoint_fingerprint)=64),
 targeted_version INTEGER NOT NULL CHECK(targeted_version=2)
);
