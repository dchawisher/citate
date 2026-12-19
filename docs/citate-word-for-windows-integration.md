# Windows Word Integration Submodule

This file records Citate changes involving
`app/modules/zotero-word-for-windows-integration`.

## Submodule Policy

- `app/modules/zotero-word-for-windows-integration` points at
  `https://github.com/dchawisher/citate-word-for-windows-integration.git`.
- The fork's default branch is `main`.
- The parent repo pins the exact Windows integration commit as a gitlink.
- Do not run `git submodule update --remote`; work from the pinned commit unless
  the user asks to move it.
- Commit and push Windows integration changes in the submodule before committing
  the parent repo gitlink.

## Build Pipeline

The repo has a builder/runner that rebuilds both Zotero and the WinWord DLL:

```sh
./tmp/rebuild-and-run-win-zotero.sh
```

The default build is x64. Pass the application architecture as the second
positional argument to build and run another architecture end-to-end:

```sh
./tmp/rebuild-and-run-win-zotero.sh Release ARM64
./tmp/rebuild-and-run-win-zotero.sh Release Win32
```

The architecture selects both the native WinWord DLL and the matching Citate
runtime. The staged directories are `app/staging/Citate_win-x64`,
`app/staging/Citate_win-arm64`, and `app/staging/Citate_win32`. Do not combine
a Citate runtime with a WinWord DLL built for another architecture. The first
ARM64 app build may download the pinned ARM64 Gecko runtime. Building the
ARM64 WinWord DLL requires the Visual Studio C++ ARM64 and MFC build tools plus
a Windows SDK.

Do not hand-edit generated binaries. Source/template changes should be made in
the Windows integration submodule, then rebuilt through the normal pipeline.
The runner does not install the Word template into Word. After rebuilding the
staged Windows app, it copies the packaged submodule template
`install/Citate.dotm` to
`app/staging/Citate_<architecture>/integration/word-for-windows/Citate.dotm`,
which is the path Citate's built-in Word template installer reads from. Use
Citate's Word Processors "Reinstall" button, or the normal automatic installer
path, to copy that template into Word's Startup folder.

Template-only edits can be rebuilt without running the full app build:

```sh
./tmp/rebuild-word-template-ribbon.sh --update
./tmp/rebuild-word-template-ribbon.sh --check
```

That helper syncs `build/template/Citate.dotm/customUI/customUI.xml` into
`install/Citate.dotm`, validates the XML, and verifies that `word/vbaProject.bin`
does not change. Use it for ribbon XML edits only.

For VBA source edits, `tmp/rebuild-word-template-vba.sh` imports the extracted
`.bas`/`.cls` files from `build/template/Citate.dotm/word/vbaProject.bin` into
`install/Citate.dotm` through Word COM automation, invokes Word's VBA compile
command with the imported project selected, saves the template, then runs
the ribbon XML helper. The build stays hidden unless given `--visible`.
Selecting the template project matters because the VBE can otherwise compile
Normal and leave errors in the template undetected. This still
requires Word on Windows and Word's "Trust access to the VBA project object
model" setting. It is the headless-ish path for editing VBA sources from the
repo, but it is not a pure Linux compiler. The extracted `ThisDocument.cls` is
code-empty and the template may expose no `ThisDocument` VB component; the
helper skips that specific absent/empty case but still fails if document-module
source code would otherwise be lost. The helper performs the Word automation on
a temporary native-Windows copy because Word may expose no editable VB component
collection when the template is opened directly over `\\wsl.localhost`.

The Windows launcher copies the staged Windows app bundle to native Windows
storage before running it. Launching the app bundle through a symlink to the WSL
tree can trigger Windows side-by-side loader failures before Citate starts. The
architecture-specific bundles are copied to
`%LOCALAPPDATA%\Citate\Citate_win-x64`,
`%LOCALAPPDATA%\Citate\Citate_win-arm64`, or
`%LOCALAPPDATA%\Citate\Citate_win32`. `run-win-zotero-local.sh` accepts
`--arch x64|arm64|win32`; `CITATE_WIN_ARCH` provides the same selection when
calling that launcher directly. The rebuild-and-run wrapper passes its selected
architecture automatically. The launcher intentionally uses a native Windows
profile at `%LOCALAPPDATA%\Citate\Profile`, because passing a WSL/UNC profile
to Gecko can break Citate startup data-directory checks. The architectures
share that profile and the selected data directory, so the launcher refuses to
start while another managed x64, ARM64, or Win32 Citate process is running.

The shared state is the Citate data directory, not the whole profile. The
launcher resolves the Linux source data directory from the profile selected by
`CITATE_PROFILE`, falling back to the default profile in
`~/.zotero/zotero/profiles.ini`, then to `~/Zotero`. By default, it runs in
`CITATE_WIN_DATA_MODE=native`: Windows Citate uses a real native data directory
at `%LOCALAPPDATA%\Citate\Data`. If that path is still a symlink from an
earlier `link`/`auto` run, the launcher removes the symlink and restores the
newest `Data.backup-...` directory if one exists; otherwise it seeds the native
directory once from the resolved Linux source. There is no per-run mirror or
sync-back in native mode.

For a no-copy shared setup, make this native Windows data directory the
canonical data directory and point Linux Citate at the same directory through
WSL's `/mnt/c/...` path. Windows Citate should not use a symlink that points
back into `\\wsl.localhost`; Citate/SQLite can report a false "database is
currently in use" on that path.

Use `CITATE_WIN_DATA_MODE=mirror` to force the older copy-back behavior: mirror
the Linux data directory to native Windows storage before launch, run Windows
Citate against the native copy, then mirror it back to the WSL source after
Citate exits successfully. `CITATE_WIN_DATA_MODE=link` still requires a
`mklink /D` symlink to the Linux source, and `CITATE_WIN_DATA_MODE=auto` tries
that link first before falling back to mirror, but both are mainly diagnostic
modes after the SQLite locking failure on linked WSL data.

`CITATE_WIN_DATA_DIR` or `CITATE_DATA_DIR` can override the Linux source data
directory. `CITATE_WIN_NATIVE_DATA_DIR` can override the Windows data path,
and `CITATE_WIN_PROFILE_DIR` can override the native Windows
profile directory. Do not run the Linux and Windows builds against the shared
data directory at the same time. In native or linked mode they are using the
same database directly; in mirrored mode the Windows runner's sync-back step
assumes it owns the source while Windows Citate is open. For older profiles,
the runner also copies the legacy Linux `citate.workspaces` pref into the
native Windows profile so the app can import it into the selected data
directory on first launch. Current Workspaces storage lives in `zotero.sqlite`
tables, not that profile pref.

## Persistent Word Call Tracing

The installed app's Advanced **Write debug logs to files** setting
(`extensions.zotero.debug.logToFile`, default `false`) also enables the native
connector's `setDebugLogPath` export. Both the JS bridge and DLL follow changes
immediately; enabling the setting does not require reinstalling the template or
restarting Word. The next Word command loads the connector if it has not yet
been used in this Citate session.

The profile's `debug-logs` folder contains:

- `citate-debug.log`: normal Citate diagnostics plus native function BEGIN,
  RETURN/status, and THROW records from the ctypes bridge.
- `citate-word-native.log`: UTC timestamps, process/thread IDs, paired call IDs,
  elapsed milliseconds, and BEGIN/RETURN/THROW records for generated Word COM
  wrappers. Direct RTF `InsertFile`, document binding, and field enumeration
  calls are traced too; direct HRESULT calls include the result code.

The native trace does not read arguments or make extra COM calls to inspect
objects. The narrowly scoped `InvokeHelper` macro in the central header wraps
the generated Word classes and is undefined immediately afterward. It preserves
the original MFC call and varargs, including ARM64 argument marshalling. The
logger does not call JavaScript, run in the background, or buffer records in the
process: the BEGIN write completes before Word is called. A missing RETURN
identifies an interrupted/pending call, not by itself proof of a Word defect in
that call. Logging can alter timing and is deliberately opt-in.

Each native log rolls at 10 MiB and retains one `.1` file. No file is opened when
disabled. File errors disable the native sink without throwing through the
integration. Turning the setting off closes the handles and retains existing
logs. Capture both logs and their `.1` files following a failure. No speculative
field, revision-display, RTF, or layout workaround accompanies this diagnostic.

Rebuild the DLLs for **all shipped architectures** after changing the export:
`tmp/build-winword-integration.sh Release x64`, then `Release ARM64`, then
`Release Win32`. Run these helpers sequentially: simultaneous Windows `pushd`
operations against the WSL UNC tree can reuse/remove each other's drive mapping.
Build the app with `npm run build`, then `app/scripts/dir_build -p w -a x64,arm64`
to stage without launching. Copy `install/Citate.dotm` into each staged bundle's
`integration/word-for-windows` as in the normal builder.

Native regression test (from Windows PowerShell, in the submodule):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/test-debug-logging.ps1
```

This compiles the production logger and generated wrappers into a temporary
console harness with a fake `IDispatch`. It checks disabled logging, Unicode
paths, unchanged MFC values/BOOL marshalling, thrown COM exceptions, HRESULT
records, rotation, invalid paths, and a BEGIN surviving process exit without
cleanup. It never starts Citate or Word or opens a user document. ARM64 is
compile-checked separately; running this x64 harness does not exercise ARM64
Word at runtime.

## Word Crash During End-of-Document Citation Insertion

The September 25, 2026 crash handoff reproduced a Word layout crash when
`cursorInField()` hid revisions and navigated forward beyond the last field
before `insertField()` suspended screen updates. The `Field` branch now calls
`ENSURE_OK(setScreenUpdatingStatus(doc, false))` before `prepareReadFieldCode()`.
This uses the existing tracked state and cleanup lifetime. The bookmark branch,
placeholder field, navigation, and cleanup are unchanged; `insertField()` keeps
its suppression call for insertion paths that do not scan first.

Rebuild the native ARM64 DLL with `./tmp/build-winword-integration.sh Release ARM64`.
For an installer, follow `docs/releasing.md` with `-a arm64`; no template rebuild
is needed. Preserve the local tracing sources when building: the older remote
snapshot referenced by the handoff predates that instrumentation.

Manual regression checks on the affected ARM64 Word machine, using fresh
disposable copies of `AdStrat MTD.docx` and the rebuilt connector:

- Insert at the end of body text via both the ribbon and keyboard shortcut.
- Cancel Add/Edit Citation and complete or cancel editing an existing citation.
- Exercise an ordinary error/early return, such as Edit Citation outside a citation.
- Insert elsewhere in the body and in a footnote/endnote with tracked changes.

Verify successful insertion where applicable, no leftover temporary citation on
cancellation, repainting and `Application.ScreenUpdating` restored afterward,
and revision-display/Track Changes state restored. A bare `Fields.Add` test
does not exercise the failing sequence. These live checks are user-run under
`AGENTS.md`; compilation and installer inspection do not establish the runtime
result. Keep any separately reproduced cleanup failures out of this narrow fix.

## Small Caps Character Style

Citate changes Word small-caps handling so the Citate integration can emit a
named Word character style instead of direct small-caps formatting.

Core side:

- `chrome/content/zotero/xpcom/integration.js` translates citeproc output spans
  into word-processor formatting.
- The Citate Cite settings pane provides the default small-caps style name.
- Document Preferences store a per-document override.
- A blank per-document value means "do not use a style; fall back to Word
  small-caps formatting."

Windows submodule side:

- The Word template/connector must understand the style-based small-caps request.
- Template style definitions live here, not in core Zotero.
- The first Phase 3 spike proved this integration path before the rest of the
  Word/TOA work was built.

## Inline Citation Macros

The Word template binds `Ctrl+Shift+Z` to `ZoteroExpandMacrosOrCite`. With a
collapsed selection, the macro sends the bounded current-paragraph prefix to
Citate's `expandMacros` integration command. Citate falls back to Add/Edit
Citation when there is no enabled macro immediately before the caret, so one
shortcut serves both workflows.

On VBA7 Word, the template also binds backslash to `CitateOpenCitationPill`.
It types an ordinary backslash for selections, field codes and results,
non-boundaries such as paths, bookmark documents, disabled documents, or an
unavailable receiver. The template reads the connector's numbered
`ZOTERO_PREF_*` chunks for both XML and JSON. Citate advertises availability
with a named Windows event scoped to the receiver PID while both
`integration.inlineMacroCapture` and `integration.wordMacroPill` are on.
Word checks for this event locally, so disabling either setting takes effect
without waiting for another document command.

`CitationPill.bas` runs a Win32 dialog and Unicode EDIT on Word's own UI
thread, positioned at the caret within the monitor work area. The dialog
manager handles normal editing. Enter submits, Escape and deactivation
cancel, and a second backslash escapes the trigger. Guard against a nested
deactivation during EndDialog, which can overwrite the successful result.
The retired Gecko popup and VBA keyboard buffer are not involved.

On submission Word verifies the original window and selection, types the
literal token, then sends just that token via `expandMacroPill`. If Citate
exits or the token no longer matches, the text stays in place. The existing
shortcut can retry it. Both commands use native exact-range verification.

`convertTokensToFields` in `document.cpp` is the native atomic boundary. It
requires a collapsed selection, compares the supplied token with the exact Word
range immediately before the caret, checks both Word's field collection and its
`wdInFieldCode`/`wdInFieldResult` range state, and only then replaces the text
with a `TEMP` citation field. It performs no Word Find and no document field
enumeration. A changed trailing range between the trigger and native call makes
the verification fail safely.

For a template-only check, run this in PowerShell from the submodule.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/test-inline-macro-word.ps1 -DllPath install/libzoteroWinWordIntegration_x64.dll -TemplateOnly
```

This creates a separate Word instance and a disposable template copy. The
test targets the native edit by process and owner window, checks focus,
spaces, cancellation, literal input and chunked preferences, and captures
the resulting integration messages. The pill can appear briefly.

With Word closed, run the full Windows regression harness from WSL.

```sh
./app/modules/zotero-word-for-windows-integration/scripts/test-inline-macro-word.sh
```

It starts an isolated hidden Word instance, runs `AutoExec` from the compiled
`Citate.dotm`, verifies both bindings, and creates an isolated
Firefox/Citate-style message window.
Before invoking VBA it proves that this receiver owns both integration-window
lookup paths, so a running Citate instance cannot receive the test commands. It
then verifies the compiled macro's UTF-16 `expandMacros` paragraph payload and
its no-macro `addEditCitation` fallback before calling the built x64 connector
directly. The native checks prove exact trailing-token replacement plus
moved-caret, existing-field, and non-collapsed-selection safeguards. The harness
also prints trigger/transport and 20-run native conversion timing samples. It
does not start Citate or touch a user document.

## Table Of Authorities

Citate adds opt-in Word Table of Authorities support for eligible citations.

Core side:

- `chrome/content/zotero/xpcom/integration.js` computes Citate
  Table-of-Authorities marks for eligible Word citations.
- The feature is controlled by a document-level "Generate table of authorities
  entries" preference.
- Category defaults are global integration settings seeded as Zotero `case` ->
  Word category 1, `statute` -> category 2, and `bookSection` -> category 5.
  CSL aliases such as `legal_case`, `legislation`, and `chapter` are folded into
  those canonical type keys. Documents can override type mappings and individual
  cited sources.
- Document-scoped authority projections let one cited source emit zero, one, or
  many Word `TA` marks. Custom projections replace the default source entry
  unless the default is explicitly added back.
- First/long TOA marks are tracked by canonical authority key rather than Zotero
  item ID. Same-short-form collisions are surfaced in the Authorities tab, but
  distinct canonical keys are not merged automatically.
- The TOA short citation is the generated subsequent citation with no locator.
- The initial long text is the generated bibliography entry.
- TOA short citations set the citeproc citation-item position to the style's
  subsequent form directly, matching the Style Editor preview behavior, so
  repeated adjacent case citations do not produce `Id.` as the Word `TA` short
  form.

Windows submodule side:

- Emitting actual Word `TA` field markers happens in this submodule.
- Any `.dotm` template support or Word-side field wiring belongs here.
- TOA long-citation RTF is parsed into Word field-code arguments. RTF
  `\line`/`\par` controls are allowed only as soft line breaks inside a single
  TA entry; literal RTF newlines are delimiters and must not become Word
  paragraphs.
- Citation text reads ignore nested Word `TA` marker fields, including Word's
  field-boundary control characters, so showing hidden text or field codes does
  not make Zotero treat its own generated TOA markers as manual citation edits.
- V1 is opt-in from Document Preferences so a future "Add Table of Authorities"
  command can toggle the same document-level preference.

## Citation Tools

The Windows Word ribbon's large Document Tools button calls the Citate-side
`addEditBibliography` integration command, which now opens the combined
document manager window. The window has Citations, Authorities, and Preferences
tabs. The Citations tab is the existing Citation Explorer document list and
hereinafter editing surface. The Authorities tab contains the document-level
Table of Authorities toggle, cited-source authority projections, per-document
category mappings, a reviewable Split Authorities helper for stored
statute/regulation section ranges, and collision review. It also keeps the
Insert Bibliography button, which runs the original add/edit bibliography flow
after the window is accepted. The Insert Table of Authorities button accepts
the window, lets Citate persist any pending document-manager changes and refresh
TA marks, then opens Word's built-in Insert Table of Authorities dialog. The
Preferences tab reuses the Document Preferences settings in a wider two-pane
layout.

The Citate Abbreviations editor is exposed from Citation Explorer, where it
can receive the document's cited items and default to document-scoped
abbreviation candidates. The old Document Preferences abbreviations button is
not shown in the combined Preferences tab.

## Current Commit Shape

The fork currently contains the Citate Word work followed by several binary
rebuild commits:

- `Apply Caps style to Word small caps`
- `Add Word table of authorities marks`
- `Add TOA marks and configurable small caps style`
- later `Rebuild Windows Word integration binary` commits

The Word-owned citation pill is on the fork's `word-native-citation-pill`
branch. Use the parent gitlink to select the exact build.

## Publish Checklist

For Windows integration changes:

```sh
git -C app/modules/zotero-word-for-windows-integration status --short --branch
git -C app/modules/zotero-word-for-windows-integration add <paths>
git -C app/modules/zotero-word-for-windows-integration commit -m "Describe Word integration change"
git -C app/modules/zotero-word-for-windows-integration push origin main
git -C app/modules/zotero-word-for-windows-integration ls-remote origin refs/heads/main
```

Then commit the parent repo gitlink and any core/docs changes:

```sh
git status --short
git add app/modules/zotero-word-for-windows-integration docs/citate-word-for-windows-integration.md docs/core.md
git commit -m "Update Windows Word integration"
git push origin main
git ls-remote origin refs/heads/main
```

Adjust staged paths to the actual change. The important invariant is that the
submodule commit exists on its remote before the parent repo records that
gitlink.
