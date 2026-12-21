"""Official Lototurf ball draw times, distinct from physical horse races.
Source: SELAE 2026 provisional horse calendar, dated 2026-03-03:
https://www.loteriasyapuestas.es/f/loterias/documentos/Apuestas_H%C3%ADpicas/calendarios/CALENDARIO_HIPICA_2026.pdf
Same rule in the provisional 2027 calendar dated 2026-12-15.
Only the December 27 pilot activates the new timing guard.
"""
import datetime as dt
from zoneinfo import ZoneInfo
TZ=ZoneInfo("Europe/Madrid")
PILOT_DAY="2026-12-27"

def lototurf_draw(day):
    d=dt.date.fromisoformat(day)
    t={3:dt.time(22,5),4:dt.time(21,40)}.get(d.weekday(),dt.time(21,15))
    return dt.datetime.combine(d,t,TZ)

def lototurf_first_check(day):
    # Provisional 30-minute scrutiny margin, not a publication promise.
    return lototurf_draw(day)+dt.timedelta(minutes=30)

def pilot_lotu_too_early(now,game,day):
    return game=="LOTU" and day==PILOT_DAY and now.astimezone(TZ)<lototurf_first_check(day)
