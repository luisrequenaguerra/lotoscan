"""Official event discovery and narrow Drive program transport. Offline only."""
import unittest
import hashlib
from unittest.mock import patch
from evidencia_gha_pdf import discover,fetch,drive_program_link,drive_download_url,collect_gha

DATE="2026-12-13"
EVENT="https://www.granhipodromodeandalucia.es/?tribe_events=segunda-jornada-de-carreras-de-la-temporada-2026-2027"
RESULT="https://www.granhipodromodeandalucia.es/wp-content/uploads/2026/12/RESULTADOS-GHA-13-12-2026.pdf"
ID="1ZnBuqYbeDky1hJzOEfby335Fmm9UVlS-"
VIEW="https://drive.google.com/file/d/"+ID+"/view"
DIRECT="https://drive.usercontent.google.com/download?id="+ID+"&export=download&confirm=t"
LABEL="PARTICIPANTES DEFINITIVOS GHA 13-12-2026"
def html(url=VIEW,label=LABEL,extra=""):
    return '<a href="'+url+'"><strong>'+label+'</strong></a><a href="'+RESULT+'">RESULTADOS</a><p>1ª Carrera: Nº 7</p><p>1ª Carrera: Nº 9</p><p>5ª Carrera: Nº 6</p>'+extra

class DriveTests(unittest.TestCase):
    def test_exact_official_link_and_withdrawals(self):
        links,retired=discover(html(extra='<a href="'+VIEW+'">INSCRIPCIONES</a>'),EVENT,DATE)
        self.assertEqual(links,{"PARTICIPANTES-DEFINITIVOS":DIRECT,"RESULTADOS":RESULT})
        self.assertEqual(retired,{1:{7,9},5:{6}})
        self.assertTrue(drive_download_url(DIRECT))
    def test_legacy_pdf_unchanged(self):
        url=RESULT.replace("RESULTADOS","PARTICIPANTES-DEFINITIVOS")
        self.assertEqual(discover(html(url),EVENT,DATE)[0]["PARTICIPANTES-DEFINITIVOS"],url)
    def test_reject_ambiguous_or_wrong_label_date_host(self):
        for body in (html(label=LABEL.replace("13","20")),html(url=VIEW.replace("drive.google.com","evil.example")),
                     html(url=VIEW+"?next=https://evil.example"),html(extra='<a href="'+VIEW.replace(ID,"x"*30)+'">'+LABEL+'</a>'),
                     html(extra='<a href="'+RESULT.replace("RESULTADOS","PARTICIPANTES-DEFINITIVOS")+'">'+LABEL+'</a>')):
            with self.subTest(body=body):
                with self.assertRaises(ValueError):discover(body,EVENT,DATE)
    def test_download_strict_and_no_network_for_rejected(self):
        for url in (DIRECT+"&extra=1",DIRECT.replace("https:","http:"),DIRECT.replace("drive.usercontent.google.com","evil.example"),DIRECT+"&id="+ID,DIRECT+"#fragment"):
            self.assertFalse(drive_download_url(url))
            with patch("evidencia_gha_pdf.build_opener",side_effect=AssertionError("network forbidden")):
                with self.assertRaises(ValueError):fetch(url,"PARTICIPANTES-DEFINITIVOS",DATE)
        with patch("evidencia_gha_pdf.build_opener",side_effect=AssertionError("network forbidden")):
            with self.assertRaises(ValueError):fetch(DIRECT,"RESULTADOS",DATE)
    def test_collect_preserves_verified_event_provenance(self):
        raw=html().encode("utf-8")
        program=b"%PDF-program"
        results=b"%PDF-result"
        def fetcher(url,kind,date):
            self.assertEqual(date,DATE)
            return {EVENT:raw,DIRECT:program,RESULT:results}[url]
        with patch("evidencia_gha_pdf.parse_program",return_value={i:[1,2] for i in range(1,6)}), patch("evidencia_gha_pdf.parse_results",return_value={i:{} for i in range(1,6)}):
            _,_,sources,_=collect_gha(DATE,{"calendar_source":EVENT},fetcher=fetcher,extractor=lambda b:b.decode())
        self.assertEqual(sources[0]["sha256"],hashlib.sha256(program).hexdigest())
        self.assertEqual(sources[0]["provenance"],{"kind":"official_event_link","date":DATE,"event_url":EVENT,"event_sha256":hashlib.sha256(raw).hexdigest(),"label":LABEL,"link":VIEW})
        self.assertNotIn("provenance",sources[1])
    def test_pdf_magic_and_bounded_response(self):
        class Response:
            status=200
            def __init__(self,data):self.data=data
            def __enter__(self):return self
            def __exit__(self,*args):pass
            def geturl(self):return DIRECT
            def read(self,n):return self.data[:n]
        with patch("evidencia_gha_pdf.build_opener") as opener:
            for data in (b"<html>Sign in</html>",b"%PDF-"+b"x"*2000000):
                opener.return_value.open.return_value=Response(data)
                with self.assertRaises(ValueError):fetch(DIRECT,"PARTICIPANTES-DEFINITIVOS",DATE)
            opener.return_value.open.return_value=Response(b"%PDF-1.7")
            self.assertEqual(fetch(DIRECT,"PARTICIPANTES-DEFINITIVOS",DATE),b"%PDF-1.7")
if __name__=="__main__":unittest.main(verbosity=2)
