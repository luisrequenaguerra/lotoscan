"""Bounded entry for the Cloudflare horse program dispatcher. No network."""
import datetime as dt
import re
from zoneinfo import ZoneInfo
TZ=ZoneInfo("Europe/Madrid")
SLOTS={"08:15","11:15","14:15"}
def permitted(now,slot):
    if not isinstance(now,dt.datetime) or now.utcoffset() is None:return False
    if slot=="":return True  # existing manual/legacy schedule entry
    if not isinstance(slot,str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}",slot):return False
    try:
        start=dt.datetime.fromisoformat(slot).replace(tzinfo=TZ)
        local=now.astimezone(TZ)
        return start.strftime("%H:%M") in SLOTS and local.date()==start.date() and dt.timedelta(0)<=local-start<dt.timedelta(hours=2)
    except (ValueError,TypeError,OverflowError):return False
