# Core Changes

This file records Citate changes made directly in the Zotero core tree. See
the sibling submodule docs for changes that live in `translators`, `reader`,
`note-editor`, or `app/modules/zotero-word-for-windows-integration`.

## Citate MCP

The [MCP server and setup instructions](../mcp/README.md) live in `mcp/`.
The Python process runs under the MCP client. Citate loads
`xpcom/server/server_citateMCP.js` after plugin startup when the HTTP server
is running and `httpServer.citateMCP.enabled` is set. The preference defaults
to off and takes effect on restart. An enabled bridge plugin keeps its
endpoint. The standalone XPI packages the same script for older releases.

The bridge uses a per-session token in the profile. HTTP debug logging
redacts Authorization headers and skips MCP request and response bodies.
Run `node mcp/tests/bridge.test.cjs` to check the HTTP handler and bridge
without starting the application.

## Branding Icons

Date: 2026-07-02

Citate replaces Zotero's big-Z app branding with C-shaped assets in the same
icon families:

- `chrome/skin/default/zotero/z.svg` is the small app/window icon used by the
  custom titlebar.
- `chrome/skin/default/zotero/zotero.svg` is the about-window wordmark.
- `chrome/skin/default/zotero/zotero-new-z-16px.png` is used by integration UI
  CSS.
- `chrome/skin/default/zotero/zotero-z-32px-australis*.svg` are the source SVGs
  for the platform-specific 16px/32px PNGs in
  `chrome/content/zotero-platform/{mac,unix,win}/`.
- `app/linux/icons/` holds the Linux launcher icon set.
- `app/win/zotero.ico` is the Windows app/taskbar icon source. Local Windows
  staging extracts `zotero.exe` from `app/win/zotero.exe.tar.xz`, whose embedded
  icon resources are generated from the `.ico`; if the `.ico` changes, refresh
  that tarball too or the taskbar can keep showing the stale embedded icon.

Browser connector icon replacement lives in `docs/translators.md`, because the
generated connector is patched by `scripts/patch-westlaw-snapshot-connector.mjs`.

## Item Tree Compact Layout

Date: 2026-07-02

The item tree supports two layouts, selected from View -> Layout with the
Tabular Items / Compact Items radio pair and stored in
`extensions.zotero.citate.itemTree.layout` (`tabular` | `compact`).

- The layout pref is honored only by trees created with the
  `allowCompactLayout` prop, currently just the main items tree in
  `zoteroPane.js`. Dialog item trees (citation dialog, select items, advanced
  search, Citation Explorer) stay tabular.
- Compact layout hides the column header and makes every row the same two-line
  height. Regular parent items use the top line for the display title and the
  second line for a 0.9em info line that shows, when they exist and silently
  omitting them when not: jurisdiction/court (formatted the same way as the
  case display-title parenthetical), year, first creator, one hardcoded
  container set per item type. If none of those values exists, items with at
  least one attachment show the child attachment/note count as a chevron
  companion.
- Container sets are the first complete set available: cases use
  reporter volume/reporter/first page, then year-as-volume/archive/archive
  location; statutes and regulations use the legal-source code citation;
  everything else uses volume + base-mapped publication title + first page,
  then the publication title alone. Container text that already appears in the
  display title (e.g. untitled statutes) is skipped after non-breaking-space
  normalization.
- Case items drop the trailing court parenthetical from the compact title row
  because the info line carries the same value.
- `Zotero.Item.prototype.getJurisdictionCourtDisplay()` and
  `Zotero.Item.prototype.getLegalSourceDisplay()` expose the previously
  private display-title helpers used by the info line.
- Annotation, child attachment, and child note rows keep their existing
  one-line content rendering in compact layout, but share the same compact row
  height as parent rows.
- Compact rows intentionally keep the expand/collapse twisty on row 2 under the
  item icon to save title-line width. The relevant code and CSS are marked as a
  Citate compact-row twisty experiment so it can be reverted easily.
- Compact row styling lives in `scss/components/_item-tree.scss` under
  `.row.compact-row`; run `npm run sass` after changing it.
- Column configuration remains a tabular-mode operation; the header is hidden
  in compact mode. Sorting works in both modes through the header (tabular) or
  the filter/sort dropdown in the items toolbar (see Item Filtering And Sort
  Dropdown).
- Bare `us` jurisdiction display is normalized to `United States` when US
  prefixes are omitted; state/federal child jurisdictions still use the
  abbreviated jurisdiction display when available.

## Importance/Impact Assessment Hotkeys

Date: 2026-07-05

With the item tree focused, unmodified keys set the schema-v56 `importance`
(`1`-`5`, stored as string digits) and `impact` (`good` | `mixed` | `bad`)
fields on all selected regular items: `1`-`5` set importance, and the impact
keys mirror the symbols the tree renders (`` ` `` mixed `~`, `=`/`+` good `▲`,
`-` bad `▼`). `0` clears both fields, and pressing the value a field is
already set to on every selected item clears that field (the same toggle as
the item-pane stars). Numpad keys work; shift state is ignored on the symbol
keys and rejected on digits.

- Implementation: `_handleAssessmentHotkey` in `itemTree.jsx`, called at the
  top of `handleKeyDown`. Field names resolve per item type through the same
  base-field fallback the item pane uses; all edits save in one transaction.
  Read-only views (feeds, non-editable group libraries) swallow the keys
  without editing.
- Toggle: `extensions.zotero.citate.itemTree.assessmentHotkeys` (default
  `true`), exposed as a checkbox under Settings -> General -> Miscellaneous.
- While enabled, these keys shadow the stock unmodified-key bindings that run
  later in `handleKeyDown`: colored-tag toggles on `0`-`5` (digits `6`-`9`
  still reach colored tags) and Expand All/Collapse All on `+`/`-`. Turning
  the pref off restores them.
- The hotkeys were originally Ctrl+key, but Ctrl+1-5 collides with the tab
  switcher, hence unmodified keys.

## Item Filtering And Sort Dropdown

Date: 2026-07-02

Item filtering moved out of the collections sidebar into a filter dropdown in
the items toolbar, freeing sidebar space for Workspaces and the collections
tree. The old Jurisdictions sidebar pane, its splitter, and its View-menu
toggle are gone.

- The items toolbar now has, left to right: a single New Item button
  (`zotero-tb-add`, a menu with New Item / Add Attachment / New Note submenus
  that reuse the existing `cmd_zotero_*` commands, plus an Add by Identifier
  item wired to `cmd_zotero_addByIdentifier`), a spacer, the search spinner,
  filter pills, the filter button (`zotero-tb-item-filter`), and the search
  box. `ZoteroPane.updateNewItemTypes()` now fills `zotero-tb-add-item-popup`
  rather than the button's direct popup. The magic-wand lookup toolbarbutton
  is gone; `Zotero_Lookup.showPanel()` anchors its panel to `zotero-tb-add`
  when no button is passed, and the search spinner sits before the pills so
  its reserved space doesn't separate the filter button from the search box.
- The filter button opens `zotero-item-filter-panel`, a XUL arrow panel hosting
  the `Zotero.ItemFilter` React container
  (`containers/itemFilterContainer.jsx`). It is initialized lazily on first
  open by `ZoteroPane.openItemFilterPanel()` and refreshed on items-tree
  refresh only while open (`ZoteroPane.refreshItemFilterScope()`).
- The panel is a wide (740px) three-column surface, each column scrolling
  independently: the pre-existing `Zotero.JurisdictionFilter` tree rendered as
  an embedded component, an Item Type multiselect grouped by
  `Zotero.CitateItemTypeFamilies` families (family rows toggle the whole
  family; expanded type rows toggle individual types), and a Sort By column.
  Sort shows prioritized fields (title, date, creator, date added, date
  modified, jurisdiction) plus a More Fields expander listing every sortable
  column from `ItemTree.getSortColumns()`; clicking the active field reverses
  direction via `ItemTree.setSortField()`, which sorts by hidden columns
  without showing them.
- When filters are active, the filter button itself grows into a single pill
  that names the fields being filtered on (e.g. "Jurisdiction, Court, Type" —
  `ZoteroPane.updateItemFilterButton()` sets the button's `label` and a
  `filters-active` class). The exact selections live in the button tooltip
  (`ItemFilter.getFilterSummary()`), and clicking the pill opens the panel
  where each column has its own Clear button. Filters are cleared when
  switching collections or workspace rows, matching the quick-search reset
  behavior. Strict mode (exclude items missing jurisdiction/court fields) is
  toggled by the "Strict" text button in the jurisdiction column header and
  is noted in the button tooltip when on.
- Type filtering is plumbed like the jurisdiction filter:
  `CollectionTreeRow.setItemTypeFilter({ itemTypeIDs })` filters search
  results by the top-level parent's item type through the same subject join
  used by the jurisdiction filter, so child notes/attachments/annotations
  follow their parents. `hasItemFilters()` covers both filter types, and the
  filtered temp-table cache key (`getItemFilterKey()`) includes both. Workspace
  rows are real `Zotero.CollectionTreeRow`s (type `workspace`), so they inherit
  all of this.
- Filter UI styling lives in `scss/components/_itemFilter.scss` (panel and
  pills) with the embedded jurisdiction tree still styled by
  `scss/components/_jurisdictionFilter.scss`; run `npm run sass` after
  changing either.

## Citation Processor Direction

Date: 2026-06-17

Citate adopted the Juris-M CSL-M citeproc path rather than stock CSL plus a
pre-render normalization hook.

Rationale:

- The required US legal output depends on Juris-M behavior beyond ordinary CSL
  conditionals: legal locator parsing, jurisdiction/court abbreviation lookup,
  reporter-driven variable quashing, and CSL-M legal variables.
- The project uses Juris-M's real legal data model. Fields and item types that
  are real Juris-M schema entries should be real Citate fields and item
  types, not `Extra` prototypes.
- Modular styles are not an immediate product goal. The processor can retain
  dormant CSL-M module hooks, but Citate does not port Juris-M's old
  style-module UI.

Implementation direction:

- `chrome/content/zotero/xpcom/citeproc.js` is the vendored citeproc-js/CSL-M
  processor surface for Citate legal citation behavior. Treat it as the
  legal-citation processor surface and avoid replacing or refactoring it unless
  a specific processor bug requires it.
- `chrome/content/zotero/xpcom/cite.js` wires Zotero item data, abbreviation
  loading, and style-module hooks into the processor.
- Citation-output changes should have focused fixtures in `test/tests/citeTest.js`
  or another narrow cite/style test file.
- Juris-M schema additions are merged into the Zotero 9.0.5 schema baseline,
  preserving Zotero 9 fields/types that are not present in Juris-M's older
  schema.
- Bundled US jurisdiction maps and abbreviation data should come from frozen
  Juris-M data sources with provenance, not hardcoded citation code.

## Abbreviations And Style Modules

`chrome/content/zotero/xpcom/cite.js` wires Juris-M-compatible legal
abbreviations into citeproc. It loads bundled Juris-M abbreviation JSON, local
Citate abbreviation JSON, and imported Juris-M abbreviation data.

The abbreviation importer understands Juris-M `abbrevs-filter.sqlite` by
joining the `abbreviations`, `list`, `jurisdiction`, `category`, and `strings`
tables. The important data is not just raw string pairs: the joined list,
jurisdiction, and category determine how citeproc can use each pair.

Citation rendering preloads relevant abbreviation entries before citeproc
renders a cluster, following the Juris-M Abbrevs Filter architecture. This is
what lets reporter abbreviations with markers such as `!authority>>>N.C.`
suppress later court/authority output.

`style-modules` is now a Zotero data-directory subdirectory, sibling to
`styles`, and `cite.js` exposes a `retrieveStyleModule(jurisdiction, preference)`
hook for CSL-M legal style modules.

The Style Editor has an `Abbreviations...` entry point that opens a rebuilt
Zotero-9-era abbreviation UI. Do not port Juris-M's old XUL UI directly; keep
the UI native to this fork.

The Abbreviations editor is also reachable from Word Document Preferences and
from Citation Explorer. When opened from the Style Editor while a collection is
selected, it defaults to abbreviation candidates from that collection. When
opened from Citation Explorer, it defaults to candidates from the cited document
items. Document Preferences uses the same document-scoped list once the current
integration session has loaded citations. Use "Show all existing abbreviations"
to switch back to the full local abbreviation list. In scoped mode, saving
updates only the rows shown in the current category so hidden local
abbreviations are not pruned.

`hereinafter` is document-scoped, not abbreviation-filter data. Citate stores
user values in integration document data keyed primarily by cited item URI, then
syncs the current document map into citeproc's `hereinafter` abbreviation slot;
the abbreviation cache is delivery plumbing only.

Citation Explorer owns editing because it already has the document citation
list and can persist back to document data. Its hereinafter control is a
same-origin HTML iframe rich editor that serializes only Zotero/citeproc title
markup: literal text plus `<i>` and
`<span style="font-variant:small-caps;">`. Text is not HTML-escaped in storage;
XML serialization and item-tree display escaping happen at those output
boundaries, so values such as `Bronsteen & Fiss` round-trip as text.

## Legal Section Formatting

Date: 2026-06-25

Scope:

- Stored source-subdivision values in the legacy CSL `section` field on
  `legislation`, `regulation`, and `legal_commentary` items.
- Statute and regulation sources rendered by `styles/litigation-indigo.csl`.
- No schema, database, or public API changes.
- Citation-dialog locators remain separate cite-time pinpoints.

Implementation:

- `CSL.Util.LegalSectionFormatter` in `citeproc.js` parses a leading stored
  legal-subdivision label, then formats the stored subdivision text before the
  generic number parser sees it.
- `CSL.Engine.prototype.processNumber()` short-circuits only for
  `realVariable === "section"` on `legislation`, `regulation`, and
  `legal_commentary` items. It stores one non-collapsible shadow-number value
  with the formatted subdivision text, parsed subdivision label, and controlled
  plural flag.
- Bare stored subdivisions default to `section`. Explicit stored labels such as
  `sec.`, `art.`, and `r.` override that default.
- `CSL.evaluateLabel()` honors the parsed shadow-number label for
  `<label variable="section"/>`, so a stored `r. 10` can render as a rule rather
  than as a section.
- `styles/litigation-indigo.csl` renders statute and regulation sections with
  `<label variable="section" form="symbol"/>` plus `<number variable="section"/>`,
  so citeproc decides whether the label is `§`, `§§`, or a typed subdivision
  label. The style defines the `rule` symbol as empty, so rule-based codes render
  without a prefix. Legal label-to-number joins use U+00A0 non-breaking spaces;
  surrounding joins, such as `N.C.G.S.` to `§` or `at` to a page number, remain
  ordinary spaces.
- `styles/litigation-indigo.csl` prints statute and regulation code titles as
  stored, rather than requesting `form="short"`, so values such as `N.C.G.S.`
  do not fall through abbreviation-key normalization.
- `Zotero.Item.prototype.updateDisplayTitle()` uses the same section formatter
  to synthesize fallback display titles for statute and regulation items with no
  title/name of act, in the form `codeNumber code rendered-section`. Item-tree
  titles and citation-dialog bubbles both read this shared display title.
- `Zotero.Utilities.Item.itemFromCSLJSON()` refreshes the display title after
  mapping CSL JSON into a `Zotero.Item`, so unsaved embedded citation surrogates
  get the same fallback in citation-dialog bubbles.
- `CSL.CompoundLocator` treats article, clause, paragraph, part, rule, section,
  subparagraph, and subsection locators as compound-capable. Cite-time pinpoints
  beginning with `(` or `[` are folded into a stored `section` value for rendering,
  so a statute source plus cite-time `(a)` renders as `§ 90-21.11(a)` rather than
  `§ 90-21.11 (a)`. This is still a bridge between stored source data and
  cite-time data, not a merge of the two: the item keeps its stored `section`,
  while the citation item keeps its own `locator`.
- The cite-time locator text parser now applies to legal sources as well as
  ordinary items when the selected locator type is still empty/default `page`.
  It recognizes full-word compound labels and paragraph symbols, so `par. 2`,
  `paragraph 2`, and `¶ 2` can all become paragraph locators without changing a
  dropdown first.
- The citation-dialog details popup replaces the large locator-type dropdown
  with a single inline locator editor. The editor shows an inferred default
  pill even before a value is typed, and parsed labels render as graphical pills
  in the same editing row as their values. The text is parsed into
  `citate-locators` on the citation item, with `label` and `locator` still
  maintained as a compatibility projection for older/simple rendering paths. The
  structured model (schema `version: 2`) keeps labels separate from values and
  can represent nested cite-time locators such as page-note, page-line, section
  subsection suffixes, and paragraph-symbol pinpoints. Range endpoints are
  first-class `end` objects (`{ value, sublocators }`), so a cross-page line
  range such as `112:8to113:19` stores full start and end points instead of a
  flattened `endParentValue` on the sublocator entry. v1 data from existing
  documents is upgraded on read; data with a newer schema version is ignored
  in favor of the legacy projection. On dialog load, the stored structured
  field is checked against the legacy `label`/`locator` projection — if an
  outside editor changed the legacy locator without updating
  `citate-locators`, the legacy value wins and is re-parsed.
- Parser label defs cover page, note, line, timestamp, paragraph, section,
  article, subsection, clause (`cl.`/`cls.`), rule, chapter, and comment. Each
  canonical label name is itself a recognized parse token so serialized
  locator pills round-trip through the parser, and the remaining
  `Zotero.Cite.labels` locator terms (verse, act, title-locator, and so on)
  are registered at dialog load via
  `CitationLocatorParser.registerExternalLabels()`, making them typeable,
  pill-serializable, and selectable from the pill label menu.
- When the cited source already has a stored `section` value, the details popup
  defaults the cite-time locator pill to grey `(#)` rather than `p.`. Unlabeled
  input in that mode is normalized as a suffix locator against the stored source
  subdivision, so `a`, `a.`, `a(2)(ii)`, and `(a)(2)(ii)` all become the same
  cite-time suffix shape for the existing compound-folding path. Backspace does
  not remove default pills. A leading backslash in the locator editor explicitly
  enters literal mode: the active `—` pill stores a label-less structured
  locator that suppresses CSL locator labels, bypasses locator parsing, and
  does not satisfy typed locator conditions such as `locator="page"`.
  Backspacing an empty literal pill returns to the normal default. Recording
  family item types default to a timestamp locator pill (`ts.`). Clicking any
  locator pill opens a label menu backed by the same parser registry used for
  typed labels; selecting a label on an empty/default pill changes only the
  editing context until a locator value is entered.
- `CSL.Engine.prototype.processNumber()` reads `citate-locators` for
  cite-time `locator` rendering when present, flattens the typed locator tree
  into citeproc shadow-number values, and leaves visible label text to CSL
  `<label variable="locator">` terms and the active label form. This preserves
  legacy `label`/`locator` rendering when the structured field is absent while
  allowing embedded sublocators such as page-note and repeated page groups to
  render through style-defined terms. Repeated top-level locator groups with the
  same head label inherit the active CSL label context, so a case style branch
  that renders page locators with `<number variable="locator"/>` does not emit a
  mid-field `page` label, while branches with an explicit locator `<label>` can
  still print one. `litigation-indigo` wraps case locator number branches with
  `label-form="symbol"` so embedded structured sublocators inside page pinpoints
  use compact symbol joins such as `10¶1` and `118:9` instead of short prose
  labels such as `para.` or `l.`. The colon is a compact page-line join only;
  standalone line locators continue to use the ordinary line label. Labels
  with no abbreviation slug in `STATUTE_SUBDIV_STRINGS_REVERSE` (e.g. `act`)
  render through the raw CSL locale term instead of dropping the pinpoint,
  and if a structured locator yields nothing renderable — or carries a newer
  schema version — `processNumber()` falls back to the legacy
  `label`/`locator` value. Locator content is never silently dropped from
  rendered output.

Input rules:

- ASCII hyphen is literal inside stored legal section numbers and cite-time
  locator values. It is not a range marker.
- Unicode en dash is the explicit range marker.
- The word `to`, with or without surrounding spaces, is normalized to an en dash
  when it sits between legal section endpoints, so `90-21.11to12` and
  `90-21.11 to 12` are treated like `90-21.11–12`; cite-time locators follow
  the same `to` or literal en dash range rule.
- U+00A0 non-breaking spaces in imported stored subdivisions and cite-time
  locators are normalized to ordinary spaces before legal label/range parsing.
- Compact cite-time colon notation treats `page:line` as a page locator with a
  line sublocator. Same-page endpoints such as `112:8to18` pluralize only the
  line label, while cross-page endpoints such as `112:8to113:19` render as a
  range between singular compact page-line endpoints. ASCII-hyphen forms such
  as `112:8-18` stay literal. The colon shortcut is contextual: when the active
  locator label is `timestamp`, colons remain ordinary locator characters, so
  `1:23` is stored as timestamp `1:23`, not page 1 line 23.
- Comma is the explicit multiple-section marker.
- Leading section labels are stripped before formatting: `§`, `§§`, `sec.`,
  `secs.`, `section`, and `sections`.
- Leading rule labels are stripped and rendered label-free in
  `litigation-indigo`: `r.`, `rule`, and `rules`.
- Leading paragraph labels are recognized in stored legal subdivisions and
  cite-time locator text:
  `¶`, `¶¶`, `par.`, `pars.`, `para.`, `paras.`, `paragraph`, and `paragraphs`.
- Cite-time `time` and `timestamp` labels normalize to the `timestamp` locator
  label; `comment` and `cmt.` normalize to `comment` (`cmt.`).
- Spaces before parenthetical or bracketed suffixes are removed for compound
  locator labels, including direct cite-time locators such as `section 1 (a)`.
- If the stored subdivision has neither comma nor en dash after label stripping,
  it is singular.

Output examples:

The rendered section examples below use U+00A0 between the legal label and the
section value.

| Stored section | Rendered section |
| --- | --- |
| `90-21.11` | `§ 90-21.11` |
| `160A-105` | `§ 160A-105` |
| `90-21.11–90-21.12` | `§§ 90-21.11–21.12` |
| `90-21.11, 90-21.12` | `§§ 90-21.11, -21.12` |
| `160A-105–160A-106` | `§§ 160A-105–106` |
| `160A-105, 160A-106` | `§§ 160A-105, -106` |
| `21.11, 21.12` | `§§ 21.11, .12` |
| `90-21.11, 131E-79` | `§§ 90-21.11, 131E-79` |
| `r. 10A NCAC 13B .0101` | `10A NCAC 13B .0101` |

Compaction rules:

- For hyphenated code sections sharing the same prefix before the first hyphen,
  range endpoints drop `prefix-`.
- For comma-list entries with that same hyphen prefix, later entries drop only
  `prefix`, preserving the leading hyphen.
- If the hyphen-prefix rule does not apply, the formatter uses shared text
  through the final shared punctuation mark as a secondary compaction strategy.
- If no safe shared prefix exists, later sections render in full.

Regression coverage:

- `test/tests/citeTest.js` has focused Citate legal-section fixtures covering
  singular hyphenated sections, comma lists, en dash ranges, typed section and
  rule labels, non-breaking legal label joins, imported non-breaking-space
  normalization, compound parenthetical cite-time pinpoints, secondary punctuation
  compaction, no-common-prefix fallback, and the regulation path. It also covers
  structured cite-time locator rendering for page-note sublocators, embedded
  locator pluralization, repeated head locators, and punctuation-derived section
  suffixes, plus fallback display titles for statute and regulation items with no
  title/name of act.
- Sandbox-safe checks used for this change family are JavaScript syntax checks,
  `git diff --check`, and a direct Node VM smoke test of
  `CSL.Util.LegalSectionFormatter`, `CSL.CompoundLocator`, the typed locator
  label parser, and structured locator shadow-number flattening.
- The full focused Zotero cite test is display-bound in the Codex sandbox; the
  attempted command was
  `CI=1 test/runtests.sh -b -g "Citate legal sections" citeTest.js`.

## Citation Macros

Date: 2026-06-25 (schema v2 and editor dialog: 2026-07-02)

Citate citation macros are citation-dialog shortcuts that create embedded,
document-specific CSL sources without requiring a matching item in the user's
library. Macro definitions are stored in SQLite `settings` rows with
`setting='citateCitationMacro'`, keyed by macro ID; built-in NCGS and USC
definitions are seeded there so they are visible and editable from Cite
preferences.

The definition schema is versioned through the `_seeded` settings key, which
holds the schema version (currently `2`). `CitateCitationMacros._ensureUpToDate`
seeds defaults on first run and migrates stored version-1 rows in place, using
the pure `migrateLegacyMacroDefinition` in `citationMacrosCore.mjs`.
`normalizeMacroDefinition` also auto-migrates legacy-shaped JSON, so importing
version-1 exports still works. Migration rewrites legacy `uri.fields`
placeholder templates into the v2 placeholder vocabulary and drops the template
entirely when it matches the auto-generated one, so embedded-source URIs are
stable across the migration.

A version-2 definition is intentionally small:

- `id` — stable identifier, embedded in generated URIs; immutable in the editor
  after creation (renames would orphan embedded-source identities).
- `label`, `enabled`, `examples`.
- `trigger` — literal text matched inside the typed `\...` segment. Matching
  prefers the longest trigger (ties broken by ID) and requires that the trigger
  not be preceded by a letter, so `\42usc1983` matches `usc` but `\myncgs...`
  does not match `ncgs`. There is no priority field and no trigger regex.
- `itemType` — Zotero item type name, used to validate fields; the CSL type
  sent to citeproc is derived at build time through
  `Zotero.Schema.CSL_TYPE_MAPPINGS` (passed into the core as `cslTypeMap`, so
  the core module stays Zotero-free and unit-testable in plain Node).
- `jurisdiction` — promoted into the CSL `jurisdiction` field and the URI.
- `fixedFields` — constant CSL field values (e.g. `container-title`).
- `before` / `after` — at most one mapping each for the text captured before
  and after the trigger: `{ field, defaultLocatorType? }`. The default locator
  label (`section`, `rule`, `paragraph`, `page`) is prefixed only when the
  typed text does not already carry one.
- `uriTemplate` — optional override; empty means the auto-generated template
  `citate:macro:<id>:{jurisdiction}[:{before}][:{after}]`. Interpolated values
  are URI-component-escaped (jurisdiction also lowercased) automatically, so
  definitions no longer carry per-placeholder normalizer lists.

At runtime the citation dialog treats text beginning with `\` as a possible
macro. When the user completes the segment with a trailing space or Enter, the
engine searches the segment for the literal trigger text; text before/after the
trigger becomes the `before`/`after` captures. `CitateCitationMacros` caches
normalized definitions in memory and invalidates on any save/delete/import/reset.

The Cite preferences pane shows macros in a `VirtualizedTable` (enabled
checkbox, label, trigger, item type, jurisdiction) with Add/Edit/Duplicate/
Delete buttons and a More Options menu for Import/Export/Restore Defaults.
Space toggles the enabled state of the selected macro; double-click or Enter
opens the editor. Editing happens in a modal dialog
(`preferences/citationMacroEditor.xhtml`) with the same family/type grouping
and jurisdiction typeahead as the item pane, dedicated rows for the before/after
captures, a fixed-fields table, and a live "Try It" box that runs
`matchMacroInput` against the definition being edited and shows the resulting
item fields, split locator, and URI. Macro ID, URI template override, examples,
and a JSON view (with Apply) live under an Advanced disclosure. Saving an
edited macro passes `originalID` so an ID change (only possible via JSON/import)
replaces the old row instead of duplicating it.

The v1 trigger surface is the citation dialog. Typing examples such as
`\ncgs90-21.11`, `\ncgs 90-21.11`, `\ncgs90-21.11to12`, or
`\42usc1983` and pressing Enter creates or
reuses an embedded source keyed by a deterministic Citate URI, inserts its
citation bubble, clears the input, and records that bubble as just-added. Later
locator entry remains the ordinary citation-bubble behavior; macros parse only
source identity, not later citation locators. The exception is a trailing
compound suffix that citeproc would merge with a parent legal subdivision. For
example, `\ncgs90-21.11(a)` creates the embedded N.C.G.S. source for
`90-21.11` and attaches `(a)` to the citation bubble as a cite-time locator, so
the source URI remains independent from the pincite.

Built-in source templates:

| Macro | CSL item data |
| --- | --- |
| `ncgs` | `itemType: "statute"`, `trigger: "ncgs"`, `jurisdiction: "us:nc"`, `container-title: "N.C.G.S."`, `after -> section` |
| `usc` | `itemType: "statute"`, `trigger: "usc"`, `jurisdiction: "us"`, `before -> volume`, `container-title: "U.S.C."`, `after -> section` |

Embedded macro sources are registered through the integration session's
embedded-item maps before preview, sort, refresh, and final field serialization.
Repeated citations to the same normalized macro source in one document therefore
reuse the same embedded identity. Deterministic macro URIs describe source
identity only and intentionally exclude later citation locators. Word
Table-of-Authorities generation canonicalizes CSL item-type aliases to Zotero
item types for category mapping. For example, CSL `legislation` maps to Zotero
`statute`, `legal_case` maps to `case`, and `chapter` maps to `bookSection`.

### Inline Macro Expansion In Word

Updated 2026-12-19

On Windows, type `\` at the start of an expression to open the Word citation
pill. Type `42 usc 1983` or `ncgs90-21.11(a)` and press Enter. Spaces remain
part of the expression. Escape or clicking away cancels. Typing a second
`\` in an empty pill inserts a literal backslash. The Cite setting
`extensions.zotero.integration.wordMacroPill` defaults to true. Turning it off
leaves the ordinary shortcut available.

Word inserts the literal token before sending `expandMacroPill`. The command
checks the master, pill, and document preferences and only initializes document
preferences for a match. Unmatched input stays literal without adding
metadata to a plain document. If Citate is busy or the caret moves, the
token stays in Word for a later retry.

To expand text already in the document, place the caret immediately after
`\ncgs90-21.11(a)` or `\42 usc 1983` and press `Ctrl+Shift+Z`. The template's
`ZoteroExpandMacrosOrCite` sends at most 8,000 characters from the start of the
current paragraph through the caret to the `expandMacros` command. If the text
does not end in an enabled macro, the command opens Add/Edit Citation normally.

Both entry points share the same bounded conversion path.

1. For the shortcut, `extractMacroInputAtCursor` takes the final
   prose-boundary `\...` expression. The pill supplies the expression directly.
2. Citate matches and builds the embedded citation item from the in-memory macro
   definitions.
3. The Windows connector atomically verifies that the exact UTF-16 token is
   still immediately before the collapsed Word selection, rejects ranges in a
   field code or result, and replaces the range with a `TEMP` citation field. A
   changed trailing range returns no field, preventing stale asynchronous
   commands from replacing other text.
4. `writeDelayedCitation` renders the one cluster without retrieving or updating
   the document's other fields. The citation remains marked for reconciliation
   on Refresh, so `Id.`, short-form, supra, and disambiguation context becomes
   final on the next full update.

The pill and its native edit control live in Word. Citate receives one
completed expression. There is no Gecko entry window or keyboard buffer.

`extensions.zotero.integration.inlineMacroCapture` defaults to `true` and is a
global master switch. `inlineMacroCapture` remains a per-document preference;
both must be enabled. Turning the global preference off disables but does not
overwrite the document value. `inlineMacroCaptureVersion: 2` performs a one-time
migration to re-enable existing documents whose values were force-disabled by
the retired pill kill switch. DocumentData must retain explicit false in
both v3 XML and v4 JSON. Dropping false from XML previously caused the next
command to interpret an opt-out as an unset preference.

Focused coverage lives in the citation-macro tests and the dummy integration
tests. The latter exercise successful delayed rendering/serialization,
unmatched fallback to Add/Edit Citation, and the stale-selection empty result
that must not open a dialog. The Windows submodule's hidden-Word harness covers
the compiled VBA transport and native atomic replacement separately; see
`docs/citate-word-for-windows-integration.md`.

## Cite-Time Form Overrides

Date: 2026-06-25

The citation dialog item-details popup includes a Citate `Form` dropdown
beside `Omit Author`. The values serialize on the citation item as
`citate-form`:

- empty/default: citeproc chooses the normal first, short, or `Id.` form.
- `full`: force that citation item to render with the full first-citation form.
- `avoid-id`: keep normal subsequent short-form behavior, but suppress the
  `Id.`/`Ibid.` position for that cite.

The override is citation-time data only. It is intentionally stored on the
embedded citation item and preserved by Word field serialization, not on the
library item.

When a single cite is added in the citation dialog, Citate opens the real
item-details popup immediately and focuses the locator field. Pressing Enter or
Tab from that auto-opened locator field closes the popup and returns focus to
the citation input, so a second Enter accepts the citation.

## Litigation Indigo Style Audit

This audit maps each CSL item type in Zotero's schema to the current
`styles/litigation-indigo.csl` behavior. The checks use The Indigo Book 2.0 from
`tmp/Indigo Book 2.0.html` as the mechanical baseline, then apply the project's
concision rules from `litigation-csl.md`.

Bibliography entries use the same full-citation content as first citations,
except that case names and authors break onto their own line where the style has
a separate author/name component. The comma that would follow the case name or
author in an inline full citation is retained immediately before that line
break. Bibliography entries do not render hereinafter definitions.

The style does not currently define square-bracketed hereinafters in first
citations. It may use a document-level `hereinafter` value as a short form after
the source has been cited, but document-level logic should decide later whether
a definition belongs in the first citation.

CSL export normalizes numeric edition labels before citation rendering. For
example, a stored `edition` value of `12th ed.` is passed to citeproc as `12` so
Litigation Indigo's edition macro emits `12th ed.` only once; descriptive values
such as `student ed.` are left unchanged.

Legal authorities:

| CSL type | First citation | Subsequent or near-note citation | Bibliography |
| --- | --- | --- | --- |
| `legal_case` | Italic case name, vendor-neutral source with no court/date tail, or reporter/archive/docket source with court/date tail. Litigation document name/number prefixes full citations, with locators attached to the document prefix. | Short case name and the matched source; reporter shorts keep the first page only when no locator is supplied. If a locator is supplied, use `at` for pages and symbols for sections/paragraphs. | Same full content, with case name on its own line and no hereinafter bracket. |
| `legislation` | Code number, code, stored subdivision, and cite-time locator if supplied. Bare stored subdivisions render as sections; stored rule subdivisions render without a prefix. No year or source tail. | Same as first citation. | Same as first citation. |
| `regulation` | Code number, code, stored subdivision, and cite-time locator if supplied. Bare stored subdivisions render as sections; stored rule subdivisions render without a prefix. No year or source tail. | Same as first citation. | Same as first citation. |
| `bill` | Title if present, bill/source details, locator, year/status tail. | Short title or source details, locator. | Same full content with no hereinafter bracket. |

Archive-position case citations use `yearAsVolume` as CSL `collection-number`,
render the stored `archive` text literally, and use `archiveLocation` as CSL
`archive_location`. The court/date tail still renders the decided year even
when that year is also the archive volume.

Important Things:

| CSL type | First citation | Subsequent or near-note citation | Bibliography |
| --- | --- | --- | --- |
| `legal_commentary` | Volume if present, small-caps publication name, and section. No title, page, author, or tail. | Same concise form. | Same content. |
| `book` | Author, small-caps title, locator, edition/editor/publisher/year tail. | Small-caps short title, locator. | Same full content with author on its own line and no hereinafter bracket. |
| `classic` | Same as `book`. | Same as `book`. | Same as `book`. |
| `standard` | Same as `book`; treated as a durable authority whose title is the Important Thing. | Same as `book`. | Same as `book`. |
| `treaty` | Signatories as authors, small-caps title, date. No treaty-source tail. | Small-caps short title. | Same full content with signatories on their own line and no hereinafter bracket. |

Normal Things In Important Things:

| CSL type | First citation | Subsequent or near-note citation | Bibliography |
| --- | --- | --- | --- |
| `article` with container title | Author, italic article title, small-caps publication title, first page and locator, tail. | Italic short title, locator. | Same full content with author on its own line and no hereinafter bracket. |
| `article-journal` | Same as `article`; follows Indigo journal mechanics using volume, abbreviated publication title, first page, locator, and year tail. | Italic short title, locator. | Same full content with author on its own line and no hereinafter bracket. |
| `article-magazine` | Author, italic article title, small-caps magazine title, page and locator, full date, URL if present. | Italic short title, locator. | Same full content with author on its own line and no hereinafter bracket. |
| `article-newspaper` | Same as `article-magazine`, using newspaper title and full date. | Italic short title, locator. | Same full content with author on its own line and no hereinafter bracket. |
| `chapter` | Author, italic chapter title, small-caps book title, edition/year tail. | Italic short chapter title, locator. | Same full content with author on its own line and no hereinafter bracket. |
| `entry-dictionary` | Author if present, italic entry title, small-caps reference title, page and locator, tail. | Italic short entry title, locator. | Same full content with author on its own line and no hereinafter bracket. |
| `entry-encyclopedia` | Same as `entry-dictionary`. | Same as `entry-dictionary`. | Same as `entry-dictionary`. |
| `gazette` with container title | Normal Thing in an Important Thing: italic title, small-caps gazette/source title, page and locator, tail. | Italic short title, locator. | Same full content with author/name line break and no hereinafter bracket. |
| `paper-conference` with container title | Author, italic paper title, small-caps proceedings title, page and locator, tail. | Italic short paper title, locator. | Same full content with author on its own line and no hereinafter bracket. |

Normal Things:

| CSL type | First citation | Subsequent or near-note citation | Bibliography |
| --- | --- | --- | --- |
| `broadcast` | Author/producer if present, italic title, locator, tail, URL if present. | Italic short title, locator. | Same full content with author on its own line and no hereinafter bracket. |
| `dataset` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `document` | Same Normal Thing form. Litigation-document specifics should be entered in the title/locator fields until a dedicated litigation-document data model exists. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `graphic` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `hearing` | Same Normal Thing form by design; hearings remain italicized, not small-capped. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `interview` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `manuscript` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `map` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `motion_picture` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `patent` | Same Normal Thing form, matching the project rule that patents are italicized Normal Things. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `personal_communication` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `post` | Author, italic post title, site/forum title, locator, date or last-visited tail, URL. | Italic short title, locator. | Same full content with author on its own line and no hereinafter bracket. |
| `post-weblog` | Same as `post`. | Same as `post`. | Same as `post`. |
| `report` | Author, italic report title. No legislative-report tail. | Italic short report title. | Same full content with author on its own line and no hereinafter bracket. |
| `software` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `song` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `speech` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `thesis` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `video` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `webpage` | Author if present, italic page title, site title, locator, date or last-visited tail, URL. | Italic short title, locator. | Same full content with author on its own line and no hereinafter bracket. |

Remaining style notes:

- `Id.` remains processor-position driven. This style renders `Id.` before any
  type-specific branch, following Indigo mechanics.
- Short book, chapter/periodical, and ordinary-source citations with a
  document-level hereinafter render that value followed by italic `supra` and
  the pinpoint (`Chosen Name, supra, at 5`). Without a hereinafter they retain
  the short-title form. Case citations retain their own short-source forms.
- Style modules are not used for this style. The legacy module files remain
  reference material only.

### Legal abbreviations

The bundled US abbreviations shorten `N.C. Constitution` to `N.C. Const.`
in citations. Litigation Indigo retains the full title in the bibliography.
Both `Mich.App.` and `Mich. App.` render as `Mich. App.` and suppress the
redundant court name. Run `node scripts/test-litigation-indigo.cjs` to check
these forms with the bundled data and no local abbreviation file.

### Imported August 2026 Style Changes

The September 16 comparison incorporated the supplied August 13
`litigation-indigo.csl` changes into the canonical style:

- Full litigation-document citations use square brackets around document
  numbers (`Complaint [12] at 5, ...`). Short forms retain the document number
  (or its name when no number exists) and its locator. That locator does not
  replace the reported case's opening page or appear again as a case pinpoint.
- Reported litigation-document citations retain the decision year; other
  document citations prefer the full filing date (`submitted`). Court and date
  parentheticals support either value being absent. Courts use CSL-M institution
  names so jurisdiction-specific institution abbreviations apply.
- Constitutional bibliography entries use the full code title in small caps;
  citation forms retain their abbreviation.
- Chapter locator symbols are `ch.` and `chs.`. Hereinafter short forms use
  `supra` as described above.

`node scripts/test-litigation-indigo.cjs` runs standalone output fixtures
against the vendored processor, canonical style, and locale without starting
Citate or Word. Its small abbreviation adapter isolates style behavior; it
does not replace application-level tests of abbreviation loading. Existing
`citeTest` expectations were updated for the changed document and hereinafter
forms.

## Schema And Extra Fields

Schema CSL date mappings may map one CSL variable to multiple Zotero date
fields. The schema utilities and item conversion paths handle array mappings
instead of treating them as invalid base-field names.

### Extra-Backed Fields

#### `Unpublished`

- Storage: `Extra` line `Unpublished: true`.
- Meaning: the legal source designates a case as unpublished.
- UI: case items show this as an `Unpublished` checkbox in the primary metadata
  layout. When unchecked, the `Unpublished` line is removed from `Extra`.
- Import: the Westlaw translator sets `Unpublished: true` when its caveat block
  contains "unpublished".
- Reason: this avoids a database/global-schema migration and keeps the value
  sync/export compatible as ordinary Zotero `Extra` text.
- Caveat: code that needs this as a boolean must read the `Extra` line
  explicitly; generic Zotero field search/sort/filter will not treat it as a
  real schema field.

#### `hasNegativeHistory`

- Storage: `Extra` line `hasNegativeHistory: true`.
- Meaning: Westlaw marks the case with red-flag citator treatment.
- UI: case items show this as a `Red flag` checkbox alongside `Unpublished` in
  the primary metadata layout. When unchecked, the `hasNegativeHistory` line is
  removed from `Extra`.
- Import: the Westlaw translator sets `hasNegativeHistory: true` when a
  KeyCite/citator flag node reports a red flag or negative history/treatment.
- Reason: this is a legal-source status flag like `Unpublished`, so it remains
  Extra-backed until a real schema field is justified.

### Real Schema Changes

- Global schema version 55 adds the existing `section` field to
  `legalCommentary`, placed immediately after `pages` in the item-pane field
  order to match the lower citation-data placement used by statute and
  regulation items.
- The item pane treats `legalCommentary` as code-like UI, not major-text UI:
  the primary metadata layout keeps volume, source/work title, and section on a
  single `Source` row above `Other fields`.

## Duplicate Handling

Citate adds an assertive auto-merge pass for duplicates that can be
identified with near-certainty. The first supported rule is Westlaw document
identity:

- The saved Westlaw item URL is normalized to the document URL ending in
  `/View/FullText.html`; query strings and hash/configuration data are stripped
  by `translators/Westlaw.js`.
- After `Zotero.Translate.ItemSaver.saveItems()` finishes saving top-level items
  and any inline attachments, `citateAutoMerge.mjs` looks for existing items
  in the same library whose `url` field points to the same Westlaw document ID
  from `/Document/{id}/View/FullText.html`.
- When a match is found, the existing item is the merge master. This keeps
  citation-relevant metadata that may have been manually corrected after the
  first import.
- Zotero's existing `mergeItems.mjs` performs the merge, so collections, tags,
  notes, relations, and child attachments are carried forward through the same
  path as the Duplicate Items merge UI.
- Connector snapshots arrive after the translated item save. If the item save
  already merged into a master item with a Westlaw snapshot for the same
  document ID, the later snapshot replaces the old snapshot. `[Citate Debug]`
  raw HTML attachments are archival and are not replaced.

Snapshot policy:

The auto-merge keeps the existing item as master but prefers the newest Westlaw
snapshot. Existing notes remain under the source item before the old snapshot is
trashed.

Old snapshot annotation items are not moved onto the replacement snapshot.
Westlaw snapshot annotations use CSS selectors such as `#wl-annotation-N`; when
a Westlaw annotation is deleted or reordered, those old selectors can point at
the wrong new highlight. The replacement snapshot's own imported annotations
are therefore authoritative.

Before old annotation items are removed, Citate compares their normalized text
to the replacement snapshot's annotations. Exact text matches are considered
preserved regardless of color. A shorter annotation is also considered preserved
when its text is contained in a longer replacement annotation, with a minimum
length guard to avoid matching tiny fragments. Any old annotation that does not
match is copied into a child note on the source item titled "Removed
annotations." Citate loads the old snapshot HTML, finds the paragraph
containing the removed annotation selector, and writes that full paragraph into
the note with the removed text highlighted using stock note-editor markup:
`<span style="background-color: #...">`.

Existing child notes remain as note items, but links inside old notes are not
rewritten to point at the new snapshot.

Likely future policy knobs:

- Choose whether to always prefer newest snapshot, keep annotated snapshots, or
  ask before replacing.
- Add configuration for additional deterministic match rules: statutes,
  regulations, Federal Register documents, treatises, and other legal sources
  with stable vendor or official IDs.
- Add preferences for match-rule enablement and snapshot retention.
- Use the Duplicate Items page to show auto-merges from the past 30 days, with
  actions to undo a merge or mark items as permanently separate.

## Workspaces

Last updated: 2026-07-21

Workspaces are matter-centric working sets layered over the real collection
tree. The model lives in `xpcom/workspaces.js` (`Zotero.Workspaces`), which is
initialized at startup after collections load; the Workspaces pane
(`containers/workspacesContainer.jsx`, `Zotero.WorkspacesPane`) and the
collection tree are views that subscribe via `Zotero.Workspaces.addObserver()`.
The collection-tree observer must reload with
`reloadPreservingSelectionSilently()`: `refresh()` suppresses selection events
until the caller restores selection, and a Workspaces model refresh should not
fire a synthetic collection selection or leave future collection clicks
suppressed.

Node types in a workspace:

- **Workspace** (root): owns a real, top-level "container" collection named
  after it — the workspace's inbox. Containers appear in the collection tree
  only under a synthetic, collapsed-by-default **Workspace Items** section
  (row type `workspaceItems`, id `WI<libraryID>`), sorted after the regular
  collections. Container names mirror the workspace name and can't be renamed,
  moved, deleted, or dragged from the tree.
- **Folder**: pure grouping, no real collection behind it (folder icon).
- **Workspace collection** (owned, `owned=1` on its ref row): a real collection
  that is always an *immediate child* of its workspace's container, regardless
  of nesting in the pane — the node tree owns hierarchy, the real tree only
  membership. Creating a subcollection under a container from the tree is
  adopted as a workspace collection; moving one out externally promotes it.
- **Reference** (link-badged icon): a pointer to a topical library collection;
  never modifies it. Duplicate refs within one workspace are rejected.

Selection: clicking a workspace/folder in the pane shows an aggregated view via
a real `CollectionTreeRow` of type `workspace` whose `getSearchObject()` builds
one joinMode-any search over all member collections (container + owned + refs +
their real descendants) — so quicksearch, tags, and the jurisdiction/item-type
filters work unchanged, and the single-slot `CollectionTreeCache` is effective.
Clicking a collection row in the pane shows that collection **in place**
(a plain `collection` row handed to `ZoteroPane.selectWorkspaceRow`); it does
not select or expand that collection in the main tree. "Show in Library" in
the context menu (refs only) is the explicit jump. `itemTree.notify()` treats
workspace rows like saved searches and re-runs the search on relevant
`item`/`collection-item` events, so aggregate views stay live.

The Workspaces pane and collection tree are mutually exclusive selectors for
the item view: selecting a workspace row silently clears the collection tree's
visual selection, without changing its expansion state. While a workspace view
is active, both `ZoteroPane.getCollectionTreeRow()` and
`getActiveCollectionTreeRow()` return the row actually shown in the item tree.
The selected-library, selected-collection, editability, and Connector save-target
paths derive from that same row. A collection row targets its real collection;
an aggregate workspace/folder row targets the workspace container (its inbox).
New Item follows the same rule.

Persistence is local to `zotero.sqlite`: `citateWorkspaceNodes` (identity,
hierarchy, type, name, order) plus `citateWorkspaceCollectionRefs`
(`collectionID`, `owned`). Writes are full rewrites of both tables inside the
same transaction as any collection changes (`commitChange()`), so notifier
observers always see a consistent model. Removing a workspace prompts to keep
its collections (they reappear as a normal collection subtree) or trash them;
referenced topical collections are never touched. The old JSON tree in the
`settings` row `citateWorkspaces`/`tree` and the `citate.workspaces` pref are
legacy import sources only. Workspaces are user-library only and do not sync;
in stock Zotero the containers just look like ordinary collections.

## Persistent Debug Files

Settings → Advanced → Debug Logging → **Write debug logs to files** controls
`extensions.zotero.debug.logToFile` (default `false`). It takes effect immediately
and persists across restarts. **Show Log Folder** reveals `<profile>/debug-logs`
(or the profile folder before any logs exist). Logs stay local; they are not
library attachments or sync data. Ordinary debug output can contain citation
text, paths, and other application data.

`xpcom/debug.js` writes timestamped UTF-8 output to `citate-debug.log`, using the
existing `debug.level` threshold (default 5). Logging to a file works independently
of the Help-menu debug viewer/storage controls. File writes are synchronous, with
no application-side queue to lose on a process crash. Each file rolls at 10 MiB,
retaining one `.1` predecessor; individual app messages are capped at 256 Ki
characters. Disabled logging creates no directory/file. File errors stop that
sink and report to the error console without aborting app startup or commands;
toggle the setting off/on to retry after correcting a filesystem problem.

The Windows Word connector follows the same setting and writes individual COM
call traces to `citate-word-native.log`; see
[the Word integration notes](citate-word-for-windows-integration.md#persistent-word-call-tracing).

Focused offline checks: `node scripts/test-debug-file-logging.cjs`. These execute
the production debug and bridge functions with file-backed XPCOM shims, covering
disabled/startup behavior, UTF-8, partial writes, toggling, rotation, failure
recovery, and preservation of native arguments/results/exceptions.

## Item Reading Pane

Citate item reading panes keep the embedded reader shell alive across
snapshot and note item changes. The first reading-pane document still uses
Zotero's cold open path, but subsequent supported selections in the same item
pane call `ReaderPreview.swapItem()` and replace only the document data, view
state, and annotations inside the existing reader instance.

Core pieces:

- `Zotero.CitatePerfLog` can write temporary diagnostics when
  `extensions.zotero.citate.perfLogPath` is set. By default, these timings use
  normal `Zotero.debug()` output only and do not create a temp log file.
- `item-reading-pane` owns one long-lived `attachment-preview` instance for the
  current parent item. The attachments and notes sections only render rows.
- `attachment-preview` uses the swap path for initialized snapshot previews and
  child-note previews. PDF, EPUB, and media behavior still use the existing
  discard/cold-open paths outside this pane.
- Note items enter the same snapshot-reader shell as virtual `srcDoc` documents.
  They render the note HTML read-only, with no annotation loading and no
  semantic Westlaw/snapshot condensation. The note body carries
  `citate-note-preview citate-semantic-snapshot`, so notes get the same
  canonical semantic snapshot styling and `--citate-note-font-size` body size
  as semantic snapshots (the note editor is unaffected).
- Zotero core owns semantic snapshot CSS in
  `chrome/content/zotero/citateSemanticSnapshot.mjs`. It is embedded into the
  saved snapshot file by `Zotero.Attachments.importFromSnapshotContent()` and
  checked at render time by `ReaderInstance._applySemanticSnapshotCSS()`. A
  current embedded copy is left in place to avoid a post-load restyle; old
  files (including branch-era `juris-lit-semantic-snapshot` saves with no
  embedded CSS) are updated in memory. See `docs/semantic-snapshots.md` for the
  schema.
- Semantic snapshots use a 15-entry, file-versioned source cache. The reader
  inserts cached controlled HTML directly into the document iframe with the
  usual base/CSP restrictions, avoiding the generic fetch -> temporary parse
  -> serialize -> iframe parse sequence. Preview CSS, width mode, and semantic
  font size are present before that iframe parse.
- Initial annotation rendering is deferred until semantic CSS, block metadata,
  and condensed-preview visibility are ready. The preview then performs one
  geometry/render pass. Preview-only readers also skip outline construction,
  dynamic-theme stylesheet inspection, sort-index repair, and eager
  read-aloud controls.
- New semantic snapshots persist a compact ordered block index and numeric
  indentation metadata. Older snapshots receive the same attributes in memory
  when opened. Condensation and annotation-gated context can therefore avoid
  repeated broad selectors and `getComputedStyle()` calls.
- Generic saved-webpage snapshots lay out at the preview width (with a 360px
  reflow floor) so pages that can reflow do; the preview scales down only by
  whatever still overflows, and re-measures when the preview host is resized.
- The reading pane fills the section allotted to it: reading-pane hosts and
  their `attachment-preview` have no padding, and the preview browser has no
  border or corner radius (no "porthole").
- Expanding a condensed snapshot's `* * *` omission marker keeps the content
  the user is presumably reading stationary: normally the block above the
  marker, but when nothing is displayed above it (marker at the top, or only
  another marker above, e.g. across subdocuments), the first visible block
  below the marker instead.
- Reading-document selection is stored per parent item in the local `settings`
  table. A valid persisted child wins; otherwise the default is the best
  semantic snapshot, then a generic snapshot, then the sole child note.
  Citate raw debug HTML attachments are listed normally but are excluded from
  automatic defaults.
- The layout menu's Item Reader toggle controls the dedicated reading pane. When
  enabled in stacked layout, the item pane remains split left/right even if the
  selected item has no readable note or snapshot, so item selection does not
  resize the whole item pane.
- In standard layout, the reading pane is hosted directly below the item title
  header and outside the metadata scroll container. Info, Abstract,
  Attachments, Notes, and the remaining sections scroll beneath it without
  moving the reader.
- The standard-layout reader/metadata divider is draggable. It stores the
  current split as `--citate-standard-reader-ratio` on `item-pane`, matching the
  stacked layout's draggable reader split.
- The Layout menu's Item Pane Sidebar toggle controls
  `extensions.zotero.citate.itemPaneSidenav.enabled`. When disabled, the
  library item pane hides the side navigation strip and layout constraints stop
  reserving its width. The sidenav SCSS explicitly maps `[hidden]` to
  `display: none` so a persisted disabled pref stays visually disabled on the
  next app startup. The library `item-pane-sidenav` instance also applies the
  pref during its own `render()` cycle, because side-navigation buttons are
  rendered by the sidebar component after the parent item pane connects.
- When a newly imported Westlaw source is merged into an existing item, the new
  snapshot becomes that parent item's persisted reading document so it replaces
  any older note or snapshot selection.
- In a reader tab's context pane, the reading pane does not embed a preview of
  the document the tab is already displaying. Instead it lists the open
  attachment's annotations (`annotation-row` elements in a scrollable
  container), sorted by position in the document (`annotationSortIndex`);
  clicking or pressing Enter/Space on a row calls
  `reader.navigate({ annotationID })` to scroll the reader to that annotation.
  The list live-updates via the item notifier and shows a "No annotations yet"
  placeholder when the attachment has none. Reading-document selection from the
  attachments list is still persisted in that context, but does not swap in a
  preview.
- The reader-tab context pane devotes 75% of its height to the annotation list
  (`--citate-standard-reader-ratio` defaults to `.75` under `context-pane`,
  vs `.45` in the library item pane). Its divider is draggable, but the ratio
  is stored inline on that tab's `item-details`, so it is per-tab and never
  persisted.
- Metadata sections (Info, Abstract, Attachments, Notes, Tags, Related, …)
  inside a tab context pane always start collapsed. Their open state is
  neither restored from nor saved to the `panes.*.open` prefs, and pref
  changes made from the library pane are ignored there (the notes deck's own
  sections are unaffected).
- The item-details stacked-pane ordering is idempotent, so reordering panes does
  not disconnect and destroy the live reading preview during ordinary item
  selection.
- Condensed semantic snapshots keep annotated blocks plus the nearest earlier
  lower-indentation blocks in the same opinion/document. This lets rules and
  list-like sources show the hierarchy path to a highlight, whether the source
  used CSS indentation or nested `ul`/`ol` structure. They also keep every
  indexed container around a retained nested block, so an annotated paragraph
  cannot be hidden by its enclosing footnote, blockquote, or list item.

Expected behavior:

- First snapshot selection may still show the normal cold-load cost.
- Snapshot-to-snapshot, snapshot-to-note, note-to-snapshot, and note-to-note
  selections should avoid reader shell setup and should show `mode=swap` in the
  performance log after the first supported document.
- Selecting a PDF, EPUB, or media attachment from the attachments list does not
  preview it in the item reading pane in V1.

The corresponding reader-submodule behavior is documented in `docs/reader.md`.

## Full Reader Tab Startup

Date: 2026-07-02

Opening a reader tab used to pay a full cold start every time: a fresh XUL
browser loading `reader.html` plus the ~4.7 MB reader webpack bundle, on every
new tab, every restored-session tab selection, and every reselect of a tab that
`Zotero_Tabs.unloadUnusedTabs()` silently unloaded. Citate removes that cost
with a preloaded reader browser plus a parallelized `_open()`:

- `Zotero.Reader.preloadBrowser(win)` parks a hidden `tab-content` container
  holding a browser with `reader.html` already loaded in the window's
  `#tabs-deck`. It is kicked off from `ZoteroPane.init()` and re-warmed (via
  `requestIdleCallback`) after each use. The container has no tab entry and no
  id, so tab selection (which resolves deck children by id) never lands on it.
- `ReaderTab` adopts the parked browser through
  `Zotero.Reader._takePreloadedBrowser()` + `_adoptPreloadedContainer()`. The
  browser element is NEVER reparented — moving a XUL browser destroys its
  docShell and reloads the content — so adoption instead moves the *tab id*
  onto the preloaded container, removes the placeholder container, and
  re-resolves `deck.selectedIndex` by id.
- A browser still mid-load is adopted anyway (`iframeWindow` null); the tab's
  normal `DOMContentLoaded` handler finishes the hookup. This makes the
  startup race with session restore safe: worst case equals today's cold path.
- `ReaderInstance._open()` starts `_getData()`, annotation loading, and
  `_getState()` (chained after `SyncedSettings.loadAll()`, which it reads)
  concurrently instead of serially. Read-aloud voice/preferences initialization
  joins that work only when Read Aloud is explicitly enabled, and the
  per-locale reader Fluent strings are cached module-wide (`getReaderFTL()`)
  instead of re-read from disk on every open.
- `contextPane.js` counts `Zotero_Tabs._tabs` instead of deck children when
  deciding "only the library tab remains", since the parked container is a
  deck child without a tab.

The startup perf log line (written when `extensions.zotero.citate.perfLogPath`
is set) now covers all reader types and reports `browser=preloaded` or
`browser=cold`, e.g.
`Zotero snapshot reader tab startup: browser=preloaded, data=…`. Opens after
the first should virtually always be `preloaded`; a `cold` open right at app
startup means the warm browser was not ready yet, which is expected.

Reader windows (`ReaderWindow`, "open in new window") still cold-load; the
preload pool only serves tabs. The inner view iframe (pdf.js viewer, EPUB,
snapshot document) still loads per document — warming pdf.js inside the parked
reader.html is possible future work in the reader submodule.

Citate keeps up to 15 reader tabs loaded simultaneously before applying the
least-recently-used unload policy. Tabs that have remained unused for 24 hours
are still eligible for time-based unloading. Read Aloud is disabled by default;
users who need it can enable it under Settings -> General -> Reader. The setting
takes effect for readers opened after the preference changes.

## Case Item Pane Layout

Case-item info pane organization lives in
`chrome/content/zotero/elements/itemBox.js`.

Keep the generic schema-driven item layout intact. Add case-specific layout as a
narrow branch so other item types and duplicate field-merge mode keep Zotero
behavior.

When grouping multiple item fields into one visible row, add the underlying
field names to the case layout's ordered/claimed field set so they do not
reappear under "Other fields." Current compound rows include court/division,
reporter volume/reporter/first page, year-as-volume/archive/archive location,
and document name/document number. The case `Document` row uses the compact
placeholders `Name` and `##`.

Style compound item-pane rows with semantic per-field classes, not positional
selectors. Positional selectors are too fragile if the row composition changes.
The reporter/archive widths should key off classes such as
`citate-compound-field-reporterVolume`,
`citate-compound-field-yearAsVolume`,
`citate-compound-field-reporter`, and
`citate-compound-field-archive`.

Each compound field measures its placeholder or current content and uses that
measurement as its own width. Compound fields do not grow to consume unused row
space, but they can shrink to a small minimum width when the pane is too narrow.

Book, book-section, legal-commentary, dictionary-entry, and encyclopedia-article
items use one compact `Edition` row for `edition` and `date`; the edition value
uses the `Ed.` placeholder and the date value uses the `Date` placeholder.

For case reporter/archive rows, keep volume and year-as-volume the same width,
reporter and archive the same width, and let first page/archive location consume
the remaining row space. The `yearAsVolume` placeholder should read `Year`, not
the schema label.

The case item pane's "Other fields" expander belongs in the left label column,
with the rule line in the value column. It should default closed when switching
items.

Item-pane styling for this work lives in `scss/elements/_infoBox.scss`; run
`npm run sass` after changing it.

## Note CSS And Legacy Highlight Conversion

Citate exposes custom note CSS through `extensions.zotero.note.css`, which is
passed from `chrome/content/zotero/xpcom/editorInstance.js` into each stock
note-editor iframe.

Legacy imported notes may contain custom highlight spans such as:

```html
<span class="highlight yellow">...</span>
```

Do not preserve those classes by patching the `note-editor` submodule. Zotero
9's stock note editor already supports the relevant highlight colors through its
normal `backgroundColor` mark. Legacy spans are converted once from Zotero core
via:

```text
Tools -> Developer -> Convert Legacy Note Highlights
```

The converter lives in `chrome/content/zotero/xpcom/data/notes.js`. It rewrites
legacy class-based highlights to ordinary note-editor background-color spans,
and leaves real annotation highlights as `span.highlight[data-annotation]`.

Westlaw `co_hl` colors should be converted into the stock palette in
`translators/Westlaw.js`; black maps to stock gray `#aaaaaa` because the stock
palette has gray but not black.

## Word Integration Core Side

`chrome/content/zotero/xpcom/integration.js` is the Citate-side integration
layer for word processors. Citate changes here are coordinated with
`app/modules/zotero-word-for-windows-integration`, documented in
`docs/citate-word-for-windows-integration.md`.

Current design:

- Small caps can be emitted as a named Word character style instead of direct
  small-caps formatting.
- The Citate Cite settings pane provides the default style name.
- Document Preferences store a per-document override.
- A blank per-document value means "do not use a style; fall back to Word
  small-caps formatting."
- URL wrapping inserts zero-width breakpoints in citation and bibliography-form
  URLs. Plain text uses literal U+200B; rich RTF text uses `{\uc0\u8203}` so
  Word does not read the UTF-8 bytes as visible `â€‹` mojibake. RTF URL chunks
  are also wrapped in `\noproof` so Word's automatic hyphenation does not split
  inside URLs. Generated Table-of-Authorities short/long RTF marks use the same
  formatter, because long marks are generated from bibliography text without
  passing through the normal field writer.
- Table of Authorities generation is document-level and opt-in.
- Category defaults are global integration settings seeded as Zotero `case` ->
  Word category 1, `statute` -> category 2, and `bookSection` -> category 5.
  CSL aliases are folded into those canonical Zotero type keys. A document can
  override those mappings, and the Authorities tab also shows cited document
  item types that do not have a seeded default.
- Authority projections are stored under document data, separate from Zotero item
  data. A cited source can be suppressed, assigned a source-level category, or
  replaced with explicit authority entries. Once explicit entries exist for a
  source, they replace the default source entry unless the default is added back
  as an explicit entry.
- Explicit authority entries carry a canonical authority key. First/long TOA
  marks are tracked by that canonical key rather than by Zotero item ID, so two
  cited sources can intentionally map to the same TOA authority without
  generating duplicate long entries.
- Custom projected entries can store source-like CSL item data plus a URI and
  are rendered through citeproc for TOA short/long text. Manual short/long text
  overrides on projected entries are converted to RTF at mark time.
- `CSL.Util.LegalSectionFormatter.expand()` supports the Authorities tab's
  reviewable Split Authorities helper for statute/regulation sources with
  plural stored source sections. It enumerates comma lists and safe
  Unicode-en-dash numeric ranges, keeps ASCII hyphens literal, and refuses
  non-enumerable or overly broad ranges.
- The Authorities tab's Insert Table of Authorities action delegates final TOA
  creation to Word's built-in Insert Table of Authorities dialog after Zotero
  has persisted document-manager changes and refreshed TA marks.
- The TOA short citation is the generated subsequent citation with no locator.
- The initial long text is the generated bibliography entry.
- TOA short citations set the citeproc citation-item position to the style's
  subsequent form directly, matching the Style Editor preview behavior. They do
  not use live document position, so adjacent case citations do not become
  `ibid`/`Id.` in Word `TA` short forms.
- `styles/litigation-indigo.csl` keeps bibliography entries free of final
  layout periods. Code-like authorities render as one line; cases and authored
  publications keep the first bibliography line as the only intentional break
  point for TOA long entries.

Small-caps-as-character-style was the Phase 3 spike because it proved whether
the integration layer could support the rest of the Word/TOA work.

### Citation Dialog Initial Collection

The citation dialog initializes its collection tree from the active main
window's selected row. Previously its private
`integration.citationDialogCollectionLastSelected` preference overrode the
main-window selection, so switching collections between citation commands could
open the popup in an unrelated collection. The private preference remains a
fallback when the main window or its selection is unavailable. Normal tree
fallbacks still enforce library restrictions and handle hidden rows. Browsing
inside the popup does not change the main window's selection.

`node scripts/test-citation-dialog-collection.cjs` exercises the production
initializer and tree fallback without launching the app. The application suite
`Citation Dialog Initial Collection` in `test/tests/citationDialogTest.js`
covers repeated openings from list/library modes, a nested collection and the
resulting items-table collection. The user runs that suite with
`test/runtests.sh -g 'Citation Dialog Initial Collection' citationDialog`.

### Citation Progress Window After Metadata Review

`Integration.displayDialog()` preserves the previous live integration window
and its type when opening a nested dialog. The metadata-change review can open
after a citation is accepted, while the original citation window remains open
to display progress. Closing the review must restore the citation window so
`execCommand()` can close it on completion or cancellation. An unloading window
only changes `currentWindow` if it still owns that reference.

Previously the review cleared the single global window reference, leaving the
accepted citation window stranded at its last progress value (often 75%) after
the document update had completed. This is a window-lifecycle defect, separate
from a native Word crash.

Run `node scripts/test-integration-dialog-lifecycle.cjs` for isolated regression
coverage. It executes the production dialog and command functions with fake
windows and a fake document; it covers ordinary completion, accepted/cancelled
reviews, repeated reviews, and the parent closing before its child. It does not
launch Citate or Word.
