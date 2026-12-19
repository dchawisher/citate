"""DOM-based semantic annotation: select and label source nodes, never solicit HTML."""
from bisect import bisect_right
import copy
import hashlib
import ipaddress
import re
import socket
from urllib.parse import urljoin, urlsplit

import httpx
from bs4 import BeautifulSoup, Comment, NavigableString, Tag
from pydantic import BaseModel, ConfigDict, Field
from typing import Literal

MAX_BYTES = 20 * 1024 * 1024
ROLES = {
    "citation": ("p", "citation"), "metadata": ("p", "metadata"),
    "majority": ("section", "subdocument opinion majority"),
    "concurrence": ("section", "subdocument opinion concurrence tone-blue"),
    "dissent": ("section", "subdocument opinion dissent tone-red"),
    "separate_opinion": ("section", "subdocument opinion separate tone-orange"),
    "subdocument": ("section", "subdocument"), "rule": ("section", "subdocument tone-important"),
    "byline": ("p", "subdocumentByline"), "footnote": ("div", "footnote"),
    "footnote_number": ("span", "footnoteNumber"), "page_number": ("span", "pageNumber"),
    "locator": ("span", "locatorIndicator"), "blockquote": ("blockquote", ""),
    "heading": ("h2", ""), "paragraph": ("p", ""), "nesting": (None, ""),
}


class SemanticRole(BaseModel):
    model_config = ConfigDict(extra="forbid")
    selector: str = Field(description="CSS selector from inspect_webpage, relative to the original page")
    role: Literal["citation", "metadata", "majority", "concurrence", "dissent", "separate_opinion", "subdocument", "rule", "byline", "footnote", "footnote_number", "page_number", "locator", "blockquote", "heading", "paragraph", "nesting"]
    level: int | None = Field(default=None, ge=1, le=12)


def parse(html: str) -> BeautifulSoup:
    return BeautifulSoup(html, "html5lib")


def _text_nodes(node):
    return (n for n in node.descendants if isinstance(n, NavigableString) and not isinstance(n, Comment))


def text_content(node) -> str:
    return "".join(_text_nodes(node))


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def public_url(url: str) -> None:
    parts = urlsplit(url)
    if parts.scheme not in {"http", "https"} or not parts.hostname or parts.username or parts.password:
        raise ValueError("Use an HTTP(S) URL without embedded credentials.")
    addresses = socket.getaddrinfo(parts.hostname, parts.port or (443 if parts.scheme == "https" else 80))
    if not addresses or any(not ipaddress.ip_address(a[4][0]).is_global for a in addresses):
        raise ValueError("Web fetching is limited to public addresses. Use a local saved HTML file for private sources.")


def fetch_page(url: str) -> tuple[str, str]:
    with httpx.Client(timeout=45, follow_redirects=False, trust_env=False, headers={"User-Agent": "Citate-MCP/0.1"}) as client:
        for _ in range(6):
            public_url(url)
            with client.stream("GET", url) as response:
                if response.is_redirect:
                    url = urljoin(url, response.headers["location"])
                    continue
                response.raise_for_status()
                if not any(t in response.headers.get("content-type", "").lower() for t in ["text/html", "application/xhtml+xml"]):
                    raise ValueError("Source is not an HTML page. Import PDFs using import_pdf.")
                chunks, size = [], 0
                for chunk in response.iter_bytes():
                    size += len(chunk)
                    if size > MAX_BYTES:
                        raise ValueError("Page exceeds the 20 MB limit.")
                    chunks.append(chunk)
                data = b"".join(chunks)
                return str(BeautifulSoup(data, "html5lib")), str(response.url)
    raise ValueError("Too many redirects.")


def selector_for(node: Tag, *, within_body=False) -> str:
    parts = []
    while node and node.name not in {"[document]", "html"}:
        if within_body and node.name == "body":
            break
        siblings = [n for n in node.parent.children if isinstance(n, Tag) and n.name == node.name]
        index = next(i for i, n in enumerate(siblings, 1) if n is node)
        parts.append(f"{node.name}:nth-of-type({index})")
        node = node.parent
    return ("" if within_body else "html > ") + " > ".join(reversed(parts))


def inspect(html: str, selector="body", offset=0, limit=60) -> dict:
    soup = parse(html)
    roots = soup.select(selector)
    if len(roots) != 1:
        raise ValueError(f"Choose a selector matching exactly one element (matched {len(roots)}).")
    root = roots[0]
    nodes = [root] + list(root.select("main, article, section, header, div, h1, h2, h3, h4, h5, h6, p, blockquote, li, span, table"))
    nodes = [n for n in nodes if n.get_text(strip=True)]
    candidates = [{"selector": selector_for(n), "tag": n.name, "id": n.get("id"), "classes": n.get("class", []), "text": re.sub(r"\s+", " ", n.get_text(" ", strip=True))[:700], "characters": len(text_content(n))} for n in nodes[offset:offset + limit]]
    return {"title": soup.title.get_text() if soup.title else "", "total_elements": len(nodes), "offset": offset, "next_offset": offset + limit if offset + limit < len(nodes) else None, "elements": candidates}


def safe_link(value: str, base: str) -> str | None:
    if value.startswith("#"):
        return value
    url = urljoin(base, value)
    return url if urlsplit(url).scheme in {"http", "https", "mailto"} or value.startswith("#") else None


def build(html: str, url: str, content_selector: str, roles: list[SemanticRole], exclude: list[str], title: str | None = None) -> tuple[str, dict]:
    soup = parse(html)
    roots = soup.select(content_selector)
    if len(roots) != 1:
        raise ValueError(f"content_selector must match exactly one element; matched {len(roots)}.")
    root = roots[0]
    excluded = []
    for selector in exclude:
        matches = root.select(selector)
        if not matches:
            raise ValueError(f"Exclusion matched nothing within the selected content: {selector}")
        excluded.extend(matches)
    selected_roles = []
    for spec in roles:
        matches = soup.select(spec.selector)
        if not matches:
            raise ValueError(f"Semantic role matched nothing: {spec.selector}")
        if any(n is not root and root not in n.parents for n in matches):
            raise ValueError(f"Role selector extends outside the selected content: {spec.selector}")
        if any(n is x or x in n.parents for n in matches for x in excluded):
            raise ValueError("A semantic role targets excluded content.")
        if spec.role == "heading" and spec.level and spec.level > 6:
            raise ValueError("Headings support levels 1 through 6.")
        if spec.role == "nesting" and spec.level is None:
            raise ValueError("Nesting roles require a level.")
        selected_roles.append((spec, matches))
    for n in excluded:
        if n.parent:
            n.decompose()
    # Never execute source code, retain active controls, or fetch remote page assets.
    removed = root.select("script, style, noscript, iframe, object, embed, form, input, button, select, textarea, link, meta, base, svg, canvas, audio, video")
    for n in removed:
        if n.parent:
            n.decompose()
    original = text_content(root)
    if not original.strip():
        raise ValueError("Selected content contains no readable text. Use a saved rendered page or OCR for image-only sources.")
    for comment in root.find_all(string=lambda s: isinstance(s, Comment)):
        comment.extract()
    for node in [root] + list(root.find_all(True)):
        attrs = {}
        if node.get("id"):
            attrs["id"] = node["id"]
        if node.name == "a" and node.get("href"):
            href = safe_link(node["href"], url)
            if href:
                attrs["href"] = href
        for key in ("colspan", "rowspan", "start", "value"):
            if str(node.get(key, "")).isdigit():
                attrs[key] = node[key]
        node.attrs = attrs
    for spec, matches in selected_roles:
        for node in matches:
            if not node.parent and node is not root:
                raise ValueError("Semantic role selected unsafe content that was removed.")
            tag, classes = ROLES[spec.role]
            block_tags = "p h1 h2 h3 h4 h5 h6 div section article blockquote ul ol li table".split()
            if tag in {"p", "span", "h2"} and node.find(block_tags):
                raise ValueError("Semantic role would produce invalid HTML: select a text block instead of its container.")
            if tag == "section" and node.name in {"p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "li"}:
                wrapper = soup.new_tag("section")
                node.wrap(wrapper)
                if node is root:
                    root = wrapper
                node = wrapper
            if tag:
                node.name = f"h{spec.level or 2}" if spec.role == "heading" else tag
            if classes:
                node["class"] = list(dict.fromkeys(node.get("class", []) + classes.split()))
            if spec.role == "rule":
                node["data-citate-never-collapse"] = ""
            if spec.role == "byline":
                node["data-citate-condensed-head"] = "subdocument-byline"
            if spec.role == "nesting":
                node["class"] = node.get("class", []) + [f"nestingLevel-{spec.level}"]
                node["data-citate-nesting-level"] = str(spec.level)
    allowed = set("main article section header footer div span p h1 h2 h3 h4 h5 h6 blockquote ul ol li dl dt dd a b strong i em u s small sup sub br hr table thead tbody tfoot tr th td pre code".split())
    for node in list(root.find_all(True)):
        if node.name not in allowed:
            node.unwrap()
    output = parse("<!DOCTYPE html><html><head><meta charset='utf-8'><title></title></head><body></body></html>")
    title = title or (soup.title.get_text() if soup.title else "Semantic snapshot")
    output.title.string = title
    meta = output.new_tag("meta", attrs={"name": "citate-source-url", "content": url})
    output.head.append(meta)
    output.body["class"] = ["citate-semantic-snapshot"]
    main = output.new_tag("main", attrs={"class": "document"})
    output.body.append(main)
    # Preserve semantic roles assigned to the root as well as its children.
    root.name = "section" if root.name in {"html", "body", "main"} else root.name
    main.append(copy.copy(root))
    serialized = str(output)
    reparsed = parse(serialized)
    if text_content(reparsed.select_one("main.document")) != original:
        raise ValueError("Semantic labels produced invalid HTML or changed the source text. Choose different selectors/roles.")
    report = {"title": title, "source_url": url, "characters": len(original), "roles": len(roles), "excluded_elements": len(excluded), "removed_unsafe_elements": len(removed), "text_preserved": True, "sha256": digest(serialized.encode())}
    return serialized, report


def utf16_len(text: str) -> int:
    return len(text.encode("utf-16-le")) // 2


_READER_BLOCKS = {"p", "blockquote", "li", "h1", "h2", "h3", "h4", "h5", "h6"}


def _reader_block(node):
    # Match the reader's condensed preview, including paragraphs nested in quotes.
    for parent in node.parents:
        if parent.name == "body":
            break
        if parent.name in _READER_BLOCKS or "footnote" in parent.get("class", []):
            return parent
    return None


def _block_selector(soup, block):
    # Citate looks up anchors from both document and body. A body selector
    # resolves in the former but can never select a descendant in the latter.
    index = block.get("data-citate-block-index", "")
    if re.fullmatch(r"[0-9]+", index):
        selector = f'{block.name}[data-citate-block-index="{index}"]'
    else:
        selector = selector_for(block, within_body=True)
    for candidate in (selector, "body > " + selector):
        # Older snapshots can have a top-level paragraph and a nested one
        # with the same nth-of-type. Qualify the path when needed.
        found = soup.select(candidate, limit=2)
        if len(found) == 1 and found[0] is block and soup.body.select_one(candidate) is block:
            return candidate
    raise ValueError("Cannot uniquely locate the annotation block in the snapshot reader.")


def quote_matches(html: str, quote: str, selector="body") -> list[dict]:
    soup = parse(html)
    roots = soup.select(selector)
    if len(roots) != 1 or not quote:
        raise ValueError("Supply a nonempty exact quote and a selector matching exactly one element.")
    root = roots[0]
    # The caller's selector scopes the search only. Keep document order and
    # context even when the same text appears in several different blocks.
    nodes = list(_text_nodes(root))
    text = "".join(nodes)
    ends, offset = [], 0
    for node in nodes:
        offset += len(node)
        ends.append(offset)
    matches, start = [], 0
    while (start := text.find(quote, start)) >= 0:
        end = start + len(quote)
        match = {"match_index": len(matches), "quote": quote,
                 "context": text[max(0, start - 100):end + 100], "position": None}
        matches.append(match)
        first = bisect_right(ends, start)
        last = bisect_right(ends, end - 1)
        block = _reader_block(nodes[first])
        if block is None or any(_reader_block(n) is not block for n in nodes[first:last + 1]):
            match["error"] = "Choose text within one paragraph, heading, list item, block quote, or footnote. Split multi-block quotes into separate annotations."
        else:
            # An explicit selector can be inside the paragraph. Count from
            # the block's first text node, preserving whitespace and inline tags.
            local = start - (ends[first] - len(nodes[first]))
            for node in _text_nodes(block):
                if node is nodes[first]:
                    break
                local += len(node)
            content = text_content(block)
            if content[local:local + len(quote)] != quote:
                raise ValueError("The snapshot text did not match the calculated block offset.")
            anchor_start = utf16_len(content[:local])
            match["position"] = {
                "type": "CssSelector", "value": _block_selector(soup, block),
                "refinedBy": {"type": "TextPositionSelector", "start": anchor_start,
                              "end": anchor_start + utf16_len(quote)},
            }
        start = end
    return matches
