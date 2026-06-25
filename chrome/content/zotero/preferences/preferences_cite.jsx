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
var { JurisLitCitationMacros } = ChromeUtils.importESModule('chrome://zotero/content/integration/citationMacros.mjs');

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
		let macroEditor = document.getElementById("citationMacroEditor");
		if (macroEditor) {
			macroEditor.addEventListener("input", () => this.updateCitationMacroValidation());
		}
		document.querySelector('#zotero-prefpane-cite').addEventListener('showing', () => {
			this._tree.invalidate();
		});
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
		this.citationMacros = await JurisLitCitationMacros.getDefinitions();
		if (selectedID) {
			this.selectedCitationMacroID = selectedID;
		}
		if (!this.selectedCitationMacroID || !this.citationMacros.some(macro => macro.id == this.selectedCitationMacroID)) {
			this.selectedCitationMacroID = this.citationMacros[0]?.id || null;
		}
		this._renderCitationMacroList();
		this._loadSelectedCitationMacroEditor();
	},

	selectCitationMacro: function (id) {
		this.selectedCitationMacroID = id;
		this._renderCitationMacroList();
		this._loadSelectedCitationMacroEditor();
	},

	addCitationMacro: function () {
		let id = this._makeUniqueCitationMacroID("new-macro");
		let definition = {
			id,
			label: "New Macro",
			enabled: true,
			priority: 0,
			itemType: "document",
			examples: ["\\macro value"],
			patterns: [
				{
					regex: "^\\\\macro\\s*(?<value>.+)$",
					flags: "i"
				}
			],
			fields: {
				title: {
					capture: "value",
					normalizers: ["trim", "normalize-spaces"]
				}
			},
			uri: {
				template: `juris-lit:macro:${id}:{value}`,
				fields: {
					value: {
						capture: "value",
						normalizers: ["trim", "normalize-spaces", "lowercase", "uri-component"]
					}
				}
			}
		};
		this.selectedCitationMacroID = null;
		let editor = document.getElementById("citationMacroEditor");
		editor.value = JSON.stringify(definition, null, 2);
		this.updateCitationMacroValidation();
	},

	duplicateCitationMacro: function () {
		let definition = this._getCurrentCitationMacroDefinition();
		if (!definition) {
			return;
		}
		definition.id = this._makeUniqueCitationMacroID(`${definition.id || "macro"}-copy`);
		definition.label = `${definition.label || definition.id} Copy`;
		definition.enabled = false;
		this.selectedCitationMacroID = null;
		let editor = document.getElementById("citationMacroEditor");
		editor.value = JSON.stringify(definition, null, 2);
		this.updateCitationMacroValidation();
	},

	saveCitationMacro: async function () {
		let definition = this._getCurrentCitationMacroDefinition();
		if (!definition) {
			return;
		}
		try {
			let saved = await JurisLitCitationMacros.saveDefinition(definition);
			await this.refreshCitationMacros(saved.id);
			this._setCitationMacroValidation([`Saved '${saved.label || saved.id}'.`], "info");
		}
		catch (e) {
			Zotero.logError(e);
			this._setCitationMacroValidation([e.message], "error");
		}
	},

	deleteCitationMacro: async function () {
		let definition = this._getCurrentCitationMacroDefinition();
		let id = definition?.id || this.selectedCitationMacroID;
		if (!id) {
			return;
		}
		if (!Services.prompt.confirm(window, "", `Delete citation macro '${id}'?`)) {
			return;
		}
		await JurisLitCitationMacros.deleteDefinition(id);
		await this.refreshCitationMacros();
	},

	importCitationMacros: async function () {
		let fp = new FilePicker();
		fp.init(window, "Import Citation Macros", fp.modeOpen);
		fp.appendFilter("JSON", "*.json");
		fp.appendFilters(fp.filterAll);
		let rv = await fp.show();
		if (rv != fp.returnOK && rv != fp.returnReplace) {
			return;
		}
		try {
			let file = Zotero.File.pathToFile(fp.file);
			let data = JSON.parse(Zotero.File.getContents(file));
			let imported = await JurisLitCitationMacros.importDefinitions(data);
			await this.refreshCitationMacros(imported[0]?.id);
			this._setCitationMacroValidation([`Imported ${imported.length} citation macro${imported.length == 1 ? "" : "s"}.`], "info");
		}
		catch (e) {
			Zotero.logError(e);
			this._setCitationMacroValidation([`Unable to import citation macros: ${e.message}`], "error");
		}
	},

	exportCitationMacros: async function () {
		let fp = new FilePicker();
		fp.init(window, "Export Citation Macros", fp.modeSave);
		fp.appendFilter("JSON", "*.json");
		fp.defaultExtension = "json";
		fp.defaultString = "juris-lit-citation-macros.json";
		let rv = await fp.show();
		if (rv != fp.returnOK && rv != fp.returnReplace) {
			return;
		}
		let definitions = await JurisLitCitationMacros.getDefinitions();
		await Zotero.File.putContentsAsync(fp.file, JSON.stringify(definitions, null, 2));
		this._setCitationMacroValidation([`Exported ${definitions.length} citation macro${definitions.length == 1 ? "" : "s"}.`], "info");
	},

	resetCitationMacros: async function () {
		if (!Services.prompt.confirm(window, "", "Reset citation macros to the Juris-Lit defaults?")) {
			return;
		}
		await JurisLitCitationMacros.resetDefaults();
		await this.refreshCitationMacros();
		this._setCitationMacroValidation(["Restored default citation macros."], "info");
	},

	updateCitationMacroValidation: function () {
		let definition = this._getCurrentCitationMacroDefinition({ suppressErrors: true });
		if (!definition) {
			this._setCitationMacroValidation(["Invalid JSON."], "error");
			return;
		}
		let errors = JurisLitCitationMacros.validateDefinition(definition);
		let messages = [];
		if (errors.length) {
			messages.push(...errors);
		}
		else {
			messages.push("Definition is valid.");
		}
		let fields = JurisLitCitationMacros.getKnownFieldInfo(definition.itemType).map(field => field.cslField);
		if (fields.length) {
			messages.push(`Valid fields for ${definition.itemType}: ${fields.join(", ")}`);
		}
		messages.push(`Available normalizers: ${Object.keys(JurisLitCitationMacros.normalizers).join(", ")}`);
		this._setCitationMacroValidation(messages, errors.length ? "error" : "info");
	},

	_renderCitationMacroList: function () {
		let list = document.getElementById("citationMacroList");
		if (!list) {
			return;
		}
		list.replaceChildren();
		let table = this._createHTMLNode("table", { class: "citation-macro-table" });
		let thead = this._createHTMLNode("thead");
		let headerRow = this._createHTMLNode("tr");
		for (let label of ["Enabled", "ID", "Label", "Item Type", "Priority"]) {
			headerRow.append(this._createHTMLNode("th", {}, label));
		}
		thead.append(headerRow);
		table.append(thead);

		let tbody = this._createHTMLNode("tbody");
		for (let macro of this.citationMacros || []) {
			let row = this._createHTMLNode("tr", {
				class: macro.id == this.selectedCitationMacroID ? "selected" : ""
			});
			row.addEventListener("click", () => this.selectCitationMacro(macro.id));

			let enabledCell = this._createHTMLNode("td");
			let checkbox = this._createHTMLNode("input", { type: "checkbox" });
			checkbox.checked = !!macro.enabled;
			checkbox.addEventListener("click", event => event.stopPropagation());
			checkbox.addEventListener("change", async event => {
				let updated = { ...macro, enabled: event.target.checked };
				try {
					await JurisLitCitationMacros.saveDefinition(updated);
					await this.refreshCitationMacros(updated.id);
				}
				catch (e) {
					Zotero.logError(e);
					this._setCitationMacroValidation([e.message], "error");
				}
			});
			enabledCell.append(checkbox);
			row.append(
				enabledCell,
				this._createHTMLNode("td", {}, macro.id),
				this._createHTMLNode("td", {}, macro.label),
				this._createHTMLNode("td", {}, macro.itemType),
				this._createHTMLNode("td", {}, String(macro.priority || 0))
			);
			tbody.append(row);
		}
		table.append(tbody);
		list.append(table);
	},

	_loadSelectedCitationMacroEditor: function () {
		let editor = document.getElementById("citationMacroEditor");
		if (!editor) {
			return;
		}
		let selected = (this.citationMacros || []).find(macro => macro.id == this.selectedCitationMacroID);
		editor.value = selected ? JSON.stringify(selected, null, 2) : "";
		this.updateCitationMacroValidation();
	},

	_getCurrentCitationMacroDefinition: function ({ suppressErrors = false } = {}) {
		let editor = document.getElementById("citationMacroEditor");
		if (!editor || !editor.value.trim()) {
			return null;
		}
		try {
			return JSON.parse(editor.value);
		}
		catch (e) {
			if (!suppressErrors) {
				this._setCitationMacroValidation([`Invalid JSON: ${e.message}`], "error");
			}
			return null;
		}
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

	_setCitationMacroValidation: function (messages, status = "info") {
		let validation = document.getElementById("citationMacroValidation");
		if (!validation) {
			return;
		}
		validation.dataset.status = status;
		validation.textContent = (messages || []).join("\n");
	},

	_createHTMLNode: function (name, attributes = {}, textContent = null) {
		let node = document.createElementNS("http://www.w3.org/1999/xhtml", name);
		for (let [attribute, value] of Object.entries(attributes)) {
			if (value !== undefined && value !== null && value !== "") {
				node.setAttribute(attribute, value);
			}
		}
		if (textContent !== null) {
			node.textContent = textContent;
		}
		return node;
	},
	
	/**
	 * Shows an error if import fails
	 **/
	styleImportError: function () {
		alert(Zotero.getString('styles.installError', "This"));
	}
}
