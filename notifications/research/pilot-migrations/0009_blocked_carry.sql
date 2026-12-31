-- Completed checkpoints may contain unresolved draw identities. Every next
-- attested batch must explicitly retain or recover them before advancing.
CREATE TRIGGER publication_attestation_carry_guard BEFORE INSERT ON publication_attestations
WHEN EXISTS(
 SELECT 1 FROM json_each((SELECT blocked_json FROM publication_batches WHERE release=NEW.base_release AND state='done')) AS old
 WHERE NOT EXISTS(SELECT 1 FROM json_each(NEW.events_json) WHERE json_extract(value,'$.key')=json_extract(old.value,'$.key') AND json_extract(value,'$.draft.drawId')=json_extract(old.value,'$.drawId'))
 AND NOT EXISTS(SELECT 1 FROM json_each(NEW.blocked_json) WHERE json_extract(value,'$.key')=json_extract(old.value,'$.key') AND json_extract(value,'$.drawId')=json_extract(old.value,'$.drawId'))
)
BEGIN SELECT RAISE(ABORT,'attestation loses blocked draw'); END;
