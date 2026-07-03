# Semantic Snapshots

Date: 2026-07-02

A semantic snapshot is a cleaned, self-contained HTML document that a
translator builds from a source page. It carries structural/semantic markup
only. Zotero core owns all semantic snapshot styling: the canonical stylesheet
lives in `chrome/content/zotero/citateSemanticSnapshot.mjs` and is

- embedded into the saved file by
  `Zotero.Attachments.importFromSnapshotContent()`, so the file is readable
  outside the app, and
- re-injected (replacing any embedded copy) by
  `ReaderInstance._applySemanticSnapshotCSS()` whenever the reader or the
  reading-pane preview renders a semantic snapshot or a note, so previously
  saved files always render with current styling.

Translators must not embed their own stylesheets or use presentational inline
styles in snapshot output. The Westlaw translator is the reference producer.

## Document Schema (v1)

Structure:

- `<body class="citate-semantic-snapshot">` — the semantic snapshot marker.
  Everything below is scoped to bodies with this class.
- `<main class="document">` — single content root, direct child of `body`.
- `<header class="documentHeader">` — optional; `h1` title plus `p` lines with
  one of the role classes:
  - `citation` — the formal citation line.
  - `source` — source line; links inside inherit color and underline.
  - `metadata` — any other header metadata (author, date, currency).

Content blocks (inside `.document`, either directly or inside subdocuments):
`h1`–`h6`, `p`, `blockquote`, `ul`/`ol`/`li`, `.footnote` (a `div` with an
optional leading `span.footnoteNumber`). The reading-pane condensation and the
reader's annotation-gated search treat exactly these as blocks.

Subdocuments:

- `<section class="subdocument">` — a distinct sub-part of the document (an
  opinion, a rule block). Optional tone class controls the tinted callout:
  `tone-red`, `tone-blue`, `tone-orange`, `tone-green`, `tone-important`.
  Untinted subdocuments carry no tone class. `tone-important` renders as a
  border-only box (no fill).
- `data-citate-never-collapse` (empty attribute on the section) — blocks inside
  are never hidden by condensed previews or excluded from annotation-gated
  search. `tone-important` sections should normally carry it.
- An optional `p.subdocumentByline` for the author/byline line.
- Westlaw mapping: dissents (and combined concurrence-dissents) are `tone-red`,
  concurrences `tone-blue`, separate opinions `tone-orange`, Restatement rule
  text `tone-important` + never-collapse. Case opinions also keep the legacy
  `opinion` + kind classes (`majority`, `concurrence`, `dissent`, `separate`)
  beside `subdocument`/tones; core code and CSS accept both.

Condensed-preview heads:

- `data-citate-condensed-head="<kind>"` on a block keeps it visible in the
  condensed (annotation-gated) preview. Kinds `opinion-author` and
  `subdocument-byline` are special: they stay only when their enclosing
  subdocument contains an annotated block. Westlaw uses `opinion-author` and
  `restatement-rule`.

Nesting (statute/rule subsection depth):

- `class="nestingLevel-N"` plus `data-citate-nesting-level="N"` (N = 1–12) on a
  block indents it by the canonical per-level step. The condensation code also
  uses the level to keep parent-context blocks around annotated paragraphs. Do
  not emit inline `padding-left` styles in snapshots.
- Emit `ul`/`ol` only when the source visually renders bullet or number
  glyphs. Lists the source renders unbulleted (e.g. Westlaw `co_list`,
  `list-style-type: none`) must flatten to sibling blocks carrying
  `nestingLevel-N` indents — one level per list depth — so the snapshot does
  not invent bullets or burn column width.

Locators:

- `span.pageNumber` — star-page/page-break indicator in the text flow.
- `span.pageNumber.prefixPageNumber` — quieter generated paragraph-leading page
  prefix.
- `span.locatorIndicator` — generic non-page locator indicator.

Imported annotations:

- `data-citate-annotation="<encodeURIComponent(JSON)>"` on a `span` seeds a
  Zotero annotation at save time (see
  `_importCitateSnapshotAnnotations()` in `chrome/content/zotero/xpcom/attachments.js`).
  The JSON needs `type`, `text`, `color`, `sortIndex`, and a `position` with a
  CSS-selector value; Westlaw uses element ids (`wl-annotation-N`) so positions
  survive restructuring.
- The embedded `sortIndex` is only a placeholder/fallback. At import,
  `_importCitateSnapshotAnnotations()` recomputes it as the trimmed-character
  offset of the anchor from the start of `<body>` — the same value the reader's
  snapshot view generates for new annotations — so imported and reader-created
  annotations sort together by document position. The reader's snapshot view
  also lazily repairs already-saved annotations whose position selector matches
  `#wl-annotation-N` but whose stored `sortIndex` differs from the recomputed
  offset (extending the existing 8-char legacy sortIndex migration in
  `snapshot-view.ts`), so pre-fix libraries self-heal when a document is
  opened.

Head requirements: `meta charset`, `<title>`, and
`<meta name="citate-source-url" content="...">` pointing at the canonical
source URL. No `<style>` elements.

## Legacy Compatibility

Older saved snapshots keep rendering:

- Body markers `westlaw-snapshot` (original translator output) and
  `juris-lit-semantic-snapshot` (semantic-web-snapshots branch output, saved
  with no embedded CSS) are styled and condensed exactly like
  `citate-semantic-snapshot`. `CitateSemanticSnapshot.BODY_SELECTOR` is the
  single source for the alias list.
- Legacy attributes `data-juris-lit-condensed-head`,
  `data-juris-lit-never-collapse`, `data-juris-lit-nesting-level`, and
  `data-juris-lit-annotation` are honored by the reader and preview code paths
  beside their `data-citate-*` equivalents.
- Legacy `.opinion` + kind classes are styled the same as the equivalent
  subdocument tones.

New output should use only the `citate-*`/schema names above.

## Notes Use the Same Renderer

Reading-pane notes load into the snapshot reader shell with body class
`citate-note-preview citate-semantic-snapshot`, so they get the same canonical
typography, sepia background, and body font size
(`--citate-note-font-size`, set from the `note.fontSize` pref) as semantic
snapshots. The note editor is unaffected. A note-preview override in the
canonical stylesheet removes the full-reader column layout (`.document`
max-width/padding) so notes fill the pane.

## Adding a Semantic Snapshot to a Translator

1. Build the cleaned document per the schema above and attach it as
   `{ title, url, mimeType: "text/html", snapshotContent }`.
2. Ensure the connector patch preserves `snapshotContent`
   (see `docs/translators.md`); core embeds the canonical CSS on save.
3. Nothing else: styling, condensation, dinkus expansion, reflow, and font
   sizing come from core.
