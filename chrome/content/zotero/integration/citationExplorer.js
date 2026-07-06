/*
	***** BEGIN LICENSE BLOCK *****

    Copyright © 2023 Corporation for Digital Scholarship
                     Vienna, Virginia, USA
					http://zotero.org

	This file is part of Zotero.

	Zotero is free software: you can redistribute it and/or modify
	it under the terms of the GNU Affero General Public License as published by
	the Free Software Foundation, either version 3 of the License, or
	(at your option) any later version.

	Zotero is distributed in the hope that it will be useful,
	but WITHOUT ANY WARRANTY; without even the implied warranty of
	MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
	GNU Affero General Public License for more details.

	You should have received a copy of the GNU Affero General Public License
	along with Zotero.  If not, see <http://www.gnu.org/licenses/>.

	***** END LICENSE BLOCK *****
*/

const React = require('react');
const ReactDOM = require('react-dom');
const diff = require('diff');
const VirtualizedTable = require('components/virtualized-table');
const { getCSSIcon, IconAttachSmall } = require('components/icons');
const ItemTree = require('zotero/itemTree');
const { getColumnDefinitionsByDataKey } = require('zotero/itemTreeColumns');
const { makeRowRenderer } = VirtualizedTable;

function _escapeHTML(text) {
	return Zotero.Utilities.htmlSpecialChars(text || "");
}

function _renderHTMLCell(index, data, column, dir = null, doc = document) {
	let span = doc.createElementNS("http://www.w3.org/1999/xhtml", "span");
	span.className = `cell ${column.className || ""}`;
	let parsed = new DOMParser().parseFromString(`<body>${data || ""}</body>`, "text/html");
	for (let node of parsed.body.childNodes) {
		span.appendChild(doc.importNode(node, true));
	}
	if (dir) {
		span.dir = dir;
	}
	return span;
}

/**
 * Controller for the Citations tab of the document manager window.
 *
 * Hereinafter edits are stored as drafts and passed back to the session via
 * io.hereinafterDrafts on accept, so Cancel discards them. Relinking and
 * "Add to library" act immediately, since they save items to the library.
 */
window.ZoteroDocumentCitations = {
	init: async function (io) {
		this._io = io || window.arguments[0].wrappedJSObject;
		this._controller = this._io.controller;
		this._citationList = null;
		this._itemList = null;
		this._selectedTab = 0;
		this._disableCitationActivate = false;
		this._highlightedCitations = new Set();
		this._filteredCitations = new Set();
		this._filteredItems = new Set();
		this._hereinafterDrafts = new Map();
		this._activeHereinafterItemID = undefined;
		this._pendingHereinafterListRefresh = false;

		let [citationsLabel, isLinkedLabel, hereinafterLabel] = await document.l10n.formatValues([
			{ id: 'integration-documentManager-column-citation' },
			{ id: 'integration-documentManager-column-linked' },
			{ id: 'integration-documentManager-hereinafter' }
		]);
		this._citationColumns = [
			{
				dataKey: 'isLinked',
				label: isLinkedLabel,
				iconLabel: <IconAttachSmall/>,
				width: 26,
				staticWidth: true,
				fixedWidth: true,
				renderer: (index, data, column) => {
					let icon = getCSSIcon(data ? 'IconTick' : 'IconCross');
					icon.className += ` cell ${column.className}`;
					return icon;
				}
			},
			{
				dataKey: 'titleHTML',
				label: citationsLabel,
				renderer: _renderHTMLCell
			},
		];
		this._itemColumns = getColumnDefinitionsByDataKey(['title']);
		this._itemColumns.push({
			dataKey: 'documentHereinafter',
			label: hereinafterLabel,
			width: 140,
			flex: 0,
			renderCell: (index, data, column, isFirstColumn, doc) => _renderHTMLCell(index, data, column, null, doc)
		});
		this._itemColumns[0].sortDirection = 1;

		document.querySelector('#citation-search').addEventListener('command', () => this.onCitationFilter());
		document.querySelector('#button-show-in-document').addEventListener('command', this.onCitationActivate.bind(this));
		document.querySelector('#button-edit-citation').addEventListener('command', this.onCitationEdit.bind(this));

		document.querySelector('#button-show-in-zotero').addEventListener('command', this.onItemActivate.bind(this));
		document.querySelector('#button-abbreviations').addEventListener('command', this.openAbbreviations.bind(this));
		document.querySelector('#button-relink-item').addEventListener('command', this.onItemRelink.bind(this));

		this._segments = [
			document.querySelector('#segment-cited-items'),
			document.querySelector('#segment-uncited-items')
		];
		this._segments.forEach((button, index) => {
			button.addEventListener('command', () => this.onSelectTab(index));
		});

		this._hereinafterEditorFrame = document.querySelector('#item-hereinafter-editor');
		await this._initHereinafterEditor();

		window.addEventListener('dialogaccept', () => {
			this._io.hereinafterDrafts = [...this._hereinafterDrafts.values()];
		});

		let lastTranslationTarget = Zotero.Prefs.get('documentCitations.lastAddToTarget');
		if (lastTranslationTarget) {
			let id = parseInt(lastTranslationTarget.substr(1));
			if (lastTranslationTarget[0] == "L") {
				this._addToTarget = Zotero.Libraries.get(id);
			}
			else if (lastTranslationTarget[0] == "C") {
				this._addToTarget = Zotero.Collections.get(id);
			}
		}
		if (!this._addToTarget) {
			this._addToTarget = Zotero.Libraries.userLibrary;
		}
		this.setAddToButton();

		this._citations = Object.keys(this._io.citations)
			.sort((a, b) => a - b)
			.map((index) => {
				let citation = this._io.citations[index];
				citation._documentFieldIndex = parseInt(index);
				return citation;
			});
		this._citationByFieldIndex = new Map(this._citations.map(citation => [citation._documentFieldIndex, citation]));
		this._items = this._io.items;
		this._uncitedItems = this._io.uncitedItems;
		await this._initMappings();
		await this.refreshCitationList();
		await this.refreshItemList();
	},

	refreshCitationList: async function () {
		this._renderedCitationRows = this._citationRows.filter(row => !this._filteredCitations.has(row.ref.citationID));
		this._renderedCitationRows.forEach((row) => {
			row.highlighted = this._highlightedCitations.has(row.ref.citationID);
		});

		// init VirtualizedTable
		if (!this._citationList) {
			await new Promise((resolve) => {
				ReactDOM.createRoot(document.querySelector('#citation-list')).render(<VirtualizedTable
					id="citation-list"
					ref={(ref) => {
						this._citationList = ref;
						resolve();
					}}
					multiSelect={true}
					getRowCount={() => this._renderedCitationRows.length}
					showHeader={true}
					staticColumns={true}
					columns={this._citationColumns}
					renderItem={makeRowRenderer(index => this._renderedCitationRows[index])}
					onActivate={this.onCitationActivate.bind(this)}
					onSelectionChange={this.onCitationSelectionChange.bind(this)}
					getRowString={index => this._renderedCitationRows[index].title}
				/>);
			});
		}
		this._citationList.invalidate();
	},

	refreshItemList: async function () {
		let rows = this._selectedTab === 0 ? this._itemRows : this._uncitedItemRows;
		rows.forEach((item) => {
			item.isLinked = !item.cslItemID;
		});

		let filteredItems = rows.filter(item => !this._filteredItems.has(item.id));
		if (!this._itemList) {
			let domElem = document.querySelector('#item-list');
			this._itemList = await ItemTree.init(domElem, {
				id: "document-collections",
				regularOnly: true,
				columns: this._itemColumns,
				shouldListenForNotifications: false,
				getExtraField: (item, key) => {
					if (key === 'documentHereinafter') {
						return this._getHereinafterDisplayHTML(this._getHereinafterValue(item));
					}
					return undefined;
				},
				onSelectionChange: this.onItemSelectionChange.bind(this),
				onActivate: this.onItemActivate.bind(this),
				emptyMessage: Zotero.getString('pane.items.loading')
			});
			await this._itemList.waitForLoad();
		}
		await this._itemList.changeCollectionTreeRow({
			getItems: async () => filteredItems,
			isSearch: () => true,
			isSearchMode: () => true,
		});
	},

	onCitationFilter: async function () {
		// Citation text is captured once in _initMappings, so filtering never
		// round-trips to the word processor
		let searchString = this._normalizeSearch(document.querySelector('#citation-search').value);
		this._filteredCitations = new Set();
		for (let row of this._citationRows) {
			if (!this._normalizeSearch(row.title).includes(searchString)) {
				this._filteredCitations.add(row.ref.citationID);
			}
		}
		await this.refreshCitationList();
	},

	onSelectTab: async function (selectedIndex) {
		if (selectedIndex === this._selectedTab) return;
		this._selectedTab = selectedIndex;
		this._segments.forEach((button, index) => {
			button.toggleAttribute('selected', index === selectedIndex);
			button.setAttribute('aria-selected', index === selectedIndex ? 'true' : 'false');
		});
		if (this._selectedTab) {
			this._highlightedCitations = new Set();
			document.querySelector('#button-show-in-zotero').hidden = true;
			document.querySelector('#button-relink-item').hidden = false;
			document.querySelector('#button-addTo-library').hidden = true;
		}
		else {
			document.querySelector('#button-show-in-zotero').hidden = false;
			document.querySelector('#button-relink-item').hidden = true;
		}
		this._syncHereinafterInput();
		await this.refreshCitationList();
		await this.refreshItemList();
	},

	openAbbreviations: async function () {
		let abbreviationIO = {
			context: "document",
			items: this._items,
			styleTitle: document.title,
			// Lets the dialog annotate fields the current style never prints
			styleID: this._io.style
		};
		window.openDialog(
			'chrome://zotero/content/tools/abbreviations.xhtml',
			'citate-abbreviations',
			'chrome,modal,centerscreen,resizable,width=1050,height=720',
			abbreviationIO
		);
		if (!abbreviationIO.saved) {
			return;
		}
		this._io.abbreviationsChanged = true;
		for (let row of this._citationRows) {
			this._controller.updateIndex(row.fieldIndex);
		}
	},

	_initMappings: async function () {
		this._itemRows = this._items.map((item) => {
			let citedIn = [];
			let citedFieldIndices = [];
			return new Proxy(item, {
				get(target, prop) {
					if (prop == 'id' && !target.id) {
						return target.cslItemID;
					}
					if (prop == 'citedIn') {
						return citedIn;
					}
					if (prop == 'citedFieldIndices') {
						return citedFieldIndices;
					}
					return Reflect.get(...arguments);
				}
			});
		});
		this._uncitedItemRows = this._uncitedItems.map((item) => {
			return new Proxy(item, {
				get(target, prop) {
					if (prop == 'citedIn') {
						return [];
					}
					return Reflect.get(...arguments);
				}
			});
		});
		this._citationRows = await Promise.all(this._citations
			.map(async (citation, citationIndex) => {
				let fieldIndex = citation._documentFieldIndex ?? citationIndex;
				let isLinked = true;
				let citedItems = [];
				// check if all citation items are linked
				for (let citationItem of citation.citationItems) {
					this._itemRows.forEach((itemRow, itemIndex) => {
						if ([itemRow.id, itemRow.cslItemID].includes(citationItem.id)) {
							citedItems.push(itemIndex);
							itemRow.citedIn.push(citation.citationID);
							itemRow.citedFieldIndices.push(fieldIndex);
						}
					});
					if (typeof citationItem.id != 'number') {
						isLinked = false;
						break;
					}
				}
				let title = await this._controller.getCitationText(citation);
				let titleHTML = _escapeHTML(title);
				if (citation.properties.plainCitation != title) {
					let d = diff(citation.properties.plainCitation, title);
					titleHTML = d.map(([type, text]) => {
						text = _escapeHTML(text);
						if (type == 0) return text;
						if (type == -1) return `<span style="color: red; text-decoration: line-through">${text}</span>`;
						if (type == 1) return `<span style="color: green">${text}</span>`;
						return "";
					}).join('');
				}
				return {
					title: title,
					titleHTML,
					isLinked: isLinked,
					citedItems,
					fieldIndex,
					highlighted: this._highlightedCitations.has(citation.citationID),
					ref: citation
				};
			}));
	},

	/**
	 * Select citation in text
	 * @returns {Promise<void>}
	 * @private
	 */
	onCitationActivate: async function () {
		if (this._disableCitationActivate) return;
		const citation = this._getFocusedCitation();
		if (!citation) return;
		try {
			await this._controller.selectCitation(citation);
			const isCitationActivated = await this._controller.cursorInCitation(citation);
			if (isCitationActivated) {
				await this._controller.activateDocument();
				return;
			}
		}
		catch (e) { }
		// An error got thrown or wrong citation got activated, which means that some citations got deleted
		// and now the citation explorer dialog is not showing correct citations and citation
		// activation is not going to work right.

		var ps = Services.prompt;
		var title = Zotero.getString('general.warning');
		var message = Zotero.getString('integration.citationExplorer.citationsModified', [Zotero.appName]);
		ps.alert(window, title, message);
		this._disableCitationActivate = true;
		document.querySelector('#button-show-in-document').disabled = true;
		document.querySelector('#button-edit-citation').disabled = true;
	},

	/**
	 * Highlight items that are cited in citation
	 * @returns {Promise<void>}
	 * @private
	 */
	onCitationSelectionChange: async function () {
		let highlightedItems = [];
		for (let index of this._citationList.selection.selected) {
			let citation = this._renderedCitationRows[index]?.ref;
			if (!citation) {
				continue;
			}
			for (let item of citation.citationItems) {
				if (item.cslItemID) {
					highlightedItems.push(item.cslItemID);
				}
				else {
					highlightedItems.push(item.id);
				}
			}
		}
		this._itemList.setHighlightedRows(highlightedItems);
	},

	onCitationEdit: async function () {
		let citation = this._getFocusedCitation();
		if (!citation) return;
		this._io.openCitationDialog = citation._field;
		// Accept rather than close, so pending edits in the window are committed
		// and the backend proceeds to open the citation dialog
		document.querySelector('dialog').acceptDialog();
	},

	/**
	 * Highlight citations that contain item
	 * @returns {Promise<void>}
	 * @private
	 */
	onItemSelectionChange: async function () {
		if (this._selectedTab === 1) {
			this._syncHereinafterInput();
			return;
		}
		this._highlightedCitations = new Set();
		for (let selectedItemIndex of this._itemList.selection.selected) {
			let selectedRow = this._itemList.getRow(selectedItemIndex);
			if (!selectedRow) {
				continue;
			}
			for (let citationID of selectedRow.ref.citedIn) {
				this._highlightedCitations.add(citationID);
			}
		}
		const selectedRow = this._itemList.getRow(this._itemList.selection.focused);
		if (!selectedRow) {
			this._syncHereinafterInput();
			return;
		}
		const item = selectedRow.ref;
		const isUnlinked = typeof item.id != 'number';
		const isMultiple = this._itemList.selection.selected.size > 1;
		document.querySelector('#button-show-in-zotero').hidden = isMultiple || isUnlinked;
		document.querySelector('#button-relink-item').hidden = isMultiple || !isUnlinked;
		document.querySelector('#button-addTo-library').hidden = isMultiple || !isUnlinked;
		this._syncHereinafterInput();

		await this.refreshCitationList();
	},

	onItemActivate: async function () {
		if (this._itemList.selection.selected.size > 1) return;
		const item = this._itemList.getRow(this._itemList.selection.focused).ref;
		if (typeof item.id != 'number') {
			this.onItemRelink();
		}
		else {
			await Zotero.Utilities.Internal.showInLibrary(item);
		}
	},

	onItemRelink: async function () {
		let selectIO = { dataIn: null, dataOut: null, multiSelect: false, deferred: Zotero.Promise.defer() };
		window.openDialog('chrome://zotero/content/selectItemsDialog.xhtml', '',
			'chrome,dialog=no,centerscreen,resizable=yes', selectIO);

		await selectIO.deferred.promise;
		if (!selectIO.dataOut || !selectIO.dataOut.length) {
			return;
		}

		let items = await Zotero.Items.getAsync(selectIO.dataOut);
		if (!items.length) {
			return;
		}
		let treeRow = this._itemList.getRow(this._itemList.selection.focused);
		const oldItemID = treeRow.id;
		const itemIdx = this._itemRows.findIndex(row => row.id === treeRow.id);
		this._linkItem(items[0], oldItemID, itemIdx);

		await this._initMappings();
		await this.refreshCitationList();
		await this.refreshItemList();
	},

	_getSingleSelectedCitedItem: function () {
		if (this._selectedTab === 1 || !this._itemList || this._itemList.selection.selected.size !== 1) {
			return false;
		}
		let selectedIndex = Array.from(this._itemList.selection.selected)[0];
		let row = this._itemList.getRow(selectedIndex);
		return row ? row.ref : false;
	},

	//
	// Hereinafter drafts
	//

	_getHereinafterValue: function (item) {
		let itemID = item.cslItemID || item.id;
		if (this._hereinafterDrafts.has(itemID)) {
			return this._hereinafterDrafts.get(itemID).hereinafter;
		}
		return this._controller.getHereinafter(item);
	},

	_setHereinafterDraft: function (item, hereinafter) {
		let itemID = item.cslItemID || item.id;
		hereinafter = hereinafter ? ("" + hereinafter).trim() : "";
		if (this._getHereinafterValue(item).trim() === hereinafter
				&& !this._hereinafterDrafts.has(itemID)) {
			return false;
		}
		this._hereinafterDrafts.set(itemID, { item, hereinafter });
		window.isPristine = false;
		return true;
	},

	_initHereinafterEditor: async function () {
		if (!this._hereinafterEditorFrame.contentWindow?.editor) {
			await new Promise((resolve) => {
				this._hereinafterEditorFrame.addEventListener('load', resolve, { once: true });
			});
		}
		this._hereinafterEditor = this._hereinafterEditorFrame.contentWindow.editor;
		this._hereinafterEditor.onChange = this.onHereinafterInput.bind(this);
		this._hereinafterEditor.onFocus = this.onHereinafterFocus.bind(this);
		this._hereinafterEditor.onBlur = this.onHereinafterBlur.bind(this);
		this._setHereinafterEditorEnabled(false);
	},

	onHereinafterInput: function () {
		let item = this._getSingleSelectedCitedItem();
		if (!item) {
			return;
		}
		if (!this._setHereinafterDraft(item, this._hereinafterEditor.getContent())) {
			return;
		}
		let itemID = item.cslItemID || item.id;
		if (this._itemList && this._itemList._rowCache) {
			delete this._itemList._rowCache[itemID];
		}
		this._pendingHereinafterListRefresh = true;
	},

	onHereinafterFocus: function () {
		if (window.goUpdateGlobalEditMenuItems) {
			window.goUpdateGlobalEditMenuItems(true);
		}
	},

	onHereinafterBlur: function () {
		this._refreshHereinafterListIfNeeded();
	},

	_syncHereinafterInput: function () {
		if (!this._hereinafterEditor) {
			return;
		}
		let item = this._getSingleSelectedCitedItem();
		if (!item) {
			this._activeHereinafterItemID = undefined;
			this._hereinafterEditor.setContent("");
			this._setHereinafterEditorEnabled(false);
			return;
		}
		let itemID = item.cslItemID || item.id;
		if (this._activeHereinafterItemID === itemID && this._hereinafterEditor.hasFocus()) {
			return;
		}
		this._refreshHereinafterListIfNeeded();
		this._activeHereinafterItemID = itemID;
		this._setHereinafterEditorEnabled(true);
		this._hereinafterEditor.setContent(this._getHereinafterValue(item));
	},

	_refreshHereinafterListIfNeeded: function () {
		if (!this._pendingHereinafterListRefresh) {
			return;
		}
		this._pendingHereinafterListRefresh = false;
		this._itemList?.tree?.invalidate();
	},

	_setHereinafterEditorEnabled: function (enabled) {
		if (!this._hereinafterEditor) {
			return;
		}
		this._hereinafterEditorFrame.classList.toggle('disabled', !enabled);
		this._hereinafterEditor.setEnabled(enabled);
	},

	_getHereinafterDisplayHTML: function (html) {
		let div = document.createElement('div');
		Zotero.Utilities.Internal.renderItemTitle(html || "", div);
		return this._serializeHereinafterNodes(div.childNodes);
	},

	_serializeHereinafterNodes: function (nodes) {
		let html = "";
		for (let node of nodes) {
			if (node.nodeType === Node.TEXT_NODE) {
				html += Zotero.Utilities.htmlSpecialChars(node.nodeValue.replace(/\u200B/g, ""));
				continue;
			}
			if (node.nodeType !== Node.ELEMENT_NODE) {
				continue;
			}

			let childHTML = this._serializeHereinafterNodes(node.childNodes);
			let tagName = node.localName.toLowerCase();
			let style = node.style || {};
			if (tagName === 'br') {
				html += " ";
			}
			else if (tagName === 'i' || tagName === 'em' || style.fontStyle === 'italic') {
				html += childHTML ? `<i>${childHTML}</i>` : "";
			}
			else if (tagName === 'span' && style.fontVariant === 'small-caps') {
				html += childHTML ? `<span style="font-variant:small-caps;">${childHTML}</span>` : "";
			}
			else {
				html += childHTML;
			}
		}
		return html.replace(/\s+/g, " ").trim();
	},

	async addToLibraryAndLink() {
		var collectionID = this._addToTarget.objectType == 'collection' ? this._addToTarget.id : undefined;
		for (let index of this._itemList.selection.selected) {
			let treeRow = this._itemList.getRow(index);
			const oldItemID = treeRow.id;
			const itemIdx = this._itemRows.findIndex(row => row.id === treeRow.id);

			// Save item
			let item = treeRow.ref.clone(this._addToTarget.libraryID);
			if (collectionID) {
				item.addToCollection(collectionID);
			}
			await item.saveTx();
			this._linkItem(item, oldItemID, itemIdx);
		}
		await this._initMappings();
		await this.refreshCitationList();
		await this.refreshItemList();
	},

	_linkItem(item, oldItemID, itemIdx) {
		let hereinafter = this._getHereinafterValue(this._itemRows[itemIdx]);
		// For all citations where the item is cited
		for (let citationIndex of this._itemRows[itemIdx].citedFieldIndices) {
			let citation = this._citationByFieldIndex.get(citationIndex);
			if (!citation) {
				continue;
			}
			let citationItemIdx = citation.citationItems.findIndex(i => i.id == oldItemID);
			if (citationItemIdx === -1) {
				continue;
			}
			let citationItem = citation.citationItems[citationItemIdx];
			// Update the citation with the new item
			citationItem.id = item.id;
			citationItem.uris = this._controller.getURIsForItemID(citationItem.id);
			// Mark citation for an update with citeproc and write changes to doc
			this._controller.updateIndex(citationIndex);
		}
		this._items[itemIdx] = item;
		if (hereinafter) {
			this._setHereinafterDraft(this._itemRows[itemIdx], "");
			this._setHereinafterDraft(item, hereinafter);
		}
	},

	buildAddToLibraryContextMenu(event) {
		var menu = document.querySelector('#item-addTo-menu');
		// Don't trigger rebuilding on nested popupmenu open/close
		if (event.target != menu) {
			return;
		}
		// Clear previous items
		while (menu.firstChild) {
			menu.removeChild(menu.firstChild);
		}

		let target = Zotero.Prefs.get('documentCitations.lastAddToTarget');
		if (!target) {
			target = "L" + Zotero.Libraries.userLibraryID;
		}

		var libraries = Zotero.Libraries.getAll();
		for (let library of libraries) {
			if (!library.editable || library.libraryType == 'publications') {
				continue;
			}
			Zotero.Utilities.Internal.createMenuForTarget(
				library,
				menu,
				target,
				function (event, libraryOrCollection) {
					if (event.target.tagName == 'menu') {
						Zotero.Promise.coroutine(function* () {
							// Simulate menuitem flash on OS X
							if (Zotero.isMac) {
								event.target.setAttribute('_moz-menuactive', false);
								yield Zotero.Promise.delay(50);
								event.target.setAttribute('_moz-menuactive', true);
								yield Zotero.Promise.delay(50);
								event.target.setAttribute('_moz-menuactive', false);
								yield Zotero.Promise.delay(50);
								event.target.setAttribute('_moz-menuactive', true);
							}
							menu.hidePopup();

							ZoteroDocumentCitations.setAddToTarget(libraryOrCollection);
							event.stopPropagation();
						})();
					}
					else {
						ZoteroDocumentCitations.setAddToTarget(libraryOrCollection);
						event.stopPropagation();
					}
				}
			);
		}
	},

	setAddToTarget(translationTarget) {
		this._addToTarget = translationTarget;
		Zotero.Prefs.set('documentCitations.lastAddToTarget', translationTarget.treeViewID);
		this.setAddToButton();
	},

	setAddToButton() {
		var label = Zotero.getString('pane.item.addTo', this._addToTarget.name);
		var elem = document.querySelector('#button-addTo-library');
		elem.label = label;
		elem.title = label;
		elem.image = this._addToTarget.treeViewImage;
	},


	/**
	 * @param {String} s
	 * @return {String}
	 */
	_normalizeSearch(s) {
		return Zotero.Utilities.removeDiacritics(
			Zotero.Utilities.trimInternal(s).toLowerCase(),
			true);
	},

	_getFocusedCitation() {
		if (!this._citationList || this._citationList.selection.focused === undefined) {
			return false;
		}
		return this._renderedCitationRows[this._citationList.selection.focused]?.ref || false;
	},

};
