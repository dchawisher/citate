# Translator Development

Juris-Lit carries translator work in the `translators` submodule. These translators are part of
the fork's legal-source workflow, so they are not assumed to be upstream Zotero PR material.

## Submodule Policy

- `translators` points at `https://github.com/dchawisher/translators.git`.
- The parent repo pins the exact translators commit as a gitlink.
- Do not run `git submodule update --remote`; work from the pinned commit unless the user asks
  to move it.
- Do translator work on a branch inside the submodule, then commit and push that branch before
  committing the parent repo gitlink.

Current Westlaw branch:

```sh
git -C translators switch juris-lit-westlaw
```

## Current Westlaw State

`translators/Westlaw.js` has been added in the translators fork and the parent repo gitlink has
been advanced to that commit. The translator has an empty embedded `testCases` block on purpose.
Westlaw pages are authenticated and large; we are using private rendered-HTML snapshots for
development instead of committing fixtures from Westlaw pages.

Current private examples live in:

```text
tmp/westlaw-fixtures/
```

That directory is intentionally under `tmp/`, which is ignored by the parent repo. The current
fixture set includes:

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

Use these examples to check parser changes locally, but do not commit raw Westlaw HTML.

## Semantic Snapshot Preview

Westlaw snapshots are generated as cleaned semantic HTML with imported Zotero annotations,
quieter generated page prefixes, and preview-specific item-pane behavior. New snapshots mark the
body with `juris-lit-semantic-snapshot`; older `westlaw-snapshot` bodies are still treated as
semantic snapshots for compatibility.

Semantic snapshots reflow in the item-pane preview while arbitrary saved web snapshots continue
to use Zotero's fixed-layout preview fitting. The preview keeps `scale = 100%` while it can reflow
the document down to 50% of its default width, then begins scaling below that threshold. This makes
better use of the item-pane width without applying the behavior to generic SingleFile snapshots,
where fixed layout is often part of the saved page's fidelity. Watch future legal-source semantic
snapshot work for annotation range drift, changed line breaks around highlights, and page-image
fidelity tradeoffs.

Westlaw highlights must be translated into the same format used by the stock note editor:
ordinary spans with `style="background-color: #..."`. Do not emit legacy
`span.highlight.yellow` or similar class-based highlights from the translator. The only
`span.highlight` form that should remain in notes is Zotero's real annotation form,
`span.highlight[data-annotation]`. Current saved fixtures include Westlaw yellow, green, and
black highlight classes; black maps to Zotero's stock gray highlight color.

Normal metadata/lint loop after editing:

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

## WSL To Windows Browser Loop

The translator test/build tools run in WSL, but Westlaw testing needs a logged-in Windows
browser. The repo has a helper that starts the local translator server and patches the generated
dev Zotero Connector:

```sh
./scripts/start-translator-dev-server.sh --build-connector
```

Use `--build-connector` the first time or after rebuilding the unpacked connector. Later runs
usually only need:

```sh
./scripts/start-translator-dev-server.sh
```

The helper prints a Windows `\\wsl.localhost\...manifestv3` path. Load that path as an unpacked
extension from `chrome://extensions` or `edge://extensions`, with Developer mode enabled.

The dev connector fetches translator metadata and code from:

```text
http://localhost:8085/
```

Keep the WSL server running while using the connector.

## Rendered HTML Snapshots

Because the connector is unpacked, `start-translator-dev-server.sh` patches the generated
extension so it is clearly separate from the official Zotero Connector. The patcher:

- renames the extension to `Juris-Lit Connector`
- changes the browser action title to `Save to Juris-Lit`
- removes the generated Chrome extension `key`, so the unpacked extension does not reuse the
  official Zotero Connector extension ID
- adds a Juris-Lit-only helper script:

```text
juris-lit-westlaw-snapshot.js
```

On Westlaw document pages, the patched connector adds a small `Save Westlaw HTML` button. Click
it to download the rendered DOM for local debugging. These files are private working artifacts:
do not commit raw Westlaw HTML.

When Zotero runs via `build_and_run -d`, the patched connector also sends a raw rendered-DOM
HTML sidecar through Zotero's normal `saveAttachment` path. It is titled `[Juris-Lit Debug] Raw
Page HTML`, uses a `juris-lit-raw-page-html-` storage filename, and is not full-text indexed.
Use the Developer menu cleanup command to remove them.

This manual patched connector is for browser testing. Zotero's automated translator runner uses
the upstream dev connector ID internally; if you need to run `.bin/run-tests.mjs` later, rebuild
the connector from inside the translators submodule with its `--rebuild-connector` option.

Local fixture storage:

```text
tmp/westlaw-fixtures/
```

To retest against a saved HTML file:

1. Enable "Allow access to file URLs" for the unpacked connector.
2. Open the saved HTML file in the Windows browser.
3. Keep the WSL translator server running.
4. Use the connector or browser console to exercise the current translator.

This is not a perfect replay of Westlaw's live network behavior, but it is good for iterating on
DOM parsing, embedded metadata handling, note extraction, and citation cleanup without browsing
back to the live page every time.

## Local Connector Build Notes

The first dev connector build clones and installs `zotero-connectors` under:

```text
translators/.ci/pull-request-check/connectors/
```

That directory is ignored by the translators submodule. If WSL does not have system `jq`, the
startup script prepends `scripts/dev-bin` to `PATH`; `scripts/dev-bin/jq` is a tiny shim that
covers the manifest cleanup filters needed by the dev connector build. It is not a general jq
replacement.

The snapshot patcher is idempotent:

```sh
node scripts/patch-westlaw-snapshot-connector.mjs
```

It edits only the generated unpacked connector under `manifestv3` and can be rerun whenever the
connector is rebuilt.

## Commit And Push Order

For translator source changes:

```sh
git -C translators status --short --branch
git -C translators add Westlaw.js
git -C translators commit -m "Update Westlaw translator"
git -C translators push
```

Then commit the parent repo gitlink and any workflow docs:

```sh
git status --short
git add translators docs/translators.md docs/westlaw-translator-workflow.md scripts/start-translator-dev-server.sh scripts/patch-westlaw-snapshot-connector.mjs scripts/dev-bin/jq
git commit -m "Document translator workflow"
git push origin main
```

After pushing, verify both refs when the submodule pointer changed:

```sh
git -C translators ls-remote origin refs/heads/juris-lit-westlaw
git ls-remote origin refs/heads/main
```
