#!/usr/bin/env python3
"""Complementary race records only. Never requests SELAE or changes its history."""
import argparse
import datetime as dt
import hashlib
import json
import re
import sys
import unicodedata
import unittest
from html.parser import HTMLParser
from pathlib import Path
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.parse import urlsplit, urljoin, parse_qs
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "resultados/hipica-complementaria.json"
HISTORY = ROOT / "resultados/selae-interfaz.json"
CONFIG = ROOT / "datos/lotoscan/fuentes_hipicas.json"
MAX_BYTES = 2_000_000

def norm(s):
    return " ".join(unicodedata.normalize("NFKC", s).split()).casefold()

class Tables(HTMLParser):
    """Read table cells and preceding headings; reject ambiguous tables downstream."""
    def __init__(self, html):
        super().__init__(convert_charrefs=True)
        self.tables, self.headings, self.words = [], [], []
        self.heading = None
        self.last_heading = ""
        self.table = self.row = self.cell = None
        self.depth = 0
        self.feed(html)
        self.close()

    def handle_starttag(self, tag, attrs):
        if tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            self.heading = []
        if tag == "table":
            self.depth += 1
            if self.depth == 1:
                self.table = []
        elif self.depth == 1 and tag == "tr":
            self.row = []
        elif self.depth == 1 and tag in ("td", "th") and self.row is not None:
            self.cell = []
        elif tag == "br" and self.cell is not None:
            self.cell.append(" ")

    def handle_data(self, data):
        self.words.append(data)
        if self.heading is not None:
            self.heading.append(data)
        if self.depth == 1 and self.cell is not None:
            self.cell.append(data)

    def handle_endtag(self, tag):
        if tag in ("h1", "h2", "h3", "h4", "h5", "h6") and self.heading is not None:
            self.last_heading = " ".join("".join(self.heading).split())
            self.headings.append(self.last_heading)
            self.heading = None
        if tag in ("td", "th") and self.depth == 1 and self.cell is not None:
            self.row.append(" ".join("".join(self.cell).split()))
            self.cell = None
        elif tag == "tr" and self.depth == 1 and self.row is not None:
            if self.row:
                self.table.append(self.row)
            self.row = None
        elif tag == "table" and self.depth:
            if self.depth == 1:
                self.tables.append((self.last_heading, self.table))
                self.table = None
            self.depth -= 1

def dorsal(v):
    if not re.fullmatch(r"[0-9]{1,2}", v) or not 1 <= int(v) <= 20:
        raise ValueError("invalid dorsal")
    return int(v)

def result_rows(rows, pos_col, dorsal_col, retired_codes, nonfinish_codes):
    positions, withdrawn, nonfinish, seen = {}, [], [], set()
    for row in rows:
        if len(row) <= max(pos_col, dorsal_col):
            raise ValueError("short result row")
        pos, n = norm(row[pos_col]), dorsal(row[dorsal_col])
        if n in seen:
            raise ValueError("duplicate dorsal")
        seen.add(n)
        if pos in retired_codes:
            withdrawn.append(n)
        elif pos in nonfinish_codes:
            nonfinish.append(n)
        elif re.fullmatch(r"\.?[0-9]{1,2}", pos):
            rank = int(pos.lstrip("."))
            if rank < 1 or rank in positions:
                raise ValueError("tie or invalid rank requires explicit review")
            positions[rank] = n
        else:
            raise ValueError("unrecognized race status: " + pos)
    if sorted(positions) != list(range(1, len(positions) + 1)) or len(positions) < 2:
        raise ValueError("incomplete or nonstandard finish")
    order = [positions[i] for i in sorted(positions)]
    return dict(order=order, participants=sorted(order + nonfinish),
                withdrawn=sorted(withdrawn), unclassified=sorted(nonfinish),
                winners=order[:1], second=order[1:2])

def race_number(heading):
    m = re.match(r"\s*([1-9][0-9]?)\s*[ªaº]\s+carrera\b", norm(heading))
    return int(m[1]) if m else None

def matching_table(rows, prefix):
    return bool(rows and [norm(x) for x in rows[0][:len(prefix)]] == prefix)

def parse_jce(html, date, venue):
    doc = Tables(html)
    display = dt.date.fromisoformat(date).strftime("%d/%m/%Y")
    if not any(norm(venue + " " + display) == norm(h) for h in doc.headings):
        raise ValueError("date or venue heading absent")
    programs, results = {}, {}
    for heading, rows in doc.tables:
        n = race_number(heading)
        if n is None or n > 5:
            continue
        if matching_table(rows, ["no", "caballo", "peso", "jockey"]):
            if n in programs:
                raise ValueError("duplicate program table")
            ids = [dorsal(r[0]) for r in rows[1:]]
            if len(ids) != len(set(ids)) or not ids:
                raise ValueError("invalid program")
            programs[n] = sorted(ids)
        if matching_table(rows, ["pos", "nombre", "no", "dist."]):
            if n in results:
                raise ValueError("duplicate result table")
            # Only explicit RET is treated as withdrawn. Other exceptional codes
            # are held for review rather than guessed.
            results[n] = result_rows(rows[1:], 0, 2, {"ret"}, set())
    if set(programs) != set(range(1, 6)) or set(results) != set(programs):
        raise ValueError("five program and final result tables required")
    for n, result in results.items():
        if sorted(result["participants"] + result["withdrawn"]) != programs[n]:
            raise ValueError("program and result roster differ")
    return programs, results

def parse_fbt(html, date, ordinal, expected):
    doc = Tables(html)
    display = dt.date.fromisoformat(date).strftime("%d-%m-%Y")
    if not any(re.match(r"^" + str(ordinal) + r"\s*-\s+", h) for h in doc.headings):
        raise ValueError("race number absent")
    words = norm(" ".join(doc.words))
    if "son pardo" not in words or display not in words:
        raise ValueError("date or venue absent")
    tables = [rows for _, rows in doc.tables if matching_table(rows, [
        "posición", "tiempo km", "caballos", "conductor", "premio (€)", "dorsal"])]
    if len(tables) != 1:
        raise ValueError("result table absent or ambiguous")
    r = result_rows(tables[0][1:], 0, 5, {"r"}, {"a", "d"})
    if sorted(r["participants"] + r["withdrawn"]) != expected:
        raise ValueError("SELAE program and federation roster differ")
    return r

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def fetch(url):
    u = urlsplit(url)
    allowed = ((u.netloc == "jockey-club.es" and u.path == "/datos-de-jornada/" and
                re.fullmatch(r"date=\d{8}&id=[1-9][0-9]{0,2}", u.query)) or
               (u.netloc == "jockey-club.es" and u.path == "/resultado-de-carrera/" and not u.query) or
               (u.netloc == "federaciobaleardetrot.com" and u.path == "/verCarrera.php" and
                re.fullmatch(r"idCarrera=\d+&idTipo=3", u.query)))
    if u.scheme != "https" or not allowed or u.fragment:
        raise ValueError("source not allowed")
    req = Request(url, headers={"User-Agent": "LotoScan race-results checker/1.0", "Accept": "text/html"})
    with build_opener(NoRedirect()).open(req, timeout=20) as res:
        if res.status != 200 or res.geturl() != url or res.headers.get_content_type() != "text/html":
            raise ValueError("unexpected HTTP response")
        raw = res.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise ValueError("response too large")
        charset = res.headers.get_content_charset() or "utf-8"
    try:
        html = raw.decode(charset)
    except UnicodeDecodeError:
        html = raw.decode("windows-1252")
    return html, hashlib.sha256(raw).hexdigest()

def draw_identity(games, date):
    """Either official game can certify its own race evidence; cross-check both when present."""
    q, l = games["QUPL"].get(date), games["LOTU"].get(date)
    if not q and not l:
        raise ValueError("awaiting SELAE history")
    ids = []
    for g, d in (("QUPL", q), ("LOTU", l)):
        if not d:
            continue
        if d["draw"]["date"] != date or d["draw"]["game_id"] != g or d["source"] != {
            "provider": "SELAE", "endpoint": "fechav3"}:
            raise ValueError("SELAE identity mismatch")
        if any(g != "LOTU" or x != "lototurf_C_R_semantics_pending_validation" for x in d["issues"]):
            raise ValueError("SELAE integrity issue")
        ident = str(d["draw"]["id_sorteo"])
        if not re.fullmatch(r"[0-9]{10}", ident):
            raise ValueError("invalid draw identifier")
        ids.append(ident[-3:])
    if len(set(ids)) != 1:
        raise ValueError("draw code mismatch")
    horse = l["result"]["complementary"] if l else None
    if l and (type(horse) is not int or not 1 <= horse <= 12):
        raise ValueError("invalid Lototurf winner")
    if q:
        winners, second = q["result"]["races"], q["result"]["second_fifth_race"]
        if len(winners) != 5 or any(type(n) is not int or not 1 <= n <= 20 for n in winners+[second]) or second == winners[4]:
            raise ValueError("invalid Quintuple winners")
        if l and winners[3] != horse:
            raise ValueError("inconsistent SELAE race results")
    else:
        winners, second = [None, None, None, horse, None], None
    return int(ids[0]), winners, second

def wanted_races(games, date):
    return set(range(1,6)) if date in games["QUPL"] else {4} if date in games["LOTU"] else set()

def preserve_final(old, new):
    """A later full record must not silently revise previously certified races."""
    for k, before in old.get("final", {}).items():
        after = new.get("final", {}).get(k) or new.get("final", {}).get(int(k))
        if not after or any(before.get(f) != after.get(f) for f in
                            ("order","participants","withdrawn","unclassified","winners","second")):
            raise ValueError("previously certified race differs; review required")

def collect(date, cfg, games, today, fetcher=fetch, jce_only=False):
    jornada, winners, second = draw_identity(games, date)
    sources, final = [], {}
    notices = cfg.get("withdrawals", [])
    if cfg["kind"] == "jce" and cfg.get("venue") == "Gran Hipódromo de Andalucía" and not jce_only:
        from evidencia_gha_pdf import collect_gha
        programs, results, sources, urls = collect_gha(date, cfg)
        sources.extend(cfg.get("sources", []))
        if any(programs[int(i)] != v for i,v in cfg.get("programs", {}).items()):
            raise ValueError("SELAE and GHA program differ; manual review required")
    elif cfg["kind"] == "jce":
        url = "https://jockey-club.es/datos-de-jornada/?date=" + date.replace("-", "") + "&id=" + str(cfg["id"])
        html, digest = fetcher(url)
        programs, results = parse_jce(html, date, cfg["heading"])
        sources.append(dict(kind="race_result", url=url, races=list(range(1,6)), sha256=digest))
        sources.extend(cfg.get("sources", []))
        if any(programs[int(i)] != v for i,v in cfg.get("programs", {}).items()):
            raise ValueError("SELAE and JCE program differ; manual review required")
        urls = {i:url for i in results}
    elif cfg["kind"] == "fbt":
        programs = {int(k):v for k,v in cfg["programs"].items()}
        results, urls = {}, {}
        for i, rid in enumerate(cfg["race_ids"], 1):
            url = "https://federaciobaleardetrot.com/verCarrera.php?idCarrera=" + str(rid) + "&idTipo=3"
            html, digest = fetcher(url)
            results[i] = parse_fbt(html, date, i + cfg["offset"], programs[i])
            urls[i] = url
            sources.append(dict(kind="race_result", url=url, races=[i], sha256=digest))
        if sorted(results) != list(range(1,6)):
            raise ValueError("five races required")
        sources.extend(cfg["sources"])
    else:
        raise ValueError("unknown source")
    for i, r in results.items():
        if winners[i-1] is not None and r["winners"] != [winners[i-1]] or i == 5 and second is not None and r["second"] != [second]:
            raise ValueError("race and SELAE winning dorsals differ")
        if i == 4 and any(n>12 for n in r["participants"]):
            # Lototurf uses 1–12; the federation can have more actual starters.
            # Do not silently truncate or change substitution semantics.
            raise ValueError("Lototurf field exceeds supported 12 dorsals")
        if any(x["race"]==i and x["horse"] not in r["withdrawn"] for x in notices):
            raise ValueError("SELAE withdrawal conflict")
        if winners[i-1] is not None:
            final[i] = dict(r, status="final", method="race", source=urls[i], confirmed=today)
    # Program from JCE is part of the same official race-results page.
    sources.extend(dict(kind="race_program", url=url, races=list(range(1,6)))
                   for url in {x["url"] for x in sources if x["kind"]=="race_result"} if cfg["kind"]=="jce")
    return dict(date=date,jornada=jornada,season=int(date[:4]),venue=cfg["venue"],
                programs=programs,sources=sources,withdrawals=notices,final=final)

JCE_INDEX = "https://jockey-club.es/resultado-de-carrera/"
JCE_BASE = "https://jockey-club.es/datos-de-jornada/"

class JornadaLinks(HTMLParser):
    def __init__(self, html):
        super().__init__(convert_charrefs=True)
        self.links=[]
        self.current=None
        self.feed(html);self.close()
    def handle_starttag(self,tag,attrs):
        if tag=="a":
            self.current=[dict(attrs).get("href",""),[]]
    def handle_data(self,data):
        if self.current is not None:self.current[1].append(data)
    def handle_endtag(self,tag):
        if tag=="a" and self.current is not None:
            self.links.append((self.current[0]," ".join(self.current[1])))
            self.current=None

def discover_jce_link(html,date):
    """Only links actually advertised by the official results index.
    No guessed venue identifiers or trial requests."""
    stamp=date.replace("-","")
    found=set()
    for href,label in JornadaLinks(html).links:
        u=urlsplit(urljoin(JCE_INDEX,href))
        if u.scheme!="https" or u.netloc!="jockey-club.es" or u.path!="/datos-de-jornada/" or u.fragment:continue
        params=parse_qs(u.query)
        if set(params)!={"date","id"} or params["date"]!=[stamp] or len(params["id"])!=1:continue
        ident=params["id"][0]
        if re.fullmatch(r"[1-9][0-9]{0,2}",ident):found.add(JCE_BASE+"?date="+stamp+"&id="+ident)
    if len(found)!=1:raise ValueError("official JCE day link absent or ambiguous")
    return found.pop()

def discover_heading(html,date):
    """Exact date and one recognized venue, not arbitrary headings."""
    stamp=dt.date.fromisoformat(date).strftime("%d/%m/%Y")
    known={"la zarzuela":"Hipódromo de La Zarzuela",
           "r.c. pineda":"Hipódromo de Pineda","real club pineda":"Hipódromo de Pineda",
           "pineda":"Hipódromo de Pineda","r.c. pineda de sevilla":"Hipódromo de Pineda",
           "lasarte":"Hipódromo de Lasarte","san sebastián":"Hipódromo de Lasarte",
           "sanlúcar de barrameda":"Sanlúcar de Barrameda","sanlúcar":"Sanlúcar de Barrameda",
           "g.h. andalucía":"Gran Hipódromo de Andalucía","gran hipódromo de andalucía":"Gran Hipódromo de Andalucía"}
    matches=set()
    for h in Tables(html).headings:
        if not h.endswith(" "+stamp):continue
        heading=h[:-len(stamp)-1].strip()
        venue=known.get(norm(heading))
        if venue:matches.add((heading,venue))
    if len(matches)!=1:raise ValueError("JCE venue/date absent or ambiguous")
    return matches.pop()

def collect_unconfigured(date,games,today,index_html,fetcher=fetch):
    """Discover galope only; validate with exactly the same certification gate."""
    url=discover_jce_link(index_html,date)
    html,digest=fetcher(url)
    heading,venue=discover_heading(html,date)
    # The venue PDF fallback still requires a verified event link.
    # This route uses JCE itself, including for previously unknown venues.
    cfg={"kind":"jce","id":int(parse_qs(urlsplit(url).query)["id"][0]),"heading":heading,"venue":venue}
    return collect(date,cfg,games,today,lambda requested:(html,digest),jce_only=True)

def recent_dates(games,configured,today):
    days=set(configured)|set(games["LOTU"])|set(games["QUPL"])
    return sorted(d for d in days if 0<=(today-dt.date.fromisoformat(d)).days<=2)

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--date", help="Explicit configured date; allows historical retries")
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--require-success", action="store_true", help="Fail if an explicitly requested date is not validated")
    args=p.parse_args()
    today=dt.datetime.now(ZoneInfo("Europe/Madrid")).date()
    games=json.loads(HISTORY.read_text())["games"]
    cfg=json.loads(CONFIG.read_text())
    archive=json.loads(OUT.read_text()) if OUT.exists() else {}
    if args.date:
        if dt.date.fromisoformat(args.date)>today:
            raise SystemExit("date not configured or future")
        dates=[args.date]
    else:
        dates=recent_dates(games,cfg,today)
    ok = set()
    index_html=None
    index_failed=False
    for date in dates:
        needed = wanted_races(games, date)
        if not needed:
            print(date, "awaiting SELAE history; no network"); continue
        if needed <= {int(k) for k in archive.get(date, {}).get("final", {})}:
            print(date, "already archived"); ok.add(date); continue
        try:
            if date in cfg:
                record=collect(date,cfg[date],games,today.isoformat())
            else:
                if index_failed:raise ValueError("JCE index unavailable in this run")
                if index_html is None:
                    try:index_html,_=fetch(JCE_INDEX)
                    except Exception:
                        index_failed=True
                        raise
                record=collect_unconfigured(date,games,today.isoformat(),index_html)
            preserve_final(archive.get(date, {}), record)
        except Exception as e:
            print(date, "PENDING:",str(e))
            continue
        archive[date]=record
        ok.add(date)
        print(date,"validated races",sorted(record["final"]))
    if not args.dry_run:
        out=json.dumps(archive,ensure_ascii=False,indent=2,sort_keys=True)+"\n"
        if not OUT.exists() or OUT.read_text()!=out:
            OUT.write_text(out)
    else:
        print("dry-run; no write")
    if args.require_success and args.date not in ok:
        raise SystemExit(2)
if __name__=="__main__":
    main()
