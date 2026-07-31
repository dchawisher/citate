# Reader Submodule

This file records Citate changes involving the `reader` submodule and its
parent-repo build path.

## Submodule Policy

- `reader` points at `https://github.com/dchawisher/citate-reader.git`.
- The default branch for this fork is `master`, not `main`.
- The parent repo pins the exact reader commit as a gitlink.
- Do not run `git submodule update --remote`; work from the pinned commit unless
  the user asks to move it.
- Commit and push reader changes in the submodule before committing the parent
  repo gitlink.

## Build Pipeline

`reader` is staged into `build/resource/reader` by `js-build/reader.js`.
Do not hand-edit the generated runtime files.

Clean commits from the upstream `zotero/reader` repository may use Zotero's
prebuilt S3 bundle. The Citate reader fork builds locally even when its checkout
is clean, because fork-only commit hashes do not have upstream prebuilt bundles.

Local dirty submodule changes must affect the reader build signature. Otherwise
the builder can reuse a prebuilt bundle for the clean submodule commit and make
source changes appear ineffective.

The reader webpack build may need network access the first time it runs:
`npm ci` fetches dependencies before `npm run build:zotero` produces
`reader/build/zotero`.

## Persistent Snapshot Reloads

Citate added persistent snapshot reload support so the parent item reading
pane can reuse one embedded reader shell across snapshot and note changes.

Important source surfaces:

- Parent core glue: `chrome/content/zotero/xpcom/reader.js`,
  `attachmentPreview.js`, and the item reading-pane code documented in
  `docs/core.md`.
- Reader submodule: `reader/src/common/reader.js`.
- Generated runtime bundle: `build/resource/reader`.

The reader-side `reload(data, options = {})` path replaces annotations and
destroys the old DOM view before creating a new snapshot view. This prevents
stale `srcDoc` data from being reused during swaps.

Snapshot previews defer their first annotation layout until the parent has
applied preview mode and condensed visibility. `finishInitialLayout()` releases
the deferred view and performs one geometry/render pass. The parent embeds the
preview CSS and root mode in initial snapshot data, so the iframe does not lay
out once as a full reader and then restyle as a preview.

`SnapshotView._getSrcDoc()` has a controlled semantic-snapshot path. It inserts
base, CSP, initial preview CSS, and the preview root class directly into Citate
semantic HTML, allowing the iframe to perform the only DOM parse. Arbitrary
saved webpages retain the stock sanitizing DOMParser path. Zotero core supplies
a 15-entry source-string cache keyed by attachment path, size, and modification
time, so revisiting a semantic snapshot normally avoids disk I/O as well.

The snapshot find-in-page popup is deliberately separate from Citate semantic
snapshot search. Find-in-page builds a fresh context from currently visible DOM
text, so it can find ordinary text shown in the HTML preview. The
annotation-gated semantic snapshot context is for Zotero/search-cache style
behavior only: it is built from annotation-bearing blocks plus their retained
heading/indent context, and a semantic snapshot with no resolved annotation
blocks gets an empty semantic search context. Do not feed that annotation-gated
context to the interactive find popup.

The runtime verification signal that mattered for this work was `loadedBase`
matching the requested `dataURL` and distinct `docSignature` values across
snapshots. That proved the new reader view really reloaded the requested
snapshot.

Expected behavior:

- First snapshot selection may still show the normal cold-load cost.
- Snapshot-to-snapshot, snapshot-to-note, note-to-snapshot, and note-to-note
  selections should avoid reader shell setup after the first supported document.
- Performance logs should show `mode=swap` after the first supported document.
- PDF, EPUB, and media attachments still use Zotero's existing cold/discard
  preview paths outside the item reading pane.

## Semantic Snapshot Support

Last updated: 2026-07-21

`reader/src/dom/snapshot/snapshot-view.ts` understands the semantic snapshot
schema documented in `docs/semantic-snapshots.md`:

- Semantic snapshot detection accepts the current `citate-semantic-snapshot`
  body marker plus legacy `juris-lit-semantic-snapshot` and `westlaw-snapshot`
  markers.
- The annotation-gated search context keeps blocks inside
  `data-citate-never-collapse` (or legacy `data-juris-lit-never-collapse`)
  sections, honors `.subdocument` beside legacy `.opinion` scoping, and reads
  both `data-citate-condensed-head` and legacy `data-juris-lit-condensed-head`.
- Block indentation for indent-ancestor retention reads semantic nesting
  levels (`data-citate-nesting-level`, legacy `data-juris-lit-nesting-level`,
  or `nestingLevel-N` classes) before falling back to computed padding. Current
  documents carry `data-citate-block-index` and `data-citate-block-indent`, so
  the normal path requires neither a broad block selector nor computed styles.
- Annotation-gated context promotes indexed containers around retained nested
  blocks, matching condensed-preview visibility for highlighted paragraphs
  inside footnotes, blockquotes, and list items.
- `setAnnotations()` refreshes the annotation overlay for semantic snapshots on
  the next two animation frames after later annotation changes. Initial preview
  annotations are covered by the single deferred first-layout pass instead.

Preview views do not build an outline, inspect all stylesheets for dynamic-theme
support, or repair legacy annotation sort indexes. Their `ReadingMode` object
captures stylesheet state lazily only if reading mode is actually enabled.
Read-aloud jump controls are not created when the parent disables Read Aloud.

The reader ships no semantic snapshot CSS: Zotero core injects the canonical
stylesheet into the snapshot document at render time.

## Build Invalidation

`js-build/reader.js` includes dirty `reader` submodule state in its build
signature. It checks both `git status --porcelain` and
`git diff --binary HEAD -- .` so local source edits invalidate stale generated
bundles.

When debugging reader behavior, verify the generated runtime bundle as well as
source files. A green source diff can still fail at runtime if
`build/resource/reader` was reused from a stale build key.

## Publish Checklist

For reader source changes:

```sh
git -C reader status --short --branch
git -C reader add <paths>
git -C reader commit -m "Describe reader change"
git -C reader push origin master
git -C reader ls-remote origin refs/heads/master
```

Then commit the parent repo gitlink and any core build/docs changes:

```sh
git status --short
git add reader js-build/reader.js docs/reader.md docs/core.md
git commit -m "Update reader integration"
git push origin main
git ls-remote origin refs/heads/main
```

Adjust staged paths to the actual change. The important invariant is that the
submodule commit exists on its remote before the parent repo records that
gitlink.
