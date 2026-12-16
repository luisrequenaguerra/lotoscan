#!/usr/bin/env python3
"""Read-only JCE coverage probe. No SELAE HTTP, PDFs, or publication."""
import datetime as dt
import hashlib
import json
import re
import time
from urllib.request import Request, build_opener
from urllib.error import HTTPError
from actualizar_evidencia_hipica import (
    HISTORY, OUT, Tables, norm, dorsal, race_number, matching_table,
    parse_jce, NoRedirect, MAX_BYTES, draw_identity,
)

# Three existing certified fixtures, then two older discovery samples.
# Sanlucar 21 August is the actual SELAE meeting, not 9 August.
SAMPLES = [
    ("2026-12-13", 2, "G.H. Andalucía"),
    ("2026-12-08", 6, "Pineda"),
    ("2026-11-29", 1, "La Zarzuela"),
    ("2026-09-13", 3, "San Sebastián"),
    ("2026-08-21", 10, "Sanlúcar de Barrameda"),
]

def inspect(html, date, venue):
    doc = Tables(html)
    heading = venue + " " + dt.date.fromisoformat(date).strftime("%d/%m/%Y")
    if norm(heading) not in [norm(h) for h in doc.headings]:
        raise ValueError("expected date/venue heading missing")
    program, results = {}, {}
    for h, rows in doc.tables:
        n = race_number(h)
        if n is None:
            continue
        if matching_table(rows, ["no", "caballo", "peso", "jockey"]):
            if n in program:
                raise ValueError("duplicate program table")
            ids = [dorsal(r[0]) for r in rows[1:]]
            if len(set(ids)) != len(ids) or not ids:
                raise ValueError("invalid roster")
            program[n] = sorted(ids)
        if matching_table(rows, ["pos", "nombre", "no", "dist."]):
            if n in results:
                raise ValueError("duplicate result table")
            # Preserve raw position labels, including unknown statuses.
            results[n] = [(norm(r[0]), dorsal(r[2])) for r in rows[1:]]
            if len(set(n for _, n in results[n])) != len(results[n]):
                raise ValueError("duplicate result dorsal")
    return program, results

def contrast(program, results, old, games, date):
    # Compare observations to previously certified records only; no new
    # mapping or retirement is inferred from a missing row.
    if not old:
        return {"status": "no_local_reference"}
    jornada, winners, second = draw_identity(games, date)
    differences = []
    for key, final in old["final"].items():
        i = int(key)
        rows = results.get(i, [])
        groups = {}
        retired = []
        unknown = []
        for pos, n in rows:
            m = re.fullmatch(r"(\d+)(?: \(emp\))?", pos)
            if m:
                groups.setdefault(int(m[1]), []).append(n)
            elif pos == "ret":
                retired.append(n)
            else:
                unknown.append([pos, n])
        checks = {
            "program": program.get(i) == old["programs"][key],
            "roster": sorted(n for _, n in rows) == old["programs"][key],
            "withdrawn": sorted(retired) == final["withdrawn"],
            "participants": sorted(n for pos, n in rows if pos != "ret") == final["participants"],
            "order": [n for k in sorted(groups) for n in groups[k]] == final["order"],
            "winners": groups.get(1) == final["winners"] == [winners[i-1]],
            "second": groups.get(2) == final["second"],
            "unknown_status": not unknown,
            "rank_groups": [{"rank": k, "dorsals": v} for k,v in sorted(groups.items())] == final.get("rank_groups", [{"rank": k, "dorsals": [n]} for k,n in enumerate(final["order"],1)]),
        }
        if i == 5:
            checks["selae_second"] = groups.get(2) == [second]
        differences.extend([f"{i}:{k}" for k,v in checks.items() if not v])
    return {"status": "matches_archive" if not differences else "differences", "jornada": jornada, "differences": differences}

def main():
    games = json.loads(HISTORY.read_text())["games"]
    archive = json.loads(OUT.read_text())
    report = {"mode": "read_only", "publishable": False, "selae_requests": 0, "pdf_requests": 0, "attempts": 0, "samples": []}
    stopped = False
    for date, ident, venue in SAMPLES:
        url = f"https://jockey-club.es/datos-de-jornada/?date={date.replace('-', '')}&id={ident}"
        entry = {"date": date, "venue": venue, "url": url}
        report["samples"].append(entry)
        if stopped:
            entry["status"] = "not_requested_after_access_failure"
            continue
        if report["attempts"]:
            time.sleep(8)
        report["attempts"] += 1
        try:
            req = Request(url, headers={"User-Agent": "LotoScan race-results checker/1.0", "Accept": "text/html"})
            with build_opener(NoRedirect()).open(req, timeout=20) as res:
                entry["http"] = res.status
                if res.status != 200 or res.geturl() != url or res.headers.get_content_type() != "text/html":
                    raise ValueError("unexpected HTTP response")
                raw = res.read(MAX_BYTES + 1)
                charset = res.headers.get_content_charset() or "utf-8"
            if len(raw) > MAX_BYTES:
                raise ValueError("oversized response")
            entry["sha256"] = hashlib.sha256(raw).hexdigest()
            try:
                html = raw.decode(charset)
            except UnicodeDecodeError:
                html = raw.decode("windows-1252")
            # If no expected heading (including access challenge), stop
            # further requests to this host, not try alternate identities.
            try:
                p, r = inspect(html, date, venue)
            except ValueError as exc:
                entry.update(status="unverified_html", reason=str(exc))
                stopped = True
                continue
            entry.update(status="observed_html", program_races=sorted(p), result_races=sorted(r),
                         status_codes=sorted({s for rows in r.values() for s,_ in rows if not s.isdecimal()}),
                         roster_consistency={i: sorted(n for _, n in rows)==p.get(i) for i,rows in r.items()},
                         contrast=contrast(p,r,archive.get(date),games,date))
            try:
                parse_jce(html, date, venue)
                entry["existing_parser"] = "accepts"
            except ValueError as exc:
                entry["existing_parser"] = str(exc)
        except HTTPError as exc:
            entry.update(status="http_error", http=exc.code)
            stopped = True
        except (OSError, ValueError) as exc:
            entry.update(status="unavailable", reason=str(exc))
            stopped = True
    print(json.dumps(report, ensure_ascii=False, indent=2))
    with open("hipica-jce-probe.json", "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
        f.write("\n")

if __name__ == "__main__":
    main()
