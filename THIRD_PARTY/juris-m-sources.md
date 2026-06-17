# Juris-M Sources

The Phase 1/2 CSL-M backend work uses code and data from these Juris-M repositories:

- `Juris-M/citeproc-js`
  - Source checkout inspected: `6f5f579771261375cddd3c3f15a5152091d786db`
  - License: AGPL-3.0 or CPAL, per repository `LICENSE`
  - Use: CSL-M citeproc vendor file

- `Juris-M/zotero-schema`
  - Source checkout inspected: `28ad361643a4a55b410cb50f3e02ee4d4b8bf173`
  - License: inherited Zotero schema licensing
  - Use: Juris-M item types, fields, CSL mappings, and labels merged into the Zotero 9.0.5 schema baseline

- `Juris-M/jurism-abbreviations`
  - Source checkout inspected: `9778243ea175087d3684c1ceb9fc1f21d689e885`
  - License: MIT
  - Files vendored:
    - `resource/schema/juris-lit/abbreviations/auto-us.json`
    - `resource/schema/juris-lit/abbreviations/secondary-us-bluebook.json`
  - Use: US legal abbreviation data, including reporter quashing data

- `Juris-M/legal-resource-registry`
  - Source checkout inspected: `3e19c82a57c5983bbbc6daf89f4140f906bf6070`
  - License: MIT
  - Use: source registry for generated jurisdiction and court metadata

- `Juris-M/zotero`
  - Source checkout inspected: `a5bfb1e49aa3618ad1b1a3daaa792b835507f942`
  - License: AGPL-3.0
  - File vendored:
    - `resource/schema/juris-lit/jurisdictions/juris-us-map.json`
  - Use: generated compact US jurisdiction and court map originally produced from the Legal Resource Registry

- `Juris-M/style-modules`
  - Source checkout inspected: `a05705a7ef17bddfc8e833ca6737520fecb1cac9`
  - License: CC0-1.0
  - Use planned only if needed: reference implementation for US legal CSL-M module behavior
