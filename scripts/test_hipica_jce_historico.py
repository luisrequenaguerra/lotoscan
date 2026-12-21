import json
import unittest
from pathlib import Path
from validar_hipica_jce_historico import compare
from hipica_jce_universal import VENUES
from datetime import date
ROOT=Path(__file__).resolve().parents[1]
SAMPLES=json.loads((ROOT/"scripts/fixtures/hipica_jce_contraste_historico.json").read_text())["samples"]
def table(rows):
    return "<table>"+"".join("<tr>"+"".join(f"<td>{x}</td>" for x in r)+"</tr>" for r in rows)+"</table>"
def sample_html(s):
    out=f'<h2>{VENUES[s["venue_id"]]} {date.fromisoformat(s["date"]).strftime("%d/%m/%Y")}</h2>'
    for i,w in enumerate(s["winners"],1):
        retired=s.get("withdrawn",{}).get(str(i),[])
        second=s["second"] if i==5 else next(n for n in range(1,13) if n!=w and n not in retired)
        order=[w,second]
        roster=sorted(order+retired)
        out+=f"<h4>{i}ª Carrera</h4>"
        out+=table([["No","Caballo","Peso","Jockey"]]+[[n,"Caballo",58,"J"] for n in roster])
        out+=table([["Pos","Nombre","No","Dist."]]+[[j,"Caballo",n,""] for j,n in enumerate(order,1)]+[["RET","Caballo",n,""] for n in retired])
    return out
class HistoricalTests(unittest.TestCase):
    def test_reference_not_publication(self):
        for s in SAMPLES:
            r=compare(s,sample_html(s))
            self.assertEqual(r["races"],5)
            self.assertFalse(r["certified_for_prizes"])
            self.assertFalse(r["mapping_verified"])
    def test_reject_incomplete_or_conflicting(self):
        s=SAMPLES[0];html=sample_html(s)
        for bad in [html.replace("<td>RET</td>","<td>UNKNOWN</td>",1),html.replace("<td>RET</td><td>Caballo</td><td>11</td><td></td>","<td>RET</td><td>Caballo</td><td>12</td><td></td>",1),html.replace("13/09/2026","12/09/2026")]:
            with self.assertRaises(ValueError):compare(s,bad)
        with self.assertRaises(ValueError):compare({**s,"second":9},html)
if __name__=="__main__":unittest.main(verbosity=2)
