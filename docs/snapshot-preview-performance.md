# Snapshot Preview Performance

Juris-Lit snapshot previews now keep the embedded reader shell alive across
snapshot-to-snapshot item changes. The first snapshot preview still uses Zotero's
cold open path, but subsequent snapshot selections in the same item pane call
`ReaderPreview.swapItem()` and replace only the snapshot data, view state, and
annotations inside the existing reader instance.

Key pieces:

- `Zotero.JurisLitPerfLog` writes temporary diagnostics to
  `tmp/juris-lit-snapshot-perf.log`, with one startup marker per app process.
- `attachment-preview` uses the swap path only for initialized snapshot previews.
  PDF, EPUB, media, and note behavior still use the existing discard/cold-open paths.
- `ReaderPreview.swapItem()` flushes state for the previous item, loads the new
  snapshot data/state/annotations, reloads the frontend reader, reapplies semantic
  snapshot preview styling, and reattaches preview event handlers.
- The frontend reader `reload(data, options)` now replaces annotations and destroys
  the old DOM view before creating a new snapshot view. This prevents stale `srcDoc`
  data from being reused during snapshot swaps.
- The item-details stacked-pane ordering is now idempotent, so reordering panes does
  not disconnect and destroy the live attachment preview during ordinary item
  selection.
- `js-build/reader.js` now includes dirty `reader` submodule state in its build
  signature. Without this, dirty reader source changes could be masked by a stale
  prebuilt `build/resource/reader` bundle for the clean submodule commit.

Expected behavior after this work:

- First snapshot selection may still show the normal cold-load cost.
- Snapshot-to-snapshot selections should avoid reader shell setup and should show
  `mode=swap` in the performance log.
- Selecting a note, then returning to a snapshot, still cold-loads the snapshot
  reader. Rendering notes in the same reader shell is intentionally deferred.
