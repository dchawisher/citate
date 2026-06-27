#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
src="$repo_root/app/staging/Zotero_win-x64"
profiles_root="${ZOTERO_PROFILES_DIR:-$HOME/.zotero/zotero}"
debugger=0

while [[ $# -gt 0 ]]; do
	case "$1" in
		-d)
			debugger=1
			;;
		-h|--help)
			echo "Usage: $0 [-d]"
			exit 0
			;;
		*)
			echo "Unknown option: $1" >&2
			echo "Usage: $0 [-d]" >&2
			exit 2
			;;
	esac
	shift
done

if [[ ! -x "$src/zotero.exe" ]]; then
	echo "Could not find Windows Zotero build at $src/zotero.exe" >&2
	echo "Build it first, then rerun this script." >&2
	exit 1
fi

resolve_profile_from_ini() {
	local requested="${1:-}"
	local profiles_ini="$profiles_root/profiles.ini"
	if [[ ! -f "$profiles_ini" ]]; then
		return 1
	fi
	awk -v requested="$requested" '
		function emit_path() {
			if (path == "") return
			print path
			found = 1
		}
		/^\[Profile[0-9]+\]$/ {
			if (in_profile && !found && requested == "" && is_default == "1") emit_path()
			if (in_profile && !found && requested != "" && name == requested) emit_path()
			in_profile = 1
			name = path = is_relative = is_default = ""
			next
		}
		/^\[/ {
			if (in_profile && !found && requested == "" && is_default == "1") emit_path()
			if (in_profile && !found && requested != "" && name == requested) emit_path()
			in_profile = 0
			next
		}
		in_profile && /^Name=/ { name = substr($0, 6); next }
		in_profile && /^Path=/ { path = substr($0, 6); next }
		in_profile && /^IsRelative=/ { is_relative = substr($0, 12); next }
		in_profile && /^Default=/ { is_default = substr($0, 9); next }
		END {
			if (found) exit
			if (in_profile && requested == "" && is_default == "1") emit_path()
			if (in_profile && requested != "" && name == requested) emit_path()
		}
	' "$profiles_ini"
}

resolve_linux_profile() {
	if [[ -n "${ZOTERO_PROFILE:-}" ]]; then
		if [[ "$ZOTERO_PROFILE" = /* ]]; then
			printf '%s\n' "$ZOTERO_PROFILE"
			return
		fi
		local profile_path
		profile_path="$(resolve_profile_from_ini "$ZOTERO_PROFILE" || true)"
		if [[ -n "$profile_path" ]]; then
			if [[ "$profile_path" = /* ]]; then
				printf '%s\n' "$profile_path"
			else
				printf '%s\n' "$profiles_root/$profile_path"
			fi
			return
		fi
		echo "Could not resolve ZOTERO_PROFILE='$ZOTERO_PROFILE' in $profiles_root/profiles.ini" >&2
		exit 1
	fi
	local profile_path
	profile_path="$(resolve_profile_from_ini || true)"
	if [[ -n "$profile_path" ]]; then
		if [[ "$profile_path" = /* ]]; then
			printf '%s\n' "$profile_path"
		else
			printf '%s\n' "$profiles_root/$profile_path"
		fi
		return
	fi
	return 1
}

read_profile_pref() {
	local profile="$1"
	local pref="$2"
	local value=""
	local file
	for file in "$profile/prefs.js" "$profile/user.js"; do
		if [[ ! -f "$file" ]]; then
			continue
		fi
		local file_value
		file_value="$(
			awk -v pref="$pref" '
				$0 ~ "user_pref\\(\"" pref "\"" {
					sub(/^[^,]+,[[:space:]]*/, "")
					sub(/\);[[:space:]]*$/, "")
					if ($0 ~ /^"/) {
						sub(/^"/, "")
						sub(/"$/, "")
						gsub(/\\"/, "\"")
						gsub(/\\\\/, "\\")
					}
					print
					exit
				}
			' "$file"
		)"
		if [[ -n "$file_value" ]]; then
			value="$file_value"
		fi
	done
	printf '%s\n' "$value"
}

resolve_linux_data_dir() {
	if [[ -n "${ZOTERO_WIN_DATA_DIR:-}" ]]; then
		printf '%s\n' "$ZOTERO_WIN_DATA_DIR"
		return
	fi
	if [[ -n "${ZOTERO_DATA_DIR:-}" ]]; then
		printf '%s\n' "$ZOTERO_DATA_DIR"
		return
	fi

	local profile="$1"
	if [[ -n "$profile" ]]; then
		local use_custom custom_dir
		use_custom="$(read_profile_pref "$profile" "extensions.zotero.useDataDir")"
		custom_dir="$(read_profile_pref "$profile" "extensions.zotero.dataDir")"
		if [[ "$use_custom" == "true" && -n "$custom_dir" ]]; then
			printf '%s\n' "$custom_dir"
			return
		fi
	fi

	local default_dir="$HOME/Zotero"
	if [[ -f "$default_dir/zotero.sqlite" || -d "$default_dir" ]]; then
		printf '%s\n' "$default_dir"
		return
	fi

	if [[ -n "$profile" ]]; then
		local legacy_dir="$profile/zotero"
		if [[ -f "$legacy_dir/zotero.sqlite" || -d "$legacy_dir" ]]; then
			printf '%s\n' "$legacy_dir"
			return
		fi
	fi

	printf '%s\n' "$default_dir"
}

to_windows_path() {
	local path="$1"
	if [[ "$path" =~ ^[A-Za-z]:\\ || "$path" == \\\\* ]]; then
		printf '%s\n' "$path"
	else
		wslpath -w "$path"
	fi
}

profile="$(resolve_linux_profile || true)"
if [[ -z "$profile" ]]; then
	echo "Warning: could not resolve a Linux Zotero profile from $profiles_root/profiles.ini" >&2
fi
data_dir="$(resolve_linux_data_dir "$profile")"
workspace_pref=""
if [[ -n "$profile" ]]; then
	workspace_pref="$(read_profile_pref "$profile" "extensions.zotero.jurisLit.workspaces")"
fi

src_win="$(wslpath -w "$src")"
source_data_dir_win="$(to_windows_path "$data_dir")"
win_profile_dir="${ZOTERO_WIN_PROFILE_DIR:-}"
if [[ -n "$win_profile_dir" ]]; then
	win_profile_dir="$(to_windows_path "$win_profile_dir")"
fi
win_data_dir="${ZOTERO_WIN_NATIVE_DATA_DIR:-}"
if [[ -n "$win_data_dir" ]]; then
	win_data_dir="$(to_windows_path "$win_data_dir")"
fi

if [[ "$data_dir" != "$source_data_dir_win" && ! -f "$data_dir/zotero.sqlite" ]]; then
	echo "Warning: shared Zotero data directory has no zotero.sqlite: $data_dir" >&2
fi

echo "Using Linux Zotero data directory source: $data_dir"
echo "Using Windows source path: $source_data_dir_win"

ps_script="$(mktemp --suffix=.ps1)"
trap 'rm -f "$ps_script"' EXIT
cat > "$ps_script" <<'POWERSHELL'
param(
	[Parameter(Mandatory = $true)]
	[string] $Source,
	[Parameter(Mandatory = $true)]
	[string] $SourceDataDir,
	[string] $WinProfileDir = "",
	[string] $WinDataDir = "",
	[string] $WorkspacePref = "",
	[switch] $Debugger
)

$ErrorActionPreference = 'Stop'

$src = $Source
$dst = Join-Path $env:LOCALAPPDATA 'JurisLit\Zotero_win-x64'
$zoteroExe = Join-Path $dst 'zotero.exe'
$profile = $WinProfileDir
if ([string]::IsNullOrWhiteSpace($profile)) {
	$profile = Join-Path $env:LOCALAPPDATA 'JurisLit\Profile'
}
$sourceDataDir = $SourceDataDir
$dataDir = $WinDataDir
if ([string]::IsNullOrWhiteSpace($dataDir)) {
	$dataDir = Join-Path $env:LOCALAPPDATA 'JurisLit\Data'
}

function Mirror-Directory([string] $from, [string] $to) {
	New-Item -ItemType Directory -Force $from | Out-Null
	New-Item -ItemType Directory -Force $to | Out-Null
	$fromResolved = (Resolve-Path -LiteralPath $from).ProviderPath.TrimEnd('\')
	$toResolved = (Resolve-Path -LiteralPath $to).ProviderPath.TrimEnd('\')
	if ($fromResolved -ieq $toResolved) {
		return
	}
	& robocopy $fromResolved $toResolved /MIR /R:2 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
	if ($LASTEXITCODE -gt 7) {
		throw "robocopy failed ($LASTEXITCODE): $fromResolved -> $toResolved"
	}
}

function Get-JurisLitZoteroProcess {
	Get-CimInstance Win32_Process -Filter "Name = 'zotero.exe'" |
		Where-Object { $_.ExecutablePath -ieq $zoteroExe }
}

function Write-UserPrefString([string] $path, [string] $pref, [string] $value) {
	$jsonValue = $value | ConvertTo-Json -Compress
	Add-Content -Path $path -Encoding UTF8 -Value ('user_pref("' + $pref + '", ' + $jsonValue + ');')
}

New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null
$running = Get-JurisLitZoteroProcess
if ($running) {
	throw "A Juris-Lit Windows Zotero process is still running from $zoteroExe. Close it and rerun."
}
New-Item -ItemType Directory -Force $profile | Out-Null
$userJs = Join-Path $profile 'user.js'
if (Test-Path $userJs) {
	Remove-Item -Force $userJs
}
if (![string]::IsNullOrWhiteSpace($WorkspacePref)) {
	Write-UserPrefString $userJs 'extensions.zotero.jurisLit.workspaces' $WorkspacePref
}
if (Test-Path $dst) {
	Remove-Item -Recurse -Force $dst
}
Copy-Item -Recurse -Force $src $dst

Write-Host "Mirroring Zotero data to native Windows directory: $dataDir"
Mirror-Directory $sourceDataDir $dataDir

$zoteroArgs = @('-profile', $profile, '-datadir', $dataDir, '-ZoteroDebugText', '-purgecaches')
if ($Debugger) {
	$zoteroArgs += @('-jsdebugger', '-JurisLitRawHTMLAttachments')
}

$proc = Start-Process `
	-FilePath $zoteroExe `
	-ArgumentList $zoteroArgs `
	-PassThru
$proc.WaitForExit()
while (Get-JurisLitZoteroProcess) {
	Start-Sleep -Seconds 1
}

if ($proc.ExitCode -eq 0) {
	Write-Host "Mirroring Zotero data back to WSL source: $sourceDataDir"
	Mirror-Directory $dataDir $sourceDataDir
}
else {
	Write-Warning "Zotero exited with code $([string] $proc.ExitCode); not mirroring data back."
	exit $proc.ExitCode
}
POWERSHELL

ps_script_win="$(wslpath -w "$ps_script")"
ps_args=(-NoProfile -ExecutionPolicy Bypass -File "$ps_script_win" -Source "$src_win" -SourceDataDir "$source_data_dir_win")
if [[ -n "$win_profile_dir" ]]; then
	ps_args+=(-WinProfileDir "$win_profile_dir")
fi
if [[ -n "$win_data_dir" ]]; then
	ps_args+=(-WinDataDir "$win_data_dir")
fi
if [[ -n "$workspace_pref" ]]; then
	ps_args+=(-WorkspacePref "$workspace_pref")
fi
if [[ "$debugger" -eq 1 ]]; then
	ps_args+=(-Debugger)
fi

powershell.exe "${ps_args[@]}"
