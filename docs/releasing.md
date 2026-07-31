# Releasing Citate via GitHub

Citate is distributed as GitHub releases on https://github.com/dchawisher/citate, with
auto-updates served from the same repo: the app checks a static `update.xml` fetched
from `raw.githubusercontent.com` (URL template in `app/assets/application.ini`), and the
MAR update files are attached to GitHub releases. No Zotero or S3 infrastructure is used.

**The repo must be public** for both raw.githubusercontent.com and release-asset
downloads to work without authentication. Auto-update will not work while the repo is
private.

## One-time prerequisites

- `gh` CLI authenticated (`gh auth status`)
- MAR tools available (`app/scripts/fetch_mar_tools`)
- NSIS toolchain for the installer: `makensis` and `upx` on PATH (e.g.
  `apt install nsis upx-ucl`, or extract the debs locally and set `NSISDIR`), plus the
  plugin DLLs fetched once via `app/win/download-nsis-plugins` (they land in
  `app/win/Plugins/`, untracked). The installer cross-builds fine from Linux/WSL —
  a Windows-native shell is NOT required; it's only needed for code signing and
  rcedit version-stamping of the exes.
- When rebuilding the Word integration DLLs, Visual Studio Build Tools 2022 must
  include the C++ and MFC build tools for both x86/x64 and ARM64, plus a Windows
  SDK. The helper runs the Windows compiler from WSL; committed, unchanged DLLs
  do not need to be rebuilt just to package a release.

## Release steps (Windows x64 and ARM64)

The Windows installer is per-user on both architectures. It installs to
`%LOCALAPPDATA%\Citate`, writes current-user registry entries and shortcuts, and
does not request UAC elevation for a clean install or a per-user upgrade. Removing
a legacy machine-wide installation can still require an administrator because its
files and registry entries are owned by the machine-wide install.

1. **Set the version.** Make sure `version` at the repo root contains the release
   version with the `.SOURCE` suffix (e.g. `9.1.0.SOURCE`) — `prepare_build` strips the
   suffix for release-channel builds; don't strip it by hand. Commit.

2. **Build the packaged app + installer** (repo root, Linux/WSL or Windows-native):

   ```sh
   # Required when the Word integration source or committed DLLs changed
   ./tmp/build-winword-integration.sh Release x64
   ./tmp/build-winword-integration.sh Release ARM64

   npm run build
   build_dir=$(mktemp -d)
   app/scripts/prepare_build -s "$PWD/build" -o "$build_dir" -c release
   app/build.sh -d "$build_dir" -p w -a x64,arm64 -c release
   ```

   The channel **must** be `release` — it becomes `%CHANNEL%` in the update URL, so a
   build with the default channel would look for updates under `updates/default/`.
   The first ARM64 build may download the pinned ARM64 Gecko runtime.

   Output in `app/dist/`:

   - `Citate-9.1.0_x64_setup.exe` — the installer (requires `makensis`; skipped with a
     "makensis not found" message otherwise)
   - `Citate-9.1.0_arm64_setup.exe` — the ARM64 installer (same NSIS requirement)
   - `Citate-9.1.0_win-x64.zip` — portable zip
   - `Citate-9.1.0_win-arm64.zip` — ARM64 portable zip

   The packaged apps are also left in `app/staging/Citate_win-x64/` and
   `app/staging/Citate_win-arm64/`, which the next two steps read from.

3. **Build the full update MAR:**

   ```sh
   app/update-packaging/build_autoupdate.sh -f -l -c release -p w 9.1.0
   ```

   (`-f` = full update, `-l` = use the local staging dir instead of S3.)
   Outputs:

   - `app/dist/Citate-9.1.0-full_win-x64.mar`
   - `app/dist/Citate-9.1.0-full_win-arm64.mar`

4. **Generate both update manifests:**

   ```sh
   app/scripts/build_github_update_manifest \
     -c release -p win-x64,win-arm64 9.1.0
   ```

   Writes `updates/release/WINNT_x86_64-msvc/update.xml` and
   `updates/release/WINNT_aarch64-msvc/update.xml` at the repo root, each pointing at
   its architecture's MAR on the `v9.1.0` release. Don't push these until the release
   exists (step 5), or clients would briefly see dead download links.

5. **Tag and create the GitHub release:**

   ```sh
   git tag v9.1.0 && git push origin v9.1.0
   gh release create v9.1.0 \
     --title "Citate 9.1.0" \
     --generate-notes \
     app/dist/Citate-9.1.0_x64_setup.exe \
     app/dist/Citate-9.1.0_arm64_setup.exe \
     app/dist/Citate-9.1.0_win-x64.zip \
     app/dist/Citate-9.1.0_win-arm64.zip \
     app/dist/Citate-9.1.0-full_win-x64.mar \
     app/dist/Citate-9.1.0-full_win-arm64.mar
   ```

6. **Publish the update manifests.** Commit `updates/` and push to `main`. Existing
   x64 and ARM64 installs pick up their matching manifest on the next update check
   (daily, or Help → Check for Updates).

7. **Reopen development.** Bump `version` to the next number, keeping the `.SOURCE`
   suffix (e.g. `9.1.1.SOURCE`), and commit.

## How auto-update works

- `app/assets/application.ini` sets the check URL:
  `https://raw.githubusercontent.com/dchawisher/citate/main/updates/%CHANNEL%/%BUILD_TARGET%/update.xml`
- `%BUILD_TARGET%` is `Services.appinfo.OS + "_" + Services.appinfo.XPCOMABI`
  (win-x64 = `WINNT_x86_64-msvc`, win-arm64 = `WINNT_aarch64-msvc`). If an update
  check 404s unexpectedly, verify the target string by running that expression in
  Tools → Developer → Run JavaScript and compare against the directory name under
  `updates/release/`.
- The updater is Zotero's own build (`app/win/updater.exe.tar.xz`), which does not
  require Mozilla-signed MARs, so self-built MARs served from GitHub work. The manifest
  includes a sha512 hash and file size.
- Only full (complete) MARs are served. Incremental MARs would need every from→to pair
  hosted; not worth it at this scale.
- raw.githubusercontent.com caches for ~5 minutes, so a just-pushed manifest may take a
  few minutes to appear.

## Caveats

- **First release only:** builds installed before the update URL changed still point at
  zotero.org and will never see GitHub updates. Install 9.1.0 manually; auto-update
  works from then on.
- **Unsigned binaries** (`SIGN=0` in `app/config.sh`): Windows SmartScreen shows an
  "unrecognized app" warning on the installer. A code-signing certificate is the fix if
  distribution widens.
- **Administrator-free install:** test each installer from a standard Windows account
  with no administrator credentials. Confirm the default path is
  `%LOCALAPPDATA%\Citate`, the app launches, an in-place upgrade succeeds, and uninstall
  completes without a UAC prompt. A legacy machine-wide installation is a separate
  migration case and can still require its original administrator privileges.
- **Test each update path before relying on it:** on both x64 and ARM64, install the
  previous release, publish the new manifests, and confirm Help → Check for Updates
  downloads and applies the architecture-matched MAR.
- The legacy Zotero deploy scripts (`app/scripts/*_release_build_and_deploy`,
  `build_for_deploy`, `upload_builds`) target Zotero's S3 and are unused.
