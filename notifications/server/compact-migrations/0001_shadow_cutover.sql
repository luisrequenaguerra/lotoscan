-- Isolated rehearsal only. Not in the deployed migrations directory.
-- Single installation at a time; original registry remains authoritative.
CREATE TABLE compact_cutover_shadow(
 slot INTEGER PRIMARY KEY CHECK(slot=1),
 installation_id TEXT NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
 token TEXT NOT NULL CHECK(length(token)=32),
 revision INTEGER NOT NULL CHECK(revision>0),
 expires_at INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN('building','ready')),
 payload TEXT,
 CHECK((state='building' AND payload IS NULL) OR
       (state='ready' AND json_valid(payload) AND json_type(payload)='array'))
);
CREATE TRIGGER compact_shadow_pending_tickets_insert AFTER INSERT ON pending_tickets
BEGIN DELETE FROM compact_cutover_shadow WHERE installation_id=NEW.installation_id; END;
CREATE TRIGGER compact_shadow_pending_tickets_update AFTER UPDATE ON pending_tickets
BEGIN DELETE FROM compact_cutover_shadow WHERE installation_id IN(OLD.installation_id,NEW.installation_id); END;
CREATE TRIGGER compact_shadow_pending_tickets_delete AFTER DELETE ON pending_tickets
BEGIN DELETE FROM compact_cutover_shadow WHERE installation_id=OLD.installation_id; END;
CREATE TRIGGER compact_shadow_draw_routes_insert AFTER INSERT ON draw_routes
BEGIN DELETE FROM compact_cutover_shadow WHERE installation_id=NEW.installation_id; END;
CREATE TRIGGER compact_shadow_draw_routes_update AFTER UPDATE ON draw_routes
BEGIN DELETE FROM compact_cutover_shadow WHERE installation_id IN(OLD.installation_id,NEW.installation_id); END;
CREATE TRIGGER compact_shadow_draw_routes_delete AFTER DELETE ON draw_routes
BEGIN DELETE FROM compact_cutover_shadow WHERE installation_id=OLD.installation_id; END;
CREATE TRIGGER compact_shadow_ticket_heads_insert AFTER INSERT ON ticket_heads
BEGIN DELETE FROM compact_cutover_shadow WHERE installation_id=NEW.installation_id; END;
CREATE TRIGGER compact_shadow_ticket_heads_update AFTER UPDATE ON ticket_heads
BEGIN DELETE FROM compact_cutover_shadow WHERE installation_id IN(OLD.installation_id,NEW.installation_id); END;
CREATE TRIGGER compact_shadow_ticket_heads_delete AFTER DELETE ON ticket_heads
BEGIN DELETE FROM compact_cutover_shadow WHERE installation_id=OLD.installation_id; END;
CREATE TRIGGER compact_shadow_installation_update AFTER UPDATE ON installations
BEGIN DELETE FROM compact_cutover_shadow WHERE installation_id IN(OLD.id,NEW.id); END;
CREATE TRIGGER compact_shadow_publication_insert AFTER INSERT ON publication_batches
BEGIN DELETE FROM compact_cutover_shadow; END;
CREATE TRIGGER compact_shadow_checkpoint_update AFTER UPDATE ON publication_checkpoint
BEGIN DELETE FROM compact_cutover_shadow; END;
CREATE TRIGGER compact_shadow_checkpoint_delete AFTER DELETE ON publication_checkpoint
BEGIN DELETE FROM compact_cutover_shadow; END;
CREATE TRIGGER compact_shadow_guard_delete AFTER DELETE ON notification_production_guard
BEGIN DELETE FROM compact_cutover_shadow; END;
