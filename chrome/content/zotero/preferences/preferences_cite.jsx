/*
    ***** BEGIN LICENSE BLOCK *****
    
    Copyright © 2006–2013 Center for History and New Media
                     George Mason University, Fairfax, Virginia, USA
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

"use strict";

var { FilePicker } = ChromeUtils.importESModule('chrome://zotero/content/modules/filePicker.mjs');
var { CitateCitationMacros } = ChromeUtils.importESModule('chrome://zotero/content/integration/citationMacros.mjs');

var React = require('react');
var ReactDOM = require('react-dom');
var VirtualizedTable = require('components/virtualized-table');
var { makeRowRenderer } = VirtualizedTable;

Zotero_Preferences.Cite = {
	styles: [],
	wordPluginResourcePaths: {
		libreOffice: 'zotero-libreoffice-integration',
		macWord: 'zotero-macword-integration',
		winWord: 'zotero-winword-integration'
	},

	init: async function () {
		// Init word plugin sections
		let wordPlugins = [];
		if (Zotero.isWin) {
			wordPlugins.push('winWord');
			document.getElementById('word-macro-pill-settings').hidden = false;
			let syncPill = () => {
				document.getElementById('word-macro-pill').disabled
					= !Zotero.Prefs.get('integration.inlineMacroCapture');
			};
			syncPill();
			let master = document.getElementById('inline-macro-capture');
			master.addEventListener('synctopreference', syncPill);
			master.addEventListener('syncfrompreference', syncPill);
		}
		else if (Zotero.isMac) {
			wordPlugins.push('macWord');
		}
		wordPlugins.push('libreOffice');
		await Zotero.Promise.delay();
		for (let wordPlugin of wordPlugins) {
			// This is the weirdest indirect code, but let's not fix what's not broken
			try {
				const { Installer } = ChromeUtils.importESModule(`resource://${this.wordPluginResourcePaths[wordPlugin]}/installer.mjs`);
				(new Installer(true)).showPreferences(document);
			}
			catch (e) {
				Zotero.logError(e);
			}
		}
		await this.refreshStylesList();
		await this.refreshCitationMacros();
		this.updateSmallCapsStyleNameState();
		document.getElementById('use-small-caps').addEventListener('syncfrompreference',
			() => this.updateSmallCapsStyleNameState());
		document.querySelector('#zotero-prefpane-cite').addEventListener('showing', () => {
			this._tree.invalidate();
			this._macrosTree?.invalidate();
		});
	},


	updateSmallCapsStyleNameState: function () {
		// The checkbox's preference binding may not have synced yet at init,
		// so read the pref itself
		document.getElementById('small-caps-style-name').disabled
			= !Zotero.Prefs.get('integration.useSmallCaps');
	},
	
	
	/**
	 * Refreshes the list of styles in the styles pane
	 * @param {String} cslID Style to select
	 * @return {Promise}
	 */
	refreshStylesList: async function (cslID) {
		Zotero.debug("Refreshing styles list");
		
		await Zotero.Styles.init();
		this.styles = Zotero.Styles.getVisible()
			.map((style) => {
				var updated = Zotero.Date.sqlToDate(style.updated, true);
				return {
					title: style.title,
					updated: updated ? updated.toLocaleDateString() : "",
					remove: {
						iconKey: "minus-circle",
						onClick: async (index, event) => {
							// if the clicks happened via keyboard, refocus the next row's button
							if (event.type == "keydown" && document.activeElement == event.target) {
								this._tabIntoIcon = true;
							}
							let cslID = Zotero.Styles.getVisible()[index].styleID;
							this.deleteStyle([cslID]);
						},
						isFocusable: true,
						ariaLabel: Zotero.getString("general.remove")
					}
				};
			});
		
		if (!this._tree) {
			const columns = [
				{
					dataKey: "title",
					label: "zotero.preferences.cite.styles.styleManager.title",
				},
				{
					dataKey: "updated",
					label: "zotero.preferences.cite.styles.styleManager.updated",
					fixedWidth: true,
					width: 100
				},
				{
					dataKey: "remove",
					label: Zotero.getString("preferences-styleManager-remove"),
					htmlLabel: ' ',
					fixedWidth: true,
					width: 24,
					type: "button"
				}
			];
			var handleKeyDown = (event) => {
				if (event.key == 'Delete' || Zotero.isMac && event.key == 'Backspace') {
					Zotero_Preferences.Cite.deleteStyle();
					return false;
				}
			};

			await new Promise((resolve) => {
				ReactDOM.createRoot(document.getElementById("styleManager")).render(
					<VirtualizedTable
						getRowCount={() => this.styles.length}
						id="styleManager-table"
						ref={(ref) => {
							this._tree = ref;
							resolve();
						}}
						renderItem={makeRowRenderer(index => this.styles[index])}
						showHeader={true}
						multiSelect={false}
						columns={columns}
						staticColumns={true}
						disableFontSizeScaling={true}
						onKeyDown={handleKeyDown}
						getRowString={index => this.styles[index].title}
					/>
				);
			});

			// Fix style manager showing partially blank until scrolled
			setTimeout(() => {
				this._tree.invalidate();
				// Pre-select first item if nothing is selected
				if (this._tree.selection.selected.size == 0) {
					this._tree.selection.select(0);
				}
			});
		}
		else {
			this._tree.invalidate();
		}
		if (cslID) {
			var styles = Zotero.Styles.getVisible();
			var index = styles.findIndex(style => style.styleID == cslID);
			if (index != -1) {
				this._tree.selection.select(index);
			}
		}
		else if ([...this._tree.selection.selected].some(i => i >= this.styles.length)) {
			this._tree.selection.select(this.styles.length - 1);
		}
		if (this._tabIntoIcon) {
			document.querySelector("#styleManager-table .row.selected .icon-action").focus();
			this._tabIntoIcon = false;
		}
	},
	
	
	openStylesPage: function () {
		Zotero.openInViewer("https://www.zotero.org/styles/");
	},
	
	
	/**
	 * Adds a new style to the style pane
	 **/
	addStyle: async function () {
		var fp = new FilePicker();
		fp.init(window, Zotero.getString("zotero.preferences.styles.addStyle"), fp.modeOpen);
		
		fp.appendFilter("CSL Style", "*.csl");
		
		var rv = await fp.show();
		if (rv == fp.returnOK || rv == fp.returnReplace) {
			try {
				await Zotero.Styles.install(
					{
						file: Zotero.File.pathToFile(fp.file)
					},
					fp.file,
					true
				);
			}
			catch (e) {
				(new Zotero.Exception.Alert("styles.install.unexpectedError",
					fp.file, "styles.install.title", e)).present()
			}
		}
	},
	
	
	/**
	 * Deletes selected styles from the styles pane
	 * @param {Array} cslIDs Array of CSL IDs to delete
	 **/
	deleteStyle: async function (cslIDs = []) {
		// get selected cslIDs
		var styles = Zotero.Styles.getVisible();
		// if style ids are not provided, get them from the selection
		if (cslIDs.length == 0) {
			for (let index of this._tree.selection.selected.keys()) {
				cslIDs.push(styles[index].styleID);
			}
		}
		
		if(cslIDs.length == 0) {
			return;
		} else if(cslIDs.length == 1) {
			var selectedStyle = Zotero.Styles.get(cslIDs[0])
			var text = Zotero.getString('styles.deleteStyle', selectedStyle.title);
		} else {
			var text = Zotero.getString('styles.deleteStyles');
		}
		
		var ps = Services.prompt;
		if(ps.confirm(null, '', text)) {
			// delete if requested
			if(cslIDs.length == 1) {
				await selectedStyle.remove();
			} else {
				for(var i=0; i<cslIDs.length; i++) {
					await Zotero.Styles.get(cslIDs[i]).remove();
				}
			}
			
			await this.refreshStylesList();
		}
	},
	
	resetStyles: async function () {
		var ps = Services.prompt;
		
		var buttonFlags = (ps.BUTTON_POS_0) * (ps.BUTTON_TITLE_IS_STRING)
			+ (ps.BUTTON_POS_1) * (ps.BUTTON_TITLE_CANCEL);
		
		var index = ps.confirmEx(null,
			Zotero.getString('general.warning'),
			Zotero.getString('zotero.preferences.advanced.resetStyles.changesLost'),
			buttonFlags,
			Zotero.getString('zotero.preferences.advanced.resetStyles'),
			null, null, null, {});
		
		if (index == 0) {
			let button = document.getElementById('reset-styles-button');
			button.disabled = true;
			try {
				await Zotero.Schema.resetStyles()
				if (Zotero_Preferences.Export) {
					Zotero_Preferences.Export.populateQuickCopyList();
				}
			}
			finally {
				button.disabled = false;
			}
			this.refreshStylesList();
		}
	},

	refreshCitationMacros: async function (selectedID = null) {
		this.citationMacros = await CitateCitationMacros.getDefinitions();

		if (!this._macrosTree) {
			const columns = [
				{
					dataKey: "enabled",
					label: "preferences-citation-macros-column-enabled",
					type: "checkbox",
					fixedWidth: true,
					width: 28
				},
				{
					dataKey: "label",
					label: "preferences-citation-macros-column-label",
					flex: 2
				},
				{
					dataKey: "trigger",
					label: "preferences-citation-macros-column-trigger",
					flex: 1
				},
				{
					dataKey: "itemType",
					label: "preferences-citation-macros-column-item-type",
					flex: 1
				},
				{
					dataKey: "jurisdiction",
					label: "preferences-citation-macros-column-jurisdiction",
					flex: 2
				}
			];
			let handleKeyDown = (event) => {
				if (event.key == 'Delete' || Zotero.isMac && event.key == 'Backspace') {
					this.deleteCitationMacro();
					return false;
				}
				if (event.key == ' ') {
					this.toggleCitationMacroEnabled();
					return false;
				}
				return true;
			};
			await new Promise((resolve) => {
				ReactDOM.createRoot(document.getElementById("citationMacroList")).render(
					<VirtualizedTable
						getRowCount={() => this.citationMacros.length}
						id="citationMacroList-table"
						ref={(ref) => {
							this._macrosTree = ref;
							resolve();
						}}
						renderItem={makeRowRenderer(index => this._getCitationMacroRow(index))}
						showHeader={true}
						multiSelect={false}
						columns={columns}
						staticColumns={true}
						disableFontSizeScaling={true}
						onSelectionChange={() => this.updateCitationMacroButtons()}
						onKeyDown={handleKeyDown}
						onActivate={() => this.editCitationMacro()}
						getRowString={index => this.citationMacros[index]?.label || ""}
					/>
				);
			});
			setTimeout(() => this._macrosTree.invalidate());
		}
		else {
			this._macrosTree.invalidate();
		}

		if (selectedID) {
			let index = this.citationMacros.findIndex(macro => macro.id == selectedID);
			if (index != -1) {
				this._macrosTree.selection.select(index);
			}
		}
		else if ([...this._macrosTree.selection.selected].some(i => i >= this.citationMacros.length)) {
			this._macrosTree.selection.clearSelection();
		}
		this.updateCitationMacroButtons();
	},

	updateCitationMacroButtons: function () {
		let noSelection = !this._getSelectedCitationMacro();
		for (let id of ["citationMacroEdit", "citationMacroDuplicate", "citationMacroDelete"]) {
			document.getElementById(id).disabled = noSelection;
		}
	},

	_getCitationMacroRow: function (index) {
		let macro = this.citationMacros[index];
		let itemTypeID = Zotero.ItemTypes.getID(macro.itemType);
		return {
			enabled: !!macro.enabled,
			label: macro.label,
			trigger: `\\${macro.trigger}`,
			itemType: itemTypeID ? Zotero.ItemTypes.getLocalizedString(itemTypeID) : macro.itemType,
			jurisdiction: Zotero.Utilities.Item.jurisdictionNameFromID(macro.jurisdiction, true)
				|| macro.jurisdiction
		};
	},

	_getSelectedCitationMacro: function () {
		let index = this._macrosTree?.selection.focused;
		if (index === undefined || !this._macrosTree.selection.isSelected(index)) {
			return null;
		}
		return this.citationMacros[index] || null;
	},

	addCitationMacro: async function () {
		await this._openCitationMacroEditor({
			id: "",
			label: "",
			enabled: true,
			trigger: "",
			itemType: "statute",
			jurisdiction: "us",
			examples: [],
			fixedFields: {
				"container-title": ""
			},
			before: null,
			after: {
				field: "section",
				defaultLocatorType: "section"
			},
			uriTemplate: ""
		}, { isNew: true });
	},

	editCitationMacro: async function () {
		let macro = this._getSelectedCitationMacro();
		if (!macro) {
			return;
		}
		await this._openCitationMacroEditor(macro, { originalID: macro.id });
	},

	duplicateCitationMacro: async function () {
		let macro = this._getSelectedCitationMacro();
		if (!macro) {
			return;
		}
		let copy = JSON.parse(JSON.stringify(macro));
		copy.id = this._makeUniqueCitationMacroID(`${copy.id}-copy`);
		copy.label = Zotero.getString("citate.citationMacros.copyLabel", copy.label || copy.id);
		// Leave the copy disabled so two enabled macros do not share a trigger
		copy.enabled = false;
		await this._openCitationMacroEditor(copy, { isNew: true });
	},

	toggleCitationMacroEnabled: async function () {
		let macro = this._getSelectedCitationMacro();
		if (!macro) {
			return;
		}
		try {
			await CitateCitationMacros.saveDefinition({ ...macro, enabled: !macro.enabled });
			await this.refreshCitationMacros(macro.id);
		}
		catch (e) {
			Zotero.logError(e);
		}
	},

	_openCitationMacroEditor: async function (definition, { isNew = false, originalID = null } = {}) {
		let io = {
			definition,
			isNew,
			existingIDs: (this.citationMacros || [])
				.map(macro => macro.id)
				.filter(id => id != originalID),
			ok: false
		};
		window.openDialog(
			'chrome://zotero/content/preferences/citationMacroEditor.xhtml',
			'citation-macro-editor',
			'chrome,modal,centerscreen,resizable=yes',
			io
		);
		if (!io.ok) {
			return;
		}
		try {
			let saved = await CitateCitationMacros.saveDefinition(io.definition, { originalID });
			await this.refreshCitationMacros(saved.id);
		}
		catch (e) {
			Zotero.logError(e);
			Services.prompt.alert(window, Zotero.getString("general.error"), e.message);
		}
	},

	deleteCitationMacro: async function () {
		let macro = this._getSelectedCitationMacro();
		if (!macro) {
			return;
		}
		if (!Services.prompt.confirm(
			window,
			"",
			Zotero.getString("citate.citationMacros.deleteConfirm", macro.label || macro.id)
		)) {
			return;
		}
		await CitateCitationMacros.deleteDefinition(macro.id);
		await this.refreshCitationMacros();
	},

	importCitationMacros: async function () {
		let fp = new FilePicker();
		fp.init(window, Zotero.getString("citate.citationMacros.import"), fp.modeOpen);
		fp.appendFilter("JSON", "*.json");
		fp.appendFilters(fp.filterAll);
		let rv = await fp.show();
		if (rv != fp.returnOK && rv != fp.returnReplace) {
			return;
		}
		try {
			let file = Zotero.File.pathToFile(fp.file);
			let data = JSON.parse(Zotero.File.getContents(file));
			let imported = await CitateCitationMacros.importDefinitions(data);
			await this.refreshCitationMacros(imported[0]?.id);
		}
		catch (e) {
			Zotero.logError(e);
			Services.prompt.alert(window, Zotero.getString("general.error"), e.message);
		}
	},

	exportCitationMacros: async function () {
		let fp = new FilePicker();
		fp.init(window, Zotero.getString("citate.citationMacros.export"), fp.modeSave);
		fp.appendFilter("JSON", "*.json");
		fp.defaultExtension = "json";
		fp.defaultString = "citate-citation-macros.json";
		let rv = await fp.show();
		if (rv != fp.returnOK && rv != fp.returnReplace) {
			return;
		}
		let definitions = await CitateCitationMacros.getDefinitions();
		await Zotero.File.putContentsAsync(fp.file, JSON.stringify(definitions, null, 2));
	},

	resetCitationMacros: async function () {
		if (!Services.prompt.confirm(
			window,
			"",
			Zotero.getString("citate.citationMacros.resetConfirm")
		)) {
			return;
		}
		await CitateCitationMacros.resetDefaults();
		await this.refreshCitationMacros();
	},

	_makeUniqueCitationMacroID: function (baseID) {
		let existing = new Set((this.citationMacros || []).map(macro => macro.id));
		let id = baseID;
		let suffix = 2;
		while (existing.has(id)) {
			id = `${baseID}-${suffix++}`;
		}
		return id;
	},
	
	/**
	 * Shows an error if import fails
	 **/
	styleImportError: function () {
		alert(Zotero.getString('styles.installError', "This"));
	}
}
