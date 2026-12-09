"""Read horizontal stewards-table OCR as a shadow candidate, never final.

The caller supplies an independently identified race page from the official
dated acta. The OCR candidate must cover every programmed horse except
explicitly observed withdrawals, and agree with the official SELAE winners.
The page-to-race binding, OCR verification and annex review remain separate.
"""
import re
from hipica_rank_groups import audit_race

def token_centres(line):
    return [(m.group(),(m.start()+m.end()-1)/2) for m in re.finditer(r"\S+",line)]

def nearest(centre,positions):
    distances=sorted((abs(centre-p),i) for i,p in enumerate(positions))
    if len(distances)>1 and distances[0][0]==distances[1][0]:
        raise ValueError("ambiguous table column")
    return distances[0][1]

def parse_table(text,program,withdrawn,*,official_first,official_second=None):
    if len(program)!=len(set(program)) or len(withdrawn)!=len(set(withdrawn)) or not set(withdrawn)<=set(program):
        raise ValueError("invalid independent program/withdrawals")
    expected=set(program)-set(withdrawn)
    if len(expected)<2:raise ValueError("incomplete field")
    lines=text.splitlines()
    candidates=[]
    for i,line in enumerate(lines):
        # The observed OCR layer sometimes drops the row heading, or reads
        # numeral one as capital I. Permit I only with the explicit mantilla label.
        label=re.match(r"^\s*N[soº]\s+man(?:ti|ü)lla\s+",line,re.I)
        start=label.end() if label else 0
        tokens=[(s,p) for s,p in token_centres(line) if p>=start]
        if len(tokens)!=len(expected):continue
        if any(not re.fullmatch(r"\d{1,2}",s) and not (label and s=="I") for s,_ in tokens):continue
        order=[1 if s=="I" else int(s) for s,_ in tokens]
        if len(set(order))!=len(order) or set(order)!=expected:continue
        positions=[p for _,p in tokens]
        if any(b-a<5 for a,b in zip(positions,positions[1:])):continue
        # Require a nearby positional header with at least the first two
        # correctly aligned rank labels; arbitrary numeric rows do not qualify.
        headers=[]
        for previous in lines[max(0,i-5):i]:
            ranks=[(int(m[1]),(m.start()+m.end()-1)/2) for m in re.finditer(r"(?<!\w)([1-9]\d?)[eEsSªºo](?!\w)",previous)]
            if ranks:headers.extend(ranks)
        anchors={}
        for rank,centre in headers:
            try:col=nearest(centre,positions)
            except ValueError:continue
            if abs(positions[col]-centre)<=5:
                anchors.setdefault(col,set()).add(rank)
        if anchors.get(0)!={1} or anchors.get(1)!={2}:continue
        # The distance row has a cell under every horse after the first.
        # Missing columns or a second plausible distance row are ambiguous.
        distances=[]
        for following in lines[i+1:i+5]:
            if not following.strip():continue
            rest=re.sub(r"^\s*DISTANCIAS\s+","",following,flags=re.I)
            if re.search(r"[a-z]{5,}",rest,re.I) and not re.search(r"\bempate\b",rest,re.I):continue
            if any(re.search(r"[a-z]{5,}",s,re.I) and s.casefold()!="empate" for s,_ in token_centres(rest)):continue
            # Keep original coordinates (including any left-side label).
            cells={}
            invalid=False
            for s,p in token_centres(following):
                if s.casefold()=="distancias":continue
                try:col=nearest(p,positions)
                except ValueError:
                    invalid=True;break
                if col==0:
                    invalid=True;break
                cells.setdefault(col,[]).append(s)
            if not invalid and set(cells)==set(range(1,len(order))):
                distances.append(cells)
        if len(distances)!=1:continue
        cells=distances[0]
        groups=[]
        for col,n in enumerate(order):
            tie=any(s.casefold()=="empate" for s in cells.get(col,[]))
            if tie:
                if len(cells[col])!=1 or not groups:raise ValueError("ambiguous dead heat")
                groups[-1][1].append(n)
            else:groups.append((col+1,[n]))
        # Every legible rank anchor must agree with the group structure, or
        # with the explicit shared-rank marker centred across tied columns.
        ranks_by_col=[rank for rank,ids in groups for _ in ids]
        for col,observed in anchors.items():
            if len(observed)!=1 or next(iter(observed))!=ranks_by_col[col]:
                # A tied header may span two columns; allow only the same rank.
                raise ValueError("rank header conflicts with distance evidence")
        a=audit_race(program,groups,withdrawn,[],winner=official_first,second=official_second)
        candidates.append({"status":"ocr_candidate","order":order,**a,"certified_for_prizes":False})
    if len(candidates)!=1:
        raise ValueError("horizontal classification absent or ambiguous")
    return candidates[0]
