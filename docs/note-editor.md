# Note Editor Submodule

This file records Citate notes for the `note-editor` submodule and the
boundary between stock note-editor behavior and Citate core changes.

## Submodule Policy

- `note-editor` points at `https://github.com/dchawisher/citate-note-editor.git`.
- The parent repo pins the exact note-editor commit as a gitlink.
- Do not run `git submodule update --remote`; work from the pinned commit unless
  the user asks to move it.
- Commit and push note-editor changes in the submodule before committing the
  parent repo gitlink.

## Build Pipeline

`note-editor` is staged into `build/resource/note-editor` by
`js-build/note-editor.js`. Do not hand-edit the generated runtime files.

For a clean commit from the upstream `zotero/note-editor` repository,
`js-build/note-editor.js` may download a prebuilt zip keyed by the submodule
commit hash. The Citate fork and dirty checkouts build locally and copy
`note-editor/build/zotero` into `build/resource/note-editor`, because fork-only
commit hashes do not have upstream prebuilt bundles.

Local dirty submodule changes must affect the note-editor build signature.
Otherwise the builder can reuse stale generated files for the same clean commit
hash and make source changes appear ineffective.

The note-editor webpack build may need network access the first time it runs:
`npm ci` fetches dependencies, and the Zotero locale plugin fetches locale
`.ftl` files from the pinned Zotero commit. After dependencies and locales are
present, rebuilds should generally work from local files.

## Current Citate Boundary

Custom note CSS is a core Zotero change, not an active note-editor submodule
patch:

- The preference is `extensions.zotero.note.css`.
- Core sends the style payload from
  `chrome/content/zotero/xpcom/editorInstance.js` into each note-editor iframe.
- Zotero 9's stock note editor already accepts the relevant style payload.

Legacy/custom note HTML may contain spans such as:

```html
<span class="highlight yellow">...</span>
```

Do not preserve those classes by patching the `note-editor` submodule. The core
converter rewrites them once through:

```text
Tools -> Developer -> Convert Legacy Note Highlights
```

The converter lives in `chrome/content/zotero/xpcom/data/notes.js`. It rewrites
legacy class-based highlights to ordinary note-editor background-color spans and
leaves real PDF annotation highlights as `span.highlight[data-annotation]`.

Do not reintroduce the old note-editor schema/node-view patch that preserved the
legacy classes.

## Remaining Note-Editor TODO

The stock note editor currently shows some reopened built-in highlights as ad
hoc color menu items after parsing saved note HTML, because browser CSS parsing
may expose stored highlight colors as `rgb(...)` values while the toolbar
palette tracks `#rrggbbaa` values. This also happens with highlights created
directly from the note-editor toolbar, so it is not part of the legacy
conversion.

At some point, normalize stock highlight color recognition inside the note
editor so `rgb(...)`, `rgba(...)`, `#rrggbb`, and `#rrggbbaa` forms for built-in
highlight colors all map to the same palette entries. This is cosmetic and not
currently a priority.

## Publish Checklist

For note-editor source changes:

```sh
git -C note-editor status --short --branch
git -C note-editor add <paths>
git -C note-editor commit -m "Describe note-editor change"
git -C note-editor push
git -C note-editor ls-remote origin refs/heads/master
```

Then commit the parent repo gitlink and any core build/docs changes:

```sh
git status --short
git add note-editor js-build/note-editor.js docs/note-editor.md docs/core.md
git commit -m "Update note editor integration"
git push origin main
git ls-remote origin refs/heads/main
```

Adjust staged paths to the actual change. The important invariant is that the
submodule commit exists on its remote before the parent repo records that
gitlink.
