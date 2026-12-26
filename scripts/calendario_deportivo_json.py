"""Rolling football calendar. External HTML supplies date hints only.
Provisional rounds may be shown before official confirmation.
All public teams and draw identities require the exact official fechav3 payload.
No PDF/OCR, no result publication, no guessed draw dates or negative coverage.
"""
import datetime as dt
import json
import re
from hashlib import sha256
from html.parser import HTMLParser
from pathlib import Path
from urllib.request import Request
from urllib.error import HTTPError
from actualizar_resultados_130 import open_once
from calendario_deportivo import ordered_teams, GAMES, TZ
from calendario_variable import validate
from fuente_sondeo_v2 import url

STATE=Path("datos/lotoscan/control_http/calendario_json.json")
HORIZON=3
MAX_PER_DAY=4
MAX_PER_GAME=2
SOURCE_HOST="https://www.loteriaelteso.es/blog/calendario-"
SLUGS={"LAQU":"quiniela","QGOL":"quinigol"}

def season_of(day):
    y=day.year if day.month>=7 else day.year-1
    return f"{y}-{y+1}"

def source_url(game,season):
    if game not in SLUGS or not re.fullmatch(r"20\d{2}-20\d{2}",season):
        raise ValueError("invalid hint source")
    return SOURCE_HOST+SLUGS[game]+"-"+season+".htm"

class Rows(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.rows=[];self.row=None;self.cell=None;self.table=0
    def handle_starttag(self,tag,attrs):
        if tag=="table":self.table+=1
        elif self.table and tag=="tr":
            self.row=[];self.cell=None
        elif self.row is not None and tag in ("td","th"):
            self.cell=[]
    def handle_data(self,data):
        if self.cell is not None:self.cell.append(data)
    def handle_endtag(self,tag):
        if tag in ("td","th") and self.cell is not None:
            self.row.append(" ".join("".join(self.cell).split()));self.cell=None
        elif tag=="tr" and self.row is not None:
            self.rows.append(self.row);self.row=None;self.cell=None
        elif tag=="table":
            self.table=max(0,self.table-1)

def parse_hints(raw,season):
    """Only numeric jornada/date pairs from table rows, never names or prices."""
    if not isinstance(raw,bytes) or len(raw)>2_000_000:raise ValueError("invalid HTML bytes")
    # The source currently serves legacy Western-European encoding. Only
    # ASCII numbers/dates from validated table cells are consumed.
    try:page=raw.decode("utf-8-sig")
    except UnicodeDecodeError:page=raw.decode("cp1252")
    parser=Rows();parser.feed(page);parser.close()
    y,z=map(int,season.split("-"))
    if z!=y+1:raise ValueError("invalid season")
    out={}
    for cells in parser.rows:
        if len(cells)!=4 or not re.fullmatch(r"\d{1,2}",cells[0]) or not re.fullmatch(r"\d{2}/\d{2}/\d{4}",cells[1]):continue
        n=int(cells[0]);day=dt.datetime.strptime(cells[1],"%d/%m/%Y").date()
        if not 1<=n<=99 or season_of(day)!=season:raise ValueError("hint outside season")
        if n in out:raise ValueError("duplicate hint")
        out[n]=day
    pairs=sorted(out.items())
    if not 3<=len(pairs)<=99 or any(b!=a+1 or d<=c for (a,c),(b,d) in zip(pairs,pairs[1:])):
        raise ValueError("non-contiguous hint table")
    return [{"jornada":n,"date":day.isoformat(),"temporada":season} for n,day in pairs]

def fetch_hints(game,season,opener=open_once):
    endpoint=source_url(game,season)
    try:
        # Fixed allowlist, no redirects, no retry, separate from SELAE.
        with opener(Request(endpoint,headers={"User-Agent":"LotoScan/1.0 calendar date discovery","Accept":"text/html"}),timeout=15) as response:
            status=response.status
            raw=response.read(2_000_001) if status==200 else None
        return raw,{"http":status,"attempts":1}
    except HTTPError as exc:
        status=exc.code;exc.close();return None,{"http":status,"attempts":1}
    except OSError:
        return None,{"http":None,"attempts":1}

def official_row(game,hint,raw,now,old=None):
    """Exact identity and ordered teams are mandatory; missing times stay partial."""
    if now.utcoffset() is None:raise ValueError("clock without timezone")
    day=dt.date.fromisoformat(hint["date"]);n=hint["jornada"];season=hint["temporada"]
    if game not in GAMES or type(n) is not int or not 1<=n<=99 or season_of(day)!=season:
        raise ValueError("invalid target")
    payload=json.loads(raw.decode("utf-8-sig"))
    if not isinstance(payload,list) or len(payload)!=1 or not isinstance(payload[0],dict):
        raise ValueError("no unique official draw")
    x=payload[0];ident=str(x.get("id_sorteo",""))
    if (x.get("game_id")!=game or str(x.get("jornada"))!=str(n) or x.get("temporada")!=season
        or str(x.get("fecha_sorteo",""))[:10]!=str(day) or not re.fullmatch(r"\d{10}",ident)):
        raise ValueError("official identity mismatch")
    if old and ((old.get("id_sorteo") and str(old["id_sorteo"])!=ident)
                or (old.get("fecha_sorteo") and old["fecha_sorteo"]!=str(day))
                or (old.get("temporada") and old["temporada"]!=season)):
        raise ValueError("official identity changed")
    matches=x.get("partidos");teams=ordered_teams(matches,game)
    times=[]
    for match in matches:
        value=match.get("fecha")
        if value is None or value=="":continue
        if not isinstance(value,str):raise ValueError("invalid kickoff")
        kickoff=dt.datetime.strptime(value.replace("\\/","/"),"%Y/%m/%d %H:%M:%S").replace(tzinfo=TZ)
        if abs((kickoff.date()-day).days)>4:raise ValueError("kickoff outside draw window")
        times.append(kickoff)
    dates=[day]+[t.date() for t in times]
    complete=len(times)==len(teams)
    if not complete and old:
        # Never narrow a previously observed interval with missing dates.
        dates += [dt.date.fromisoformat(old[k]) for k in ("inicio","fin")]
    start,end=min(dates),max(dates)
    if (end-start).days>6:raise ValueError("draw interval too wide")
    r={"game_id":game,"jornada":n,"temporada":season,"inicio":str(start),"fin":str(end),
       "fecha_sorteo":str(day),"id_sorteo":ident,"partidos":len(teams),"equipos":teams,
       "horarios_informados":len(times),"fuente":"fechav3","fuente_confirmacion":"fechav3",
       "confirmado_en":now.isoformat(),"sha256_fuente":sha256(raw).hexdigest(),
       "apto_para_restringir_sondeo":False,"estado":"por_confirmar"}
    if times:r["ultimo_inicio_informado"]=max(times).isoformat()
    if complete:
        r.update(estado="horarios_confirmados",ultimo_inicio=max(times).isoformat(),
                 consulta_desde=(max(times)+dt.timedelta(minutes=150)).isoformat())
    elif old and old.get("estado")=="horarios_confirmados" and old.get("equipos")==teams:
        # Preserve a verified schedule when a response drops timestamps as games
        # are played, provided no remaining reported kickoff exceeds it.
        old_last=dt.datetime.fromisoformat(old["ultimo_inicio"])
        if all(t<=old_last for t in times):
            return old
    return r

def known_identity(row):
    """Used only as positive identity evidence, never proof of absence."""
    try:
        if row.get("game_id") not in GAMES or row.get("fuente_confirmacion")!="fechav3" or not re.fullmatch(r"\d{10}",str(row.get("id_sorteo",""))):return False
        day=dt.date.fromisoformat(row["fecha_sorteo"])
        return (season_of(day)==row["temporada"] and type(row["jornada"]) is int and 1<=row["jornada"]<=99
                and row["inicio"]<=str(day)<=row["fin"] and bool(ordered_teams(row.get("equipos"),row["game_id"])))
    except (ValueError,TypeError,KeyError,AttributeError):return False

def reuse_morning_observation(data,game,day,raw,observed_at):
    """Reuse an actual V2 HTTP 200 for an already known, active sports round.

    No raw-response cache, no additional HTTP, no inferred identities, no
    result writes. Only one accepted observation per local morning/day.
    A failed or ambiguous projection leaves the calendar exactly unchanged.
    """
    if game not in GAMES or observed_at.utcoffset() is None:return None
    local=observed_at.astimezone(TZ);stamp=local.date().isoformat()
    if not dt.time(8)<=local.time()<dt.time(10,30):return None
    if data["mantenimiento"].get("modo")!="json":return None
    rows=data["jornadas"]
    same=[r for r in rows if r.get("game_id")==game and r.get("fecha_sorteo")==day]
    if len(same)!=1:return None
    old=same[0]
    if not known_identity(old) or old["estado"]!="por_confirmar" or not old["inicio"]<=stamp<=old["fin"]:return None
    if str(old.get("confirmado_en",""))[:10]>=stamp:return None
    try:
        hint={"date":day,"jornada":old["jornada"],"temporada":old["temporada"]}
        new=official_row(game,hint,raw,local,old)
        proposed=[new if r is old else r for r in rows]
        validate(proposed)
    except (ValueError,TypeError,KeyError,AttributeError,UnicodeError):return None
    # Keep a trace of the shared response; the ordinary calendar gate already
    # skips a draw whose official observation was confirmed on this local day.
    return {**data,"jornadas":sorted(proposed,key=lambda r:(r["inicio"],r["game_id"]))}

def reconcile_provisional_observation(data,game,day,raw,observed_at):
    """Promote one matching unverified El Teso round using existing live V2 bytes.

    Match game, season and round, not the provisional date. Never replace an
    official identity, infer missing kickoffs, create an unhinted round, or
    make a new provider request. Keep the previous morning policy separate.
    """
    try:
        if game not in GAMES or observed_at.utcoffset() is None:return None
        if data["mantenimiento"].get("modo")!="json":return None
        payload=json.loads(raw.decode("utf-8-sig"))
        if not isinstance(payload,list) or len(payload)!=1 or not isinstance(payload[0],dict):return None
        x=payload[0]
        if x.get("game_id")!=game or str(x.get("fecha_sorteo",""))[:10]!=day:return None
        n=x.get("jornada")
        if type(n) not in (int,str) or not re.fullmatch(r"[1-9][0-9]?",str(n)):return None
        n=int(n);season=x.get("temporada")
        if season!=season_of(dt.date.fromisoformat(day)):return None
        rows=data["jornadas"]
        same=[r for r in rows if r.get("game_id")==game and r.get("jornada")==n and r.get("temporada")==season]
        if len(same)!=1:return None
        old=same[0]
        if (old.get("fuente")!="avance_html_el_teso" or old.get("estado")!="por_confirmar"
                or old.get("apto_para_restringir_sondeo") is not False
                or any(old.get(k) is not None for k in ("id_sorteo","fecha_sorteo","fuente_confirmacion","confirmado_en"))):
            return None
        # The hint is NOT an official interval. Do not pass it as the old
        # observation: partial kickoff data must not retain its wrong date.
        new=official_row(game,{"date":day,"jornada":n,"temporada":season},raw,observed_at.astimezone(TZ))
        for r in rows:
            if r is old or r.get("game_id")!=game:continue
            if (str(r.get("id_sorteo",""))==new["id_sorteo"]
                    or r.get("fecha_sorteo")==day
                    or r.get("jornada")==n and not r.get("temporada")
                    or r.get("fuente")=="avance_html_el_teso" and r.get("inicio")==day):
                return None
        proposed=sorted([new if r is old else r for r in rows],key=lambda r:(r["inicio"],r["game_id"]))
        validate(proposed)
        return {**data,"jornadas":proposed}
    except (ValueError,TypeError,KeyError,AttributeError,UnicodeError,OverflowError):
        return None

def reuse_sports_observation(data,game,day,raw,observed_at):
    """Reuse an existing V2 response; retain the established morning refresh."""
    corrected=reconcile_provisional_observation(data,game,day,raw,observed_at)
    if corrected is not None:return corrected
    return reuse_morning_observation(data,game,day,raw,observed_at)

def publish_hints(rows,game,hints,now,history):
    """Expose only the next three dated hints; never authorize result polling.
    A verified draw or archived jornada always takes precedence over a hint.
    """
    today=now.astimezone(TZ).date()
    stamp=today.isoformat();season=season_of(today)
    if game not in GAMES:raise ValueError("invalid hint game")
    source="avance_html_el_teso"
    kept=[r for r in rows if not (r.get("game_id")==game and r.get("fuente")==source and r.get("fuente_confirmacion") is None)]
    candidates=[]
    for h in hints:
        day=dt.date.fromisoformat(h["date"]);n=h["jornada"]
        if h["temporada"]!=season or season_of(day)!=season or type(n) is not int or not 1<=n<=99:
            raise ValueError("invalid cached hint")
        if stamp<=day.isoformat()<=str(today+dt.timedelta(days=35)):
            candidates.append(h)
    candidates.sort(key=lambda h:h["date"])
    if len({h["date"] for h in candidates})!=len(candidates) or len({h["jornada"] for h in candidates})!=len(candidates):
        raise ValueError("ambiguous cached hints")
    for h in candidates[:HORIZON]:
        day=h["date"];n=h["jornada"]
        if (game,season,n) in history:continue
        if any(r["game_id"]==game and (r.get("jornada")==n and
            (r.get("temporada")==season or not r.get("temporada") and
             abs((dt.date.fromisoformat(r["inicio"])-dt.date.fromisoformat(day)).days)<=7)
            or r.get("fecha_sorteo")==day) for r in kept):continue
        kept.append({"game_id":game,"jornada":n,"temporada":season,"inicio":day,"fin":day,
                     "estado":"por_confirmar","fuente":source,"apto_para_restringir_sondeo":False})
    kept.sort(key=lambda r:(r["inicio"],r["game_id"]))
    validate(kept)
    return kept

def run(root,now,data,fetch,discover,save_registry,save_state,history):
    """At most four SELAE requests/day, two/game; intent persisted before each.
    Cache only six date hints per game; confirm at most three upcoming draws.
    history is the already validated public archive, never a new HTTP source.
    """
    now=now.astimezone(TZ);today=now.date();stamp=str(today);season=season_of(today)
    path=Path(root)/STATE
    state=json.loads(path.read_text()) if path.exists() else {"version":1,"sources":{},"attempts":{}}
    if state.get("version")!=1 or not isinstance(state.get("sources"),dict) or not isinstance(state.get("attempts"),dict):
        raise ValueError("invalid discovery state")
    attempts=state["attempts"];sources=state["sources"]
    for k in list(attempts):
        if dt.date.fromisoformat(attempts[k])<today-dt.timedelta(days=14):del attempts[k]
    rows=data["jornadas"];events=[]
    # One migration marker, no PDF coverage inference in JSON mode.
    if data["mantenimiento"].get("modo")!="json":
        data["mantenimiento"]["modo"]="json";save_registry()
    # Existing successful same-day observations (including the first pilot)
    # are not repeated. The one explicitly empty pilot response is also marked.
    diag=data["mantenimiento"].get("json_diagnostico",{})
    if diag.get("run_id")==49770676371 and diag.get("fecha")==stamp:
        for game in GAMES:
            for day in ("2026-12-16","2026-12-20","2026-12-27"):
                attempts.setdefault(game+":"+day,stamp)
        save_state(state)
    for game in sorted(GAMES):
        source=sources.get(game,{})
        cached=source.get("hints",[]) if source.get("season")==season else []
        cached=[h for h in cached if h["date"]>=stamp]
        last=source.get("success")
        refresh=not last or source.get("season")!=season or (today-dt.date.fromisoformat(last)).days>=7
        refresh=refresh or (len(cached)<2 and source.get("attempt")!=stamp)
        if refresh and source.get("attempt")!=stamp:
            sources[game]={**source,"attempt":stamp};save_state(state)
            raw,meta=discover(game,season)
            event={"kind":"discovery","game":game,**meta};events.append(event)
            if raw is not None and meta.get("http")==200:
                try:
                    parsed=parse_hints(raw,season)
                    cached=[h for h in parsed if stamp<=h["date"]<=str(today+dt.timedelta(days=35))][:6]
                    sources[game]={"season":season,"attempt":stamp,"success":stamp,"hints":cached}
                    event["state"]="validated_hints";event["count"]=len(cached)
                except (ValueError,UnicodeError,TypeError):event["state"]="invalid_hints"
                save_state(state)
        # Reuse the validated cached hints even if fechav3 has no record yet.
        # No additional provider requests; no invented draw ID or match data.
        if sources.get(game,{}).get("success"):
            try:
                freshness=(today-dt.date.fromisoformat(sources[game]["success"])).days
                if 0<=freshness<=7:
                    proposed=publish_hints(rows,game,cached,now,history)
                    if proposed!=rows:
                        rows[:]=proposed;save_registry()
            except (ValueError,TypeError,KeyError):pass
        # Exact official observations may be refreshed even if the HTML source fails.
        existing=[r for r in rows if r.get("game_id")==game and known_identity(r) and r["fin"]>=stamp]
        targets={}
        for h in cached[:HORIZON]:
            targets[(h["temporada"],h["jornada"])]=h
        for r in existing:
            key=(r["temporada"],r["jornada"])
            # Existing official date wins over unverified HTML disagreement.
            if key in targets or r["fecha_sorteo"]<=stamp or r["estado"]=="por_confirmar":
                targets[key]={"temporada":r["temporada"],"jornada":r["jornada"],"date":r["fecha_sorteo"]}
        ordered=[]
        for key,h in targets.items():
            same=[r for r in rows if r.get("game_id")==game and r.get("jornada")==h["jornada"] and
                  (r.get("temporada")==h["temporada"] or not r.get("temporada") and abs((dt.date.fromisoformat(r["inicio"])-dt.date.fromisoformat(h["date"])).days)<=7)]
            if len(same)>1 or (game,*key) in history:continue
            old=same[0] if same else None
            if old and old.get("fecha_sorteo") and old["fecha_sorteo"]!=h["date"]:continue
            day=h["date"];k=game+":"+day
            if day<stamp and not (old and known_identity(old) and old["fin"]>=stamp):continue
            if attempts.get(k)==stamp or old and str(old.get("confirmado_en",""))[:10]==stamp:continue
            if old and old["estado"]=="horarios_confirmados":
                if dt.date.fromisoformat(old["inicio"])>today+dt.timedelta(days=2):continue
                if old["inicio"]<stamp:continue
                priority=2
            else:priority=0 if old else 1
            ordered.append((priority,day,h,old))
        for _,day,h,old in sorted(ordered,key=lambda x:(x[0],x[1])):
            if sum(v==stamp for v in attempts.values())>=MAX_PER_DAY or sum(v==stamp and k.startswith(game+":") for k,v in attempts.items())>=MAX_PER_GAME:break
            key=game+":"+day
            def intent():
                attempts[key]=stamp;save_state(state)
            raw,meta=fetch(url(game,day),intent)
            event={"kind":"confirm","game":game,"date":day,**meta};events.append(event)
            if raw is None or meta.get("http")!=200:return events
            try:
                new=official_row(game,h,raw,now,old)
                conflict=[r for r in rows if r is not old and r["game_id"]==game and (r.get("id_sorteo")==new["id_sorteo"] or r.get("fecha_sorteo")==day)]
                if conflict:raise ValueError("duplicate official identity")
                proposed=[r for r in rows if r is not old]+[new]
                validate(proposed)
                event["state"]=new["estado"];event["jornada"]=new["jornada"]
                if new!=old:
                    rows[:]=sorted(proposed,key=lambda r:(r["inicio"],r["game_id"]))
                    save_registry()
            except (ValueError,TypeError,KeyError,AttributeError,UnicodeError):
                event["state"]="unconfirmed"
    return events
