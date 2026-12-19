"""Authenticated, loopback-only access to the Citate bridge. Never opens SQLite."""
import configparser
import json
import os
import sys
from pathlib import Path
from uuid import uuid4

import httpx


def profile_dir() -> Path:
    if os.environ.get("CITATE_PROFILE"):
        return Path(os.environ["CITATE_PROFILE"]).expanduser().resolve()
    if sys.platform == "win32":
        root = Path(os.environ["APPDATA"]) / "Citate" / "Citate"
    elif sys.platform == "darwin":
        root = Path.home() / "Library/Application Support/Citate"
    else:
        root = Path.home() / ".citate/citate"
    cfg = configparser.ConfigParser()
    cfg.read(root / "profiles.ini", encoding="utf-8")
    profiles = [cfg[s] for s in cfg.sections() if s.startswith("Profile")]
    defaults = [p for p in profiles if p.get("Default") == "1"]
    candidates = defaults or profiles
    if len(candidates) != 1:
        raise RuntimeError("Cannot identify one Citate profile. Set CITATE_PROFILE to its directory.")
    p = candidates[0]
    return (root / p["Path"] if p.get("IsRelative") == "1" else Path(p["Path"])).resolve()


def _prepare_legacy_batch(params: dict) -> dict:
    """Bridge 0.3 only prepares one field per call. Never send it a compound field."""
    preceding = list(params.get("precedingCitations") or [])
    context = {**params, "precedingCitations": preceding}
    results = []
    shared = {}
    for item in params["items"]:
        field = call("prepare_citation", {**context, "items": [item]})
        if not results:
            shared = {k: field[k] for k in ("style", "useSmallCaps", "smallCapsStyleName", "documentData", "documentDataInitialized")}
            context["documentData"] = field["documentData"]
        preceding.append(field["cslCitation"])
        results.append(field)
    return {**shared, "results": results}


def call(operation: str, params: dict | None = None, request_id: str | None = None):
    connection = profile_dir() / "citate-mcp-connection.json"
    if not connection.is_file():
        raise RuntimeError("Citate MCP Bridge is not active. Enable the built-in Citate MCP bridge in Settings → Advanced and restart Citate. On older builds, install dist/citate-mcp-bridge.xpi in Citate's Plugins manager.")
    config = json.loads(connection.read_text(encoding="utf-8"))
    port = config.get("port")
    if not isinstance(port, int) or not 1 <= port <= 65535 or not config.get("token"):
        raise RuntimeError("Invalid Citate bridge connection file.")
    if operation == "prepare_citations" and config.get("version", "").startswith("0.3."):
        return _prepare_legacy_batch(params)
    try:
        with httpx.Client(timeout=90, trust_env=False) as client:
            response = client.post(f"http://127.0.0.1:{port}/citate-mcp/v1", headers={
                "Authorization": "Bearer " + config["token"],
            }, json={"operation": operation, "params": params or {}, "requestID": request_id or str(uuid4())})
    except httpx.TimeoutException as exc:
        raise RuntimeError("Citate timed out; the write may have completed. Inspect the library before retrying. Reuse the same request_id when supplied (deduplication lasts until Citate restarts).") from exc
    except httpx.ConnectError as exc:
        raise RuntimeError("Citate bridge is unreachable. Open Citate with the bridge enabled.") from exc
    try:
        result = response.json()
    except ValueError as exc:
        raise RuntimeError(f"Citate bridge returned HTTP {response.status_code}, not JSON.") from exc
    if response.is_error or "error" in result:
        raise RuntimeError(result.get("error", f"Citate returned HTTP {response.status_code}"))
    return result
