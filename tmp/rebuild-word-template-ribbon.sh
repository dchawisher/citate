#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
submodule="$repo_root/app/modules/zotero-word-for-windows-integration"
source_xml="$submodule/build/template/Zotero.dotm/customUI/customUI.xml"
dotm="$submodule/install/Zotero.dotm"
entry="customUI/customUI.xml"
mode="${1:---update}"

case "$mode" in
	--update|--check) ;;
	*)
		echo "Usage: $0 [--update|--check]" >&2
		exit 2
		;;
esac

if ! command -v python3 >/dev/null 2>&1; then
	echo "python3 is required" >&2
	exit 1
fi

python3 - "$mode" "$source_xml" "$dotm" "$entry" <<'PY'
import hashlib
import os
import shutil
import sys
import tempfile
import zipfile
import xml.etree.ElementTree as ET

mode, source_xml, dotm, entry = sys.argv[1:]
macro_entry = "word/vbaProject.bin"


def fail(message):
    print(f"ERROR: {message}", file=sys.stderr)
    sys.exit(1)


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def parse_xml(label, data):
    try:
        ET.fromstring(data)
    except ET.ParseError as exc:
        fail(f"{label} is not well-formed XML: {exc}")


if not os.path.exists(source_xml):
    fail(f"source XML not found: {source_xml}")
if not os.path.exists(dotm):
    fail(f"template not found: {dotm}")

with open(source_xml, "rb") as fh:
    source_data = fh.read()
parse_xml("source ribbon XML", source_data)

with zipfile.ZipFile(dotm, "r") as zin:
    names = zin.namelist()
    if entry not in names:
        fail(f"{entry} not found in {dotm}")
    if macro_entry not in names:
        fail(f"{macro_entry} not found in {dotm}")
    embedded_data = zin.read(entry)
    parse_xml("embedded ribbon XML", embedded_data)
    macro_before = zin.read(macro_entry)
    macro_hash_before = sha256(macro_before)
    source_matches = embedded_data == source_data

if mode == "--check":
    if not source_matches:
        fail(f"{entry} in install/Zotero.dotm does not match build/template source")
    print(f"OK: {entry} in install/Zotero.dotm matches source")
    print(f"OK: {macro_entry} sha256 {macro_hash_before}")
    sys.exit(0)

if source_matches:
    print(f"OK: {entry} in install/Zotero.dotm already matches source")
    print(f"OK: {macro_entry} sha256 {macro_hash_before}")
    sys.exit(0)

dotm_dir = os.path.dirname(dotm)
fd, temp_path = tempfile.mkstemp(prefix=".Zotero.dotm.", suffix=".tmp", dir=dotm_dir)
os.close(fd)

try:
    with zipfile.ZipFile(dotm, "r") as zin, zipfile.ZipFile(temp_path, "w") as zout:
        for info in zin.infolist():
            data = source_data if info.filename == entry else zin.read(info.filename)
            new_info = zipfile.ZipInfo(info.filename, date_time=info.date_time)
            new_info.compress_type = info.compress_type
            new_info.comment = info.comment
            new_info.extra = info.extra
            new_info.internal_attr = info.internal_attr
            new_info.external_attr = info.external_attr
            new_info.create_system = info.create_system
            zout.writestr(new_info, data)
        zout.comment = zin.comment
    shutil.copystat(dotm, temp_path)
    os.replace(temp_path, dotm)
finally:
    if os.path.exists(temp_path):
        os.remove(temp_path)

with zipfile.ZipFile(dotm, "r") as zout:
    rewritten_data = zout.read(entry)
    parse_xml("rewritten embedded ribbon XML", rewritten_data)
    if rewritten_data != source_data:
        fail(f"{entry} still does not match source after update")
    macro_after = zout.read(macro_entry)
    macro_hash_after = sha256(macro_after)
    if macro_hash_after != macro_hash_before:
        fail(f"{macro_entry} changed during ribbon XML update")

print(f"Updated: {entry} in install/Zotero.dotm")
print(f"OK: {macro_entry} unchanged sha256 {macro_hash_after}")
PY
