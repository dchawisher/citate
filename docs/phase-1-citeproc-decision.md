# Phase 1 Citeproc Decision

Date: 2026-06-17

Juris-Lit will adopt the Juris-M CSL-M citeproc path rather than stock CSL plus a pre-render normalization hook.

Rationale:

- The required US legal output depends on Juris-M behavior beyond ordinary CSL conditionals: legal locator parsing, jurisdiction/court abbreviation lookup, reporter-driven variable quashing, and CSL-M legal variables.
- The project will use Juris-M's real legal data model. Fields and item types that are real Juris-M schema entries should be real Juris-Lit fields and item types, not `Extra` prototypes.
- Modular styles are not an immediate product goal. The processor can retain dormant CSL-M module hooks, but Juris-Lit will not port Juris-M's old style-module UI or make new styles in this phase.

Implementation direction:

- Refresh the vendored citeproc-js file from Juris-M's CSL-M citeproc-js source.
- Wire the Zotero cite system object with the CSL-M hooks citeproc expects: abbreviation key normalization, human-form lookup for jurisdiction/court IDs, and a dormant style-module retrieval hook.
- Merge the Juris-M schema additions into the Zotero 9.0.5 schema baseline, preserving Zotero 9 fields/types that are not present in Juris-M's older schema.
- Defer bundled US jurisdiction maps and abbreviation data to Phase 2 data loading. Those should be vendored from frozen Juris-M data sources with provenance, not hardcoded in citation code.
