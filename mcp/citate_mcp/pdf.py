"""Locate PDF quotes from actual glyph boxes; return Citate/PDF coordinates."""
import re
from collections import OrderedDict

import pymupdf as fitz


def read_pages(path: str, page: int, count: int = 1) -> dict:
    with fitz.open(path) as doc:
        if doc.needs_pass:
            raise ValueError("PDF is encrypted and requires a password.")
        if not 1 <= page <= len(doc):
            raise ValueError(f"PDF page must be between 1 and {len(doc)} (one-based).")
        pages = [{"page": i + 1, "label": doc[i].get_label() or str(i + 1), "text": doc[i].get_text(sort=True)} for i in range(page - 1, min(len(doc), page - 1 + count))]
        return {"page_count": len(doc), "pages": pages}


def quote_matches(path: str, page_number: int, quote: str) -> list[dict]:
    needle = re.sub(r"\s+", " ", quote).strip()
    if not needle:
        raise ValueError("Quote must contain text.")
    with fitz.open(path) as doc:
        if doc.needs_pass:
            raise ValueError("PDF is encrypted and requires a password.")
        if not 1 <= page_number <= len(doc):
            raise ValueError(f"PDF page must be between 1 and {len(doc)} (one-based).")
        page = doc[page_number - 1]
        # rawdict uses unrotated MuPDF coordinates. Invert the page transform to
        # produce the PDF user-space coordinates used by Citate's PDF.js reader.
        inverse = ~page.transformation_matrix
        chars, locations = [], []
        for block_i, block in enumerate(page.get_text("rawdict", sort=True)["blocks"]):
            for line_i, line in enumerate(block.get("lines", [])):
                for span in line["spans"]:
                    for char in span["chars"]:
                        for c in char["c"]:
                            if c.isspace():
                                if chars and chars[-1] != " ":
                                    chars.append(" ")
                                    locations.append(None)
                            else:
                                chars.append(c)
                                locations.append(((block_i, line_i), char["bbox"]))
                if chars and chars[-1] != " ":
                    chars.append(" ")
                    locations.append(None)
        text = "".join(chars)
        matches, start = [], 0
        while (start := text.find(needle, start)) >= 0:
            lines = OrderedDict()
            for location in locations[start:start + len(needle)]:
                if location is not None:
                    line_id, bbox = location
                    rect = fitz.Rect(bbox)
                    lines[line_id] = lines[line_id] | rect if line_id in lines else rect
            rects = [[round(v, 3) for v in rect * inverse] for rect in lines.values()]
            if rects:
                top = min(r.y0 for r in lines.values())
                matches.append({"match_index": len(matches), "quote": needle, "context": text[max(0, start - 100):start + len(needle) + 100], "page": page_number, "pageLabel": page.get_label() or str(page_number), "sortIndex": f"{page_number - 1:05}|{start:06}|{max(0, round(top)):05}", "position": {"pageIndex": page_number - 1, "rects": rects}})
            start += max(1, len(needle))
        return matches
