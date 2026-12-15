"""Shared local-time guard for sports calendar maintenance (standard library only)."""
from datetime import datetime, time
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Europe/Madrid")

def maintenance_window(now):
    if now.utcoffset() is None:
        raise ValueError("timezone required")
    return time(8) <= now.astimezone(TZ).time() < time(18)

if __name__ == "__main__":
    print("eligible=" + str(maintenance_window(datetime.now(TZ))).lower())
