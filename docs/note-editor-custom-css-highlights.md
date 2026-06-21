# Note Editor Custom CSS Highlights

## Problem

Juris-Lit exposes a custom note CSS setting at `extensions.zotero.note.css`. The setting was
being passed to note editor instances, but CSS rules targeting legacy highlight spans such as:

```css
span.highlight.yellow {
	background-color: #ffd40080;
}
```

did not visibly affect notes.

The issue was not the preference UI. The note editor parses note HTML into a ProseMirror
document. Before this fix, `<span class="highlight yellow">` was parsed as a `highlight` node
and then rendered back as `<span class="highlight">`, dropping the color class that the custom
CSS selector needed.

## Fix

The `note-editor` submodule now preserves known legacy highlight color classes:

- `yellow`
- `green`
- `blue`
- `orange`
- `red`
- `pink`
- `purple`

The class is stored as `highlight.attrs.colorClass`, emitted by the highlight node view, and
preserved by note/clipboard serialization. The custom CSS injection code also now writes to a
dedicated style element:

```html
<style id="zotero-custom-note-css"></style>
```

This avoids accidentally selecting or replacing another `head > style` node from the webpack
runtime.

## Build Notes

The source for this behavior is in the `note-editor` submodule, but Zotero runs the generated
files under `build/resource/note-editor`.

Use the repo wrapper:

```bash
node js-build/note-editor.js
```

Do not hand-edit `build/resource/note-editor`. The wrapper either downloads a prebuilt
note-editor artifact for a clean submodule commit or builds the dirty submodule locally and
copies `note-editor/build/zotero` into `build/resource/note-editor`.

This session also updated `js-build/note-editor.js` so dirty submodule changes are included in
the build signature. Without that, the wrapper can reuse stale generated files for the same
clean submodule commit hash, making `note-editor` source edits appear to have no runtime
effect.

First-time local builds may need network access for `npm ci` and for the note-editor locale
plugin to fetch pinned Zotero locale files. After dependencies and locale files are present,
the wrapper should rebuild from local files.
