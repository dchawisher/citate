"""Build the installable extension; no Citate installation files are modified."""
import hashlib
import json
import pathlib
import zipfile

root = pathlib.Path(__file__).resolve().parents[1]
out = root / "dist"
out.mkdir(exist_ok=True)
target = out / "citate-mcp-bridge.xpi"
manifest = json.loads((root / "extension/manifest.json").read_text(encoding="utf-8"))
app = manifest.get("applications", {}).get("zotero", {})
# Citate's Extension.sys.mjs rejects all extensions missing these properties,
# reporting a generic compatibility error before the bootstrap code runs.
for required in ("id", "update_url", "strict_max_version"):
    if not app.get(required):
        raise ValueError(f"Citate requires applications.zotero.{required}")
if not app["update_url"].startswith("https:"):
    raise ValueError("Citate requires a secure HTTPS update URL")
with zipfile.ZipFile(target, "w", compression=zipfile.ZIP_DEFLATED) as archive:
    archive.write(root / "extension/manifest.json", "manifest.json")
    archive.write(root.parent / "chrome/content/zotero/xpcom/server/server_citateMCP.js", "bootstrap.js")
print(f"Built {target}")
print(f"SHA256 {hashlib.sha256(target.read_bytes()).hexdigest()}")
