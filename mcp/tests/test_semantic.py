import pytest
from citate_mcp import semantic as s

SOURCE = '''<!doctype html><html><head><title>A v. B</title></head><body>
<nav>Menus</nav><article id="opinion"><h1>A v. B</h1><p class="cite">123 F.3d 456</p>
<p id="rule"><span class="page">[*457]</span> The <em>actual</em> rule &amp; its limits.</p>
<section id="dissent"><h2>Dissent</h2><p>😀 The result differs.</p></section>
<div id="footnote"><span>1</span> A footnote.</div>
<aside>Advertisement</aside><script>alert('x')</script><p onclick="bad()">Safe <a href="/case">link</a> <a href="javascript:bad()">bad link</a></p>
</article></body></html>'''


def test_roles_preserve_source_remove_active_content():
    html, report = s.build(SOURCE, "https://example.org/case", "article", [
        s.SemanticRole(selector=".cite", role="citation"),
        s.SemanticRole(selector=".page", role="page_number"),
        s.SemanticRole(selector="#rule", role="nesting", level=2),
        s.SemanticRole(selector="#dissent", role="dissent"),
        s.SemanticRole(selector="#footnote", role="footnote"),
        s.SemanticRole(selector="#footnote > span", role="footnote_number"),
    ], ["aside"])
    doc = s.parse(html)
    assert report["text_preserved"]
    assert doc.select_one("body.citate-semantic-snapshot > main.document")
    assert doc.select_one("section.subdocument.dissent.tone-red")
    assert doc.select_one(".pageNumber").text == "[*457]"
    assert doc.select_one("#rule")["data-citate-nesting-level"] == "2"
    assert "actual" in doc.em.text and "& its limits." in doc.get_text()
    assert not doc.select("script, style, [onclick], aside")
    assert "Advertisement" not in html and "Menus" not in html
    assert doc.select_one('a[href="https://example.org/case"]')
    assert not doc.select('a[href^="javascript:"]')


def test_inspection_selectors_are_unambiguous_even_for_identical_siblings():
    source = "<article><p>Same</p><p>Same</p><div><p>Nested</p></div></article>"
    report = s.inspect(source)
    doc = s.parse(source)
    selectors = [e["selector"] for e in report["elements"]]
    assert len(set(selectors)) == len(selectors)
    for selector in selectors:
        assert len(doc.select(selector)) == 1


def test_bad_role_and_exclusion_selectors_fail_closed():
    with pytest.raises(ValueError, match="matched nothing"):
        s.build(SOURCE, "https://example.org", "article", [s.SemanticRole(selector="#missing", role="rule")], [])
    with pytest.raises(ValueError, match="outside"):
        s.build(SOURCE, "https://example.org", "article", [s.SemanticRole(selector="nav", role="rule")], [])
    with pytest.raises(ValueError, match="excluded"):
        s.build(SOURCE, "https://example.org", "article", [s.SemanticRole(selector="#rule", role="rule")], ["#rule"])


def test_browser_reparsing_catches_invalid_paragraph_roles():
    with pytest.raises(ValueError, match="invalid HTML|changed"):
        s.build("<article><div><p>One</p><p>Two</p></div></article>", "https://example.org", "article", [s.SemanticRole(selector="div", role="paragraph")], [])


def test_utf16_quote_offsets_and_ambiguous_quotes():
    html = "<body><p>😀 before <em>target</em> after. target</p><!--target--></body>"
    matches = s.quote_matches(html, "target", "p")
    assert len(matches) == 2
    assert matches[0]["position"]["refinedBy"] == {"type": "TextPositionSelector", "start": 10, "end": 16}
    assert s.quote_matches(html, "before target after", "p")
    assert not s.quote_matches(html, "missing", "p")


def test_search_scope_and_anchor_are_independent():
    html = """<main class="document"><p data-citate-block-index="0">rule</p>
    <blockquote data-citate-block-index="1"><p data-citate-block-index="2">😀 <!--x--><i>rule</i> now</p></blockquote></main>"""
    matches = s.quote_matches(html, "rule")
    assert [m["match_index"] for m in matches] == [0, 1]
    assert matches[0]["position"]["value"] == 'p[data-citate-block-index="0"]'
    expected = {
        "type": "CssSelector", "value": 'p[data-citate-block-index="2"]',
        "refinedBy": {"type": "TextPositionSelector", "start": 3, "end": 7},
    }
    assert matches[1]["position"] == expected
    assert s.quote_matches(html, "rule", "i")[0]["position"] == expected
    assert s.quote_matches(html, "rule now", "main.document")[0]["position"]["refinedBy"]["end"] == 11


@pytest.mark.parametrize("tag", ["h3", "p", "blockquote", "li", 'div class="footnote"'])
def test_legacy_anchor_selects_same_block_from_document_and_reader_body(tag):
    block = f"<{tag}>match</{tag.split()[0]}>"
    html = f"<main><section>{block}{block}</section></main>"
    doc = s.parse(html)
    matches = s.quote_matches(html, "match")
    for i, match in enumerate(matches):
        selector = match["position"]["value"]
        assert doc.select_one(selector) is doc.body.select_one(selector) is doc.section.contents[i]
    assert len(matches) == 2


def test_multiblock_match_does_not_hide_valid_repeated_quote():
    html = "<blockquote><p>one</p><p>two</p></blockquote><p>onetwo</p>"
    first, second = s.quote_matches(html, "onetwo")
    assert first["position"] is None and "Split" in first["error"]
    assert second["match_index"] == 1 and second["position"]["value"] != "body"


def test_root_roles_and_table_content_survive():
    html, _ = s.build("<article><table><tr><td>Alpha</td><td>Beta</td></tr></table></article>", "https://example.org", "article", [s.SemanticRole(selector="article", role="rule")], [])
    assert s.parse(html).select_one("section.tone-important[data-citate-never-collapse] td").text == "Alpha"


@pytest.mark.parametrize("url", ["file:///etc/passwd", "http://127.0.0.1/test", "https://user:password@example.org", "http://[::1]/"])
def test_fetch_rejects_nonpublic_sources(url):
    with pytest.raises(ValueError):
        s.public_url(url)
