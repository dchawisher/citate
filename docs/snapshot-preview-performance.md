# Snapshot Preview Performance

Juris-Lit item reading panes now keep the embedded reader shell alive across
snapshot and note item changes. The first reading-pane document still uses
Zotero's cold open path, but subsequent supported selections in the same item
pane call `ReaderPreview.swapItem()` and replace only the document data, view
state, and annotations inside the existing reader instance.

Key pieces:

- `Zotero.JurisLitPerfLog` can write temporary diagnostics when
  `extensions.zotero.jurisLit.perfLogPath` is set. By default, these timings use
  normal `Zotero.debug()` output only and do not create a temp log file.
- `item-reading-pane` owns one long-lived `attachment-preview` instance for the
  current parent item. The attachments and notes sections only render rows.
- `attachment-preview` uses the swap path for initialized snapshot previews and
  child-note previews. PDF, EPUB, and media behavior still use the existing
  discard/cold-open paths outside this pane.
- `ReaderPreview.swapItem()` flushes state for the previous item, loads the new
  data/state/annotations, and reloads the frontend reader. Real snapshots then
  reapply semantic snapshot preview styling and preview event handlers.
- Note items enter the same snapshot-reader shell as virtual `srcDoc` documents.
  They render the note HTML read-only, with no annotation loading and no semantic
  Westlaw/snapshot condensation.
- Reading-document selection is stored per parent item in the local `settings`
  table. A valid persisted child wins; otherwise the default is the best semantic
  snapshot, then a generic snapshot, then the sole child note. Juris-Lit raw debug
  HTML attachments are listed normally but are excluded from automatic defaults.
- When a newly imported Westlaw source is merged into an existing item, the new
  snapshot becomes that parent item's persisted reading document so it replaces
  any older note or snapshot selection.
- The frontend reader `reload(data, options)` replaces annotations and destroys
  the old DOM view before creating a new snapshot view. This prevents stale
  `srcDoc` data from being reused during swaps.
- The item-details stacked-pane ordering is now idempotent, so reordering panes does
  not disconnect and destroy the live reading preview during ordinary item
  selection.
- `js-build/reader.js` now includes dirty `reader` submodule state in its build
  signature. Without this, dirty reader source changes could be masked by a stale
  prebuilt `build/resource/reader` bundle for the clean submodule commit.

Expected behavior after this work:

- First snapshot selection may still show the normal cold-load cost.
- Snapshot-to-snapshot, snapshot-to-note, note-to-snapshot, and note-to-note
  selections should avoid reader shell setup and should show `mode=swap` in the
  performance log after the first supported document.
- Selecting a PDF, EPUB, or media attachment from the attachments list does not
  preview it in the item reading pane in V1.
