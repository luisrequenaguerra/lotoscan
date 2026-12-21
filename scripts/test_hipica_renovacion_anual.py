import calendar
import copy
import datetime as dt
import json
import unittest
from pathlib import Path
from unittest.mock import patch
import fitz
from hipica_renovacion_anual import *
from validar_renovacion_hipica import cycle

BASE=json.loads((Path(__file__).resolve().parents[1]/"datos/lotoscan/hipica/calendario_2027_candidato.json").read_text())
PALETTE={"madrid":(146,208,80),"dos_hermanas":(255,0,0),"san_sebastian":(191,191,191),
         "trote_balear":(0,128,255),"sanlucar":(255,192,0),"pineda":(255,90,255)}
def mock_year(year):
    doc=copy.deepcopy(BASE);doc["temporada"]=year
    for r in doc["jornadas"]:r["fecha"]=str(year)+r["fecha"][4:]
    # A fictional leap-year schedule with a changed total, not a forecast.
    doc["jornadas"].append({"fecha":f"{year}-02-29","sede":"madrid","estado":"programada_anual"})
    doc["jornadas"].sort(key=lambda r:r["fecha"])
    doc["totales"]["madrid"]+=1
    return doc

def pdf(doc,wrong_color=False):
    year=doc["temporada"];dates={r["fecha"]:r["sede"] for r in doc["jornadas"]}
    with fitz.open() as f:
        p=f.new_page(width=600,height=850)
        p.insert_text((120,45),f"CALENDARIO DEFINITIVO SELAE {year}",fontsize=14)
        for i,m in enumerate(MONTHS):
            row,col=divmod(i,3);x=15+col*200;y=85+row*170
            p.insert_text((x+43,y),m,fontsize=12)
            for week,days in enumerate(calendar.monthcalendar(year,i+1)):
                for wd,n in enumerate(days):
                    if not n:continue
                    rx=x+wd*24;ry=y+26+week*18
                    key=dt.date(year,i+1,n).isoformat()
                    c=PALETTE.get(dates.get(key),(255,255,255))
                    if wrong_color and key==f"{year}-02-29":c=(255,120,0)
                    p.draw_rect(fitz.Rect(rx,ry,rx+24,ry+18),color=(0,0,0),fill=tuple(a/255 for a in c),width=.5)
                    p.insert_text((rx+7,ry+13),str(n),fontsize=10)
        p.insert_text((40,790),"MADRID",fontsize=12)
        return f.tobytes()

def announcement_html(year,counts):
    t=counts["trote_balear"];n=sum(counts.values())
    return f"""<h1>CALENDARIO DEFINITIVO SELAE {year}</h1><p>31 de diciembre de {year}.
    un total de {n} jornadas, de las cuales {t} serán de trote y {n-t} de galope.
    Hipódromo de La Zarzuela ({counts['madrid']}), Hipódromo de San Sebastián ({counts['san_sebastian']}),
    Gran Hipódromo de Andalucía ({counts['dos_hermanas']}), Son Pardo y Manacor ({t}),
    Real Sociedad de Carreras de Caballos de Sanlúcar de Barrameda ({counts['sanlucar']}) y
    Real Club Pineda de Sevilla ({counts['pineda']}).</p>"""

class RenewalTests(unittest.TestCase):
    def setUp(self):self.future=mock_year(2028)
    def test_leap_year_and_changed_totals(self):
        actual=extract_calendar(pdf(self.future),2028,self.future["totales"])
        self.assertEqual(actual["jornadas"],self.future["jornadas"])
        self.assertEqual(len(actual["jornadas"]),81)
        self.assertIn("2028-02-29",[r["fecha"] for r in actual["jornadas"]])
    def test_reject_color_and_totals(self):
        with self.assertRaises(ValueError):extract_calendar(pdf(self.future,True),2028,self.future["totales"])
        with self.assertRaises(ValueError):extract_calendar(pdf(self.future),2028,BASE["totales"])
        with self.assertRaises(ValueError):extract_calendar(pdf(self.future),2029,self.future["totales"])
    def test_discovery_only_advertised_definitive(self):
        a=HOME+"calendario-definitivo-selae-2028-asociacion-de-hipodromos"
        u=HOME+"wp-content/uploads/2027/12/Calendario-DEFINITIVO-SELAE-2028.pdf"
        index=f'<a href="{a}">definitivo</a><a href="{HOME}calendario-tentativo-selae-2028-asociacion-de-hipodromos">tentativo</a><a href="https://evil.example/calendario-definitivo-selae-2028">bad</a>'
        html=announcement_html(2028,self.future["totales"])+f'<a href="{u}">Calendario</a>'
        calls=[]
        def fetch(url):
            calls.append(url);return {HOME:index.encode(),a:html.encode(),u:pdf(self.future)}[url]
        out,report=cycle({"2027":BASE},None,dt.date(2027,12,15),fetch)
        self.assertEqual(calls,[HOME,a,u])
        self.assertEqual(out["2027"],BASE)
        self.assertEqual(out["2028"]["jornadas"],self.future["jornadas"])
        self.assertEqual(report["reports"][-1]["status"],"new_season")
        self.assertEqual(cycle(out,dt.date(2027,12,15),dt.date(2027,12,16),fetch)[1]["status"],"not_due")
        self.assertEqual(calls,[HOME,a,u])
    def test_changed_schedule_requires_review(self):
        changed=copy.deepcopy(self.future)
        changed["jornadas"][0]["fecha"]="2028-01-02"
        result,report=reconcile(self.future,changed)
        self.assertEqual(result,self.future);self.assertEqual(report["status"],"review")
        self.assertEqual(len(report["added"]),1);self.assertEqual(len(report["removed"]),1)
    def test_missing_and_invalid_keep_history(self):
        for index in ("<html>no calendar</html>",f'<a href="{HOME}calendario-definitivo-selae-2028">calendar</a>'):
            def fetch(url):return index.encode()
            out,_=cycle({"2027":BASE},None,dt.date(2027,12,15),fetch)
            self.assertEqual(out,{"2027":BASE})
    def test_index_timeout_preserves_calendar_and_records_retry(self):
        calls=[]
        def fetch(url):
            calls.append(url)
            raise TimeoutError("connection timed out")
        prior={"2027":BASE}
        out,report=cycle(prior,None,dt.date(2027,12,15),fetch)
        self.assertEqual(out,prior)
        self.assertEqual(calls,[HOME])
        self.assertEqual(report["status"],"source_unavailable")
        self.assertEqual(report["retry_not_before"],"2027-12-16")
    def test_cadence(self):
        self.assertFalse(due(dt.date(2027,11,1),dt.date(2027,11,7)))
        self.assertTrue(due(dt.date(2027,11,1),dt.date(2027,11,8)))
        self.assertFalse(due(dt.date(2027,6,1),dt.date(2027,6,30)))
        self.assertTrue(due(dt.date(2027,6,1),dt.date(2027,7,1)))
if __name__=="__main__":unittest.main()
