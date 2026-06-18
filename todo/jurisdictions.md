# Jurisdiction Normalization

## Problem

Some items imported from Juris-M can carry a malformed jurisdiction value such as:

```text
005us:ncUnited States|US|North Carolina
```

The abbreviation data expects canonical CSL-M jurisdiction keys, for example:

```text
us:nc
```

When the item jurisdiction is malformed, abbreviation lookup searches the wrong
jurisdiction path. For the example above, lookup is scoped to values derived
from `005us:ncUnited States|US|North Carolina`, not to `us:nc`, so entries in
the abbreviation data under `us:nc` are invisible. That makes a court authority
such as `court.appeals` render literally instead of as `N.C. Ct. App.`

Also, jurisdiction is just a free-text field in the library item interface, and as a result it is not easy to enter correct values from the canonical keys, nor to read values that have been entered already. Juris-M handled this well from a UI perspective.

## Likely Cause

Juris-M appears to have exported more than the canonical jurisdiction key. The
front end likely rendered `us:nc` as a human-readable chain like:

```text
United States|US|North Carolina
```

The exported value seems to concatenate at least three pieces of state:

- an ordering or internal prefix: `005`
- the canonical key: `us:nc`
- the human display path: `United States|US|North Carolina`

That concatenated value is not a valid CSL-M jurisdiction key and should not be
stored as item jurisdiction data in Juris-Lit.

## Correct Model

Juris-Lit should store the canonical jurisdiction key on items:

```text
us:nc
```

Human-readable labels such as `United States|US|North Carolina` should be
derived from jurisdiction metadata for display only. They should not be stored
in the CSL item jurisdiction field and should not be fed to citeproc as
`Item.jurisdiction`.

## Where to Fix

This should be fixed at data import and migration boundaries, not in the
abbreviation lookup path.

Likely work areas:

- Juris-M import paths that parse item `jurisdiction` values.
- Any UI/editor path that writes jurisdiction values back to items.
- Tests for Juris-M-imported legal cases with jurisdiction-bearing authorities.


## Normalization Rule Sketch

On import, the normalizer should accept only known jurisdiction keys, not free text.

For malformed Juris-M exports like:

```text
005us:ncUnited States|US|North Carolina
```

the normalizer should recover `us:nc` by matching known jurisdiction keys from
the jurisdiction registry. Prefer the longest matching key. For example, match
`us:nc` before `us`.

Recommended approach:

1. Load the known CSL-M jurisdiction keys from the bundled jurisdiction data.
2. For an incoming jurisdiction string, first return it unchanged if it is
   already a known key.
3. Otherwise, strip obvious ordering prefixes only when followed by a known key.
4. Match the longest known key at the start of the remaining string.
5. Return the canonical key or leave the value unchanged and log a warning if no
   unambiguous key can be recovered.

Avoid heuristics that infer a jurisdiction from human labels alone unless the
mapping is exact and unique.

## UI
For entering/editing "jurisdiction" on fields that support it, there should be a type-to-filter dropdown that gives you the possible jurisdictions that match the human-readable form of what you're entering. For now, it should provide only the us options unless there are no matches in the US, in which case it should be global. Look to the juris-m implementation of this to see how it's done.

## Other Notes

Changes that should not become the jurisdiction fix:

- Do not expand abbreviation lookup to treat malformed strings like
  `005us:ncUnited States|US|North Carolina` as alternate jurisdiction keys.
- Do not add fallback aliases for concatenated Juris-M display strings in the
  abbreviation JSON.
- Do not hardcode North Carolina-specific cleanup in citation rendering.

The next task should be an explicit jurisdiction-data normalization task with
fixtures proving both import cleanup and citation output.
