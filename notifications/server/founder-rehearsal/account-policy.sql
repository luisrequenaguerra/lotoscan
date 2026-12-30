-- Rehearsal ONLY. Requires trusted account authentication before integration.
-- Do not apply to production D1 or replace existing installation grants.
-- One shared allocation across Apple, Android and web.
CREATE TABLE founder_account_policy(
 id INTEGER PRIMARY KEY CHECK(id=1),
 mode TEXT NOT NULL CHECK(mode IN('founder_window','paid_only')),
 issued INTEGER NOT NULL DEFAULT 0 CHECK(issued BETWEEN 0 AND 10000)
);
CREATE TABLE founder_account_entitlements(
 account_id TEXT PRIMARY KEY NOT NULL CHECK(length(account_id)=32),
 founder_number INTEGER UNIQUE CHECK(founder_number BETWEEN 1 AND 10000)
) WITHOUT ROWID;
-- A successful atomic insertion consumes exactly one ordinal.
CREATE TRIGGER founder_account_allocation AFTER INSERT ON founder_account_entitlements
WHEN NEW.founder_number IS NOT NULL
BEGIN
 UPDATE founder_account_policy SET issued=issued+1
 WHERE id=1 AND mode='founder_window' AND issued<10000 AND NEW.founder_number=issued+1;
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'invalid founder allocation') END;
END;
CREATE TRIGGER founder_account_immutable BEFORE UPDATE ON founder_account_entitlements
BEGIN SELECT RAISE(ABORT,'immutable entitlement'); END;
CREATE TRIGGER founder_account_policy_no_reopen BEFORE UPDATE ON founder_account_policy
WHEN (OLD.mode='paid_only' AND NEW.mode<>'paid_only') OR NEW.issued<OLD.issued
BEGIN SELECT RAISE(ABORT,'invalid founder policy transition'); END;
