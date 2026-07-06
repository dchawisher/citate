#!/usr/bin/env bash
set -euo pipefail

debugger=0
positional=()
while [[ $# -gt 0 ]]; do
	case "$1" in
		-d)
			debugger=1
			;;
		-h|--help)
			echo "Usage: $0 [-d] [Release|Debug] [x64|Win32|ARM64]"
			exit 0
			;;
		*)
			positional+=("$1")
			;;
	esac
	shift
done

configuration="${positional[0]:-Release}"
platform="${positional[1]:-x64}"

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cd "$repo_root"

echo "==> Building Word-for-Windows connector ($configuration|$platform)"
"$repo_root/tmp/build-winword-integration.sh" "$configuration" "$platform"

echo "==> Rebuilding Citate JS/chrome files"
cd "$repo_root"
NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--openssl-legacy-provider" npm run build

echo "==> Rebuilding staged Windows Citate"
"$repo_root/app/scripts/dir_build" -p w

echo "==> Staging Word template for Citate installer"
mkdir -p "$repo_root/app/staging/Citate_win-x64/integration/word-for-windows"
cp "$repo_root/app/modules/zotero-word-for-windows-integration/install/Citate.dotm" \
	"$repo_root/app/staging/Citate_win-x64/integration/word-for-windows/Citate.dotm"

echo "==> Launching local Windows Citate"
run_args=()
if [[ "$debugger" -eq 1 ]]; then
	run_args+=("-d")
fi
"$repo_root/tmp/run-win-zotero-local.sh" "${run_args[@]}"
