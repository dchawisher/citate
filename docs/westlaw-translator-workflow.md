# Westlaw Translator Workflow

This repo carries translator changes in the `translators` submodule. The Westlaw translator is
Juris-Lit-specific, so it belongs in `dchawisher/translators`, not in an upstream Zotero PR.

## Repo Layout

- Translator source lives in `translators/Westlaw.js`.
- The parent repo records the exact translators commit as a gitlink.
- `.gitmodules` points `translators` at `https://github.com/dchawisher/translators.git`.
- Do not run `git submodule update --remote`. Create a branch in `translators`, commit there,
  then commit the parent gitlink.

Suggested branch setup:

```sh
git -C translators switch -c juris-lit-westlaw
```

If that branch already exists:

```sh
git -C translators switch juris-lit-westlaw
```

## WSL And Windows Browser Loop

The automated translator scripts run in WSL, but Westlaw testing needs an authenticated normal
browser. Use WSL only to serve the in-progress translator and build the dev connector. Use the
Windows browser for the logged-in Westlaw session.

First build the development connector and start the translator server:

```sh
./scripts/start-translator-dev-server.sh --build-connector
```

The first connector build may need network access because it clones/builds
`zotero-connectors`. If WSL does not have `jq`, the startup script supplies a tiny local
shim that covers the connector build's manifest cleanup step. Later runs can usually skip
the build:

```sh
./scripts/start-translator-dev-server.sh
```

The build step also copies the patched unpacked connector to
`C:\Users\hawisherd\Projects\juris-lit-connector`, replacing that folder if it already exists.
The script still prints the WSL build path, but the copied Windows path is the easiest one to
load in the browser. In the Windows browser:

1. Open `chrome://extensions` or `edge://extensions`.
2. Enable Developer mode.
3. Choose "Load unpacked".
4. Select `C:\Users\hawisherd\Projects\juris-lit-connector`.
5. Keep the WSL server running while testing.

The dev connector is built to fetch translator metadata and code from
`http://localhost:8085/`. Windows usually forwards `localhost` to WSL automatically. If the
extension cannot fetch translators, restart the WSL server and reload the unpacked extension.

The startup script also patches the generated connector so it will not collide with the
official Zotero Connector. The unpacked extension is renamed to `Juris-Lit Connector`, its
browser action says `Save to Juris-Lit`, and the generated Chrome extension `key` is removed so
Chrome assigns it a distinct unpacked-extension ID. The same patch adds a Juris-Lit-only
Westlaw HTML snapshot helper. On Westlaw document pages, the unpacked connector adds a small
"Save Westlaw HTML" button. Clicking it downloads the rendered DOM as an `.html` file through
the browser's normal download system. Keep those files private and uncommitted; they are for
local translator debugging only.

The patch also preserves translator-provided `snapshotContent` for HTML snapshot attachments.
Without this, the generated Zotero Connector routes every HTML snapshot through SingleFile and
silently replaces the translator's slim Westlaw snapshot with a full-page browser capture.

When Zotero is launched with `build_and_run -d`, the patched connector also saves a raw
rendered-DOM HTML debug child attachment for every connector save. This sidecar is not a
SingleFile snapshot, is not full-text indexed, and is labeled `[Juris-Lit Debug] Raw Page HTML`
with a `juris-lit-raw-page-html-` storage filename prefix so Tools -> Developer -> Delete
Juris-Lit Raw HTML Attachments can remove only these debug attachments. Ordinary source builds
that are not launched with that debug flag do not enable this sidecar upload.

If you want to retest against a saved HTML file, enable "Allow access to file URLs" for the
unpacked connector and open the downloaded file in the browser. The helper is also injected on
`file://` pages so you can save another snapshot after editing or inspecting a local fixture.

## Capturing Westlaw Tests

For ordinary public sites, use:

```sh
cd translators
node .bin/create-test.mjs "Westlaw.js" --url "https://example.test/page"
```

For Westlaw, use the Windows browser with the dev connector loaded, because that browser has
the authenticated Westlaw session. Capture test output with the connector's translator testing
tool from that browser and paste the generated JSON test case into the `/** BEGIN TEST CASES **/`
block in `translators/Westlaw.js`.

Do not hand-author expected item objects. The JSON should come from the translator tester or
from `.bin/create-test.mjs`, so it reflects the translator's actual output.

Keep at least:

- one single case page test
- one search-results or folder/list page test if the translator supports multiple selection
- one statute/regulation test if the translator grows beyond cases

Westlaw pages can change and access is account-dependent, so prefer stable permanent links when
available and avoid tests that depend on a transient search session URL.

## Verification

After changing `Westlaw.js`:

```sh
cd translators
node .bin/update-metadata.mjs "Westlaw.js"
npm run lint -- "Westlaw.js"
node .bin/run-tests.mjs "Westlaw.js"
```

`run-tests.mjs` launches Chromium from WSL and runs embedded tests. It is useful for regression
checks after test cases have been captured, but it is not a substitute for manual authenticated
Westlaw testing in the Windows browser.

When the translator is ready:

```sh
git -C translators status --short --branch
git -C translators push origin juris-lit-westlaw
git status --short
```

Then commit the parent repo's updated `translators` gitlink along with any workflow docs.
