# Note Editor Custom CSS and Legacy Highlights

## Current approach

Juris-Lit exposes custom note CSS through `extensions.zotero.note.css`, which is passed from
`chrome/content/zotero/xpcom/editorInstance.js` into each stock note-editor iframe.

Legacy imported notes may contain custom highlight spans such as:

```html
<span class="highlight yellow">...</span>
```

Do not preserve those classes by patching the `note-editor` submodule. Zotero 9's stock
note editor already supports the relevant highlight colors through its normal
`backgroundColor` mark. Legacy spans are converted once from Zotero core via:

Tools -> Developer -> Convert Legacy Note Highlights

The converter lives in `chrome/content/zotero/xpcom/data/notes.js`. It rewrites legacy
class-based highlights to ordinary note-editor background-color spans, and leaves real
annotation highlights as `span.highlight[data-annotation]`.

## Note editor TODO

The stock note editor currently shows some reopened built-in highlights as ad hoc color menu
items after parsing saved note HTML, because browser CSS parsing may expose stored highlight
colors as `rgb(...)` values while the toolbar palette tracks `#rrggbbaa` values. This also
happens with highlights created directly from the note-editor toolbar, so it is not part of
the legacy conversion.

At some point, normalize stock highlight color recognition inside the note editor so
`rgb(...)`, `rgba(...)`, `#rrggbb`, and `#rrggbbaa` forms for built-in highlight colors all
map to the same palette entries. This is cosmetic and not currently a priority.
