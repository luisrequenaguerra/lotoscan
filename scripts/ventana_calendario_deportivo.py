"""Shared local-time guard for sports calendar maintenance (standard library only)."""
import os
from datetime import datetime, time
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Europe/Madrid")

def maintenance_window(now, requested_day=''):
    if now.utcoffset() is None:
        raise ValueError("timezone required")
    local=now.astimezone(TZ)
    # Reject a delayed or malformed external order; manual and cron remain unchanged.
    if requested_day and requested_day!=local.date().isoformat():return False
    return time(8) <= local.time() < time(18)

if __name__ == "__main__":
    print("eligible=" + str(maintenance_window(datetime.now(TZ),os.environ.get('SPORTS_CF_DAY',''))).lower())
