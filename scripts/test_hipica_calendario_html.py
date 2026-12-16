import unittest
from hipica_calendario_html import fbt_events,candidates,meeting_races,jce_candidates,fbt_catalog,resolve_day

class CalendarTests(unittest.TestCase):
    def event(self,title="Son Pardo",date="2026-11-12",ident=57496):
        return "{title: '"+title+"',start: '"+date+"', color: '#484', url: 'jornada.php?idPrograma="+str(ident)+"',extendedProps: {description: 'REUNIO PREMIUM'},},"
    def page(self,body):
        return '<h2>Calendario == TODOS LOS HIPODROMOS == Eventos carreras</h2><script>var calendar1 = new FullCalendar.Calendar(node,{events:['+body+']});</script>'
    def test_calendar_candidates(self):
        rows=fbt_events(self.page(self.event()+self.event("Manacor","2026-11-01",57507)),2026)
        self.assertEqual(len(rows),2)
        self.assertEqual(candidates(rows,"2026-11-12",1)[0]["meeting_id"],57496)
        self.assertEqual(candidates(rows,"2026-11-12",1)[0]["status"],"candidate_only")
        self.assertEqual(candidates(rows,"2026-11-12",2),[])
        # Multiple candidates are retained, never silently picked.
        self.assertEqual(len(candidates(fbt_events(self.page(self.event()+self.event(ident=57497)),2026),"2026-11-12",1)),2)
    def test_reject_incomplete_calendar(self):
        for body in (self.event(date="2027-01-01"),self.event()+self.event("Manacor"),self.event().replace("start:","end:"),self.event().replace("2026-11-12","2026-02-30")):
            with self.assertRaises(ValueError):fbt_events(self.page(body),2026)
    def test_literal_variations_and_no_execution(self):
        body="""{url:"jornada.php?idPrograma=57496", start:"2026-11-12", title:"Son Pardo", color:"#484", allDay:true, extendedProps:{description:"REUNIO PREMIUM",},},{title:"Holiday",start:"2026-11-13",url:null}, """
        rows=fbt_events(self.page(body),2026)
        self.assertEqual(len(rows),1)
        self.assertEqual(rows[0]["meeting_id"],57496)
        for bad in (body.replace("true","fetch('/secret')"),body.replace('title:"Son Pardo"','title:"Son Pardo",title:"Manacor"'),body.replace('url:null','url:"https://other.example/"')):
            with self.assertRaises(ValueError):fbt_events(self.page(bad),2026)
    def test_unresolved_markers_are_not_routes(self):
        body=self.event()+self.event("Manacor","2026-11-01",57507)
        body+="{title:'Son Pardo',start:'2026-11-12',url:'#'},"
        body+="{title:'Manacor',start:'2026-11-02',url:'jornada.php?idPrograma=0'},"
        body+="{title:'Holiday',start:'2026-11-12',url:'https://other.example/'},"
        catalog=fbt_catalog(self.page(body),2026)
        self.assertEqual(len(catalog["events"]),2)
        self.assertEqual(len(catalog["unresolved"]),3)
        self.assertEqual(resolve_day(catalog,"2026-11-12",1)["status"],"pending")
        self.assertEqual(resolve_day(catalog,"2026-11-02",2)["status"],"pending")
        self.assertEqual(resolve_day(catalog,"2026-11-01",2)["meeting"]["meeting_id"],57507)
        self.assertFalse(any("meeting_id" in row for row in catalog["unresolved"]))
    def test_meeting_rows(self):
        def row(n,rid):
            return f'<tr><td>{n} 19:07h</td><td><a href="verCarrera.php?idCarrera={rid}&amp;idTipo=3">Premi</a></td><td></td></tr>'
        heading='<h2>FILTRO CARRERAS 2026 - MESES - == Hipòdrom Son Pardo ==</h2>12-11-2026'
        html=heading+'<table>'+row(1,156472)+row(2,156467)+'</table>'
        self.assertEqual(meeting_races(html,"2026-11-12",1,57496)[2],{"id":156467,"time":"19:07"})
        for bad in (html.replace("156467","156472"),html.replace("2 19","3 19"),html.replace("Son Pardo","Manacor")):
            with self.assertRaises(ValueError):meeting_races(bad,"2026-11-12",1,57496)
    def test_jce_index(self):
        html='<a href="/datos-de-jornada/?date=20261213&amp;id=2">Jornada</a><a href="https://invalid.example/datos-de-jornada/?date=20261213&amp;id=2">fake</a>'
        self.assertEqual(len(jce_candidates(html)),1)
        self.assertEqual(jce_candidates(html)[0]["venue_id"],2)

if __name__=="__main__":unittest.main()
