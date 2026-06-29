# Sublocators

Branch note: this design note was drafted on `juris-lit-sublocators` and copied
back to `main` so the sublocator work remains visible from the primary branch.

We need a cleaner way to represent locators that contain subordinate locators.
The immediate legal-citation problem is a stored source subdivision such as
`art. I, sec. 5`, where the current formatter mostly recognizes the leading
label and can lose the later `sec.` label. A related ordinary-citation problem
is `pp. 10 n.1, 11`: the citation has multiple page entries overall, but `10`
itself is a single page with an attached note locator. Our existing `(c)`-style
code pincites are also effectively sublocators attached to an already-stored
section value.

We considered flattening these into a single token stream or pre-rendering later
labels into the number value, but both feel wrong. A flat stream loses the fact
that `n.1` belongs to page `10`, not to the whole locator. Pre-rendering labels
and punctuation inside citeproc would make styles unable to choose whether the
output should be `art. I, sec. 5`, `art. I sec. 5`, or something like
`art. I, § 5`.

The proposed direction is an internal locator tree:

```js
{
  label: "page",
  entries: [
    {
      value: "10",
      sublocators: [
        { label: "note", entries: [{ value: "1" }] }
      ]
    },
    { value: "11", sublocators: [] }
  ]
}
```

Legal examples use the same shape. `§ 160A-11` is a string-valued section entry,
not a numeric value. `art. I, sec. 5` is an article entry with a section
sublocator. A cite-time `(c)` attached to a stored code section is an unlabeled
suffix sublocator.

Implementation should preserve locator values as strings unless a narrow,
explicit rule safely recognizes a range or suffix. The style should still
control labels, label forms, and separators; citeproc should not hard-code
whether embedded labels render as `sec.`, `§`, comma-space, or plain space.
