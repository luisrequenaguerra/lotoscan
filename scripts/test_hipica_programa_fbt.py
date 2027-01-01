"""FBT fallback scheduling tests, no network or publication."""
import json
import tempfile
import unittest
from pathlib import Path
from email.message import Message
from hipica_programa_fbt import calendar_url,meeting_url,discover,parse_schedule
from hipica_programa_compartido import cycle,INDEX,INDEX_LOTU
from hipica_calendario_operativo import PUBLIC,CACHE
from hipica_calendario_coordinado import local,slots
from hipica_sondeo_operativo import schedules
from publicar_programa_hipico_piloto import Transport,STATE

DAY="2027-02-16"
CAL_URL=calendar_url(DAY)
MID=58001
MEETING=meeting_url(MID)
ROW={"fecha":DAY,"sede":"trote_balear","estado":"programada_anual"}
CAL={"version":1,"jornadas":[ROW]}
TIMES=["11:00","11:30","12:00","12:30","13:00","13:30"]
def calendar(events):
    return ('<h2>Calendario Eventos carreras</h2><script>new FullCalendar.Calendar(el,{events:'+json.dumps(events)+'});</script>').encode()
EVENT={"title":"Son Pardo","start":DAY,"url":"jornada.php?idPrograma="+str(MID)}
HTML=calendar([EVENT])
def meeting(times=TIMES,name="Son Pardo"):
    return ('<h2>Hipòdrom '+name+'</h2><p>16-02-2027</p><table>'+
            ''.join(f'<tr><td>{i} {t} h</td><td><a href="verCarrera.php?idCarrera={59000+i}&amp;idTipo=1">Premi {i}</a></td></tr>' for i,t in enumerate(times,1))+'</table>').encode()
def at(t):return local(DAY+"T"+t+":00+01:00")
def initialize(root):
    for path,val in ((PUBLIC,CAL),(STATE,{"last":0,"until":0,"reservations_v2":[]})):
        p=root/path;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(val))

class FBTSchedule(unittest.TestCase):
    def test_both_venues_and_ambiguous_dates(self):
        for venue,name in [(1,"Son Pardo"),(2,"Manacor")]:
            raw=calendar([dict(EVENT,title=name)])
            self.assertEqual(discover(raw,DAY,CAL_URL),{"venue_id":venue,"meeting_id":MID,"source":MEETING})
            meta=parse_schedule(meeting(name=name),DAY,MEETING,raw,DAY)
            self.assertEqual(meta["times"],TIMES)
            self.assertEqual(meta["coverage"],"physical_meeting")
        for raw in (calendar([EVENT,dict(EVENT,title="Manacor",url="jornada.php?idPrograma=58002")]),
                    calendar([EVENT,{"title":"Manacor","start":DAY}]),
                    calendar([{"title":"Son Pardo","start":DAY}]),
                    calendar([dict(EVENT,start="2027-02-17")]),
                    calendar([dict(EVENT,url="https://evil.example/jornada.php?idPrograma=58001")])):
            with self.assertRaises(ValueError):discover(raw,DAY,CAL_URL)
        for raw in (meeting(name="Manacor"),meeting(TIMES[:4]),meeting(TIMES[:-1]+["12:00"]),
                    meeting().replace(b"16-02-2027",b"17-02-2027"),
                    meeting().replace(b"idCarrera=59006",b"idCarrera=59005")):
            with self.assertRaises(ValueError):parse_schedule(raw,DAY,MEETING,HTML,DAY)
        with self.assertRaises(ValueError):parse_schedule(meeting(),DAY,meeting_url(58002),HTML,DAY)

    def test_bounded_cycle_and_quintuple_only(self):
        calls=[]
        def fetch(url,*args):
            calls.append(url)
            return 200,{INDEX:b"<html/>",INDEX_LOTU:b"<html/>",CAL_URL:HTML,MEETING:meeting()}[url],{}
        kwargs=dict(max_requests=2,secondary_sources=True)
        cache,report=cycle(CAL,{},at("08:15"),set(),fetch,**kwargs)
        self.assertEqual(calls,[INDEX])
        self.assertTrue(cache[DAY]["fbt_eligible"])
        calls.clear()
        cache,report=cycle(CAL,cache,at("11:15"),set(),fetch,**kwargs)
        self.assertEqual(calls,[CAL_URL,MEETING])
        self.assertEqual(report["requests"],2)
        self.assertEqual(report["draw_requests"],0)
        self.assertFalse(report["dispatch"])
        self.assertNotIn("metadata",cache[DAY])
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);initialize(root);p=root/CACHE;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(cache))
            s=schedules(root,ROW,at("11:15"))
            self.assertEqual(s["QUPL"]["venue_early_check"],DAY+"T14:30:00+01:00")
            self.assertIn(at("15:30"),slots(s["QUPL"]))
            self.assertEqual(s["LOTU"]["first_check"],DAY+"T21:45:00+01:00")
            cache[DAY]["venue_schedule"]["calendar_sha256"]="wrong"
            p.write_text(json.dumps(cache))
            self.assertNotIn("venue_early_check",schedules(root,ROW,at("11:15"))["QUPL"])
        calls.clear()
        _,report=cycle(CAL,cache,at("14:15"),set(),fetch,**kwargs)
        self.assertEqual(calls,[INDEX_LOTU])

    def test_block_and_missing_meeting(self):
        calls=[]
        def blocked(url,*args):
            calls.append(url);raise OSError("HTTP 429")
        old={DAY:{"fbt_eligible":True,"failures":3,"retry_at":at("07:00").isoformat(),"fbt_checked":DAY}}
        cache,report=cycle(CAL,old,at("08:15"),set(),blocked,max_requests=2,secondary_sources=True)
        self.assertEqual(calls,[INDEX])
        self.assertNotIn("fbt_eligible",cache[DAY])
        self.assertEqual(cache[DAY]["retry_at"],"2027-02-17T08:15:00+01:00")
        _,report=cycle(CAL,cache,at("11:15"),set(),lambda *_:self.fail("blocked"),max_requests=2,secondary_sources=True)
        self.assertEqual(report["requests"],0)
        calls.clear()
        def missing(url,*args):
            calls.append(url);return 200,calendar([dict(EVENT,start="2027-02-17")]),{}
        old={DAY:{"fbt_eligible":True,"failures":1,"retry_at":at("07:00").isoformat()}}
        cache,report=cycle(CAL,old,at("08:15"),set(),missing,max_requests=2,secondary_sources=True)
        self.assertEqual(calls,[CAL_URL])
        self.assertNotIn("venue_schedule",cache[DAY])

    def test_transport_requires_discovery_and_exact_allowlist(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);initialize(root)
            now=[at("08:15").timestamp()];calls=[]
            def sleep(seconds):now[0]+=seconds
            class Response:
                status=200
                def __init__(self,url):
                    self.url=url;self.headers=Message();self.headers["Content-Type"]="text/html"
                def geturl(self):return self.url
                def read(self,n):return (HTML if self.url==CAL_URL else meeting())[:n]
                def __enter__(self):return self
                def __exit__(self,*args):pass
            def opener(req,timeout):
                calls.append(req.full_url);return Response(req.full_url)
            t=Transport(root,clock=lambda:now[0],sleep=sleep,opener=opener,check=lambda _:None,persist=lambda *_:None,permanent=True)
            with self.assertRaises(ValueError):t(MEETING,"text/html",{})
            with self.assertRaises(ValueError):t(CAL_URL+"&extra=1","text/html",{})
            self.assertEqual(calls,[])
            t(CAL_URL,"text/html",{})
            with self.assertRaises(ValueError):t(meeting_url(MID+1),"text/html",{})
            t(MEETING,"text/html",{})
            self.assertEqual(calls,[CAL_URL,MEETING])
            with self.assertRaises(OSError):t(CAL_URL,"text/html",{})

if __name__=="__main__":unittest.main(verbosity=2)
