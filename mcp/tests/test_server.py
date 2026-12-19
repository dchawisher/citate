import asyncio
import json
import os
import sys
from pathlib import Path

import pytest
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from citate_mcp import server, bridge


def test_annotation_requires_disambiguation_and_stale_hash_is_rejected(tmp_path, monkeypatch):
    path = tmp_path / "snapshot.html"
    path.write_text("<body><p>rule and rule</p></body>", encoding="utf-8")
    calls = []
    def fake_call(operation, params=None, request_id=None):
        if operation == "attachment":
            return {"path": str(path), "contentType": "text/html"}
        calls.append((operation, params))
        return {"saved": True}
    monkeypatch.setattr(bridge, "call", fake_call)
    with pytest.raises(ValueError, match="ambiguous"):
        server.add_annotation("ABCDEFGH", "rule")
    found = server.find_annotation_targets("ABCDEFGH", "rule")
    assert server.add_annotation("ABCDEFGH", "rule", match_index=1, expected_sha256=found["sha256"])["saved"]
    assert calls[0][1]["annotation"]["position"]["refinedBy"]["start"] == 9
    path.write_text("<body>rule changed</body>", encoding="utf-8")
    with pytest.raises(ValueError, match="changed"):
        server.add_annotation("ABCDEFGH", "rule", expected_sha256=found["sha256"])
    assert len(calls) == 1


@pytest.mark.parametrize("kind", ["highlight", "underline", "note"])
def test_annotation_saves_the_preview_block_and_preserves_comment_choice(tmp_path, monkeypatch, kind):
    path = tmp_path / "snapshot.html"
    path.write_text('<p>Intro.</p><p data-citate-block-index="7">A <i>passage</i>.</p>', encoding="utf-8")
    writes = []

    def fake_call(operation, params=None, request_id=None):
        if operation == "attachment":
            return {"path": str(path), "contentType": "text/html"}
        assert operation == "annotate"
        writes.append(params["annotation"])
        return {"saved": True}

    monkeypatch.setattr(bridge, "call", fake_call)
    with pytest.raises(ValueError, match="Split multi-block"):
        server.add_annotation("ABCDEFGH", "Intro.A passage", annotation_type=kind)
    assert not writes
    server.add_annotation("ABCDEFGH", "passage", annotation_type=kind)
    server.add_annotation("ABCDEFGH", "passage", annotation_type=kind, comment="Requested comment")
    assert [a["comment"] for a in writes] == ["", "Requested comment"]
    for annotation in writes:
        assert annotation["position"] == {
            "type": "CssSelector", "value": 'p[data-citate-block-index="7"]',
            "refinedBy": {"type": "TextPositionSelector", "start": 2, "end": 9},
        }


def test_missing_bridge_is_actionable(tmp_path, monkeypatch):
    monkeypatch.setenv("CITATE_PROFILE", str(tmp_path))
    with pytest.raises(RuntimeError, match="Enable the built-in Citate MCP bridge"):
        bridge.call("status")


def test_real_mcp_stdio_discovery_validation_and_semantic_workflow(tmp_path):
    html = tmp_path / "source.html"
    html.write_text("<title>Fixture Authority</title><article><p>The actual rule.</p></article>", encoding="utf-8")
    async def run():
        params = StdioServerParameters(command=sys.executable, args=["-m", "citate_mcp.server"], env={**os.environ, "CITATE_PROFILE": str(tmp_path)})
        async with stdio_client(params) as (read, write):
            async with ClientSession(read, write) as session:
                init = await session.initialize()
                tools = await session.list_tools()
                assert len(tools.tools) == 29
                names = {t.name for t in tools.tools}
                assert "Do not add or change comments unless the user explicitly asks" in init.instructions
                for name in ("add_annotation", "edit_annotation"):
                    tool = next(t for t in tools.tools if t.name == name)
                    assert "unless the user explicitly asks" in tool.description
                    comment = tool.inputSchema["properties"]["comment"]
                    assert "unless the user explicitly asks" in json.dumps(comment)
                    assert comment["default"] == ("" if name == "add_annotation" else None)
                assert {"list_workspaces", "change_workspace_node", "organize_collection_items", "preview_merge", "merge_authorities", "list_citation_styles", "prepare_citation"} <= names
                prepare = next(t for t in tools.tools if t.name == "prepare_citation")
                for guidance in (init.instructions, prepare.description):
                    assert "signals and parentheticals in ordinary text runs" in guidance
                    assert "separate Citate field" in guidance
                schema = prepare.inputSchema
                assert "unsorted" not in schema["properties"]
                assert "italic" in schema["$defs"]["CitationTextRun"]["properties"]
                assert schema["$defs"]["CitationItemInput"]["additionalProperties"] is False
                for field in ("prefix", "suffix"):
                    assert field not in json.dumps(schema)
                    bad = await session.call_tool("prepare_citation", {"items": [{"key": "ABCDEFGH", field: "text"}]})
                    assert bad.isError and "extra_forbidden" in bad.content[0].text
                result = await session.call_tool("status", {})
                assert result.isError
                bad = await session.call_tool("get_authority", {"key": "bad"})
                assert bad.isError
                result = await session.call_tool("inspect_webpage", {"source_path": str(html), "url": "https://example.org/case"})
                assert not result.isError
                page_id = (result.structuredContent or json.loads(result.content[0].text))["page_id"]
                draft = await session.call_tool("prepare_semantic_snapshot", {"page_id": page_id, "content_selector": "article", "roles": [{"selector": "p", "role": "rule"}]})
                assert not draft.isError
                data = draft.structuredContent or json.loads(draft.content[0].text)
                assert data["text_preserved"]
                assert data["title"] == "Fixture Authority"
    asyncio.run(run())


def test_citation_preview_and_optional_fields(monkeypatch):
    calls = []

    def fake_call(operation, params):
        calls.append((operation, params))
        return {"documentData": "prefs", "results": [
            {"runs": [{"text": text, "italic": True}], "fieldCode": f"code{i}", "cslCitation": {"itemData": "large"}}
            for i, text in enumerate(("First", "Short"))
        ]}

    monkeypatch.setattr(bridge, "call", fake_call)
    a = server.CitationItemInput(key="ABCDEFGH", library_id=3, locator="5", citate_form="full")
    b = server.CitationItemInput(key="ABCDEFGH", library_id=3, locator="6", suppress_author=True)
    see = server.CitationTextRun(text="See ", italic=True)
    preview = server.prepare_citation([see, a, " (same); ", b, "."], note_index=2)
    assert len(calls) == 1 and calls[0][0] == "prepare_citations"
    assert calls[0][1]["items"] == [
        {"key": "ABCDEFGH", "libraryID": 3, "locator": "5", "citateForm": "full"},
        {"key": "ABCDEFGH", "libraryID": 3, "locator": "6", "suppressAuthor": True},
    ]
    assert calls[0][1]["noteIndex"] == 2
    assert preview == {"parts": [
        {"text": "See ", "italic": True}, {"key": a.key, "runs": [{"text": "First", "italic": True}]},
        " (same); ", {"key": b.key, "runs": [{"text": "Short", "italic": True}]}, ".",
    ]}
    native = server.prepare_citation([a, b], include_fields=True)
    assert native["documentData"] == "prefs"
    assert [p if isinstance(p, str) else p["fieldCode"] for p in native["parts"]] == ["code0", "; ", "code1"]
    assert "itemData" not in json.dumps(native)
    for items in (["text"], [a] * 51):
        with pytest.raises(ValueError, match="1–50"):
            server.prepare_citation(items)
    assert len(calls) == 2


def test_legacy_bridge_passes_context_and_keeps_first_preferences(monkeypatch):
    def single(operation, params):
        assert operation == "prepare_citation" and len(params["items"]) == 1
        index = len(params["precedingCitations"])
        if index == 2:
            assert params["documentData"] == "prefs"
            assert params["precedingCitations"][-1]["citationID"] == "1"
        return {
            "cslCitation": {"citationID": str(index)}, "documentData": "prefs",
            "documentDataInitialized": index == 1, "style": {}, "useSmallCaps": False, "smallCapsStyleName": "",
        }

    monkeypatch.setattr(bridge, "call", single)
    prior = [{"citationID": "0"}]
    result = bridge._prepare_legacy_batch({"items": [{"key": "CASE0001"}, {"key": "CASE0002"}], "precedingCitations": prior})
    assert result["documentDataInitialized"]
    assert [r["cslCitation"]["citationID"] for r in result["results"]] == ["1", "2"]
    assert prior == [{"citationID": "0"}]
