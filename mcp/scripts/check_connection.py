"""Read-only live connection check. Does not create, modify, or delete library data."""
import json
from citate_mcp import bridge

try:
    status = bridge.call("status")
    schema = bridge.call("schema", {"itemType": "case"})
    browse = bridge.call("search", {"limit": 1})
    collections = bridge.call("collections")
    print(json.dumps({
        "status": status,
        "case_fields": schema["fields"],
        "authority_count": browse["total"],
        "collection_count": len(collections["collections"]),
        "read_only_check": "passed",
    }, indent=2))
except Exception as exc:
    raise SystemExit(str(exc))
