import pymupdf as fitz
import pytest
from citate_mcp import pdf


@pytest.fixture
def document(tmp_path):
    path = tmp_path / "example.pdf"
    with fitz.open() as doc:
        page = doc.new_page(width=400, height=600)
        page.insert_text((50, 80), "The actual rule applies.")
        page.insert_text((50, 120), "The actual rule applies.")
        page.insert_text((50, 160), "A passage across")
        page.insert_text((50, 175), "two lines.")
        rotated = doc.new_page(width=400, height=600)
        rotated.insert_text((50, 80), "Rotated authority text.")
        rotated.set_rotation(90)
        cropped = doc.new_page(width=400, height=600)
        cropped.insert_text((70, 100), "Cropped authority text.")
        cropped.set_cropbox(fitz.Rect(20, 30, 380, 570))
        doc.save(path)
    return path


def test_duplicate_quotes_have_distinct_positions(document):
    matches = pdf.quote_matches(str(document), 1, "actual rule")
    assert len(matches) == 2
    assert matches[0]["position"]["rects"] != matches[1]["position"]["rects"]
    assert matches[0]["sortIndex"] < matches[1]["sortIndex"]
    assert matches[0]["position"]["pageIndex"] == 0


@pytest.mark.parametrize("page_number,quote", [(1, "actual rule"), (2, "Rotated authority"), (3, "Cropped authority")])
def test_positions_roundtrip_to_actual_glyphs(document, page_number, quote):
    match = pdf.quote_matches(str(document), page_number, quote)[0]
    with fitz.open(document) as doc:
        page = doc[page_number - 1]
        rect = fitz.Rect(match["position"]["rects"][0]) * page.transformation_matrix
        assert quote in page.get_textbox(rect + (-0.1, -0.1, 0.1, 0.1))


def test_cross_line_selection_and_page_bounds(document):
    match = pdf.quote_matches(str(document), 1, "passage across two lines.")[0]
    assert len(match["position"]["rects"]) == 2
    assert not pdf.quote_matches(str(document), 1, "invented quotation")
    with pytest.raises(ValueError):
        pdf.quote_matches(str(document), 0, "rule")
    assert pdf.read_pages(str(document), 2)["pages"][0]["page"] == 2
