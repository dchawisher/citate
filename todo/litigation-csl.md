# Problem list
For each open item in this list, evaluate why the problem exists and whether similar problems also occur. (For example, if there is an extraneous comma after page numbers for journal articles, evaluate whether that extraneous comma is also likely to occur in other sources that follow the same pattern as journal articles.) Some of these may also be citeproc issues, not csl issues. Your first thought should be fixing the CSL, but consider whether you need to fix citeproc or the implementation thereof.


- For cases, archive (WL) is normalizing to lowercase for some reason. 

- when I enter a star number as a page number, e.g. "*2", it renders as if the page were just "2." Figure out why. No kludges to fix. 


# Project Instructions

This repository is for CSL-M work, not ordinary CSL. Treat CSL-M features,
legal-item behavior, jurisdiction modules, and Juris-M processing semantics as
part of the target platform. Do not "simplify" a style by converting it into
plain CSL or by removing CSL-M-specific constructs unless the user explicitly
asks for that.

## Project Goal

Build a simple litigation citation style and any necessary style modules.

The working target is practical litigation use: citations should be easy to
maintain, predictable in briefs and motions, and focused on legal authorities
and litigation materials rather than broad academic bibliography coverage.

## Chosen Architecture

Use a single standalone CSL-M style for the project:
`styles/litigation-indigo.csl`.

Do not use style modules for the new litigation style unless a concrete future
citation problem requires jurisdiction-specific override dispatch. The current
target is U.S. litigation only, so the maintainability cost of a module boundary
is not worth it.

Keep the architecture simple:

- one active litigation style;
- no active litigation style module;
- no jurisdiction-specific overrides unless a real citation problem requires
  one;
- preserve CSL-M legal-item behavior, legal variables, abbreviation hooks,
  hereinafters, and Juris-M processing semantics in the standalone style.

## Citation Taxonomy

Use the user's Thing / Important Thing framing for non-case materials. Do not
replace it with generic "container" or "source" language in project guidance,
because that loses the distinction this style is trying to capture.

The key distinction is whether the citation is treating a title as an Important
Thing or as an ordinary Thing.

In the item-pane UI, the user-facing family label for Important Things is
Major Text.

### Important Thing

An Important Thing is a source whose title is itself the durable authority being
cited. These titles should generally render in small caps.

Schema:

`Author(s), SMALLCAPS IMPORTANT THING NAME [SMALLCAPS HEREINAFTER], Locator, tail`

Examples:

- Treatise or legal commentary:
  `Author, SMALLCAPS TREATISE NAME [SMALLCAPS SHORT NAME] § 12.3 (tail)`
- Legal commentary:
  `SMALLCAPS COMMENTARY TITLE page, locator`
- Classic book:
  `Author, SMALLCAPS CLASSIC NAME [SMALLCAPS SHORT NAME] 45 (tail)`
- Constitution or similar foundational authority:
  `SMALLCAPS CONSTITUTION NAME [SMALLCAPS SHORT NAME] art. I, § 2`
  This can probably live in the code-like family without a dedicated item type
  if the stored locator component includes its own label or symbol.
- Treaty:
  `Signatories, SMALLCAPS TREATY TITLE (date)`
- User example:
  `John Doe, SMALLCAPS SEE SPOT RUN [SMALLCAPS SPOT]`

### Normal Thing In An Important Thing

A Normal Thing In An Important Thing has its own title, but the larger Important
Thing is the authority or publication context that gives the citation its legal
shape. The normal thing title should generally be italicized; the Important
Thing title should generally render in small caps.

Schema:

`Author(s), Italic Thing Name [Italic Hereinafter], [Important Thing volume?] SMALLCAPS IMPORTANT THING NAME, [Important Thing locator?, individual locator], tail`

Examples:

- Journal article:
  `Author, Italic Article Name [Italic Short Name], 12 SMALLCAPS JOURNAL NAME 34, 39 (tail)`
- Book section or chapter:
  `Author, Italic Chapter Name [Italic Short Name], in SMALLCAPS IMPORTANT THING NAME 45 (tail)`
- Dictionary or encyclopedia entry:
  `Author, Italic Entry Name [Italic Short Name], SMALLCAPS DICTIONARY NAME, individual locator (tail)`
- Federal Register or similar publication-context item:
  `Author/Agency, Italic Thing Name [Italic Short Name], volume SMALLCAPS IMPORTANT THING NAME page, locator (tail)`

### Normal Thing

A Normal Thing is cited directly. It may be important in the real world, but the
citation is not treating its title as the name of a durable Important Thing. The
title should generally be italicized. If a URL is available, append available-at
information.

Schema:

`Author(s), Italic Thing Name [Italic Hereinafter], [locator?] available at URL`

Examples:

- Hearing:
  `Italic Hearing Name [Italic Hearing Short Name], locator available at URL`
- Interview:
  `Interviewee/Author, Italic Interview Name [Italic Short Name], locator available at URL`
- Letter:
  `Author, Italic Letter Name [Italic Short Name], locator available at URL`
- Website:
  `Author, Italic Page Name [Italic Short Name], available at URL`
- Patent:
  `Inventor/Owner, Italic Patent Name [Italic Short Name], locator available at URL`
- Report:
  `Author, Italic Report Title`

A hearing is the warning example: it may be official, standalone, and important,
but it is still a Normal Thing for citation-format purposes, so it should be
italicized rather than small capped.

### Hereinafters

Use CSL-M `hereinafter` for custom short names.

Hereinafters are a document-level concern. The current style may use an
explicit `hereinafter` value as the later short form, but it should not define a
new square-bracketed hereinafter in ordinary first citations. That avoids
mechanical processor artifacts such as numeric bracket values.

When document-level hereinafter definitions are implemented later, style the
defined hereinafter text like the thing's name:

- case name: italic;
- Important Thing name: small caps;
- Normal Thing name: italic.

Future examples:

- `Italic Smith v. Jones [Italic Smith II]`
- `John Doe, SMALLCAPS SEE SPOT RUN [SMALLCAPS SPOT]`

Bibliography entries must not define or render hereinafter brackets.

## Current Output Rules

- Case short cites should include the first page when no locator is supplied.
- Case locator and parenthetical tail should be separated by a space, not a
  comma.
- For code-like items, Zotero's `section` field is Juris-Lit's formatted
  locator component. The CSL prints it verbatim, so enter `§ 90-21.11`,
  `sec. 90-21.11`, `art. I`, or `chap. 155` as needed.
- Legal commentary is an Important Thing and renders as the small-caps title,
  pages, and locator, with no author or tail.
- Reports are Normal Things and render as author, italic title only.
- Book chapters render as author(s), italic chapter title, small-caps book
  title, and `(edition year)`.
- Bibliography entries use the same full-citation content as individual full
  citations, except they put a line break after the case name or author and omit
  hereinafter brackets.

## Reference Style

Use `styles/DavidH-practitioner.csl` as an example and regression reference.
It currently produces correct case citations, so preserve that behavior when
extracting, simplifying, or replacing logic.

Do not treat `styles/DavidH-practitioner.csl` as the desired end state. Its
branching logic is too complex for long-term maintenance, and its handling of
non-case materials is not good enough for the litigation style we are building.

## Development Priorities

- Prefer clear, small CSL-M macros over large nested conditionals.
- Keep case citation behavior correct before expanding other item types.
- Improve non-case citations intentionally, item type by item type.
- Do not add style modules for the litigation style unless jurisdiction-specific
  override dispatch becomes necessary.
- Preserve the Thing / Important Thing taxonomy in code structure and comments;
  do not collapse it into generic container/source terminology.
- Preserve existing citation output unless a change is deliberate and tied to
  the litigation-style goal.
- Favor maintainability over exhaustive academic citation coverage.

## Working Notes

The important project directories are:

- `styles/`
- `style-modules/`

Avoid unrelated changes outside those directories except for repository-level
project guidance such as this file.
