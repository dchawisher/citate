import json
import runpy
import zipfile
from pathlib import Path


def test_package_satisfies_citate_manifest_requirements():
    root = Path(__file__).resolve().parents[1]
    runpy.run_path(str(root / "scripts/package.py"))
    with zipfile.ZipFile(root / "dist/citate-mcp-bridge.xpi") as archive:
        assert archive.testzip() is None
        manifest = json.loads(archive.read("manifest.json"))
        app = manifest["applications"]["zotero"]
        assert all(app.get(k) for k in ["id", "update_url", "strict_max_version"])
        assert app["update_url"].startswith("https://")
        assert app["strict_min_version"] == "9.0"
        assert app["strict_max_version"] == "9.1.*"
        assert f'const VERSION = "{manifest["version"]}";' in archive.read("bootstrap.js").decode()
