#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
submodule="$repo_root/app/modules/zotero-word-for-windows-integration"
template="$submodule/install/Zotero.dotm"
source_dir="$submodule/build/template/Zotero.dotm/word/vbaProject.bin"
ps1="$repo_root/tmp/rebuild-word-template-vba.ps1"
visible=0
skip_compile=0

usage() {
	cat >&2 <<EOF
Usage: $0 [--visible] [--skip-compile]

Imports extracted VBA sources from:
  app/modules/zotero-word-for-windows-integration/build/template/Zotero.dotm/word/vbaProject.bin

into:
  app/modules/zotero-word-for-windows-integration/install/Zotero.dotm

Then syncs build/template/Zotero.dotm/customUI/customUI.xml into the template
using tmp/rebuild-word-template-ribbon.sh.

Word must be installed on Windows, and Trust Center > Macro Settings >
"Trust access to the VBA project object model" must be enabled.
EOF
}

while [[ $# -gt 0 ]]; do
	case "$1" in
		--visible)
			visible=1
			;;
		--skip-compile)
			skip_compile=1
			;;
		-h|--help)
			usage
			exit 0
			;;
		*)
			echo "Unknown option: $1" >&2
			usage
			exit 2
			;;
	esac
	shift
done

if ! command -v powershell.exe >/dev/null 2>&1; then
	echo "powershell.exe is required; run this from WSL on Windows." >&2
	exit 1
fi
if ! command -v wslpath >/dev/null 2>&1; then
	echo "wslpath is required; run this from WSL on Windows." >&2
	exit 1
fi
if [[ ! -f "$template" ]]; then
	echo "Template not found: $template" >&2
	exit 1
fi
if [[ ! -d "$source_dir" ]]; then
	echo "VBA source directory not found: $source_dir" >&2
	exit 1
fi
if [[ ! -x "$repo_root/tmp/rebuild-word-template-ribbon.sh" ]]; then
	echo "Missing executable helper: tmp/rebuild-word-template-ribbon.sh" >&2
	exit 1
fi

template_win="$(wslpath -w "$template")"
source_dir_win="$(wslpath -w "$source_dir")"
ps1_win="$(wslpath -w "$ps1")"

args=(
	-NoProfile
	-ExecutionPolicy Bypass
	-File "$ps1_win"
	-TemplatePath "$template_win"
	-SourceDir "$source_dir_win"
)
if [[ "$visible" == "1" ]]; then
	args+=(-Visible)
fi
if [[ "$skip_compile" == "1" ]]; then
	args+=(-SkipCompile)
fi

echo "==> Importing VBA sources into install/Zotero.dotm"
powershell.exe "${args[@]}"

echo "==> Syncing ribbon XML into install/Zotero.dotm"
"$repo_root/tmp/rebuild-word-template-ribbon.sh" --update
"$repo_root/tmp/rebuild-word-template-ribbon.sh" --check

echo "==> Done"
