import unittest
from hipica_programa_minimo import parse_program_text,cached_metadata,parse_pdf
from test_hipica_asignacion_programa import REFERENCE,SOURCE,MEETING
from hipica_asignacion_programa import bind_program
from hipica_calendario_html import meeting_races

DATE=REFERENCE["date"]

def fixture():
    return "PROGRAMA DE CARRERAS\n12 de noviembre de 2026\nHipódromo de Son Pardo\n"+"\n".join(f'{r["ordinal"]}ª CARRERA     {r["title"]}       A las {r["time"]}\nTexto de carrera' for r in REFERENCE["races"])+"\nSUBDIRECCIÓN DE COMUNICACIÓN\n"

class ProgramMinimumTests(unittest.TestCase):
    def test_extract_and_bind(self):
        meta=parse_program_text(fixture(),DATE,SOURCE)
        self.assertEqual(meta["races"],REFERENCE["races"])
        self.assertEqual([x["ordinal"] for x in bind_program(meta,MEETING)["mapping"].values()],[2,3,4,5,6])
    def test_mixed_language_time_label(self):
        meta=parse_program_text(fixture().replace("A las 21:15","A les 21:15"),DATE,SOURCE)
        self.assertEqual(meta["races"],REFERENCE["races"])
    def test_wrong_document(self):
        for bad in (fixture().replace("12 de noviembre","13 de noviembre"),fixture().replace("Son Pardo","Madrid"),fixture().replace("5ª CARRERA","4ª CARRERA"),fixture().replace("21:15","19:07"),fixture().replace("SUBDIRECCIÓN DE COMUNICACIÓN","otro")):
            with self.assertRaises(ValueError):parse_program_text(bad,DATE,SOURCE)
        with self.assertRaises(ValueError):parse_pdf(b"<html>not a PDF</html>",DATE,SOURCE)
    def test_cache(self):
        meta=parse_program_text(fixture(),DATE,SOURCE)
        meta.update(sha256="a"*64,parser_version=1)
        self.assertEqual(cached_metadata({DATE:meta},DATE,SOURCE,"a"*64),meta)
        self.assertIsNone(cached_metadata({DATE:meta},DATE,SOURCE,"b"*64))
        self.assertIsNone(cached_metadata({DATE:dict(meta,parser_version=0)},DATE,SOURCE,"a"*64))
    def test_meeting_titles(self):
        html='<h2>FILTRO CARRERAS 2026 - MESES - == Hipòdrom Son Pardo ==</h2>12-11-2026<table><tr><td>1 19:07h</td><td><a href="verCarrera.php?idCarrera=156467&amp;idTipo=3">Premi <b>APOLO</b></a>Otro texto</td><td></td></tr></table>'
        self.assertEqual(meeting_races(html,DATE,1,57496,include_titles=True)[1],{"id":156467,"time":"19:07","title":"Premi APOLO"})
if __name__=="__main__":unittest.main()
