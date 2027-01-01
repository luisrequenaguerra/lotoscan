"""Shared program cache and hybrid source policy; injected transport only.

An official program is useful independently of when results are available.
Never require JCE publication to plan SELAE checks, and never replace the
currently certified evidence collector with an unvalidated HTML candidate.
"""
import datetime as dt
import hashlib
import re
from html.parser import HTMLParser
from urllib.parse import urljoin,urlsplit,quote,unquote
from hipica_programa_horarios import official_program_source,parse_pdf
from hipica_calendario_coordinado import program_schedule,local,GAMES
from hipica_programa_zarzuela import source_url,parse_schedule
from hipica_programa_san_sebastian import SOURCE as SS_SOURCE,parse_schedule as ss_schedule
from hipica_programa_gha import discover_program as gha_program,parse_schedule as gha_schedule
from hipica_programa_fbt import calendar_url as fbt_calendar_url,discover as fbt_discover,parse_schedule as fbt_schedule
from hipica_programa_andalucia import discover as andalucia_discover,parse_schedule as andalucia_schedule

INDEX="https://www.loteriasyapuestas.es/es/quintuple-plus/programa-favoritos-y-retirados"

INDEX_LOTU="https://www.loteriasyapuestas.es/es/lototurf/programa-favoritos-y-retirados"

class Anchors(HTMLParser):
    def __init__(self,html):
        super().__init__(convert_charrefs=True);self.links=[];self.feed(html);self.close()
    def handle_starttag(self,tag,attrs):
        if tag=="a":self.links.append(dict(attrs).get("href",""))

def discover(html,days,index=INDEX):
    links={d:set() for d in days}
    for href in Anchors(html).links:
        url=urljoin(index,href)
        for day in days:
            try:official_program_source(url,day)
            except ValueError:continue
            u=urlsplit(url)
            links[day].add(u._replace(path=quote(unquote(u.path),safe="/")).geturl())
    if any(len(v)>1 for v in links.values()):raise ValueError("ambiguous official program")
    return {d:next(iter(v)) for d,v in links.items() if v}

def index_diagnostic(raw,days,links,index=INDEX):
    """Bounded diagnostics from the already downloaded public index.
    Do not approve unrecognized URLs or print query strings/credentials.
    """
    html=raw.decode("utf-8")
    anchors=Anchors(html).links
    result={}
    for day in days:
        d=dt.date.fromisoformat(day)
        tokens=(d.strftime("%d_%m_%y"),d.strftime("%d_%m_%Y"),d.strftime("%d-%m-%Y"),d.strftime("%d-%m-%y"),d.strftime("%Y%m%d"),day,d.strftime("%d/%m/%Y"))
        tokens+=tuple(f"{dd}_{mm}_{yy}" for dd in {str(d.day),f"{d.day:02d}"} for mm in {str(d.month),f"{d.month:02d}"} for yy in (d.strftime("%y"),str(d.year)))
        candidates=set()
        for href in anchors:
            try:u=urlsplit(urljoin(index,href))
            except ValueError:continue
            if u.scheme!="https" or u.netloc!="www.loteriasyapuestas.es":continue
            path=unquote(u.path)
            if any(re.search(r"(?<!\d)"+re.escape(x)+r"(?!\d)",path) for x in tokens):
                candidates.add(path[:350])
        result[day]={"recognized":day in links,"dated_paths":sorted(candidates)[:12],"dated_path_count":len(candidates),
                     "date_in_html":any(x in html for x in tokens)}
    return {"sha256":hashlib.sha256(raw).hexdigest(),"bytes":len(raw),"anchors":len(anchors),"dates":result}

def validators(entry):
    headers={}
    for name,key in (("If-None-Match","etag"),("If-Modified-Since","last_modified")):
        v=entry.get(key)
        if v:
            if not isinstance(v,str) or len(v)>512 or "\r" in v or "\n" in v:
                raise ValueError("invalid conditional validator")
            headers[name]=v
    return headers

def action(day,venue,entry,now,completed):
    now=local(now);d=dt.date.fromisoformat(day)
    if all((g,day) in completed for g in GAMES):return "complete"
    if not -2<=(d-now.date()).days<=5:return "outside_program_window"
    if not entry:return "discover"
    meta=entry.get("metadata")
    if meta:
        schedule=program_schedule(meta,day,venue)
        checked=local(entry["checked_at"])
        if checked>now:raise ValueError("future observation")
    if entry.get("retry_at") and now<local(entry["retry_at"]):return "backoff"
    if not meta:
        if entry.get("content_retry_url"):
            official_program_source(entry["content_retry_url"],day)
            return "retry_pdf"
        return "discover"
    if d<now.date():return "cached" if not entry.get("retry_at") else "refresh"
    # Daily while upcoming, but on the morning of the meeting refresh once.
    # After racing, do not fetch just to run a result check.
    if now.date()==d:
        if now>=local(schedule["first_check"]):return "cached"
        return "refresh" if checked.date()!=d else "cached"
    return "refresh" if checked.date()!=now.date() else "cached"

def cycle(calendar,cache,now,completed,fetch,parser=parse_pdf,max_requests=3,secondary_sources=False,gha_sources=None,andalucia_sources=None):
    """Return candidate cache and report. fetch(url, mime, headers) -> status,raw,headers.
    No live transport here: the caller must reserve the real shared budget first.
    One index per cycle, at most three total requests, no result queries.
    """
    now=local(now)
    if type(max_requests)!=int or not 0<=max_requests<=3:raise ValueError("invalid budget")
    if calendar.get("version")!=1:raise ValueError("unknown calendar version")
    out=dict(cache);events=[];due=[];requests=0
    for row in sorted(calendar["jornadas"],key=lambda r:r["fecha"]):
        day=row["fecha"];venue=row["sede"]
        a=action(day,venue,out.get(day),now,completed)
        if a in ("discover","refresh","retry_pdf"):due.append((day,venue,a))
    def request(url,mime,headers):
        nonlocal requests
        if requests>=max_requests:raise RuntimeError("budget exhausted")
        requests+=1
        status,raw,response_headers=fetch(url,mime,headers)
        if status not in (200,304):raise OSError("HTTP "+str(status))
        return status,raw,response_headers
    def failure(day,reason,kind="transport",retry_url=None):
        old=out.get(day,{})
        n=old.get("failures",0)+1
        retry=now+dt.timedelta(hours=min(24,6*2**min(n-1,2)))
        # A successful index read without the dated link is not a transport
        # failure. Do not lose the next scheduled opportunity on race day.
        if reason=="dated program not yet advertised":
            d=dt.date.fromisoformat(day)
            if d==now.date():
                retry=min(retry,now+dt.timedelta(minutes=90))
            elif d>now.date():
                # Cap only a successful index lookup with no matching link at
                # the next morning slot, rather than at yesterday's actual
                # execution second. Real HTTP failures keep their full delay.
                morning=dt.datetime.combine(now.date()+dt.timedelta(days=1),dt.time(8,15),now.tzinfo)
                retry=min(retry,morning)
        if kind=="content":
            # A received PDF that cannot be parsed is not a provider block.
            # Keep at least 90 minutes before a retry; the shared HTTP control
            # remains authoritative for actual transport restrictions.
            retry=now+dt.timedelta(minutes=90)
        out[day]={**old,"failures":n,"retry_at":retry.isoformat()}
        out[day].pop("content_retry_url",None)
        out[day].pop("gha_eligible",None)
        if day in (gha_sources or {}) and (kind=="content" or reason=="dated program not yet advertised"):out[day]["gha_eligible"]=True
        out[day].pop("fbt_eligible",None)
        if secondary_sources and any(r["fecha"]==day and r["sede"]=="trote_balear" for r in calendar["jornadas"]) and (kind=="content" or reason=="dated program not yet advertised"):
            out[day]["fbt_eligible"]=True
        out[day].pop("andalucia_eligible",None)
        if secondary_sources and day in (andalucia_sources or {}) and (kind=="content" or reason=="dated program not yet advertised"):
            out[day]["andalucia_eligible"]=True
        if kind=="content" and retry_url:
            out[day]["content_retry_url"]=retry_url
        events.append({"date":day,"status":"pending","reason":str(reason)[:700],**({"failure_kind":kind} if kind=="content" else {})})
    def venue_backup(day,venue):
        if not secondary_sources or venue not in ("madrid","san_sebastian") or requests>=max_requests or out[day].get("venue_schedule",{}).get("checked")==now.date().isoformat():
            return True
        if venue=="san_sebastian" and dt.date.fromisoformat(day)<now.date():return True
        try:
            source=source_url(day) if venue=="madrid" else SS_SOURCE
            status,raw,_=request(source,"text/html",{})
            if status!=200:raise ValueError("unexpected venue status")
            out[day]["venue_schedule"]=(parse_schedule if venue=="madrid" else ss_schedule)(raw,day,source,now.date().isoformat())
            events.append({"date":day,"status":"venue_schedule_only"})
            return True
        except (OSError,ValueError,TypeError,KeyError) as exc:
            events.append({"date":day,"status":"venue_schedule_pending","reason":str(exc)[:200]})
            return False
    # A previous unsuccessful SELAE programme check may be followed by one
    # GHA-only cycle. Never exceed the existing shared two-request production
    # budget, never bypass a pending backoff, never add draw queries.
    if secondary_sources and max_requests>=2 and due and due[0][2]!="refresh":
        day,venue,a=due[0]
        old=out.get(day,{})
        event=(gha_sources or {}).get(day)
        if (venue=="dos_hermanas" and event and old.get("failures",0)>0
            and not old.get("metadata") and dt.date.fromisoformat(day)>=now.date()
            and old.get("gha_checked")!=now.date().isoformat()
            and old.get("gha_eligible") is True):
            out[day]={**old,"gha_checked":now.date().isoformat()}
            try:
                status,html,_=request(event,"text/html",{})
                if status!=200:raise ValueError("unexpected GHA event status")
                url=gha_program(html,event,day)
                status,raw,_=request(url,"application/pdf",{})
                if status!=200:raise ValueError("unexpected GHA programme status")
                out[day]["venue_schedule"]=gha_schedule(raw,day,url,event,html,now.date().isoformat())
                events.append({"date":day,"status":"venue_schedule_only","source":"GHA"})
            except (OSError,ValueError,TypeError,KeyError) as exc:
                events.append({"date":day,"status":"venue_schedule_pending","source":"GHA","reason":str(exc)[:240]})
            return out,{"events":events,"requests":requests,"draw_requests":0,"dispatch":False}
    # A two-HTML FBT fallback occupies an existing eligible cycle, not an
    # extra poll. Never proceed after a real HTTP block or outside backoff.
    if secondary_sources and max_requests>=2 and due and due[0][2]!="refresh":
        day,venue,a=due[0]
        old=out.get(day,{})
        if (venue=="trote_balear" and old.get("fbt_eligible") is True
            and not old.get("metadata") and dt.date.fromisoformat(day)>=now.date()
            and old.get("fbt_checked")!=now.date().isoformat()):
            out[day]={**old,"fbt_checked":now.date().isoformat()}
            try:
                source=fbt_calendar_url(day)
                status,calraw,_=request(source,"text/html",{})
                if status!=200:raise ValueError("unexpected FBT calendar status")
                selected=fbt_discover(calraw,day,source)
                status,raw,_=request(selected["source"],"text/html",{})
                if status!=200:raise ValueError("unexpected FBT meeting status")
                out[day]["venue_schedule"]=fbt_schedule(raw,day,selected["source"],calraw,now.date().isoformat())
                events.append({"date":day,"status":"venue_schedule_only","source":"FBT"})
            except (OSError,ValueError,TypeError,KeyError) as exc:
                events.append({"date":day,"status":"venue_schedule_pending","source":"FBT","reason":str(exc)[:240]})
            return out,{"events":events,"requests":requests,"draw_requests":0,"dispatch":False}
    # Use one existing eligible two-request cycle, not an extra poll.
    if secondary_sources and max_requests>=2 and due and due[0][2]!="refresh":
        day,venue,a=due[0]
        old=out.get(day,{})
        config=(andalucia_sources or {}).get(day)
        if (venue in ("pineda","sanlucar") and config and old.get("andalucia_eligible") is True
            and not old.get("metadata") and dt.date.fromisoformat(day)>=now.date()
            and old.get("andalucia_checked")!=now.date().isoformat()):
            out[day]={**old,"andalucia_checked":now.date().isoformat()}
            try:
                status,html,_=request(config["index"],"text/html",{})
                if status!=200:raise ValueError("unexpected venue index status")
                url=andalucia_discover(html,day,venue,config)
                status,raw,_=request(url,"application/pdf",{})
                if status!=200:raise ValueError("unexpected venue programme status")
                out[day]["venue_schedule"]=andalucia_schedule(raw,day,venue,url,html,config,now.date().isoformat())
                events.append({"date":day,"status":"venue_schedule_only","source":venue})
            except (OSError,ValueError,TypeError,KeyError) as exc:
                events.append({"date":day,"status":"venue_schedule_pending","source":venue,"reason":str(exc)[:240]})
            return out,{"events":events,"requests":requests,"draw_requests":0,"dispatch":False}
    links={};diagnostic=None;index=INDEX
    # Refresh the day-of-meeting program first; discovery can use the next cycle.
    if due and due[0][2]=="refresh":
        due=[x for x in due if x[2]=="refresh"]
    if any(a=="discover" for _,_,a in due) and max_requests>=2:
        try:
            days=[d for d,_,a in due if a=="discover"]
            if secondary_sources and any(out.get(d,{}).get("next_index","quintuple")=="lototurf" for d in days):
                index=INDEX_LOTU
            status,raw,_=request(index,"text/html",{})
            if status!=200 or not isinstance(raw,bytes) or len(raw)>2_000_000:raise ValueError("invalid program index")
            links=discover(raw.decode("utf-8"),days,index)
            diagnostic=index_diagnostic(raw,days,links,index)
            if secondary_sources:diagnostic["source"]=index
        except (OSError,ValueError) as exc:
            for day,_,a in due:
                if a=="discover":failure(day,exc)
            return out,{"events":events,"requests":requests,"draw_requests":0,"dispatch":False}
    for day,venue,a in due:
        if requests>=max_requests:break
        old=out.get(day,{})
        if a=="discover":
            if max_requests<2:continue
            if day not in links:
                failure(day,"dated program not yet advertised")
                if secondary_sources:
                    out[day]["next_index"]="lototurf" if index==INDEX else "quintuple"
                    # Use only an otherwise unused request for a supported venue.
                    # Never displace a discovered SELAE PDF for another meeting.
                    if not links and not venue_backup(day,venue):break
                continue
            url=links[day];headers={}
        elif a=="retry_pdf":
            url=old["content_retry_url"];headers={}
        else:
            url=old["metadata"]["source"];headers=validators(old)
        received=False
        try:
            official_program_source(url,day)
            status,raw,h=request(url,"application/pdf",headers)
            received=True
            if status==304:
                if not headers or not old.get("metadata"):raise ValueError("304 without validated cache")
                meta=old["metadata"]
            else:
                meta=parser(raw,day,url)
            program_schedule(meta,day,venue)
            out[day]={"metadata":meta,"checked_at":now.isoformat(),
                      "etag":h.get("ETag",old.get("etag") if status==304 else None),
                      "last_modified":h.get("Last-Modified",old.get("last_modified") if status==304 else None)}
            events.append({"date":day,"status":"not_modified" if status==304 else "validated"})
        except (OSError,ValueError,TypeError,KeyError) as exc:
            failure(day,exc,kind="content" if received else "transport",retry_url=url if received else None)
            # Only a successfully returned PDF may leave room for independent
            # venue-only scheduling evidence. No fallback after transport failure.
            if received and (not links or set(links)=={day}):venue_backup(day,venue)
            break
    return out,{"events":events,"requests":requests,"draw_requests":0,"dispatch":False,**({"index_diagnostic":diagnostic} if diagnostic is not None else {})}

def usable_programs(calendar,cache,now):
    now=local(now);out={}
    for row in calendar["jornadas"]:
        day=row["fecha"];e=cache.get(day,{})
        if not e.get("metadata") or e.get("retry_at"):continue
        checked=local(e["checked_at"])
        if checked>now or checked.date()!=dt.date.fromisoformat(day):continue
        program_schedule(e["metadata"],day,row["sede"])
        out[day]=e["metadata"]
    return out

def evidence_policy(day,cfg,archive,needed):
    """Describe existing certified source priority. No new publication route."""
    if set(needed)<={int(k) for k in archive.get(day,{}).get("final",{})}:
        return {"action":"none","reason":"already_certified","html_required":False}
    if cfg.get("venue")=="Gran Hipódromo de Andalucía" and cfg.get("kind")=="jce":
        return {"action":"existing_collector","primary":"official_GHA_documents","html_required":False}
    if cfg.get("kind") in ("jce","fbt"):
        return {"action":"existing_collector","primary":cfg["kind"],"html_required":True}
    return {"action":"research_only","html_required":False}
