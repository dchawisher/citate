#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
translators_dir="$repo_root/translators"
connector_dir="$translators_dir/.ci/pull-request-check/connectors/build/manifestv3"
windows_extension_dir="/mnt/c/Users/hawisherd/Projects/citate-connector"
legacy_windows_extension_dir="/mnt/c/Users/hawisherd/Projects/juris-lit-connector"
snapshot_patcher="$repo_root/scripts/patch-westlaw-snapshot-connector.mjs"

if ! command -v jq >/dev/null 2>&1; then
	export PATH="$repo_root/scripts/dev-bin:$PATH"
fi

usage() {
	cat <<'USAGE'
Usage: ./scripts/start-translator-dev-server.sh [--build-connector] [--rebuild-connector]

Starts the Citate translators development server on http://localhost:8085/.

Options:
  --build-connector    Build the unpacked dev Citate Connector if needed.
  --rebuild-connector  Force a fresh dev connector build.
  -h, --help           Show this help.
USAGE
}

build_connector=0
rebuild_connector=0

while [[ $# -gt 0 ]]; do
	case "$1" in
		--build-connector)
			build_connector=1
			;;
		--rebuild-connector)
			build_connector=1
			rebuild_connector=1
			;;
		-h|--help)
			usage
			exit 0
			;;
		*)
			echo "Unknown option: $1" >&2
			usage >&2
			exit 2
			;;
	esac
	shift
done

cd "$translators_dir"

if [[ "$build_connector" -eq 1 ]]; then
	if [[ "$rebuild_connector" -eq 1 ]]; then
		node --input-type=module -e "const m = await import('./.bin/lib/connector.mjs'); await m.ensureConnectorBuild({ rebuild: true });"
	else
		node --input-type=module -e "const m = await import('./.bin/lib/connector.mjs'); await m.ensureConnectorBuild();"
	fi
fi

if [[ -f "$connector_dir/manifest.json" ]]; then
	node "$snapshot_patcher" --connector-dir "$connector_dir"
	if [[ "$build_connector" -eq 1 ]]; then
		if [[ ! -d "$(dirname "$windows_extension_dir")" ]]; then
			echo "Windows Projects directory not found: $(dirname "$windows_extension_dir")" >&2
			echo "Skipping copied unpacked connector." >&2
		else
			for extension_dir in "$windows_extension_dir" "$legacy_windows_extension_dir"; do
				if [[ "$extension_dir" == "$legacy_windows_extension_dir" && ! -d "$extension_dir" ]]; then
					continue
				fi
				rm -rf "$extension_dir"
				cp -a "$connector_dir" "$extension_dir"
				echo "Copied unpacked connector to: $extension_dir"
			done
		fi
	fi
else
	echo "Westlaw HTML snapshot helper not applied because the dev connector is not built yet." >&2
	echo "Run with --build-connector once, then reload the unpacked extension." >&2
fi

cat <<INFO
Translator server: http://localhost:8085/
Unpacked connector path:
  $connector_dir
INFO

if command -v wslpath >/dev/null 2>&1; then
	printf 'Windows connector path:\n  %s\n' "$(wslpath -w "$connector_dir")"
	printf 'Copied Windows connector path:\n  %s\n' "$(wslpath -w "$windows_extension_dir")"
	if [[ -d "$legacy_windows_extension_dir" ]]; then
		printf 'Legacy copied Windows connector path:\n  %s\n' "$(wslpath -w "$legacy_windows_extension_dir")"
	fi
fi

cat <<'INFO'

Load the unpacked connector in the Windows browser, then keep this process running.
Press Ctrl-C to stop the translator server.

INFO

node --input-type=module <<'NODE'
import { serve } from './.ci/pull-request-check/translator-server.mjs';

await serve();
await new Promise(() => {});
NODE
