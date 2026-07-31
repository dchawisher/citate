# AGENTS.md — Citate

> Working name: **Citate**. A US-litigation-focused fork of **Zotero 9.0.5**.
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

We have a ./tmp/rebuild-and-run-win-zotero.sh builder/runner that rebuilds both Zotero and the WinWord DLL.

### Note editor submodule builds
- `note-editor` is a submodule whose runtime files are staged into
  `build/resource/note-editor` by `js-build/note-editor.js`. Do not hand-edit the generated
  runtime files.
- For a clean commit from upstream `zotero/note-editor`, `js-build/note-editor.js` may download
  a prebuilt zip keyed by the submodule commit hash. The Citate fork and dirty checkouts must
  build locally and copy `note-editor/build/zotero` into `build/resource/note-editor`.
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
- Clean commits from upstream `zotero/reader` may use a prebuilt bundle. The Citate fork and
  dirty checkouts must build locally because fork-only commit hashes have no upstream bundle.
- Local dirty submodule changes must affect the reader build signature. Otherwise the builder
  can reuse a prebuilt bundle for the clean submodule commit and make source changes appear
  ineffective.
- The reader webpack build may need network access the first time it runs: `npm ci` fetches
  dependencies before `npm run build:zotero` produces `reader/build/zotero`.

### Translator submodule development
- `translators` is intentionally pointed at `https://github.com/dchawisher/citate-translators.git`,
  not upstream Zotero, because Citate carries legal-source translators that are not meant
  for upstream PRs.
- Work on translators inside a branch in the submodule, then commit the resulting gitlink in
  the parent repo. Do not run `git submodule update --remote`; this submodule is still pinned
  by the parent repo.
- Westlaw translator testing uses a WSL-to-Windows browser loop. See
  `docs/translators.md` and `scripts/start-translator-dev-server.sh`.
- When debugging a Westlaw import issue, look first for the Citate database item for the
  citation in question and its attached `[Citate Debug] Raw Page HTML` sidecar. If either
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
- **Agents must never run `test/runtests.sh` or otherwise launch the app.** It stages and boots
  the full app and is display-bound; from WSL/sandboxed sessions it stalls at graphics init and
  wastes time. Write or update the tests, then tell the user the focused command to run — the
  user runs all app-launching tests themselves.
- Add fixtures/tests for our additions (abbreviation behavior, field suppression, schema
  migration). Every change to citation output should have a fixture proving the rendered
  string.

---

## 3. Repo map

**Citation engine**
- `chrome/content/zotero/xpcom/citeproc.js` — **vendored citeproc-js** (a single file, not a
  submodule). This is the swap target if we adopt Juris-M's CSL-M build. Treat any swap as one
  contained, well-documented vendor replacement; record the source commit/version.
- `chrome/content/zotero/xpcom/cite.js` — Zotero's wrapper around the processor (where the
  engine is instantiated and fed item data; the `getAbbreviation` hook is wired/unwired here).

**Word integration**
- `chrome/content/zotero/xpcom/integration.js` — Citate-side logic that translates citeproc
  output spans (italic/bold/small-caps/super/subscript) into Word formatting. Small-caps work
  starts here: emit a named character **Style** instead of direct character formatting. It also
  computes Citate Table-of-Authorities marks for eligible Word citations.
- `app/modules/zotero-word-for-windows-integration` — **submodule**: the `.dotm` template and
  COM connector. Table-of-Authorities support (emitting `TA` field markers) and any
  template/Style-definition changes live here. See
  `docs/citate-word-for-windows-integration.md`.

**UI**
- `chrome/content/zotero/itemTree.jsx` — the items table. Case-name display change and the
  jurisdiction column live here.
- `chrome/content/zotero/elements/itemDetails.js` — the item pane container. The
  "single attached note → show editor in content pane by default" behavior is decided here.
- `chrome/content/zotero/elements/notesBox.js` — notes UI building block.

**Schema**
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

## 4. Citate change docs

Detailed records of Citate changes from stock Zotero live in `docs/`.
Keep new implementation notes in the file for the component that changed:

- `docs/core.md` — in-tree Zotero core changes, including citation processing,
  schema-adjacent fields, duplicate handling, item-pane layout, note conversion,
  snapshot reading-pane behavior, and Citate-side Word integration.
- `docs/translators.md` — the `translators` submodule, including Westlaw import,
  semantic snapshots, connector debugging, fixtures, and submodule publish order.
- `docs/reader.md` — the `reader` submodule and the persistent snapshot reload
  support used by the item reading pane.
- `docs/note-editor.md` — the `note-editor` submodule, its build pipeline, and
  the boundary between stock note-editor behavior and Citate core conversion.
- `docs/citate-word-for-windows-integration.md` — the Windows Word integration
  submodule, including small-caps character styles and Table of Authorities work.

---

## 5. Submodules & the "no rebase" freeze

- Submodules are pinned to the commits recorded in the `9.0.5` tree. **Do not** run
  `git submodule update --remote` — that pulls moving `master` tips and breaks the freeze.
  Use `git submodule update --init --recursive` (records, not tips).
- For a submodule we *modify* (e.g. `zotero-word-for-windows-integration`): fork it, change its
  URL in `.gitmodules` to our fork, `git submodule sync`, commit the new gitlink. Until we
  modify a submodule, leave it pointing at upstream `zotero/*`.
- The `translators` submodule has already been forked for Citate work and should remain on
  `dchawisher/citate-translators` unless the user explicitly chooses another writable fork.

---

## 6. Gotchas
- Git LFS is required; our private mirror needs LFS too (watch GitHub's LFS quota).
- Keep every citation-output change backed by a fixture; small caps and suppression are easy
  to regress silently.
- Codex can push to GitHub from this repo via `gh`/HTTPS when network approval is available;
  do not fall back to manual user-push instructions unless a real push attempt fails.
