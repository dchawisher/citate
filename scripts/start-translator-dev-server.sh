#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
translators_dir="$repo_root/translators"
connector_dir="$translators_dir/.ci/pull-request-check/connectors/build/manifestv3"

usage() {
	cat <<'USAGE'
Usage: ./scripts/start-translator-dev-server.sh [--build-connector] [--rebuild-connector]

Starts the Zotero translators development server on http://localhost:8085/.

Options:
  --build-connector    Build the unpacked dev Zotero Connector if needed.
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

cat <<INFO
Translator server: http://localhost:8085/
Unpacked connector path:
  $connector_dir
INFO

if command -v wslpath >/dev/null 2>&1; then
	printf 'Windows connector path:\n  %s\n' "$(wslpath -w "$connector_dir")"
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
