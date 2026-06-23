# Duplicate Handling

Juris-Lit adds an assertive auto-merge pass for duplicates that can be identified with near-certainty.
The first supported rule is Westlaw document identity:

- The saved Westlaw item URL is normalized to the document URL ending in
  `/View/FullText.html`; query strings and hash/configuration data are stripped by
  `translators/Westlaw.js`.
- After `Zotero.Translate.ItemSaver.saveItems()` finishes saving top-level items and any inline
  attachments, `jurisLitAutoMerge.mjs` looks for existing items in the same library whose `url`
  field points to the same Westlaw document ID from `/Document/{id}/View/FullText.html`.
- When a match is found, the existing item is the merge master. This keeps citation-relevant
  metadata that may have been manually corrected after the first import.
- Zotero's existing `mergeItems.mjs` performs the merge, so collections, tags, notes, relations,
  and child attachments are carried forward through the same path as the Duplicate Items merge UI.
- Connector snapshots arrive after the translated item save. If the item save already merged into
  a master item with a Westlaw snapshot for the same document ID, the later snapshot replaces the
  old snapshot. `[Juris-Lit Debug]` raw HTML attachments are archival and are not replaced.

## Snapshot Policy

The auto-merge keeps the existing item as master but prefers the newest Westlaw snapshot. Existing
notes remain under the source item before the old snapshot is trashed.

Old snapshot annotation items are not moved onto the replacement snapshot. Westlaw snapshot
annotations use CSS selectors such as `#wl-annotation-N`; when a Westlaw annotation is deleted or
reordered, those old selectors can point at the wrong new highlight. The replacement snapshot's own
imported annotations are therefore authoritative.

Before old annotation items are removed, Juris-Lit compares their normalized text to the replacement
snapshot's annotations. Exact text matches are considered preserved regardless of color. A shorter
annotation is also considered preserved when its text is contained in a longer replacement annotation,
with a minimum length guard to avoid matching tiny fragments. Any old annotation that does not match
is copied into a child note on the source item titled "Removed annotations." Juris-Lit loads the old
snapshot HTML, finds the paragraph containing the removed annotation selector, and writes that full
paragraph into the note with the removed text highlighted using stock note-editor markup:
`<span style="background-color: #...">`.

Existing child notes remain as note items, but links inside old notes are not rewritten to point at
the new snapshot.

The likely future policy knob is:

- Choose whether to always prefer newest snapshot, keep annotated snapshots, or ask before replacing.

## TODO

- Add configuration for additional deterministic match rules: statutes, regulations, Federal
  Register documents, treatises, and other legal sources with stable vendor or official IDs.
- Add preferences for match-rule enablement and snapshot retention.
- Use the Duplicate Items page to show auto-merges from the past 30 days, with actions to undo a
  merge or mark items as permanently separate.
