Pick a todo starting from the top, move it to in progress, fix it, and when I confirm it's fixed, move it to done.

NOT STARTED:

condensed view

Citation-time raw/label-less locator mode: after deleting the inferred default locator pill, allow typed locator text to be stored/rendered without a label and without normal locator parsing/normalization. Talk through the exact UI/backend/rendering convention before implementing.

Translator normalize dictionary word names

locator type parsing at cite-time
the citation preview at cite-time is bad.
non-reflowing snapshots that are too wide for the reader pane

Caching of snippets for partial search

Dedupe of macro cites.

Collection-associated snapshots??

Abbreviations filter overhaul (July 2026): back-end fixed (explicit entries no longer gated by automaticJournalAbbreviations; normalized-key aliases for all categories; engine abbrevs cache flushed on edit so deletions apply; layered resolve with provenance) and dialog rebuilt (plain-language lists, per-item document view with style-usage badges — "not printed by current style" etc., bundled/local provenance with Revert, structured court-suppression control replacing raw !authority>>> markers). NEEDS USER TESTING in app + Word. Deferred: FTL localization of the dialog; per-style abbreviation lists (citeproc listname param is available if ever wanted).

Eventually nice to have: Juris-M-style collapsing for consecutive citations to related statute/regulation sources. Juris-M appears to do this through related-item/`seeAlso` parallel-citation machinery plus CSL-M `parallel-*` style markers, not by automatically merging adjacent unrelated items. For Citate, investigate restoring related items into citeproc `seeAlso`, adding safe parallel markers to legislation/regulation source groups, and deciding whether related sections should render as comma-separated parallels or as a compact `§§ 90-21.11–21.12` range.
History prompt for red flag?
published/unpublished indicator?
IN PROGRESS:
Citation macro expansion from the main Word editing surface. Two flows, sharing the fast delayed-write pipeline:
    * Ctrl+Shift+Z smart hotkey — expands unexpanded `\...` tokens in the current paragraph (headless `expandMacros` command + `convertTokensToFields` in the winword C++ plugin); otherwise opens the add/edit citation dialog.
    * Inline macro pill — typing `\` in Word (via session-only keybinding) shows a Citate-spawned chromeless monospace pill at the caret (macroPill.xhtml, pre-created hidden for latency); Space/Enter commits (`insertInlineMacro` command inserts the citation at the cursor), Esc/click-away cancels, second `\` types a literal backslash. VBA buffers keystrokes typed before the pill takes focus (PeekMessage drain + AllowSetForegroundWindow) and forwards them — time-limited, no persistent VBA state. Gated by `inlineMacroCapture` (global cite setting + doc pref, default on; VBA reads it from ZOTERO_PREF_* doc properties). Template deployed; needs app restart + user testing. Mac port later: same app-side pipeline; needs Mac template trigger + pipe protocol payload extension.

Workspaces storage v2: move workspaces from a JSON tree in `settings` into dedicated SQLite tables beside collections, with explicit workspace nodes, ordering, and collection references.

Snapshot indentation for rules etc. is not quite correct. (debug: rule 8)
Snapshot snippet display, parents etc., based on indentation
    also: restatement rules, I think.
Snapshot footnote scaling is different from main text scaling (use windows example)
Parenthetical locators are being stripped out selectively. So section (or rule) xxx + cite-time (b) is rendered correctly as xxx(b). But for a dictionary citation, (b) is rendered just as b, and 1(b) or (1)(b) is rendered as 1b.

DONE:
Legal commentary citation style should be volume (if present) pub name section, that's it.

Spacing of locators, parenthetical locators (§ 90-21.11(a)), and macros re same.

Need to be able to specify, at cite time, if the full form should be used or the id form should be avoided. A little "form" dropdown that has "default" "use full" and "avoid id." Be attentive to style so it looks like the locator type dropdown. it should be to the right of the omit author checkbox. Also in the cite dialog, when a cite is added to the list, it should be added in UI expanded form and the cursor should go into the locator field. enter or tab to get out of it, then enter again to commit the cite.

Per-document hereinafter.

Citation macros.

legal commentary, regulation icons?
Statute and regulation metadata should be logically organized similar to how case metadata is. Talk to me before implementing this so I can tell you what goes where.
Workspaces. We need a little "workspaces" pane above the jurisdiction pane, also toggleable, that displays, like, virtual collections. We should be able to drag and drop collections and subcollections from the collection tree to a workspace and they should be displayed as children of that workspace WITHOUT CHANGING THEIR POSITION in the collection tree. (A collection should bring all its subcollection children with it. It should be possible to drag/drop within the workspace, to organize it, but we shouldn't be able to separate a real collection from its real children. We should be able to make "virtual" collections/subcollections within the workspace and make things children of it.)

Case metadata schema and display:
    * We need a way of tracking yes/no if the item was designated unpublished. I don't want to alter the schema, but we may have to, unless we can use Publisher or Publish Date to accomplish this. (Decision: store `Unpublished: true` in Extra for now, expose it as an `Unpublished` checkbox, and leave Date Published in Other fields.)

Debug default behavior should be restored -- currently it goes to a file in /tmp

URLs inserted in citations should have zero-width spaces at least after every slash and underscore. There should be a document-level option to control how aggressive the insertion of zero-width spaces is; the options should be "minimal" (what I have described) and "aggressive" (after every character). There should also be a default setting for that document-level option, controllable in the cite section of the settings menu. They should also automatically strip out http/https and www.

The full snapshot viewer tab currently displays "Westlaw Snapshot" as the tab name. I think that the snapshot viewer/attachment viewer should display the title of the parent, not the title of the snapshot.

Remove "save westlaw HTML" button from citate connector since we have incorporated similar functionality more elegantly.

Case metadata schema and display:
    * Subsequent history should be above the line in the "history" field, where "author" is currently.
    * author should be below the line in the "other fields"

Westlaw translator: The case name "Estate of Savino v. Charlotte-Mecklenburg Hospital Authority" yields the short title "Charlotte-Mecklenburg Hospital Authority," which is not correct. Because "Estate of Savino" comes first, it should be used as the short title unless the other side is shorter. But the other side is in fact longer. I think this is happening because "Estate" matches to "State," and generally we don't want "State v. Smith" to have a short name of "State." We need to tighten that up.

When the user expands the snapshot viewer from condensed to full view, the content immediately above the dinkus they clicked on MUST stay exactly in place. In other words, the location of the dinkus they clicked on should be the location of the very start of the elided content that is inserted. This is essential because otherwise the user will lose their place and have to go searching for it. It must look to them like the content they're interested in hasn't moved at all. If content is added above the bit they're interested in, that's fine! it should just be added out of sight; it shouldn't push the content they're looking at down.

Item pane now has a dedicated reading pane for the selected snapshot or child note. Metadata sections stay in normal order, attachments/notes list only rows, and row clicks persist the parent-specific reading document in local settings.

Snapshot viewer, in preview or in full, is not very performant. It takes a while to load, about three times as long as the notes viewer. I had thought it would load more quickly than the note editor, since the snapshot is not editable, but this does not seem to be the case. Before changing anything on this one, talk me through possible causes and tradeoffs.

In the collapsed form of the snapshot viewer, anything above the first displayed snippet is displayed without a dinkus. That's fine if the elided content is just header materials (as is often the case with court cases), but if there is substantive material omitted, we need to indicate that with a dinkus.
