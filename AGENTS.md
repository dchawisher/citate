# AGENTS.md — Juris-Lit

> Working name: **Juris-Lit**. A US-litigation-focused fork of **Zotero 9.0.5**.
> This file is the operating contract for any coding agent (Claude Code, Cursor, etc.)
> working in this repo. Read it fully before touching anything.

---

## 1. What this project is — and is NOT

- This is a **hard fork of Zotero, frozen at the `9.0.5` release tag.** Our changes live
  **in-tree**, as direct modifications to Zotero core. This is deliberate: a plugin cannot
  reach the two things we most need to change (the citation processor and the Word
  integration), so we fork instead.
- **We do NOT track upstream Zotero.** We do not rebase, merge, or pull from `zotero/zotero`
  on a schedule. When Zotero 10/11/… ship, that is not an event for this repo. The only
  reason to ever touch upstream is to *cherry-pick a specific security fix* on request —
  never a blanket merge.
- **Scope is US legal citation only.** We do not really need any jurisdiction but the US, nor do we need
  multilingual per-field variants, or the non-US style machinery. We are ignoring
  ~80% of what Juris-M added. Do not reintroduce that surface area "for completeness."

### Hard rules for agents
1. Do not merge or rebase upstream Zotero. Do not run `git submodule update --remote`
   (that un-freezes pinned submodules).
2. Do not "modernize," reformat, or refactor untouched core files. Keep diffs minimal and
   localized so they stay legible against the 9.0.5 baseline.
3. Do not port Juris-M's UI code. It is XUL-era (pre-Zotero-7). The UI was rebuilt into
   custom elements + `itemTree.jsx` in Zotero 7. Reimplement against the *current* structure.
4. Keep this file visible to agents. `AGENTS.md` is project guidance and must not be added
   to `.gitignore` or otherwise hidden from future coding agents.
5. Unless the user says otherwise, commits authored by agents should use
   `David Hawisher <dchawisher@gmail.com>`.
6. Guiding principle: Zotero works and is good code. We should never add kludges. We should be cautious before changing the basic Zotero architecture. E.g. we should be very reluctant to introduce a new step that has to run successfully before the app can run. We should be very reluctant to add new background tasks that run automatically. Etc.
7. Before starting a new feature or workflow, look for relevant notes in `docs/` and follow
   them. If the work uncovers a non-obvious repo workflow, update the relevant doc so future
   agents do not have to rediscover it.

---

## 2. Build & run

We have a ./tmp/rebuild-and-run-win-zotero.sh builder/runner that rebuilds both Zotero and the WinWord DLL

**Always confirm a clean 9.0.5 baseline builds and launches before making changes**, so any
breakage is attributable to our diff and not the environment.

### Note editor submodule builds
- `note-editor` is a submodule whose runtime files are staged into
  `build/resource/note-editor` by `js-build/note-editor.js`. Do not hand-edit the generated
  runtime files.
- For a clean submodule commit, `js-build/note-editor.js` downloads a prebuilt zip keyed by
  the submodule commit hash. For a dirty submodule, it must build locally and copy
  `note-editor/build/zotero` into `build/resource/note-editor`.
- Local dirty submodule changes must affect the note-editor build signature. Otherwise the
  builder can reuse stale generated files for the same clean commit hash and make source
  changes appear ineffective.
- The note-editor webpack build may need network access the first time it runs: `npm ci`
  fetches dependencies, and the Zotero locale plugin fetches locale `.ftl` files from the
  pinned Zotero commit. After dependencies and locales are present, rebuilds should generally
  work from local files.

### Reader submodule builds
- `reader` is a submodule whose runtime files are staged into `build/resource/reader` by
  `js-build/reader.js`. Do not hand-edit the generated runtime files.
- Local dirty submodule changes must affect the reader build signature. Otherwise the builder
  can reuse a prebuilt bundle for the clean submodule commit and make source changes appear
  ineffective.
- The reader webpack build may need network access the first time it runs: `npm ci` fetches
  dependencies before `npm run build:zotero` produces `reader/build/zotero`.

### Translator submodule development
- `translators` is intentionally pointed at `https://github.com/dchawisher/translators.git`,
  not upstream Zotero, because Juris-Lit carries legal-source translators that are not meant
  for upstream PRs.
- Work on translators inside a branch in the submodule, then commit the resulting gitlink in
  the parent repo. Do not run `git submodule update --remote`; this submodule is still pinned
  by the parent repo.
- Westlaw translator testing uses a WSL-to-Windows browser loop. See
  `docs/translators.md`, `docs/westlaw-translator-workflow.md`, and
  `scripts/start-translator-dev-server.sh`.
- When debugging a Westlaw import issue, look first for the Zotero database item for the
  citation in question and its attached `[Juris-Lit Debug] Raw Page HTML` sidecar. If either
  cannot be found or does not exist, ask the user for the item and debug HTML attachment.

### Tests
- The bundled suite uses **mocha + chai** (`test/`, submodules `test/resource/{mocha,chai}`).
- Default to a leaner verification pass than a coding agent might otherwise choose: run the
  focused tests/build steps that cover the changed surface, and avoid broad suites unless the
  change is cross-cutting, high-risk, or the user asks for them.
- In Codex sandboxed sessions, test less rather than more. Prefer checks that are known to run
  inside the sandbox, such as syntax checks, schema validation, type-level checks, lint for the
  touched surface, and diff checks. Do not try GUI/browser/full-app harnesses or display-bound
  tests from the sandbox unless the user explicitly asks for them or the environment is already
  known to support them.
- Add fixtures/tests for our additions (abbreviation behavior, field suppression, schema
  migration). Every change to citation output should have a fixture proving the rendered
  string.

---

## 3. Repo map (paths verified against the `9.0.5` tag)

**Citation engine (Phase 1–2)**
- `chrome/content/zotero/xpcom/citeproc.js` — **vendored citeproc-js** (a single file, not a
  submodule). This is the swap target if we adopt Juris-M's CSL-M build. Treat any swap as one
  contained, well-documented vendor replacement; record the source commit/version.
- `chrome/content/zotero/xpcom/cite.js` — Zotero's wrapper around the processor (where the
  engine is instantiated and fed item data; the `getAbbreviation` hook is wired/unwired here).

**Word integration (Phase 3 — highest risk)**
- `chrome/content/zotero/xpcom/integration.js` — Zotero-side logic that translates citeproc
  output spans (italic/bold/small-caps/super/subscript) into Word formatting. Small-caps work
  starts here: emit a named character **Style** instead of direct character formatting. It also
  computes Juris-Lit Table-of-Authorities marks for eligible Word citations.
- `app/modules/zotero-word-for-windows-integration` — **submodule**: the `.dotm` template and
  COM connector. Table-of-Authorities support (emitting `TA` field markers) and any
  template/Style-definition changes live here. Requires forking this submodule (see §6).

**UI (Phase 3)**
- `chrome/content/zotero/itemTree.jsx` — the items table. Case-name display change and the
  jurisdiction column live here.
- `chrome/content/zotero/elements/itemDetails.js` — the item pane container. The
  "single attached note → show editor in content pane by default" behavior is decided here.
- `chrome/content/zotero/elements/notesBox.js` — notes UI building block.

**Schema (Phase 3 — jurisdiction field)**
- `resource/schema/userdata.sql` — SQLite DDL + migration steps for the local database. A real
  jurisdiction field means an `ALTER TABLE` + migration here.
- `resource/schema/global` — **submodule** (`zotero/zotero-schema`): defines item types,
  fields, and CSL variable mappings. A genuine new field/type is declared here.
- Schema-loading JS lives under `chrome/content/zotero/xpcom/` — locate with
  `grep -rn "schema" chrome/content/zotero/xpcom/` rather than assuming a filename; the
  loader/migration runner is what reconciles `userdata.sql` with the global schema.

> **Sync caveat for schema changes:** custom fields/types do **not** round-trip through
> zotero.org sync — the server rejects unknown fields. For a frozen personal fork this is
> usually acceptable, but decide per-feature: store in the **Extra** field (syncs cleanly, no
> schema change) vs. a **real schema field** (proper column + filter, but won't sync to
> zotero.org). For the jurisdiction filter, a real field is reasonable *if* you accept the
> sync limitation; otherwise read jurisdiction from Extra.

---

## 4. Reuse vs. rebuild

**Reuse from Juris-M (data + processor — license-clean):**
- Abbreviation lists / Legal Resource Registry data (MIT / CC0). Record provenance + license
  in `THIRD_PARTY/`.
- The CSL-M build of citeproc-js, *if* Phase 1 says we need extended conditionals.
- Any salvageable Bluebook CSL style work.

**Rebuild fresh (do not port):**
- All UI (Phase 3). Juris-M's is XUL-era and will not transplant onto Zotero 9.

---

## 5. Roadmap & current phase

Tackle strictly in this order. Do not start a later phase before the prior one's decision is
recorded.

### Phase 1 — Validate styles **(COMPLETED)**
Goal: prove the required Bluebook output is achievable, and decide the citeproc strategy.
No core code changes — only test items and CSL styles.
- Build representative test items (e.g., NC cases, federal cases, statutes, regs).
- Confirm two things specifically:
  1. **Abbreviation** of courts/reporters/periodicals to Bluebook form is reachable via
     citeproc's `getAbbreviation` hook (stock citeproc *has* the hook; Zotero just doesn't
     wire/expose it).
  2. **Conditional field suppression**: when the reporter self-identifies the jurisdiction
     (e.g. reporter = `N.C.`), the court/state tail is dropped. Standard CSL cannot test a
     variable's *string value*, so determine whether this needs:
     - (a) the **CSL-M** citeproc build (extended conditionals) — verify the exact conditional
       you need is expressible there before committing; or
     - (b) **stock citeproc + a normalization hook** in `cite.js` that blanks the redundant
       field before formatting, letting an ordinary CSL style omit the now-empty field.
- **Deliverable of Phase 1:** a written decision — CSL-M swap (a) vs. normalization hook (b).
  This choice drives Phase 2.

### Phase 2 — Juris-M backend **(CURRENT / VERIFYING)**
- Implement the Phase 1 decision (swap `citeproc.js`, or add the normalization hook).
- Wire and expose the `getAbbreviation` hook in `cite.js`.
- Port the abbreviation filter UI and load the abbreviation data.
- Treat hereinafter definitions as a document-level feature, not a style-level
  default. The CSL may render an explicitly supplied `hereinafter`, but future
  document preferences should decide when such definitions are generated.
- Tests: fixtures proving abbreviated + suppressed output for the representative items.

### Phase 3 — UI + Word integration
- Single-note → content-pane default (`itemDetails.js` / `notesBox.js`).
- Jurisdiction filter + case-name table rendering (`itemTree.jsx`; field per §3 sync caveat).
- Word small caps as a configurable character **Style** (`integration.js`, then the
  windows-integration submodule). The Zotero Cite settings pane provides the default style
  name, and Document Preferences store a per-document override. A blank per-document value means
  "do not use a style; fall back to Word small-caps formatting."
- Tables of Authorities (`integration.js`, then `zotero-word-for-windows-integration`):
  mark cases as Word category 1 and book sections as Word category 5 when the document-level
  "Generate table of authorities entries" preference is enabled. The TOA short citation is the
  generated subsequent citation with no locator; the initial long text is the generated
  bibliography entry. V1 is opt-in from Document Preferences so a future "Add Table of
  Authorities" command can toggle the same document-level preference.
- **Sequencing note:** prototype the small-caps-as-character-Style change *first* in Phase 3,
  as a spike, to confirm the integration layer bends the way we need before building the rest.
  This is the project's main schedule risk.

---

## 6. Major session log

This section is intentionally high-level. Keep detailed implementation notes in code,
commit messages, tests, or issue/PR text; use this log to orient future agents quickly.

### Phase 1/2 citation engine decision
- The project moved forward with the Juris-M/CSL-M citeproc path rather than a narrow
  stock-CSL data-normalization hook. The active citation work assumes CSL-M legal modules,
  citeproc abbreviation quash markers such as `!authority>>>`, and Juris-M-compatible
  abbreviation data.
- `chrome/content/zotero/xpcom/citeproc.js` should be treated as the legal-citation processor
  surface. Avoid replacing or refactoring it unless a specific processor bug requires it.

### Phase 2 abbreviation and style-module work
- `chrome/content/zotero/xpcom/cite.js` now wires Juris-M-compatible legal abbreviations into
  citeproc. It loads bundled Juris-M abbreviation JSON, local Juris-Lit abbreviation JSON, and
  imported Juris-M abbreviation data.
- The abbreviation importer understands Juris-M `abbrevs-filter.sqlite` by joining the
  `abbreviations`, `list`, `jurisdiction`, `category`, and `strings` tables. The important
  data is not just raw string pairs: the joined list, jurisdiction, and category determine how
  citeproc can use each pair.
- Citation rendering now preloads relevant abbreviation entries before citeproc renders a
  cluster, following the Juris-M Abbrevs Filter architecture. This is what lets reporter
  abbreviations with markers such as `!authority>>>N.C.` suppress later court/authority output.
- `style-modules` is now a Zotero data-directory subdirectory, sibling to `styles`, and
  `cite.js` exposes a `retrieveStyleModule(jurisdiction, preference)` hook for CSL-M legal
  style modules.
- The Style Editor has an `Abbreviations...` entry point that opens a rebuilt Zotero-9-era
  abbreviation UI. Do not port Juris-M's old XUL UI directly; keep the UI native to this fork.

### Phase 2 schema/date mapping fixes
- Schema CSL date mappings may map one CSL variable to multiple Zotero date fields. The
  schema utilities and item conversion paths now handle array mappings instead of treating
  them as invalid base-field names.

### Phase 3 case item pane layout work
- Case-item info pane organization lives in `chrome/content/zotero/elements/itemBox.js`.
  Keep the generic schema-driven item layout intact; add case-specific layout as a narrow
  branch so other item types and duplicate field-merge mode keep Zotero behavior.
- When grouping multiple item fields into one visible row, add the underlying field names to
  the case layout's ordered/claimed field set so they do not reappear under "Other fields."
  Current compound rows include court/division, reporter volume/reporter/first page,
  year-as-volume/archive/archive location, and document name/document number.
- Style compound item-pane rows with semantic per-field classes, not positional selectors.
  Positional selectors are too fragile if the row composition changes. The reporter/archive
  widths should key off classes such as `juris-lit-compound-field-reporterVolume`,
  `juris-lit-compound-field-yearAsVolume`, `juris-lit-compound-field-reporter`, and
  `juris-lit-compound-field-archive`.
- For case reporter/archive rows, keep volume and year-as-volume the same width, reporter and
  archive the same width, and let first page/archive location consume the remaining row space.
  The `yearAsVolume` placeholder should read `Year`, not the schema label.
- The case item pane's "Other fields" expander belongs in the left label column, with the rule
  line in the value column. It should default closed when switching items.
- Item-pane styling for this work lives in `scss/elements/_infoBox.scss`; run `npm run sass`
  after changing it.

### Note editor custom CSS and legacy highlight conversion
- Custom note CSS is stored in `extensions.zotero.note.css` and sent into the note-editor
  iframe from `chrome/content/zotero/xpcom/editorInstance.js`.
- The stock Zotero 9 note-editor already accepts the style payload from the host app. Do not
  fork or patch the `note-editor` submodule for custom CSS unless a new, specific need is
  identified.
- Legacy/custom note HTML may contain spans such as
  `<span class="highlight yellow">`, `red`, `green`, `blue`, `purple`, `pink`, or `orange`.
  Convert those once through Tools -> Developer -> Convert Legacy Note Highlights. The
  converter rewrites them to stock Zotero note-editor background-color spans and leaves real
  PDF annotation highlights as stock `span.highlight[data-annotation]` nodes. Do not
  reintroduce the old note-editor schema/node-view patch that preserved the legacy classes.

---

## 7. Submodules & the "no rebase" freeze

- Submodules are pinned to the commits recorded in the `9.0.5` tree. **Do not** run
  `git submodule update --remote` — that pulls moving `master` tips and breaks the freeze.
  Use `git submodule update --init --recursive` (records, not tips).
- For a submodule we *modify* (e.g. `zotero-word-for-windows-integration`): fork it, change its
  URL in `.gitmodules` to our fork, `git submodule sync`, commit the new gitlink. Until we
  modify a submodule, leave it pointing at upstream `zotero/*`.
- The `translators` submodule has already been forked for Juris-Lit work and should remain on
  `dchawisher/translators` unless the user explicitly chooses another writable fork.

---

## 8. Gotchas
- Git LFS is required; our private mirror needs LFS too (watch GitHub's LFS quota).
- Word/TOA is the riskiest work — see Phase 3 sequencing note.
- Keep every citation-output change backed by a fixture; small caps and suppression are easy
  to regress silently.
- Don't register this build as the system `zotero://` handler or default file handler on a
  machine that also runs real Zotero.
- Codex can push to GitHub from this repo via `gh`/HTTPS when network approval is available;
  do not fall back to manual user-push instructions unless a real push attempt fails.
