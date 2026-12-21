integration-documentManager-window =
    .title = { -app-name } - Citations, Authorities, and Preferences
integration-addEditCitation-window =
    .title = { -app-name } - Add/Edit Citation
integration-editBibliography-window =
    .title = { -app-name } - Edit Bibliography
integration-editBibliography-add-button =
    .aria-label = { general-add }
integration-editBibliography-remove-button =
    .aria-label = { general-remove }
integration-editBibliography-editor =
    .aria-label = Edit reference
-integration-editBibliography-include-uncited = To include an uncited item in your bibliography, select it from the items list and press { general-add }.
-integration-editBibliography-exclude-cited = You can also exclude a cited item by selecting it from the list of references and pressing { general-remove }.
-integration-editBibliography-edit-reference = To change how a reference is formatted, use the text editor.
integration-editBibliography-wrapper =
    .aria-label = Edit Bibliography dialog
    .aria-description = { -integration-editBibliography-include-uncited }
    { -integration-editBibliography-exclude-cited }
    { -integration-editBibliography-edit-reference }
integration-citationDialog = Citation Dialog
integration-citationDialog-section-open = Open Documents ({ $count })
integration-citationDialog-section-selected = Selected Items ({ $count }/{ $total })
integration-citationDialog-section-selectedAnnotations = Selected Annotations
integration-citationDialog-section-selectedItems = Selected Items
integration-citationDialog-section-cited = { $count ->
    [0] Cited Items
    *[other] Cited Items ({ $count })
}
integration-citationDialog-details-suffix = Suffix
integration-citationDialog-details-prefix = Prefix
integration-citationDialog-details-suppressAuthor = Omit Author
integration-citationDialog-details-suppressTitle = Omit Title
integration-citationDialog-details-form = Form
integration-citationDialog-details-form-default = Default
integration-citationDialog-details-form-full = Use full
integration-citationDialog-details-form-avoid-id = Avoid Id.
integration-citationDialog-details-includeComments = Include Comments
integration-citationDialog-details-remove = { general-remove }
integration-citationDialog-details-done =
    .label = { general-done }
integration-citationDialog-details-showInLibrary = { general-show-in-library }
integration-citationDialog-settings-title = Citation Settings
integration-citationDialog-lib-message-citation = { $search ->
    [true] No selected, open, or cited items match the current search
   *[other] No selected or open items
}
integration-citationDialog-lib-message-add-note = { $search ->
    [true] No selected notes match the current search
   *[other] No notes are selected
}
integration-citationDialog-lib-message-annotations = { $search ->
    [true] No items with annotations match the current search
   *[other] No selected or open items with annotations
}
integration-citationDialog-settings-keepSorted = Keep sources sorted
integration-citationDialog-btn-settings =
    .title = { general-open-settings }
integration-citationDialog-mode-library = Library
integration-citationDialog-mode-list = List
integration-citationDialog-btn-type-citation = 
    .title = Add/Edit Citation
integration-citationDialog-btn-type-add-note = 
    .title = Add Note
integration-citationDialog-btn-type-annotations =
    .title = Add Annotations
integration-citationDialog-btn-accept =
    .title = { general-accept }
integration-citationDialog-btn-cancel =
    .title = { general-cancel }

integration-citationDialog-general-instructions = Use Left/Right-Arrow to navigate the items of this citation. Press Tab to select items to add to this citation.
Press { command-or-control } - { return-or-enter } to save edits to this citation. Press Escape to discard the changes and close the dialog.
integration-citationDialog-enter-to-add-item = Press { return-or-enter } to add this item to the citation.

integration-citationDialog-search-for-items = Search for items to add to the citation
integration-citationDialog-aria-bubble =
    .aria-description = This item is included in the citation. Press space bar to customize the item. { integration-citationDialog-general-instructions }
integration-citationDialog-single-input-citation =
    .placeholder = { integration-citationDialog-search-for-items }
    .aria-description = Press Tab to select items to add to this citation. Press Escape to discard the changes and close the dialog.
integration-citationDialog-input-citation =
    .placeholder = { integration-citationDialog-search-for-items }
    .aria-description = { integration-citationDialog-general-instructions }
integration-citationDialog-single-input-add-note =
    .placeholder = Search for a note to insert into the document
integration-citationDialog-single-input-annotations =
    .placeholder = Search for annotations to insert into the document
integration-citationDialog-aria-item-list =
    .aria-description = Use Up/Down Arrow to change item selection. { integration-citationDialog-enter-to-add-item }
integration-citationDialog-aria-item-library =
    .aria-description = Use Right/Left Arrow to change item selection. { integration-citationDialog-enter-to-add-item }
integration-citationDialog-collections-table =
    .aria-label = Collections.
    .aria-description = Select a collection and press Tab to navigate its items.
integration-citationDialog-items-table =
    .aria-label = { integration-citationDialog-enter-to-add-item }
integration-citationDialog-items-table-added =
    .aria-label = This item has been added to the citation. Press { return-or-enter } to add it again or { delete-or-backspace } to remove it.
integration-citationDialog-add-all = Add all
integration-citationDialog-collapse-section =
    .title = Collapse section
integration-citationDialog-bubble-empty = (no title)
integration-citationDialog-add-to-citation = Add to Citation
integration-citationDialog-annotations-filter =
    .placeholder = Filter annotations
integration-citationDialog-annotations-empty = Select an item, attachment, or annotation to view annotation details

integration-prefs-displayAs-label = Display Citations As:
integration-prefs-footnotes =
    .label = Footnotes
integration-prefs-endnotes =
    .label = Endnotes
integration-prefs-bookmarks =
    .label = Store citation as bookmarks
integration-prefs-bookmarks-description = Bookmarks can be shared between Word and LibreOffice, but may cause errors if accidentally modified and cannot be inserted into footnotes.
integration-prefs-bookmarks-formatNotice = {
    $show ->
        [true] The document must be saved as .doc or .docx.
        *[other] {""}
}
integration-prefs-automaticCitationUpdates =
    .label = Automatically update citations
    .tooltip = Citations with pending updates will be highlighted in the document
integration-prefs-automaticCitationUpdates-description = Disabling updates can speed up citation insertion in large documents. Click Refresh to update citations manually.
integration-prefs-disableIdCitations =
    .label = Never use “id.” in this document
integration-prefs-disableIdCitations-description = Repeated citations to the same authority are rendered as short-form citations instead of “id.”
integration-prefs-automaticJournalAbbeviations =
    .label = Use MEDLINE journal abbreviations
integration-prefs-automaticJournalAbbeviations-description = The “Journal Abbr” field will be ignored.
integration-prefs-useSmallCaps =
    .label = Use small caps
integration-prefs-useSmallCaps-description = Format text the citation style marks as small caps (e.g. book authors and titles) in small caps. When off, it appears as normal text.
integration-prefs-smallCapsStyleName =
    .value = Small-caps style:
integration-prefs-smallCapsStyleName-description = Leave blank to use Word small-caps formatting.
integration-prefs-urlWrapping =
    .value = URL wrapping:
integration-prefs-urlWrapping-minimal =
    .label = Minimal
integration-prefs-urlWrapping-aggressive =
    .label = Aggressive
integration-prefs-urlWrapping-description = Citation URLs omit http, https, and www. Minimal adds break points after slashes and underscores; aggressive adds break points between every character.
integration-prefs-delayedCitationStyling =
    .label = Underline citations pending refresh
integration-prefs-delayedCitationStyling-description = Citations inserted without a full document update (macro expansions, delayed updates) are marked with a dashed underline until the next refresh.
integration-prefs-inlineMacroCapture =
    .label = Expand citation macros typed in the document
integration-prefs-inlineMacroCapture-description = With the caret immediately after a citation macro in Word, the citation shortcut expands it in place. Unavailable while disabled in the { -app-name } settings.
integration-prefs-tableOfAuthorities =
    .label = Generate table of authorities entries
integration-prefs-abbreviations =
    .label = Abbreviations…
integration-prefs-abbreviations-description = Manage Citate abbreviation lists used by legal citations.
integration-prefs-exportDocument =
    .label = Switch to a Different Word Processor…

## Document manager window (documentManager.xhtml)

integration-documentManager-tab-citations =
    .label = Citations
integration-documentManager-tab-authorities =
    .label = Authorities
integration-documentManager-tab-preferences =
    .label = Preferences
integration-documentManager-citations-header = Citations in This Document
integration-documentManager-citations-search =
    .placeholder = Search citations
integration-documentManager-column-citation = Citation
integration-documentManager-column-linked = Linked
integration-documentManager-show-in-document =
    .label = Show in Document
integration-documentManager-edit-citation =
    .label = Edit Citation…
integration-documentManager-cited-items =
    .label = Cited Items
integration-documentManager-uncited-items =
    .label = Uncited Items
integration-documentManager-hereinafter = Hereinafter
integration-documentManager-show-in-zotero =
    .label = Show in { -app-name }
integration-documentManager-abbreviations =
    .label = Abbreviations…
integration-documentManager-relink-item =
    .label = Relink Item…
integration-documentManager-insert-toa =
    .label = Insert Table of Authorities
integration-documentManager-insert-bibliography =
    .label = Insert Bibliography

## Authorities tab

integration-authorities-sources = Sources
integration-authorities-search =
    .placeholder = Search sources
integration-authorities-source-list =
    .aria-label = Cited sources
integration-authorities-entry-list =
    .aria-label = Table of authorities entries for the selected source
integration-authorities-suppress =
    .label = Suppress
integration-authorities-category =
    .value = Category:
integration-authorities-use-defaults =
    .label = Use Defaults
integration-authorities-add-entry =
    .label = Add Entry
integration-authorities-split =
    .label = Split Authorities
integration-authorities-short =
    .value = Short citation:
integration-authorities-long =
    .value = Long citation:
integration-authorities-category-mappings = Category Mappings
integration-authorities-collisions = Collisions
integration-authorities-no-sources = No cited sources
integration-authorities-no-collisions = No collisions
integration-authorities-no-source-selected = No source selected
integration-authorities-untitled = (Untitled)
integration-authorities-default = Default
integration-authorities-suppressed = Suppressed
integration-authorities-default-entry = Default entry
integration-authorities-entry-fallback = Authority entry
integration-authorities-remove-entry = Remove
integration-authorities-collision-marker = Collision
integration-authorities-split-unavailable = No stored range or list can be safely split for this source.
integration-authorities-status-entries =
    { $count ->
        [one] 1 entry
       *[other] { $count } entries
    }

# Word’s standard table of authorities categories
integration-authorities-category-1 = Cases
integration-authorities-category-2 = Statutes
integration-authorities-category-3 = Other Authorities
integration-authorities-category-4 = Rules
integration-authorities-category-5 = Treatises
integration-authorities-category-6 = Regulations
integration-authorities-category-7 = Constitutional Provisions
integration-authorities-category-generic = Category { $number }

integration-error-unable-to-find-winword = { -app-name } could not find a running Word instance.
integration-error-toa-unsupported = Your word processor does not support inserting a table of authorities from { -app-name }.

integration-warning-citation-changes-will-be-lost = You have made changes to a citation that will be lost if you continue.
integration-warning-bibliography-changes-will-be-lost = You have made changes to the bibliography that will be lost if you continue.
integration-warning-documentManager-changes-will-be-lost = You have made changes in this window that will be lost if you continue.
integration-warning-discard-changes = Discard Changes

integration-warning-command-is-running = A word processor integration command is already running.

first-run-guidance-citationDialog = Type a title, author, and/or year to search for a reference.
    
    After you’ve made your selection, click the bubble or select it via the keyboard and press ↓/Space to show citation options such as page number, prefix, and suffix.
    
    You can also add a page number or other locator by including it with your search terms (e.g., “history { $locator }”) or by typing it after the bubble and pressing { return-or-enter }.

integration-citationMetadataChanges-window =
    .title = { -app-name } - Review Changed Citations
integration-citationMetadataChanges-dialog =
    .buttonlabelaccept = Update Checked Citations
integration-citationMetadataChanges-description = The library data behind the following citations has changed since they were last written into the document. Checked citations will be updated. Unchecked citations will be left as they are and flagged again on the next refresh.
integration-citationMetadataChanges-select-all =
    .label = Select All
integration-citationMetadataChanges-deselect-all =
    .label = Deselect All
integration-citationMetadataChanges-old = Current
integration-citationMetadataChanges-new = Updated
