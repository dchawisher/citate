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
- License is **AGPL-3.0** (inherited from Zotero). Preserve license headers; any distributed
  build must carry corresponding source. Do not strip attribution.

### Hard rules for agents
1. Do not merge or rebase upstream Zotero. Do not run `git submodule update --remote`
   (that un-freezes pinned submodules).
2. Do not "modernize," reformat, or refactor untouched core files. Keep diffs minimal and
   localized so they stay legible against the 9.0.5 baseline.
3. Do not port Juris-M's UI code. It is XUL-era (pre-Zotero-7). The UI was rebuilt into
   custom elements + `itemTree.jsx` in Zotero 7. Reimplement against the *current* structure.
4. Before any core change, confirm we are past the Phase 1 decision (see §5). In Phase 1,
   the only writes are to test fixtures and CSL styles — not to core.
5. Keep this file visible to agents. `AGENTS.md` is project guidance and must not be added
   to `.gitignore` or otherwise hidden from future coding agents.
6. Unless the user says otherwise, commits authored by agents should use
   `David Hawisher <dchawisher@gmail.com>`.

---

## 2. Build & run

Prereqs: **Git**, **Git LFS** (`git lfs` must not error), **Node 18+**. POSIX shell assumed.
Windows builds require the upstream Windows notes page first (most devs build under WSL2 and
run the produced Windows binary). The Word-for-Windows COM connector can only be *tested* on
real Windows + Office.

```sh
# from a fresh clone of THIS repo, with submodules:
app/scripts/check_requirements      # verify toolchain; you only need the "build" reqs, not "distribution"
npm i                               # Node 18+
app/scripts/build_and_run -r        # build + launch with debug output + error console
```

- Build output (unpackaged): `app/staging/`
  - Linux: `app/staging/Zotero_linux-x86_64/zotero`
  - Windows: `app/staging/Zotero_win-x64/zotero.exe`
  - Mac: `app/staging/Zotero.app/Contents/MacOS/zotero`
- Helper script flags: `-r` rebuild · `-d` include Firefox dev tools + open Browser Toolbox ·
  `-b` skip bundled styles/translators (faster startup when not needed).
- If `npm run build` throws `ERR_OSSL_EVP_UNSUPPORTED`, set
  `NODE_OPTIONS=--openssl-legacy-provider`.
- Use a dedicated dev profile via `ZOTERO_PROFILE` so you never touch a real library.

### Windows Word connector build from WSL

The Word-for-Windows connector is a native Visual Studio project and must be built on real
Windows with Microsoft Word installed. A full Visual Studio IDE is not required; **Visual Studio
Build Tools 2022** works if it includes MSVC v143, a Windows SDK, and the x86/x64 MFC component.

For local WSL development, it is acceptable to create an ignored helper under `tmp/`, for example:

```sh
./tmp/build-winword-integration.sh            # Release x64
./tmp/build-winword-integration.sh Release Win32
./tmp/build-winword-integration.sh Debug x64
```

That helper should call Windows `cmd.exe`, use `vswhere.exe` to locate Build Tools, call
`VsDevCmd.bat`, and run `msbuild` on
`app/modules/zotero-word-for-windows-integration/build/zoteroWinWordIntegration/zoteroWinWordIntegration.sln`.
Keep such helpers in `tmp/` so they stay local and gitignored.

**Always confirm a clean 9.0.5 baseline builds and launches before making changes**, so any
breakage is attributable to our diff and not the environment.

### Tests
- The bundled suite uses **mocha + chai** (`test/`, submodules `test/resource/{mocha,chai}`).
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

### Phase 1 — Validate styles **(CURRENT)**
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

### Phase 2 — Juris-M backend
- Implement the Phase 1 decision (swap `citeproc.js`, or add the normalization hook).
- Wire and expose the `getAbbreviation` hook in `cite.js`.
- Port the abbreviation filter UI and load the abbreviation data.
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

## 6. Submodules & the "no rebase" freeze

- Submodules are pinned to the commits recorded in the `9.0.5` tree. **Do not** run
  `git submodule update --remote` — that pulls moving `master` tips and breaks the freeze.
  Use `git submodule update --init --recursive` (records, not tips).
- For a submodule we *modify* (e.g. `zotero-word-for-windows-integration`): fork it, change its
  URL in `.gitmodules` to our fork, `git submodule sync`, commit the new gitlink. Until we
  modify a submodule, leave it pointing at upstream `zotero/*`.

---

## 7. Gotchas
- Git LFS is required; our private mirror needs LFS too (watch GitHub's LFS quota).
- Word/TOA is the riskiest work — see Phase 3 sequencing note.
- Keep every citation-output change backed by a fixture; small caps and suppression are easy
  to regress silently.
- Don't register this build as the system `zotero://` handler or default file handler on a
  machine that also runs real Zotero.
