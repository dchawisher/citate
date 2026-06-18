# Litigation Indigo Type Audit

This audit maps each CSL item type in Zotero's schema to the current
`styles/litigation-indigo.csl` behavior. The checks use The Indigo Book 2.0
from `tmp/Indigo Book 2.0.html` as the mechanical baseline, then apply the
project's concision rules from `litigation-csl.md`.

Bibliography entries use the same full-citation content as first citations,
except that case names and authors break onto their own line where the style has
a separate author/name component. The comma that would follow the case name or
author in an inline full citation is retained immediately before that line
break. Bibliography entries do not render hereinafter definitions.

The style does not currently define square-bracketed hereinafters in first
citations. It may use an explicit `hereinafter` value as a short form after the
source has been cited, but document-level logic should decide later whether a
definition belongs in the first citation.

## Legal Authorities

| CSL type | First citation | Subsequent or near-note citation | Bibliography |
| --- | --- | --- | --- |
| `legal_case` | Italic case name, reporter or vendor-neutral source, locator, court/date tail, history if present. Locator and tail are separated by a space. | Short case name, reporter; if no locator is supplied, keep the first page. If a locator is supplied, use `at` for pages and symbols for sections/paragraphs. | Same full content, with case name on its own line and no hereinafter bracket. |
| `legislation` | Code number, code, section only. No year or source tail. | Same as first citation. | Same as first citation. |
| `regulation` | Code number, code, section only. No year or source tail. | Same as first citation. | Same as first citation. |
| `bill` | Title if present, bill/source details, locator, year/status tail. | Short title or source details, locator. | Same full content with no hereinafter bracket. |

## Important Things

| CSL type | First citation | Subsequent or near-note citation | Bibliography |
| --- | --- | --- | --- |
| `legal_commentary` | Small-caps title, first page, locator. No author and no tail. | Same concise form. | Same content with no hereinafter bracket. |
| `book` | Author, small-caps title, locator, edition/editor/publisher/year tail. | Small-caps short title, locator. | Same full content with author on its own line and no hereinafter bracket. |
| `classic` | Same as `book`. | Same as `book`. | Same as `book`. |
| `standard` | Same as `book`; treated as a durable authority whose title is the Important Thing. | Same as `book`. | Same as `book`. |
| `treaty` | Signatories as authors, small-caps title, date. No treaty-source tail. | Small-caps short title. | Same full content with signatories on their own line and no hereinafter bracket. |

## Normal Things In Important Things

| CSL type | First citation | Subsequent or near-note citation | Bibliography |
| --- | --- | --- | --- |
| `article` with container title | Author, italic article title, small-caps publication title, first page and locator, tail. | Italic short title, locator. | Same full content with author on its own line and no hereinafter bracket. |
| `article-journal` | Same as `article`; follows Indigo journal mechanics using volume, abbreviated publication title, first page, locator, and year tail. | Italic short title, locator. | Same full content with author on its own line and no hereinafter bracket. |
| `article-magazine` | Author, italic article title, small-caps magazine title, page and locator, full date, URL if present. | Italic short title, locator. | Same full content with author on its own line and no hereinafter bracket. |
| `article-newspaper` | Same as `article-magazine`, using newspaper title and full date. | Italic short title, locator. | Same full content with author on its own line and no hereinafter bracket. |
| `chapter` | Author, italic chapter title, small-caps book title, edition/year tail. | Italic short chapter title, locator. | Same full content with author on its own line and no hereinafter bracket. |
| `entry-dictionary` | Author if present, italic entry title, small-caps reference title, page and locator, tail. | Italic short entry title, locator. | Same full content with author on its own line and no hereinafter bracket. |
| `entry-encyclopedia` | Same as `entry-dictionary`. | Same as `entry-dictionary`. | Same as `entry-dictionary`. |
| `gazette` with container title | Normal Thing in an Important Thing: italic title, small-caps gazette/source title, page and locator, tail. | Italic short title, locator. | Same full content with author/name line break and no hereinafter bracket. |
| `paper-conference` with container title | Author, italic paper title, small-caps proceedings title, page and locator, tail. | Italic short paper title, locator. | Same full content with author on its own line and no hereinafter bracket. |

## Normal Things

| CSL type | First citation | Subsequent or near-note citation | Bibliography |
| --- | --- | --- | --- |
| `broadcast` | Author/producer if present, italic title, locator, tail, URL if present. | Italic short title, locator. | Same full content with author on its own line and no hereinafter bracket. |
| `dataset` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `document` | Same Normal Thing form. Litigation-document specifics should be entered in the title/locator fields until a dedicated litigation-document data model exists. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `graphic` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `hearing` | Same Normal Thing form by design; hearings remain italicized, not small-capped. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `interview` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `manuscript` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `map` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `motion_picture` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `patent` | Same Normal Thing form, matching the project rule that patents are italicized Normal Things. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `personal_communication` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `post` | Author, italic post title, site/forum title, locator, date or last-visited tail, URL. | Italic short title, locator. | Same full content with author on its own line and no hereinafter bracket. |
| `post-weblog` | Same as `post`. | Same as `post`. | Same as `post`. |
| `report` | Author, italic report title. No legislative-report tail. | Italic short report title. | Same full content with author on its own line and no hereinafter bracket. |
| `software` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `song` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `speech` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `thesis` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `video` | Same Normal Thing form. | Same Normal Thing short form. | Same Normal Thing bibliography form. |
| `webpage` | Author if present, italic page title, site title, locator, date or last-visited tail, URL. | Italic short title, locator. | Same full content with author on its own line and no hereinafter bracket. |

## Remaining Design Notes

- `Id.` remains processor-position driven. This style renders `Id.` before any
  type-specific branch, following Indigo mechanics.
- `supra` is not emitted automatically. The project's custom short-title and
  hereinafter model is more predictable for litigation use.
- Style modules are not used for this style. The legacy module files remain
  reference material only.
