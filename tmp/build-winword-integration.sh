#!/usr/bin/env bash
set -euo pipefail

configuration="${1:-Release}"
platform="${2:-x64}"

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
solution_dir="$repo_root/app/modules/zotero-word-for-windows-integration/build/zoteroWinWordIntegration"
solution_dir_win="$(wslpath -w "$solution_dir")"
bat="$repo_root/tmp/build-winword-integration.cmd"
bat_win="$(wslpath -w "$bat")"

case "$platform" in
	Win32|win32|x86)
		platform="Win32"
		dev_arch="x86"
		;;
	x64|X64)
		platform="x64"
		dev_arch="x64"
		;;
	ARM64|arm64)
		platform="ARM64"
		dev_arch="arm64"
		;;
	*)
		echo "Unknown platform '$platform'. Use x64, Win32, or ARM64." >&2
		exit 2
		;;
esac

cat > "$bat" <<EOF
@echo off
setlocal
set "CONFIGURATION=$configuration"
set "PLATFORM=$platform"
set "DEV_ARCH=$dev_arch"
set "SOLUTION_DIR=$solution_dir_win"
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"

if not exist "%VSWHERE%" (
  echo Could not find vswhere.exe at "%VSWHERE%".
  echo Install Visual Studio Build Tools 2022 or adjust this script.
  exit /b 1
)

for /f "usebackq tokens=*" %%i in (\`"%VSWHERE%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath\`) do set "VSINSTALL=%%i"

if "%VSINSTALL%"=="" (
  echo Could not find Visual Studio Build Tools with C++ x86/x64 tools.
  exit /b 1
)

call "%VSINSTALL%\Common7\Tools\VsDevCmd.bat" -arch=%DEV_ARCH%
if errorlevel 1 exit /b %errorlevel%

pushd "%SOLUTION_DIR%"
if errorlevel 1 exit /b %errorlevel%

msbuild zoteroWinWordIntegration.sln /m /p:Configuration=%CONFIGURATION% /p:Platform=%PLATFORM%
set "BUILD_STATUS=%errorlevel%"
popd
exit /b %BUILD_STATUS%
EOF

echo "Building zotero-word-for-windows-integration: $configuration|$platform"
cmd.exe /C "$bat_win"
