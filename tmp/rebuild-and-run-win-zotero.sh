#!/usr/bin/env bash
set -euo pipefail

configuration="${1:-Release}"
platform="${2:-x64}"

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cd "$repo_root"

echo "==> Building Word-for-Windows connector ($configuration|$platform)"
"$repo_root/tmp/build-winword-integration.sh" "$configuration" "$platform"

echo "==> Rebuilding Zotero JS/chrome files"
cd "$repo_root"
NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--openssl-legacy-provider" npm run build

echo "==> Rebuilding staged Windows Zotero"
"$repo_root/app/scripts/dir_build" -p w

echo "==> Staging Word template for Zotero installer"
mkdir -p "$repo_root/app/staging/Zotero_win-x64/integration/word-for-windows"
cp "$repo_root/app/modules/zotero-word-for-windows-integration/install/Zotero.dotm" \
	"$repo_root/app/staging/Zotero_win-x64/integration/word-for-windows/Zotero.dotm"

echo "==> Launching local Windows Zotero"
"$repo_root/tmp/run-win-zotero-local.sh"
