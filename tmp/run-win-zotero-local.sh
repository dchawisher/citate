#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
profiles_root="${CITATE_PROFILES_DIR:-${ZOTERO_PROFILES_DIR:-$HOME/.zotero/zotero}}"
data_mode="${CITATE_WIN_DATA_MODE:-${ZOTERO_WIN_DATA_MODE:-native}}"
arch="${CITATE_WIN_ARCH:-${ZOTERO_WIN_ARCH:-x64}}"
debugger=0

case "${data_mode,,}" in
	native|auto|link|mirror)
		;;
	*)
		echo "Unknown CITATE_WIN_DATA_MODE: $data_mode" >&2
		echo "Use native, auto, link, or mirror." >&2
		exit 2
		;;
esac

while [[ $# -gt 0 ]]; do
	case "$1" in
		-d)
			debugger=1
			;;
		-a|--arch)
			if [[ $# -lt 2 ]]; then
				echo "Missing architecture after $1" >&2
				exit 2
			fi
			arch="$2"
			shift
			;;
		-h|--help)
			echo "Usage: $0 [-d] [-a|--arch x64|arm64|win32]"
			exit 0
			;;
		*)
			echo "Unknown option: $1" >&2
			echo "Usage: $0 [-d] [-a|--arch x64|arm64|win32]" >&2
			exit 2
			;;
	esac
	shift
done

case "${arch,,}" in
	x64|win-x64)
		build_arch="win-x64"
		;;
	arm64|win-arm64)
		build_arch="win-arm64"
		;;
	win32|x86)
		build_arch="win32"
		;;
	*)
		echo "Unknown Windows architecture: $arch" >&2
		echo "Use x64, arm64, or win32." >&2
		exit 2
		;;
esac

src="$repo_root/app/staging/Citate_$build_arch"

if [[ ! -x "$src/citate.exe" ]]; then
	echo "Could not find Windows Citate build at $src/citate.exe" >&2
	echo "Build the $build_arch app first, then rerun this script." >&2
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
	local requested_profile="${CITATE_PROFILE:-${ZOTERO_PROFILE:-}}"
	if [[ -n "$requested_profile" ]]; then
		if [[ "$requested_profile" = /* ]]; then
			printf '%s\n' "$requested_profile"
			return
		fi
		local profile_path
		profile_path="$(resolve_profile_from_ini "$requested_profile" || true)"
		if [[ -n "$profile_path" ]]; then
			if [[ "$profile_path" = /* ]]; then
				printf '%s\n' "$profile_path"
			else
				printf '%s\n' "$profiles_root/$profile_path"
			fi
			return
		fi
		echo "Could not resolve CITATE_PROFILE='$requested_profile' in $profiles_root/profiles.ini" >&2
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
	if [[ -n "${CITATE_WIN_DATA_DIR:-${ZOTERO_WIN_DATA_DIR:-}}" ]]; then
		printf '%s\n' "${CITATE_WIN_DATA_DIR:-$ZOTERO_WIN_DATA_DIR}"
		return
	fi
	if [[ -n "${CITATE_DATA_DIR:-${ZOTERO_DATA_DIR:-}}" ]]; then
		printf '%s\n' "${CITATE_DATA_DIR:-$ZOTERO_DATA_DIR}"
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
	echo "Warning: could not resolve a Linux Citate profile from $profiles_root/profiles.ini" >&2
fi
data_dir="$(resolve_linux_data_dir "$profile")"
workspace_pref=""
if [[ -n "$profile" ]]; then
	workspace_pref="$(read_profile_pref "$profile" "extensions.zotero.citate.workspaces")"
fi

src_win="$(wslpath -w "$src")"
source_data_dir_win="$(to_windows_path "$data_dir")"
win_profile_dir="${CITATE_WIN_PROFILE_DIR:-${ZOTERO_WIN_PROFILE_DIR:-}}"
if [[ -n "$win_profile_dir" ]]; then
	win_profile_dir="$(to_windows_path "$win_profile_dir")"
fi
win_data_dir="${CITATE_WIN_NATIVE_DATA_DIR:-${ZOTERO_WIN_NATIVE_DATA_DIR:-}}"
if [[ -n "$win_data_dir" ]]; then
	win_data_dir="$(to_windows_path "$win_data_dir")"
fi

if [[ "$data_dir" != "$source_data_dir_win" && ! -f "$data_dir/zotero.sqlite" ]]; then
	echo "Warning: shared Citate data directory has no zotero.sqlite: $data_dir" >&2
fi

echo "Using Linux Citate data directory source: $data_dir"
echo "Using Windows source path: $source_data_dir_win"
echo "Using Windows data mode: ${data_mode,,}"
echo "Using Windows application architecture: $build_arch"

ps_script="$(mktemp --suffix=.ps1)"
trap 'rm -f "$ps_script"' EXIT
cat > "$ps_script" <<'POWERSHELL'
param(
	[Parameter(Mandatory = $true)]
	[string] $Source,
	[Parameter(Mandatory = $true)]
	[string] $SourceDataDir,
	[ValidateSet("win-x64", "win-arm64", "win32")]
	[string] $BuildArch = "win-x64",
	[string] $WinProfileDir = "",
	[string] $WinDataDir = "",
	[ValidateSet("native", "auto", "link", "mirror")]
	[string] $DataMode = "native",
	[string] $WorkspacePref = "",
	[switch] $Debugger
)

$ErrorActionPreference = 'Stop'

$src = $Source
$dst = Join-Path $env:LOCALAPPDATA "Citate\Citate_$BuildArch"
$citateExe = Join-Path $dst 'citate.exe'
$profile = $WinProfileDir
if ([string]::IsNullOrWhiteSpace($profile)) {
	$profile = Join-Path $env:LOCALAPPDATA 'Citate\Profile'
}
$sourceDataDir = $SourceDataDir
$dataModeNormalized = $DataMode.ToLowerInvariant()
$dataDir = $WinDataDir
if ([string]::IsNullOrWhiteSpace($dataDir)) {
	$dataDir = Join-Path $env:LOCALAPPDATA 'Citate\Data'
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

function Remove-PathForReplacement([string] $path) {
	$item = Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
	if ($null -eq $item) {
		return
	}
	$isReparsePoint = (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0)
	if ($isReparsePoint) {
		if ($item.PSIsContainer) {
			[System.IO.Directory]::Delete($item.FullName)
		}
		else {
			[System.IO.File]::Delete($item.FullName)
		}
		return
	}
	Remove-Item -LiteralPath $path -Recurse -Force
}

function Move-PathAsideForReplacement([string] $path, [string] $description) {
	$item = Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
	if ($null -eq $item) {
		return
	}
	$isReparsePoint = (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0)
	if ($isReparsePoint) {
		if ($item.PSIsContainer) {
			[System.IO.Directory]::Delete($item.FullName)
		}
		else {
			[System.IO.File]::Delete($item.FullName)
		}
		return
	}

	$parent = Split-Path -Parent $item.FullName
	$leaf = Split-Path -Leaf $item.FullName
	$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
	$backup = Join-Path $parent "$leaf.backup-$stamp"
	$count = 1
	while (Test-Path -LiteralPath $backup) {
		$backup = Join-Path $parent "$leaf.backup-$stamp-$count"
		$count++
	}
	Move-Item -LiteralPath $item.FullName -Destination $backup
	Write-Warning "Moved existing $description aside before creating a link: $backup"
}

function Get-LatestBackupDirectory([string] $path) {
	$parent = Split-Path -Parent $path
	$leaf = Split-Path -Leaf $path
	Get-ChildItem -LiteralPath $parent -Directory -Filter "$leaf.backup-*" -ErrorAction SilentlyContinue |
		Sort-Object LastWriteTime -Descending |
		Select-Object -First 1
}

function New-DirectorySymlink([string] $link, [string] $target) {
	$psi = New-Object System.Diagnostics.ProcessStartInfo
	$psi.FileName = $env:COMSPEC
	$psi.Arguments = '/D /C mklink /D "' + $link + '" "' + $target + '"'
	$psi.UseShellExecute = $false
	$psi.RedirectStandardOutput = $true
	$psi.RedirectStandardError = $true
	$proc = [System.Diagnostics.Process]::Start($psi)
	$stdout = $proc.StandardOutput.ReadToEnd()
	$stderr = $proc.StandardError.ReadToEnd()
	$proc.WaitForExit()
	if ($proc.ExitCode -ne 0) {
		throw (($stdout + $stderr).Trim())
	}
}

function Copy-AppBundle([string] $from, [string] $to) {
	$fromResolved = (Resolve-Path -LiteralPath $from).ProviderPath.TrimEnd('\')
	Remove-PathForReplacement $to
	Copy-Item -Recurse -Force $fromResolved $to
}

function Use-NativeDataDirectory([string] $source, [string] $target) {
	$parent = Split-Path $target
	New-Item -ItemType Directory -Force $parent | Out-Null

	$item = Get-Item -LiteralPath $target -Force -ErrorAction SilentlyContinue
	if ($null -ne $item) {
		$isReparsePoint = (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0)
		if ($isReparsePoint) {
			Remove-PathForReplacement $target
		}
	}

	if (!(Test-Path -LiteralPath $target)) {
		$backup = Get-LatestBackupDirectory $target
		if ($null -ne $backup) {
			Move-Item -LiteralPath $backup.FullName -Destination $target
			Write-Host "Restored native Citate data directory from backup: $($backup.FullName)"
		}
		elseif (Test-Path -LiteralPath $source) {
			Write-Host "Seeding native Windows Citate data directory from Linux source: $target"
			Mirror-Directory $source $target
		}
		else {
			New-Item -ItemType Directory -Force $target | Out-Null
		}
	}

	Write-Host "Using native Windows Citate data directory: $target"
}

function Link-DataDirectory([string] $from, [string] $to, [bool] $requireLink) {
	New-Item -ItemType Directory -Force $from | Out-Null
	$fromResolved = (Resolve-Path -LiteralPath $from).ProviderPath.TrimEnd('\')
	if ($fromResolved -ieq $to.TrimEnd('\')) {
		Write-Host "Using Citate data directory directly: $fromResolved"
		return $true
	}

	$parent = Split-Path $to
	New-Item -ItemType Directory -Force $parent | Out-Null
	$testLink = Join-Path $parent ".citate-data-link-test-$PID"
	$linkError = ""
	try {
		Remove-PathForReplacement $testLink
		New-DirectorySymlink $testLink $fromResolved
	}
	catch {
		$linkError = $_.Exception.Message
	}
	finally {
		Remove-PathForReplacement $testLink
	}
	if (![string]::IsNullOrWhiteSpace($linkError)) {
		$message = "Could not create Citate data-directory symlink with mklink. $linkError"
		if ($requireLink) {
			throw $message
		}
		Write-Warning "$message Falling back to the mirrored data directory."
		return $false
	}

	Move-PathAsideForReplacement $to "native Citate data directory"
	try {
		New-DirectorySymlink $to $fromResolved
		Write-Host "Linked Citate data directory: $to -> $fromResolved"
		return $true
	}
	catch {
		Move-PathAsideForReplacement $to "failed Citate data-directory link"
		$message = "Could not replace Citate data directory with a symlink. $($_.Exception.Message)"
		if ($requireLink) {
			throw $message
		}
		Write-Warning "$message Falling back to the mirrored data directory."
		return $false
	}
}

function Get-CitateProcess {
	Get-CimInstance Win32_Process -Filter "Name = 'citate.exe'" |
		Where-Object { $_.ExecutablePath -ieq $citateExe }
}

function Get-ManagedCitateProcess {
	$managedBundles = Join-Path $env:LOCALAPPDATA 'Citate\Citate_*'
	Get-CimInstance Win32_Process -Filter "Name = 'citate.exe'" |
		Where-Object { $_.ExecutablePath -like "$managedBundles\citate.exe" }
}

function Write-UserPrefString([string] $path, [string] $pref, [string] $value) {
	$jsonValue = $value | ConvertTo-Json -Compress
	Add-Content -Path $path -Encoding UTF8 -Value ('user_pref("' + $pref + '", ' + $jsonValue + ');')
}

New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null
$running = Get-ManagedCitateProcess
if ($running) {
	$runningPaths = ($running | Select-Object -ExpandProperty ExecutablePath) -join ', '
	throw "A managed Citate Windows process is still running: $runningPaths. Close it and rerun."
}
New-Item -ItemType Directory -Force $profile | Out-Null
$userJs = Join-Path $profile 'user.js'
if (Test-Path $userJs) {
	Remove-Item -Force $userJs
}
if (![string]::IsNullOrWhiteSpace($WorkspacePref)) {
	Write-UserPrefString $userJs 'extensions.zotero.citate.workspaces' $WorkspacePref
}
Copy-AppBundle $src $dst

$dataUsesMirror = $false
switch ($dataModeNormalized) {
	"native" {
		Use-NativeDataDirectory $sourceDataDir $dataDir
	}
	"mirror" {
		$dataUsesMirror = $true
	}
	"link" {
		$dataUsesMirror = -not (Link-DataDirectory $sourceDataDir $dataDir $true)
	}
	"auto" {
		$dataUsesMirror = -not (Link-DataDirectory $sourceDataDir $dataDir $false)
	}
}
if ($dataUsesMirror) {
	Write-Host "Mirroring Citate data to native Windows directory: $dataDir"
	Mirror-Directory $sourceDataDir $dataDir
}

$citateArgs = @('-profile', $profile, '-datadir', $dataDir, '-ZoteroDebugText', '-purgecaches')
if ($Debugger) {
	$citateArgs += @('-jsdebugger', '-CitateRawHTMLAttachments')
}

$proc = Start-Process `
	-FilePath $citateExe `
	-ArgumentList $citateArgs `
	-PassThru
$proc.WaitForExit()
while (Get-CitateProcess) {
	Start-Sleep -Seconds 1
}

if ($proc.ExitCode -eq 0) {
	if ($dataUsesMirror) {
		Write-Host "Mirroring Citate data back to WSL source: $sourceDataDir"
		Mirror-Directory $dataDir $sourceDataDir
	}
	else {
		Write-Host "Linked Citate data directory was used; no sync-back needed."
	}
}
else {
	if ($dataUsesMirror) {
		Write-Warning "Zotero exited with code $([string] $proc.ExitCode); not mirroring data back."
	}
	else {
		Write-Warning "Zotero exited with code $([string] $proc.ExitCode)."
	}
	exit $proc.ExitCode
}
POWERSHELL

ps_script_win="$(wslpath -w "$ps_script")"
ps_args=(-NoProfile -ExecutionPolicy Bypass -File "$ps_script_win" -Source "$src_win" -SourceDataDir "$source_data_dir_win" -BuildArch "$build_arch" -DataMode "${data_mode,,}")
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
