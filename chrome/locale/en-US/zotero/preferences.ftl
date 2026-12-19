preferences-window =
    .title = { -app-name } Settings

preferences-appearance-title = Appearance and Language

preferences-auto-recognize-files =
    .label = Automatically retrieve metadata for PDFs and ebooks

preferences-file-renaming-title = File Renaming
preferences-file-renaming-intro =
    { -app-name } can automatically rename files based on the details of the parent item (title, author, etc.) and keep the filenames in sync as you make changes. Downloaded files are always initially named based on the parent item.
preferences-file-renaming-configure-button =
    .label = Configure File Renaming…

preferences-attachment-titles-title = Attachment Titles
preferences-attachment-titles-intro = Attachment titles are <label data-l10n-name="wiki-link">different from filenames</label>. To support some workflows, { -app-name } can show filenames instead of attachment titles in the items list.
preferences-attachment-titles-show-filenames =
    .label = Show attachment filenames in the items list

preferences-reader-title = Reader
preferences-reader-open-epubs-using = Open EPUBs using
preferences-reader-open-snapshots-using = Open snapshots using
preferences-reader-open-in-new-window =
    .label = Open files in new windows instead of tabs
preferences-reader-auto-disable-tool =
    .label = Turn off note, text, and image annotation tools after each use
preferences-reader-enable-read-aloud =
    .label = Enable Read Aloud in the reader
preferences-reader-ebook-font = Ebook font:
preferences-reader-ebook-hyphenate =
    .label = Enable automatic hyphenation

preferences-note-title = Notes
preferences-note-open-in-new-window =
    .label = Open notes in new windows instead of tabs

preferences-assessment-hotkeys =
    .label = Set importance and impact with keyboard shortcuts in the items list
preferences-assessment-hotkeys-description = With items selected, 1–5 sets importance, ` / = / - sets mixed/good/bad impact, and 0 clears both. Pressing a field’s current value clears it. While enabled, these keys replace the colored-tag shortcuts on 0–5 and Expand/Collapse All on + and -.

preferences-color-scheme = Color Scheme:
preferences-color-scheme-auto =
    .label = Automatic
preferences-color-scheme-light =
    .label = Light
preferences-color-scheme-dark =
    .label = Dark

preferences-item-pane-header = Item Pane Header:
preferences-item-pane-header-style = Header Citation Style:
preferences-item-pane-header-locale = Header Language:
preferences-item-pane-header-missing-style = Missing style: <{ $shortName }>
preferences-jurisdictions-omit-us-label-components =
    .label = Show U.S. jurisdictions without "United States" and "US"

preferences-locate-library-lookup-intro = Library Lookup can find a resource online using your library’s OpenURL resolver.
preferences-locate-resolver = Resolver:
preferences-locate-base-url = Base URL:

preferences-quickCopy-minus =
    .aria-label = { general-remove }
    .label = { $label }
preferences-quickCopy-plus =
    .aria-label = { general-add }
    .label = { $label }

preferences-styleManager-intro = { -app-name } can generate citations and bibliographies in over 10,000 citation styles. Add styles here to make them available when selecting styles throughout { -app-name }.
preferences-styleManager-get-additional-styles =
    .label = Get Additional Styles…
preferences-styleManager-restore-default =
    .label = Restore Default Styles…
preferences-styleManager-add-from-file =
    .tooltiptext = Add a style from a file
    .label = Add from File…
preferences-styleManager-remove = Press { delete-or-backspace } to remove this style.
preferences-citation-dialog = Citation Dialog
preferences-citation-dialog-mode = Citation Dialog Mode:
preferences-citation-dialog-mode-last-used =
    .label = Last Used
preferences-citation-dialog-mode-list =
    .label = List Mode
preferences-citation-dialog-mode-library =
    .label = Library Mode
preferences-citation-macros = Citation Macros
preferences-citation-macros-description = Shortcuts typed in the citation dialog that insert embedded, document-specific sources. Type “\” followed by a trigger and press Enter — for example, “\ncgs90-21.11”.
preferences-citation-macros-add =
    .label = Add…
preferences-citation-macros-edit =
    .label = Edit…
preferences-citation-macros-duplicate =
    .label = Duplicate…
preferences-citation-macros-delete =
    .label = Delete
preferences-citation-macros-more =
    .label = More Options
preferences-citation-macros-import =
    .label = Import…
preferences-citation-macros-export =
    .label = Export…
preferences-citation-macros-reset =
    .label = Restore Defaults…
preferences-citation-macros-column-enabled = Enabled
preferences-citation-macros-column-label = Label
preferences-citation-macros-column-trigger = Trigger
preferences-citation-macros-column-item-type = Item Type
preferences-citation-macros-column-jurisdiction = Jurisdiction

citation-macro-editor-window =
    .title = Citation Macro
citation-macro-editor-general = General
citation-macro-editor-label = Label
citation-macro-editor-trigger = Trigger
citation-macro-editor-trigger-hint = In the citation dialog, type “\” followed by the trigger and the text to capture, then press Enter.
citation-macro-editor-family = Source Type
citation-macro-editor-item-type = Item Type
citation-macro-editor-jurisdiction = Jurisdiction
citation-macro-editor-jurisdiction-input =
    .placeholder = Type jurisdiction name or code
citation-macro-editor-jurisdiction-results =
    .aria-label = Jurisdiction matches
citation-macro-editor-enabled = Enabled
citation-macro-editor-captures = Captured Text
citation-macro-editor-capture-field = Saved to Field
citation-macro-editor-capture-locator = Default Locator Label
citation-macro-editor-capture-before = Text before trigger
citation-macro-editor-capture-after = Text after trigger
citation-macro-editor-capture-none = Not captured
citation-macro-editor-field-none = Choose Field…
citation-macro-editor-fixed = Fixed Fields
citation-macro-editor-fixed-field = Field
citation-macro-editor-fixed-value = Value
citation-macro-editor-add-fixed = Add Field
citation-macro-editor-test = Try It
citation-macro-editor-test-input =
    .placeholder = Type a sample input, e.g. \ncgs90-21.11(a)
citation-macro-editor-test-no-match = No match — check the trigger and the sample input.
citation-macro-editor-test-locator = Locator
citation-macro-editor-advanced = Advanced
citation-macro-editor-id = Macro ID
citation-macro-editor-uri-template = URI Template
citation-macro-editor-examples = Examples (one per line)
citation-macro-editor-json = Definition JSON
citation-macro-editor-apply-json = Apply JSON
citation-macro-editor-duplicate-id = A macro with this ID already exists.
citation-macro-editor-invalid-json = Invalid JSON
citation-macro-editor-locator-none = None
citation-macro-editor-locator-section = Section
citation-macro-editor-locator-rule = Rule
citation-macro-editor-locator-paragraph = Paragraph
citation-macro-editor-locator-page = Page
preferences-cite-use-small-caps =
    .label = Use small caps
preferences-cite-use-small-caps-description = Format text the citation style marks as small caps (e.g. book authors and titles) in small caps in Word documents. When off, it appears as normal text. Can be overridden per document.
preferences-cite-small-caps-style-name =
    .value = Default small-caps style:
preferences-cite-small-caps-style-name-description = Word citations use this character style for CSL small caps. Leave blank to use Word small-caps formatting.
preferences-cite-url-wrapping =
    .value = Default URL wrapping:
preferences-cite-url-wrapping-minimal =
    .label = Minimal
preferences-cite-url-wrapping-aggressive =
    .label = Aggressive
preferences-cite-url-wrapping-description = Citation URLs omit http, https, and www. Minimal adds break points after slashes and underscores; aggressive adds break points between every character.
preferences-cite-disable-id-citations =
    .label = Never use “id.” in citations
preferences-cite-disable-id-citations-description = Repeated citations to the same authority are rendered as short-form citations instead of “id.” New documents use this setting; it can be changed per document in Document Preferences.
preferences-cite-delayed-citation-styling =
    .label = Underline citations pending refresh
preferences-cite-delayed-citation-styling-description = Citations inserted without a full document update (macro expansions, delayed updates) are marked with a dashed underline until the next refresh. New documents use this setting; it can be changed per document in Document Preferences.
preferences-cite-inline-macro-capture =
    .label = Expand citation macros typed in the document
preferences-cite-inline-macro-capture-description = With the caret immediately after a citation macro in Word, press the citation shortcut (Ctrl+Shift+Z) to expand it in place. If there is no macro, the shortcut opens Add/Edit Citation normally. This can be changed per document in Document Preferences.
preferences-cite-word-macro-pill =
    .label = Open a citation pill when I type \ in Word
preferences-cite-word-macro-pill-description = Requires inline macro expansion. Type a macro with spaces and press Enter to insert it. Press Esc to cancel or type a second \ for a literal backslash. Turn this off to use the shortcut alone.

preferences-advanced-enable-citate-mcp =
    .label = Enable the built-in Citate MCP bridge
preferences-advanced-citate-mcp-description = Local applications with the profile token can read and edit your library. Restart { -app-name } for changes to take effect. Disable the separate MCP Bridge plugin before switching.
preferences-advanced-enable-local-api =
    .label = Allow other applications on this computer to communicate with { -app-name }
preferences-advanced-local-api-available = Available at <code data-l10n-name="url">{ $url }</span>
preferences-advanced-server-disabled = The { -app-name } HTTP server is disabled.
preferences-advanced-server-enable-and-restart =
    .label = Enable and Restart
preferences-advanced-language-and-region-title = Language and Region
preferences-advanced-enable-bidi-ui =
    .label = Enable bidirectional text editing utilities
preferences-advanced-notes-title = Notes
preferences-advanced-note-css = Custom note CSS:
preferences-advanced-note-css-description = CSS entered here is applied to note editors.
preferences-advanced-data-dir =
    .value = Data Directory:
preferences-advanced-reset-data-dir =
    .label = Revert to Default Location…
preferences-advanced-custom-data-dir =
    .label = Use Custom Location…
preferences-advanced-default-data-dir =
    .value = (Default: { $directory })
    .aria-label = Default location

-preferences-sync-data-syncing = Data Syncing
preferences-sync-data-syncing-groupbox =
    .aria-label = { -preferences-sync-data-syncing }
preferences-sync-data-syncing-heading = { -preferences-sync-data-syncing }
preferences-sync-data-syncing-description = Log in with your { -app-name } account to sync your data between devices, collaborate with others, and more.
preferences-account-log-out =
    .label = Log Out…

preferences-sync-reset-restore-to-server-body = { -app-name } will replace “{ $libraryName }” on { $domain } with data from this computer.
preferences-sync-reset-restore-to-server-deleted-items-text = { $remoteItemsDeletedCount } { $remoteItemsDeletedCount ->
        [one] item
        *[other] items
    } in the online library will be permanently deleted.
preferences-sync-reset-restore-to-server-remaining-items-text = { general-sentence-separator }{ $localItemsCount ->
        [0] The library on this computer and the online library will be empty.
        [one] 1 item will remain on this computer and in the online library.
        *[other] { $localItemsCount } items will remain on this computer and in the online library.
    }
preferences-sync-reset-restore-to-server-checkbox-label = { $remoteItemsDeletedCount ->
        [one] Delete 1 item
        *[other] Delete { $remoteItemsDeletedCount } items
    }
preferences-sync-reset-restore-to-server-confirmation-text = delete online library
preferences-sync-reset-restore-to-server-yes = Replace Data in Online Library

preferences-account-log-in =
    .label = Log In
preferences-account-waiting-for-login =
    .value = Waiting for login…
preferences-account-cancel-button =
    .label = { general-cancel }

preferences-account-logged-out-status =
    .value = (logged out)

preferences-account-email-label =
    .value = Email:

preferences-account-switch-accounts =
    .label = Switch Accounts…
preferences-account-switch-text =
    Switching to a different account will remove all { -app-name } data on this computer. Before continuing, make sure all data and files you wish to keep have been synced with the “{ $username }” account or you have a backup of your { -app-name } data directory.
preferences-account-switch-confirmation-text = remove local data
preferences-account-switch-accept = Remove Data and Restart
preferences-advanced-debug-logging-title = Debug Logging
preferences-advanced-debug-log-to-file =
    .label = Write debug logs to files
preferences-advanced-debug-log-to-file-description = Saves app activity and detailed Word integration calls locally. Takes effect immediately and stays enabled until unchecked. Logs may include citation text and document paths.
preferences-advanced-debug-show-logs =
    .label = Show Log Folder
