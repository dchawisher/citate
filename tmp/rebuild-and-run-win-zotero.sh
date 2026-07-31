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

case "${platform,,}" in
	x64)
		word_platform="x64"
		app_arch="x64"
		stage_arch="win-x64"
		;;
	arm64)
		word_platform="ARM64"
		app_arch="arm64"
		stage_arch="win-arm64"
		;;
	win32|x86)
		word_platform="Win32"
		app_arch="win32"
		stage_arch="win32"
		;;
	*)
		echo "Unknown platform '$platform'. Use x64, ARM64, or Win32." >&2
		exit 2
		;;
esac

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
staging_dir="$repo_root/app/staging/Citate_$stage_arch"

cd "$repo_root"

echo "==> Building Word-for-Windows connector ($configuration|$word_platform)"
"$repo_root/tmp/build-winword-integration.sh" "$configuration" "$word_platform"

echo "==> Rebuilding Citate JS/chrome files"
cd "$repo_root"
NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--openssl-legacy-provider" npm run build

echo "==> Rebuilding staged Windows Citate ($stage_arch)"
"$repo_root/app/scripts/dir_build" -p w -a "$app_arch"

echo "==> Staging Word template for Citate installer"
mkdir -p "$staging_dir/integration/word-for-windows"
cp "$repo_root/app/modules/zotero-word-for-windows-integration/install/Citate.dotm" \
	"$staging_dir/integration/word-for-windows/Citate.dotm"

echo "==> Launching local Windows Citate ($stage_arch)"
run_args=("--arch" "$app_arch")
if [[ "$debugger" -eq 1 ]]; then
	run_args+=("-d")
fi
"$repo_root/tmp/run-win-zotero-local.sh" "${run_args[@]}"
