"""Acquire advertised calendar/program documents via a caller-owned transport.

The transport is responsible for the shared SELAE HTTP circuit, spacing and
global budget. This module adds a small local budget, no retries or redirects,
and stops on the first failed response. No direct networking.
"""
from hipica_discovery import HELP, PROGRAM_INDEX, calendar_links, program_links, parse_calendar_rows, route_program

class Documents:
    def __init__(self, request, extract_pdf, budget=4):
        if type(budget) is not int or not 1 <= budget <= 4:
            raise ValueError("invalid document budget")
        self.request = request
        self.extract_pdf = extract_pdf
        self.budget = budget
        self.calls = []
        self.stopped = False
        self.memo = {}

    def read(self, url, pdf=False):
        if url in self.memo:
            return self.memo[url]
        if self.stopped or len(self.calls) >= self.budget:
            raise ValueError("document transport stopped or budget exhausted")
        self.calls.append(url)
        try:
            raw, meta = self.request(url)
            if not isinstance(raw, bytes) or len(raw) > 2_000_000:
                raise ValueError("document unavailable or too large")
            if pdf:
                if not raw.startswith(b"%PDF-"):
                    raise ValueError("not a PDF")
                value = self.extract_pdf(raw)
            else:
                value = raw.decode("utf-8-sig")
            if not isinstance(value, str) or not value.strip():
                raise ValueError("empty document")
        except Exception:
            self.stopped = True
            raise
        self.memo[url] = value
        return value

    def calendar(self, year):
        links = calendar_links(self.read(HELP))
        if year not in links:
            raise ValueError("annual calendar not advertised")
        return parse_calendar_rows(self.read(links[year], pdf=True), year)

    def program(self, date):
        links = program_links(self.read(PROGRAM_INDEX))
        if date not in links:
            raise ValueError("dated program not advertised")
        text = self.read(links[date], pdf=True)
        route_program(text, date)
        return text
