# Windows Word Integration Submodule

This file records Juris-Lit changes involving
`app/modules/zotero-word-for-windows-integration`.

## Submodule Policy

- `app/modules/zotero-word-for-windows-integration` points at
  `https://github.com/dchawisher/zotero-word-for-windows-integration.git`.
- The fork's default branch is `main`.
- The parent repo pins the exact Windows integration commit as a gitlink.
- Do not run `git submodule update --remote`; work from the pinned commit unless
  the user asks to move it.
- Commit and push Windows integration changes in the submodule before committing
  the parent repo gitlink.

## Build Pipeline

The repo has a builder/runner that rebuilds both Zotero and the WinWord DLL:

```sh
./tmp/rebuild-and-run-win-zotero.sh
```

Do not hand-edit generated binaries. Source/template changes should be made in
the Windows integration submodule, then rebuilt through the normal pipeline.

## Small Caps Character Style

Juris-Lit changes Word small-caps handling so the Zotero integration can emit a
named Word character style instead of direct small-caps formatting.

Core side:

- `chrome/content/zotero/xpcom/integration.js` translates citeproc output spans
  into word-processor formatting.
- The Zotero Cite settings pane provides the default small-caps style name.
- Document Preferences store a per-document override.
- A blank per-document value means "do not use a style; fall back to Word
  small-caps formatting."

Windows submodule side:

- The Word template/connector must understand the style-based small-caps request.
- Template style definitions live here, not in core Zotero.
- The first Phase 3 spike proved this integration path before the rest of the
  Word/TOA work was built.

## Table Of Authorities

Juris-Lit adds opt-in Word Table of Authorities support for eligible citations.

Core side:

- `chrome/content/zotero/xpcom/integration.js` computes Juris-Lit
  Table-of-Authorities marks for eligible Word citations.
- The feature is controlled by a document-level "Generate table of authorities
  entries" preference.
- Cases are marked as Word category 1.
- Book sections are marked as Word category 5.
- The TOA short citation is the generated subsequent citation with no locator.
- The initial long text is the generated bibliography entry.

Windows submodule side:

- Emitting actual Word `TA` field markers happens in this submodule.
- Any `.dotm` template support or Word-side field wiring belongs here.
- V1 is opt-in from Document Preferences so a future "Add Table of Authorities"
  command can toggle the same document-level preference.

## Current Commit Shape

The fork currently contains the Juris-Lit Word work followed by several binary
rebuild commits:

- `Apply Caps style to Word small caps`
- `Add Word table of authorities marks`
- `Add TOA marks and configurable small caps style`
- later `Rebuild Windows Word integration binary` commits

The current parent-pinned submodule commit is on the fork's `main` branch.

## Publish Checklist

For Windows integration changes:

```sh
git -C app/modules/zotero-word-for-windows-integration status --short --branch
git -C app/modules/zotero-word-for-windows-integration add <paths>
git -C app/modules/zotero-word-for-windows-integration commit -m "Describe Word integration change"
git -C app/modules/zotero-word-for-windows-integration push origin main
git -C app/modules/zotero-word-for-windows-integration ls-remote origin refs/heads/main
```

Then commit the parent repo gitlink and any core/docs changes:

```sh
git status --short
git add app/modules/zotero-word-for-windows-integration docs/zotero-word-for-windows-integration.md docs/core.md
git commit -m "Update Windows Word integration"
git push origin main
git ls-remote origin refs/heads/main
```

Adjust staged paths to the actual change. The important invariant is that the
submodule commit exists on its remote before the parent repo records that
gitlink.
