"""Offline discovery and routing for official Spanish horse-racing draws.

Never performs network requests, changes the archive or limits V2 polling.
Calendar entries are provisional; only an exact dated official program
can establish the venue for routing. Individual venue fallbacks remain.
"""
import datetime as dt
import re
import unicodedata
from html.parser import HTMLParser
from urllib.parse import urlsplit, urljoin, unquote, quote

HELP = "https://www.loteriasyapuestas.es/es/centro-de-ayuda/centro-de-informacion-y-ayuda"
HOST = "www.loteriasyapuestas.es"
MONTHS = "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split()
VENUES = {
    "la zarzuela": ("zarzuela", "jce", "zarzuela"),
    "dos hermanas": ("gha", "jce", "gha_pdf"),
    "gran hipodromo de andalucia": ("gha", "jce", "gha_pdf"),
    "pineda": ("pineda", "jce", "pineda"),
    "lasarte": ("lasarte", "jce", "lasarte"),
    "san sebastian": ("lasarte", "jce", "lasarte"),
    "hipodromo de san sebastian": ("lasarte", "jce", "lasarte"),
    "san lucar de barrameda": ("sanlucar", "jce", "sanlucar"),
    "sanlucar de barrameda": ("sanlucar", "jce", "sanlucar"),
    "son pardo": ("son_pardo", "fbt", "son_pardo"),
    "manacor": ("manacor", "fbt", "manacor"),
    "torre del ram": ("torre_del_ram", "fbt", "torre_del_ram"),
    "mao": ("mao", "fbt", "mao"),
    "sant rafel": ("sant_rafel", "fbt", "sant_rafel"),
}

def normalized(text):
    return " ".join("".join(c for c in unicodedata.normalize("NFKD", text)
                             if not unicodedata.combining(c)).casefold().split())

class Links(HTMLParser):
    def __init__(self, html):
        super().__init__(convert_charrefs=True)
        self.links = []
        self.feed(html)
        self.close()

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self.links.append(dict(attrs).get("href", ""))

def calendar_links(html):
    """Find published annual PDFs; no guesses, no scanning sequential URLs."""
    by_year = {}
    for href in Links(html).links:
        u = urlsplit(urljoin(HELP, href))
        if u.scheme != "https" or u.netloc != HOST or u.query:
            continue
        path = unquote(u.path)
        match = re.fullmatch(r"/f/loterias/documentos/Apuestas_Hípicas/calendarios/CALENDARIO_HIPICA_(20\d{2})\.pdf", path, re.I)
        if match:
            by_year.setdefault(int(match[1]), set()).add(u._replace(path=quote(unquote(u.path), safe="/"), fragment="").geturl())
    if any(len(urls) != 1 for urls in by_year.values()):
        raise ValueError("ambiguous annual calendar")
    return {year: next(iter(urls)) for year, urls in sorted(by_year.items())}

def parse_calendar_rows(text, year):
    """Parse date and number only, since PDF cells for venues may span rows.

    A program or separately verified venue cell must corroborate location.
    """
    s = normalized(text)
    if not re.search(r"calendario provisional de jornadas de la apuesta hipica:\s*ano\s+" + str(year) + r"\b", s):
        raise ValueError("calendar title or year absent")
    rows = {}
    weekdays = "lunes martes miercoles jueves viernes sabado domingo".split()
    for line in text.splitlines():
        m = re.search(r"\b(\d{1,3})\s+(\d{2}/\d{2}/\d{4})\s+(" + "|".join(weekdays) + r")\b", normalized(line))
        if not m:
            continue
        day = dt.datetime.strptime(m[2], "%d/%m/%Y").date()
        if day.year != year or weekdays[day.weekday()] != m[3] or day.isoformat() in rows:
            raise ValueError("calendar row invalid or duplicate")
        rows[day.isoformat()] = {"jornada": int(m[1]), "status": "provisional"}
    ordered = sorted(rows)
    if not 30 <= len(rows) <= 150 or [rows[d]["jornada"] for d in ordered] != list(range(1, len(rows)+1)):
        raise ValueError("calendar incomplete or nonsequential")
    return rows

def route_program(text, expected_date):
    """Recognize the dated SELAE program, including image-only game logos.

    The caller must acquire the program from an advertised official link
    or a verified cache. Never infer the venue from race/horse names.
    """
    day = dt.date.fromisoformat(expected_date)
    if not isinstance(text,str) or not text.strip() or len(text)>200_000:
        raise ValueError("invalid program text")
    body = normalized(text)
    first_race = re.search(r"\b1(?:a|o|°)\s+carrera\b",body)
    # The true cover identifies venue/date before the first race. Avoid
    # matching venues mentioned in race titles, names or historic form.
    header = body[:first_race.start()] if first_race else normalized("\n".join(text.splitlines()[:30]))
    if len(header)>2000:
        raise ValueError("program header too long")
    stamp = str(day.day) + " de " + MONTHS[day.month-1] + " de " + str(day.year)
    if "programa de carreras" not in header or not re.search(r"\b0?" + stamp + r"\b", header):
        raise ValueError("program/date absent")
    explicit_games = "lototurf" in header.replace("loto turf", "lototurf") and "quintuple plus" in header
    if not explicit_games:
        # Real PDF 13-12-2026: the game logos are graphical, not text.
        # Require the exact five race headings, five roster table headers
        # and the official communication footer; a title alone is insufficient.
        races = re.findall(r"\b([1-9]\d?)(?:a|o|°)\s+carrera\b",body)
        tables = re.findall(r"\bno\s+caballo\s+edad\s+kg\s+jinete\s+cuadra\s+(?:entrenador|preparador)\s+cajon\b",body)
        if races != ["1","2","3","4","5"] or len(tables)!=5 or not re.search(r"\bsubdireccion de comunicacion\b",body):
            raise ValueError("common SELAE program absent")
    candidates = set()
    for name, route in VENUES.items():
        if re.search(r"\b" + re.escape(name) + r"\b", header):
            candidates.add(route)
    if len(candidates) != 1:
        raise ValueError("program venue absent or ambiguous")
    venue, central, fallback = candidates.pop()
    return {"date": expected_date, "venue": venue, "sources": [central, fallback],
            "status": "program_identified", "result_certified": False}

PROGRAM_INDEX = "https://www.loteriasyapuestas.es/es/quintuple-plus/programa-favoritos-y-retirados"

def program_links(html):
    """Discover common programs by their advertised official dated filenames."""
    by_date = {}
    pattern = (r"/f/loterias/documentos/Quíntuple Plus/Programas de carreras/"
               r"Temporada (20\d{2})/PROGRAMA_DE_CARRERAS_APUESTA_HÍPICA_(\d{2})_(\d{2})_(\d{2})\.pdf")
    for href in Links(html).links:
        u = urlsplit(urljoin(PROGRAM_INDEX, href))
        if u.scheme != "https" or u.netloc != HOST or u.query:
            continue
        m = re.fullmatch(pattern, unquote(u.path), re.I)
        if not m:
            continue
        year, day, month, short = map(int, m.groups())
        if year % 100 != short:
            raise ValueError("program season mismatch")
        date = dt.date(year, month, day).isoformat()
        by_date.setdefault(date, set()).add(u._replace(path=quote(unquote(u.path), safe="/"), fragment="").geturl())
    if any(len(v) != 1 for v in by_date.values()):
        raise ValueError("ambiguous official program")
    return {d: next(iter(v)) for d, v in sorted(by_date.items())}
