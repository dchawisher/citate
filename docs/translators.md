# Translators Submodule

Juris-Lit carries legal-source translator work in the `translators` submodule.
These translators are part of this fork's workflow and are not assumed to be
upstream Zotero PR material.

## Submodule Policy

- `translators` points at `https://github.com/dchawisher/translators.git`.
- The parent repo pins the exact translators commit as a gitlink.
- Do not run `git submodule update --remote`; work from the pinned commit unless
  the user asks to move it.
- Do translator work on a branch inside the submodule, then commit and push that
  branch before committing the parent repo gitlink.

Current Westlaw branch:

```sh
git -C translators switch juris-lit-westlaw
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

Westlaw saves a semantic snapshot and skips the normal SingleFile full snapshot.
The translator sends a structured semantic snapshot model, and Zotero core
builds the final cleaned HTML from that model. The model includes imported
Zotero annotations, quieter generated page prefixes, and preview-specific
item-pane behavior. New semantic snapshots mark the body with
`juris-lit-semantic-snapshot`. When Zotero debug output logging is storing, or
when Juris-Lit raw HTML attachments are enabled from the command line, the dev
connector also saves a `[Juris-Lit Debug] Raw Page HTML` attachment for source
inspection.

Long-form non-case snapshots, such as law review articles and Federal Register
documents, reuse the same generated paragraph-leading page prefixes as case
opinions when Westlaw exposes star-page markers.

Semantic snapshots reflow in the item-pane preview while arbitrary saved web
snapshots continue to use Zotero's fixed-layout preview fitting. The preview
keeps `scale = 100%` while it can reflow the document down to 50% of its default
width, then begins scaling below that threshold. This makes better use of the
item-pane width without applying the behavior to generic SingleFile snapshots,
where fixed layout is often part of the saved page's fidelity.

Zotero owns semantic snapshot CSS. The Westlaw translator supplies semantic
roles such as `subdocument`, `locatorIndicator`, `footnote`, and nesting levels;
the reader applies typeface, font size, tone backgrounds, and indentation.
Westlaw dissents map to red subdocuments, concurrences map to blue
subdocuments, separate opinions map to orange subdocuments, and Restatement
rule text maps to an `important` subdocument that is never collapsed by the
reader.

Code and rule snapshots preserve Westlaw's explicit `co_indentLeftN` classes
and subsection/list depth as semantic nesting levels. The item-pane condensed
preview uses that nesting to keep parent-rule context around highlighted
paragraphs.

Watch future legal-source semantic snapshot work for annotation range drift,
changed line breaks around highlights, and page-image fidelity tradeoffs.

The generated Zotero Connector must preserve translator-provided
`semanticSnapshot` models and legacy `semanticSnapshotContent`. For Westlaw
attachments marked `jurisLitSkipFullSnapshot`, it sends the semantic snapshot
without running SingleFile. For ordinary non-Westlaw pages, the connector still
sends the normal SingleFile full snapshot beside the semantic snapshot.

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
C:\Users\hawisherd\Projects\juris-lit-connector
```

The script still prints the WSL build path, but the copied Windows path is the
easiest one to load in the browser. In the Windows browser:

1. Open `chrome://extensions` or `edge://extensions`.
2. Enable Developer mode.
3. Choose "Load unpacked".
4. Select `C:\Users\hawisherd\Projects\juris-lit-connector`.
5. Keep the WSL server running while testing.

The dev connector fetches translator metadata and code from:

```text
http://localhost:8085/
```

Windows usually forwards `localhost` to WSL automatically. If the extension
cannot fetch translators, restart the WSL server and reload the unpacked
extension.

## Connector Patching And Snapshots

Because the connector is unpacked, `start-translator-dev-server.sh` patches the
generated extension so it is clearly separate from the official Zotero
Connector. The patcher:

- renames the extension to `Juris-Lit Connector`
- changes the browser action title to `Save to Juris-Lit`
- removes the generated Chrome extension `key`, so the unpacked extension does
  not reuse the official Zotero Connector extension ID
- preserves translator-provided `semanticSnapshot` models and
  `semanticSnapshotContent`
- skips the normal SingleFile full snapshot for Westlaw semantic snapshots
- saves a `[Juris-Lit Debug] Raw Page HTML` sidecar only when Zotero debug output
  logging is storing or Juris-Lit raw HTML attachments are explicitly enabled

When debugging a Westlaw import issue, look first for the Zotero item and its
semantic snapshot. If debug raw HTML was enabled during import, also check the
`[Juris-Lit Debug] Raw Page HTML` sidecar.

This manual patched connector is for browser testing. Zotero's automated
translator runner uses the upstream dev connector ID internally; if you need to
run `.bin/run-tests.mjs` later, rebuild the connector from inside the
translators submodule with its `--rebuild-connector` option.

If WSL does not have system `jq`, the startup script prepends `scripts/dev-bin`
to `PATH`; `scripts/dev-bin/jq` is a tiny shim that covers the manifest cleanup
filters needed by the dev connector build. It is not a general jq replacement.

The snapshot patcher is idempotent:

```sh
node scripts/patch-westlaw-snapshot-connector.mjs
```

It edits only the generated unpacked connector under `manifestv3` and can be
rerun whenever the connector is rebuilt.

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
git -C translators push origin juris-lit-westlaw
git -C translators ls-remote origin refs/heads/juris-lit-westlaw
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
