# Sublocators

Branch note: this design note was drafted on `citate-sublocators` and copied
back to `main` so the sublocator work remains visible from the primary branch.
Updated 2026-07-02 to match the shipped implementation (structured locator
schema v2).

We need a cleaner way to represent locators that contain subordinate locators.
The immediate legal-citation problem is a stored source subdivision such as
`art. I, sec. 5`, where a flat formatter mostly recognizes the leading label
and can lose the later `sec.` label. A related ordinary-citation problem is
`p. 10 n.1`: the note belongs to page `10`, not to the whole locator. Our
`(c)`-style code pincites are also effectively sublocators attached to an
already-stored section value.

We considered flattening these into a single token stream or pre-rendering
later labels into the number value, but both feel wrong. A flat stream loses
the fact that `n.1` belongs to page `10`. Pre-rendering labels and punctuation
inside citeproc would make styles unable to choose whether the output should
be `art. I, sec. 5`, `art. I sec. 5`, or something like `art. I, § 5`.

## Implemented model (v2)

The implementation is an internal locator tree stored on the citation item as
`citate-locators` (`version: 2`), with `label`/`locator` maintained as a
legacy projection for compatibility:

```js
{
  version: 2,
  raw: "10 n.1",
  groups: [
    {
      label: "page",
      labelSource: "inferred",
      entries: [
        {
          value: "10",
          sublocators: [
            { label: "note", labelSource: "explicit", entries: [{ value: "1" }] }
          ]
        }
      ]
    }
  ]
}
```

Range endpoints are first-class `end` objects rather than flattened strings.
A simple range (`pp. 10 to 12`) is `{ value: "10", end: { value: "12" } }`.
A compound range whose endpoints carry their own sublocators
(`112:8to113:19`, page 112 line 8 through page 113 line 19) is:

```js
{
  value: "112",
  sublocators: [{ label: "line", entries: [{ value: "8" }] }],
  end: {
    value: "113",
    sublocators: [{ label: "line", entries: [{ value: "19" }] }]
  }
}
```

v1 data (which expressed ranges as `endValue` on the entry and compound
endpoints as an `endParentValue` stored on the sublocator entry) is upgraded
on read — by the parser's normalization for dialog editing, and by citeproc's
flattening for rendering — so locators stored in existing documents render
unchanged. Data with a `version` greater than 2 is not interpreted; readers
fall back to the legacy `label`/`locator` projection.

Legal examples use the same shape. `§ 160A-11` is a string-valued section
entry, not a numeric value. `art. I, sec. 5` is an article entry with a
section sublocator. A cite-time `(c)` attached to a stored code section is an
unlabeled suffix sublocator.

## Comma semantics (decided)

After a sublocator label has been introduced, a comma continues the innermost
active group: `10 n.1, 11` means page 10, notes 1 and 11. Returning to the
head label requires repeating it explicitly: `10 n.1, p. 11` means page 10
note 1, then page 11. This applies regardless of whether the head label was
written singular or plural, so `pp. 10 n.1, 11` also parses as notes 1
and 11. The bare-comma form was judged too ambiguous to re-anchor on the
plural head signal alone, and the explicit repeated-label form round-trips
cleanly through the locator editor.

## Label registry

Locator labels are defined in the parser's `LABEL_DEFS`; each canonical label
name is itself a recognized parse token so that serialized locator pills
round-trip through the parser. Labels the parser does not define natively
(the CSL locator terms exposed via `Zotero.Cite.labels`, e.g. `verse`, `act`,
`title-locator`) are registered at citation-dialog load through
`CitationLocatorParser.registerExternalLabels()`. On the rendering side,
labels with no abbreviation slug in `STATUTE_SUBDIV_STRINGS_REVERSE` render
through the raw CSL locale term rather than dropping the pinpoint from
output; if a structured locator yields nothing renderable, citeproc falls
back to the legacy `label`/`locator` value.

Implementation preserves locator values as strings unless a narrow, explicit
rule safely recognizes a range or suffix. The style still controls labels,
label forms, and separators; citeproc does not hard-code whether embedded
labels render as `sec.`, `§`, comma-space, or plain space.
