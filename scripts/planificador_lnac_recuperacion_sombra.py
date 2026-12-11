#!/usr/bin/env python3
"""Candidate late-run recovery, read-only. Not wired to any live dispatcher."""
import datetime as dt
import unittest
from sondeo_lnac_extraordinarios import MADRID, MODELS, OFFSETS, due

# Policy proposal: one missed slot only (the most recent), no catch-up burst,
# and stop automatically 72 hours after the calendar reference.
MAX_AGE = 72 * 60
FALLBACK_OFFSETS = (60, 180, 360, 540, 720, 1440, 2880)

def propose(row, now):
    if now.utcoffset() is None:
        raise ValueError("timezone required")
    now = now.astimezone(MADRID)
    if row.get("status") == "publicado":
        return {"action": "none", "reason": "published"}
    if row.get("kind") == "navidad" or row.get("model") == 108:
        return {"action": "none", "reason": "independent_christmas"}
    if row.get("kind") != "extraordinario" or row.get("model") not in MODELS:
        return {"action": "none", "reason": "unsupported_or_other"}
    try:
        day = dt.date.fromisoformat(row["date"])
        reference = row.get("source_time")
        try:
            raw = dt.datetime.fromisoformat(reference.replace("Z", "+00:00"))
            if len(reference) <= 10 or raw.date() != day:
                raise ValueError("Missing clock")
            start = raw.replace(tzinfo=MADRID)
            offsets = OFFSETS
        except (ValueError, TypeError, AttributeError):
            start = dt.datetime.combine(day, dt.time(12), MADRID)
            offsets = FALLBACK_OFFSETS
        # Same wall-clock convention as the existing production sondeo.
        if row.get("attempt_reference", reference) != reference:
            return {"action": "review", "reason": "changed_reference"}
        attempts = row.get("attempts", {})
        if not isinstance(attempts, dict) or any(
                str(int(k)) != k or int(k) not in offsets for k in attempts):
            return {"action": "review", "reason": "invalid_attempt_state"}
        elapsed = (now - start).total_seconds() / 60
        if elapsed > MAX_AGE:
            return {"action": "review", "reason": "recovery_horizon_expired"}
        eligible = [slot for slot in offsets if slot <= elapsed]
        if not eligible:
            return {"action": "none", "reason": "not_due"}
        slot = max(eligible)
        if any(int(a) >= slot for a in attempts):
            return {"action": "none", "reason": "already_attempted"}
        if due(row, now, attempts, True) is not None:
            return {"action": "legacy_due", "slot": slot}
        # Only make an extra proposal after the legacy 30-minute window closed.
        # Avoid a back-to-back recovery after a delayed previous attempt.
        for value in attempts.values():
            if not isinstance(value, dict) or not value.get("time"):
                return {"action": "review", "reason": "missing_attempt_time"}
            stamp = dt.datetime.fromisoformat(value["time"])
            if stamp.utcoffset() is None or stamp > now:
                return {"action": "review", "reason": "invalid_attempt_time"}
            if now - stamp < dt.timedelta(minutes=60):
                return {"action": "none", "reason": "cooldown"}
        return {"action": "recover", "slot": slot, "reason": "missed_window"}
    except (ValueError, KeyError, TypeError, AttributeError):
        return {"action": "review", "reason": "uncertain_state"}


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        self.start = dt.datetime(2026, 12, 6, 21, tzinfo=MADRID)
        self.row = dict(date="2026-12-06", model=82, kind="extraordinario",
                        source_time="2026-12-06T21:00:00Z",
                        attempt_reference="2026-12-06T21:00:00Z",
                        status="programado", attempts={})

    def at(self, minute):
        return propose(self.row, self.start + dt.timedelta(minutes=minute))

    def test_normal_windows_unchanged(self):
        for slot in OFFSETS:
            self.assertEqual(self.at(slot), {"action": "legacy_due", "slot": slot})
        self.assertEqual(self.at(59)["action"], "none")

    def test_missed_windows_latest_only(self):
        for minute, slot in [(210,180), (300,240), (1500,1440), (3000,2880), (4320,2880)]:
            self.assertEqual(self.at(minute), {"action":"recover","slot":slot,"reason":"missed_window"})
        self.assertEqual(self.at(4321)["reason"], "recovery_horizon_expired")

    def test_no_repeat_and_cooldown(self):
        self.row["attempts"] = {"240":{"time":(self.start+dt.timedelta(minutes=300)).isoformat()}}
        self.assertEqual(self.at(360)["reason"], "already_attempted")
        self.assertEqual(self.at(1500)["slot"], 1440)
        self.row["attempts"]["1440"] = {"time":(self.start+dt.timedelta(minutes=2890)).isoformat()}
        self.assertEqual(self.at(2925)["reason"], "cooldown")
        self.assertEqual(self.at(2950)["slot"], 2880)
        self.row["attempts"]["2880"] = {"time":(self.start+dt.timedelta(minutes=2950)).isoformat()}
        self.assertEqual(self.at(3000)["reason"], "already_attempted")

    def test_independent_and_unsupported(self):
        for kind,model in [("navidad",108),("desconocido",114),("ordinario",88)]:
            self.row.update(kind=kind,model=model)
            self.assertEqual(self.at(300)["action"], "none")
        self.row.update(kind="extraordinario",model=82,status="publicado")
        self.assertEqual(self.at(300)["reason"], "published")

    def test_missing_clock_and_changed_reference(self):
        self.row.update(source_time="2026-12-06",attempt_reference="2026-12-06")
        now=dt.datetime(2026,12,6,14,tzinfo=MADRID)
        self.assertEqual(propose(self.row,now)["slot"],60)
        self.row["attempt_reference"]="different"
        self.assertEqual(propose(self.row,now)["reason"],"changed_reference")

    def test_uncertainty(self):
        self.row["attempts"]={"x":{}}
        self.assertEqual(self.at(300)["action"],"review")
        self.row["attempts"]={"180":{}}
        self.assertEqual(self.at(300)["action"],"review")

if __name__ == "__main__":
    unittest.main(verbosity=2)
