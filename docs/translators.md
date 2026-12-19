# Translators Submodule

Citate carries legal-source translator work in the `translators` submodule.
These translators are part of this fork's workflow and are not assumed to be
upstream Zotero PR material.

## Submodule Policy

- `translators` points at `https://github.com/dchawisher/citate-translators.git`.
- The parent repo pins the exact translators commit as a gitlink.
- Do not run `git submodule update --remote`; work from the pinned commit unless
  the user asks to move it.
- Do translator work on a branch inside the submodule, then commit and push that
  branch before committing the parent repo gitlink.

Current Westlaw branch:

```sh
git -C translators switch citate-westlaw
```

## Current Westlaw State

`translators/Westlaw.js` has been added in the translators fork and the parent
repo gitlink has been advanced to that commit. The translator has an empty
embedded `testCases` block on purpose. Westlaw pages are authenticated and
large; use private rendered-HTML snapshots for development instead of committing
fixtures from Westlaw pages.

Current private examples live in:

```text
tmp/westlaw-fixtures/
```

That directory is intentionally under `tmp/`, which is ignored by the parent
repo. The current fixture set includes:

- `Article.html`
- `CaseFed.html`
- `CaseNC.html`
- `FedReg.html`
- `NCSL.html`
- `RegulationFed.html`
- `RegulationState.html`
- `Restatement.html`
- `Statute.html`
- `StatuteFed.html`
- `Treatise.html`

Use these examples to check parser changes locally, but do not commit raw
Westlaw HTML.

## Westlaw Import Behavior

Important translator changes from stock Zotero:

- For statutes and regulations, Westlaw sometimes leaves superseded text
  hidden by CSS alongside the selected version. The translator checks the
  live page's computed styles and removes hidden nodes from a copy before
  building the snapshot. The Westlaw MCP already filters its detached copy.
  Run the synthetic fixtures with `node scripts/test-westlaw-visible-code.cjs`.
  They use jsdom 30. To install it separately in PowerShell, run
  `npm install --prefix tmp/westlaw-tests jsdom@30` and set
  `$env:NODE_PATH="$PWD/tmp/westlaw-tests/node_modules"` in that shell.
- Case-name initialisms retain periods for one- and two-letter runs, including
  `N.C.`, `U.S.`, and `J.M.` at the end of a party name. Runs of three or more
  initials still compact (`F.B.I.` → `FBI`). This incorporates the supplied
  August 19, 2026 translator change. Run the isolated title fixtures with
  `node scripts/test-westlaw-initialisms.cjs` from the parent repo.
- `translators/Westlaw.js` normalizes saved Westlaw item URLs to the document
  URL ending in `/View/FullText.html`, stripping query strings and
  hash/configuration data. Core duplicate handling uses that identity.
- The translator sets `Unpublished: true` in `Extra` when its caveat block
  contains "unpublished".
- The translator sets `hasNegativeHistory: true` in `Extra` when a
  KeyCite/citator flag node reports a red flag or negative history/treatment.
- Westlaw's NCGS-hosted rules are parsed as North Carolina rule codes, not as
  ordinary N.C.G.S. sections: Rules of Civil Procedure use `N.C.R. Civ. P.`,
  Rules of Evidence use `N.C.R. Evid.`, General Rules of Practice use
  `N.C. Gen. R. Prac.`, and Rules of Appellate Procedure use
  `N.C. R. App. P.` with `section` values such as `r. 6`.
- Westlaw's Federal Rules of Civil Procedure pages import as `statute` items
  with `code: Fed. R. Civ. P.` and rule-number `section` values such as
  `r. 8`, rather than generic statute items with `section: FRCP Rule 8`.
- Federal Register documents import as `gazette` items with `code: Federal
  Register`, the Federal Register volume in `codeNumber`, and the FR page span
  in `pages`; the issue date comes from the document-header date line.
- Treatise and Restatement section pages import as `legalCommentary` items with
  a real `section` value. Westlaw dictionary pages such as Black's Law
  Dictionary import as `dictionaryEntry` without treating the dictionary title
  as an author.
- Westlaw `co_hl` colors are converted into stock note-editor highlight spans:
  ordinary spans with `style="background-color: #..."`.
- Do not emit legacy `span.highlight.yellow` or similar class-based highlights
  from the translator.
- The only `span.highlight` form that should remain in notes is Zotero's real
  annotation form, `span.highlight[data-annotation]`.
- Westlaw black highlights map to Zotero's stock gray highlight color.

The duplicate merge and removed-annotation preservation policy is documented in
`docs/core.md`.

## Semantic Snapshots

The general semantic snapshot schema, CSS ownership, and legacy-marker
compatibility are documented in `docs/semantic-snapshots.md`. The Westlaw
translator is the reference producer: it builds cleaned schema HTML with
imported Zotero annotations and quieter generated page prefixes, and embeds no
stylesheet — Zotero core embeds its canonical semantic snapshot CSS when the
snapshot is saved and updates it at render time only when the embedded copy is
missing or obsolete.

Westlaw may split one source highlight into several `co_hl` spans around linked
citations or other inline markup. Snapshot cleaning rejoins fragments with the
same `data-annotationid` (falling back to `co_selection_*`) before emitting
annotation metadata, so removing delivery-only markup does not create multiple
Citate annotations.

New snapshots mark the body with `citate-semantic-snapshot`; older
`westlaw-snapshot` and `juris-lit-semantic-snapshot` bodies are still treated
as semantic snapshots for compatibility.

Long-form non-case snapshots, such as law review articles and Federal Register
documents, reuse the same generated paragraph-leading page prefixes as case
opinions when Westlaw exposes star-page markers.

Westlaw schema mapping highlights:

- Older reported cases may place the official facts and procedural history in
  a `co_remarksBlock` before the opinion rather than inside an
  `x_opinionBody`. Pre-opinion remarks are emitted first as an untinted
  `section.subdocument.background` headed "Background"; synopsis, headnote,
  attorney, and post-opinion delivery blocks remain excluded.
- Case opinions are `section.subdocument.opinion` with kind classes plus
  schema tones: dissents map to `tone-red`, concurrences to `tone-blue`,
  separate opinions to `tone-orange`. Opinion bylines are
  `opinionAuthor subdocumentByline` with
  `data-citate-condensed-head="opinion-author"`.
- Every `x_opinionBody` in a `co_opinionBlock` becomes an opinion; none are
  dropped. Kind comes from `wlOpinionContainerKind()`, which reads the body's
  immediate container (classes like `co_contentBlock x_opinion<Kind>`) and
  matches "concur"/"dissent"/"cipdip" as substrings per class, since Westlaw's
  spelling varies (e.g. the misspelled `x_opinionConcurrance`).
  `TocShowConcurDissent` names both and characterizes nothing. Uncharacterized
  bodies fall back to majority/lead at index 0 and to a separate opinion
  afterward.
- Snapshot content must never be silently dropped. The snapshot builder
  serializes the whole opinion container (author lines, vote blocks like
  "Justices X and Y join...", not just `x_opinionBody`); the opinion byline is
  found by the substring selector `[class*="AuthorLine"]` (spellings vary) and
  skipped during serialization only when its text was already emitted as the
  byline. `wlAppendSnapshotContent()` keeps any content with no recognized
  block shape as plain paragraphs in place
  (`wlAppendSnapshotFallbackText()`), and `wlSkipElement()` keeps the text of
  `co_link` buttons (Westlaw renders inline judge-name links as buttons).
- Restatement rule text is wrapped in
  `section.subdocument.tone-important[data-citate-never-collapse]` so the rule
  stays visible in condensed previews.
- Code and rule snapshots convert Westlaw's explicit `co_indentLeftN` classes
  and subsection/list depth into semantic nesting levels
  (`nestingLevel-N` + `data-citate-nesting-level`); note output keeps inline
  indent styles because notes have no semantic stylesheet. The item-pane
  condensed preview uses the nesting levels to keep parent-rule context around
  highlighted paragraphs.

Semantic snapshots reflow in the item-pane preview down to 50% of their default
width before scaling. Generic saved web snapshots now also lay out at the
preview width (with a 360px reflow floor) and only scale by residual overflow;
see `docs/core.md`.

Watch future legal-source semantic snapshot work for annotation range drift,
changed line breaks around highlights, and page-image fidelity tradeoffs.

The generated Citate Connector must preserve translator-provided
`snapshotContent`. Without this, the connector routes every HTML snapshot
through SingleFile and silently replaces the translator's slim Westlaw snapshot
with a full-page browser capture.

## Normal Metadata And Lint Loop

After editing `Westlaw.js`:

```sh
cd translators
node .bin/update-metadata.mjs "Westlaw.js"
npm run lint -- "Westlaw.js"
```

If translator linting fails because `translators/node_modules` is missing:

```sh
cd translators
npm ci
```

If linting fails in the sandbox because the `zotero-translator/translator`
processor is unavailable, rely on the translator syntax checker plus targeted
checks instead of chasing the full lint stack:

```sh
cd translators
node .bin/check-syntax.mjs "Westlaw.js"
```

Do not use plain `node --check translators/Westlaw.js`; translator files begin
with a JSON metadata header, so the submodule syntax checker is the right tool.

## WSL To Windows Browser Loop

The automated translator tools run in WSL, but Westlaw testing needs an
authenticated normal Windows browser. Use WSL to serve the in-progress
translator and build the dev connector. Use the Windows browser for the
logged-in Westlaw session.

First build the development connector and start the translator server:

```sh
./scripts/start-translator-dev-server.sh --build-connector
```

Use `--build-connector` the first time or after rebuilding the unpacked
connector. The first connector build may need network access because it
clones/builds `zotero-connectors`. Later runs can usually skip the build:

```sh
./scripts/start-translator-dev-server.sh
```

The build step copies the patched unpacked connector to:

```text
C:\Users\hawisherd\Projects\citate-connector
```

The script still prints the WSL build path, but the copied Windows path is the
easiest one to load in the browser. In the Windows browser:

1. Open `chrome://extensions` or `edge://extensions`.
2. Enable Developer mode.
3. Choose "Load unpacked".
4. Select `C:\Users\hawisherd\Projects\citate-connector`.
5. Keep the WSL server running while testing.

If an older Edge unpacked extension is still loaded from
`C:\Users\hawisherd\Projects\juris-lit-connector`, the build script also
refreshes that legacy directory when it already exists, so its manifest is
renamed to `Citate Connector` too.

The dev connector fetches translator metadata and code from:

```text
http://localhost:8085/
```

Windows usually forwards `localhost` to WSL automatically. If the extension
cannot fetch translators, restart the WSL server and reload the unpacked
extension.

## Connector Patching And Debug HTML

Because the connector is unpacked, `start-translator-dev-server.sh` patches the
generated extension so it is clearly separate from the official Zotero
Connector. The patcher:

- renames the extension to `Citate Connector`
- changes the browser action title to `Save to Citate`
- removes the generated Chrome extension `key`, so the unpacked extension does
  not reuse the official Zotero Connector extension ID
- replaces the extension icon set with Citate's red-C connector icons
- preserves translator-provided `snapshotContent`

When Citate runs via `build_and_run -d`, the patched connector sends a raw
rendered-DOM HTML sidecar through Zotero's normal `saveAttachment` path. It is
titled `[Citate Debug] Raw Page HTML`, uses a
`citate-raw-page-html-` storage filename, and is not full-text indexed. Use
the Developer menu cleanup command to remove these private debugging artifacts.

When debugging a Westlaw import issue, look first for the Citate database item
for the citation in question and its attached `[Citate Debug] Raw Page HTML`
sidecar. If either cannot be found or does not exist, ask the user for the item
and debug HTML attachment.

This manual patched connector is for browser testing. Zotero's automated
translator runner uses the upstream dev connector ID internally; if you need to
run `.bin/run-tests.mjs` later, rebuild the connector from inside the
translators submodule with its `--rebuild-connector` option.

If WSL does not have system `jq`, the startup script prepends `scripts/dev-bin`
to `PATH`; `scripts/dev-bin/jq` is a tiny shim that covers the manifest cleanup
filters needed by the dev connector build. It is not a general jq replacement.

The translator server (`.ci/pull-request-check/translator-server.mjs`) reloads
all translators from disk on every `/metadata` and `/code` request, so
translator edits are picked up without restarting it. (It previously cached
translators in memory at startup, which silently served stale code after
edits.) The connector still caches translator code on its side until a repo
metadata check sees a newer `lastUpdated` — after editing a translator, run
`node .bin/update-metadata.mjs <file>` and press "Update Translators" in the
connector's Advanced preferences before re-importing.

The snapshot patcher is idempotent:

```sh
node scripts/patch-westlaw-snapshot-connector.mjs
```

It edits only the generated unpacked connector under `manifestv3` and can be
rerun whenever the connector is rebuilt.

**Idempotence gotcha after branch switches:** the patcher detects "already
patched" by looking for marker strings, and it accepts markers left by *other
branches'* patch variants (e.g. the `semantic-web-snapshots` branch's
`semanticSnapshotContent` markers). A connector build carried over from another
branch therefore keeps that branch's behavior even after the current patcher
runs over it — the symptom is Westlaw imports losing the translator's
`Westlaw Snapshot` attachment and saving a full-page SingleFile capture titled
with the page title instead. After switching branches, force a clean build and
reload the unpacked extension in the browser:

```sh
PUPPETEER_SKIP_DOWNLOAD=1 ./scripts/start-translator-dev-server.sh --rebuild-connector
```

`PUPPETEER_SKIP_DOWNLOAD=1` is needed because the connectors repo's `npm ci`
otherwise tries to download a Chrome build for puppeteer, which fails in WSL
and aborts the rebuild.

## Retesting Saved HTML

Local fixture storage:

```text
tmp/westlaw-fixtures/
```

To retest against a saved HTML file:

1. Enable "Allow access to file URLs" for the unpacked connector.
2. Open the saved HTML file in the Windows browser.
3. Keep the WSL translator server running.
4. Use the connector or browser console to exercise the current translator.

This is not a perfect replay of Westlaw's live network behavior, but it is good
for iterating on DOM parsing, embedded metadata handling, note extraction, and
citation cleanup without browsing back to the live page every time.

## Capturing Westlaw Tests

For ordinary public sites, use:

```sh
cd translators
node .bin/create-test.mjs "Westlaw.js" --url "https://example.test/page"
```

For Westlaw, use the Windows browser with the dev connector loaded, because that
browser has the authenticated Westlaw session. Capture test output with the
connector's translator testing tool from that browser and paste the generated
JSON test case into the `/** BEGIN TEST CASES **/` block in
`translators/Westlaw.js`.

Do not hand-author expected item objects. The JSON should come from the
translator tester or from `.bin/create-test.mjs`, so it reflects the
translator's actual output.

Keep at least:

- one single case page test
- one search-results or folder/list page test if the translator supports
  multiple selection
- one statute/regulation test if the translator grows beyond cases

Westlaw pages can change and access is account-dependent, so prefer stable
permanent links when available and avoid tests that depend on a transient search
session URL.

`run-tests.mjs` launches Chromium from WSL and runs embedded tests. It is useful
for regression checks after test cases have been captured, but it is not a
substitute for manual authenticated Westlaw testing in the Windows browser.

For Westlaw specifically, embedded tests are intentionally skipped unless the
user asks for them later.

## Commit And Push Order

For translator source changes:

```sh
git -C translators status --short --branch
git -C translators add Westlaw.js
git -C translators commit -m "Update Westlaw translator"
git -C translators push origin citate-westlaw
git -C translators ls-remote origin refs/heads/citate-westlaw
```

Then commit the parent repo gitlink and any workflow docs/scripts:

```sh
git status --short
git add translators docs/translators.md scripts/start-translator-dev-server.sh scripts/patch-westlaw-snapshot-connector.mjs scripts/dev-bin/jq
git commit -m "Update translator workflow"
git push origin main
git ls-remote origin refs/heads/main
```

Adjust staged paths to the actual change. The important invariant is that the
submodule commit exists on its remote before the parent repo records that
gitlink.
