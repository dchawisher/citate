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

const CITATION_MACRO_ABOVE_LINE_FIELDS = {
	case: [
		"caseName", "shortTitle", "dateDecided", "jurisdiction", "court", "division", "history",
		"reporterVolume", "yearAsVolume", "reporter", "archive", "firstPage", "archiveLocation",
		"callNumber", "docketNumber", "documentName", "documentNumber", "filingDate"
	],
	code: [
		"title", "shortTitle", "jurisdiction", "date", "codeNumber", "volume", "code", "section", "number"
	],
	article: [
		"title", "shortTitle", "date", "volume", "codeNumber", "publicationTitle", "code", "issue", "pages",
		"DOI", "url"
	],
	majorText: [
		"title", "shortTitle", "edition", "date", "volume", "publicationTitle", "number", "authority", "url"
	],
	legalCommentary: [
		"title", "edition", "date", "volume", "publicationTitle", "section"
	],
	document: [
		"title", "shortTitle", "date", "type", "publisher", "place", "versionNumber", "url"
	],
	recording: [
		"title", "shortTitle", "date", "publicationTitle", "number", "medium", "publisher", "place",
		"runningTime", "url"
	],
	webpage: [
		"title", "shortTitle", "date", "publicationTitle", "type", "url", "accessDate"
	],
	other: [
		"title", "shortTitle", "date", "type", "publicationTitle", "number", "publisher", "place",
		"medium", "versionNumber", "url"
	]
};

const CITATION_MACRO_FIELD_ALIASES = {
	shortTitle: "title-short"
};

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
		this._ensureCitationMacroItemTypeFamilies();
		await this.refreshCitationMacros();
		let macroEditor = document.getElementById("citationMacroAdvancedEditor");
		if (macroEditor) {
			macroEditor.addEventListener("input", () => this.updateCitationMacroValidation({ fromJSON: true }));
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
			itemType: "statute",
			type: "legislation",
			jurisdiction: "us",
			trigger: "macro",
			examples: ["\\macro value"],
			fields: {
				jurisdiction: { value: "us" },
				"container-title": { value: "Reporter" },
				section: {
					capture: "after",
					defaultLocatorType: "section"
				}
			},
			uri: {
				template: `juris-lit:macro:${id}:{jurisdiction}:{value}`,
				fields: {
					jurisdiction: {
						value: "us",
						normalizers: ["lowercase", "uri-component"]
					},
					value: {
						capture: "after",
						normalizers: ["uri-component"]
					}
				}
			}
		};
		this.selectedCitationMacroID = null;
		this._loadCitationMacroEditor(definition);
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
		this._loadCitationMacroEditor(definition);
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

	applyCitationMacroJSON: function () {
		let definition = this._getCurrentCitationMacroDefinition({ suppressErrors: false, fromJSON: true });
		if (!definition) {
			return;
		}
		this.selectedCitationMacroID = null;
		this._loadCitationMacroEditor(definition);
	},

	updateCitationMacroValidation: function ({ fromJSON = false } = {}) {
		let definition = this._getCurrentCitationMacroDefinition({ suppressErrors: true, fromJSON });
		if (!definition) {
			this._setCitationMacroValidation([fromJSON ? "Invalid JSON." : "Complete the required macro fields."], "error");
			return;
		}
		if (!fromJSON) {
			this._syncCitationMacroJSON(definition);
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
		for (let label of ["Enabled", "ID", "Label", "Item Type", "Jurisdiction", "Priority"]) {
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
				this._createHTMLNode("td", {}, this._getCitationMacroItemTypeLabel(macro.itemType || macro.type)),
				this._createHTMLNode("td", {}, macro.jurisdiction || this._getTemplateValue(macro.fields?.jurisdiction)),
				this._createHTMLNode("td", {}, String(macro.priority || 0))
			);
			tbody.append(row);
		}
		table.append(tbody);
		list.append(table);
	},

	_loadSelectedCitationMacroEditor: function () {
		let selected = (this.citationMacros || []).find(macro => macro.id == this.selectedCitationMacroID);
		this._loadCitationMacroEditor(selected || null);
	},

	_loadCitationMacroEditor: function (definition) {
		let form = document.getElementById("citationMacroEditorForm");
		if (!form) {
			return;
		}
		form.replaceChildren();
		if (!definition) {
			this._editingCitationMacroItemType = null;
			this._syncCitationMacroJSON(null);
			this.updateCitationMacroValidation();
			return;
		}
		this._editingCitationMacroItemType = definition.itemType || definition.type || "document";
		form.append(
			this._renderCitationMacroGeneralSection(definition),
			this._renderCitationMacroFieldsSection(definition),
			this._renderCitationMacroURISection(definition)
		);
		this._syncCitationMacroJSON(this._definitionFromCitationMacroForm());
		this.updateCitationMacroValidation();
	},

	_getCurrentCitationMacroDefinition: function ({ suppressErrors = false, fromJSON = false } = {}) {
		if (fromJSON) {
			let editor = document.getElementById("citationMacroAdvancedEditor");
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
		}
		let definition = this._definitionFromCitationMacroForm();
		if (!definition?.id && !definition?.itemType) {
			return null;
		}
		return definition;
	},

	_renderCitationMacroGeneralSection: function (definition) {
		let section = this._createHTMLNode("fieldset");
		section.append(this._createHTMLNode("legend", {}, "General"));
		let grid = this._createHTMLNode("div", { class: "citation-macro-grid" });
		let jurisdiction = definition.jurisdiction || this._getTemplateValue(definition.fields?.jurisdiction) || "";
		this._appendCitationMacroControl(grid, "ID", "citationMacroID", "text", definition.id || "");
		this._appendCitationMacroControl(grid, "Label", "citationMacroLabel", "text", definition.label || "");
		this._appendCitationMacroTypeControls(grid, definition);
		this._appendCitationMacroControl(grid, "Trigger", "citationMacroTrigger", "text", definition.trigger || definition.literalTrigger || definition.id || "");
		this._appendCitationMacroControl(grid, "Priority", "citationMacroPriority", "number", String(definition.priority || 0));
		this._appendCitationMacroJurisdictionControl(grid, jurisdiction);
		this._appendCitationMacroControl(grid, "Examples", "citationMacroExamples", "textarea", (definition.examples || []).join("\n"));
		let enabledLabel = this._createHTMLNode("label", { for: "citationMacroEnabled" }, "Enabled");
		let enabled = this._createHTMLNode("input", { id: "citationMacroEnabled", type: "checkbox" });
		enabled.checked = definition.enabled !== false;
		enabled.addEventListener("change", () => this.updateCitationMacroValidation());
		grid.append(enabledLabel, enabled);
		section.append(grid);
		return section;
	},

	_appendCitationMacroTypeControls: function (grid, definition) {
		let itemTypeID = this._getCitationMacroItemTypeID(definition.itemType || definition.type);
		let familyID = Zotero.JurisLitItemTypeFamilies.getFamilyIDForType(itemTypeID);

		grid.append(this._createHTMLNode("label", { for: "citationMacroItemTypeFamily" }, "Family"));
		let familyMenu = this._createHTMLNode("select", { id: "citationMacroItemTypeFamily" });
		for (let family of Zotero.JurisLitItemTypeFamilies.getFamilies()) {
			familyMenu.append(this._createHTMLNode("option", { value: family.id }, family.label));
		}
		familyMenu.value = familyID;
		familyMenu.addEventListener("change", event => {
			let itemTypeName = Zotero.JurisLitItemTypeFamilies.getDefaultTypeForFamily(event.target.value);
			this._setCitationMacroItemType(itemTypeName);
		});
		grid.append(familyMenu);

		grid.append(this._createHTMLNode("label", { for: "citationMacroItemType" }, "Type"));
		let typeMenu = this._createHTMLNode("select", { id: "citationMacroItemType" });
		for (let itemType of Zotero.JurisLitItemTypeFamilies.getTypesForFamily(familyID)) {
			typeMenu.append(this._createHTMLNode("option", { value: itemType.id }, itemType.localized));
		}
		typeMenu.value = itemTypeID;
		typeMenu.hidden = Zotero.JurisLitItemTypeFamilies.getTypesForFamily(familyID).length <= 1;
		typeMenu.addEventListener("change", event => {
			this._setCitationMacroItemType(Zotero.ItemTypes.getName(event.target.value));
		});
		grid.append(typeMenu);
	},

	_appendCitationMacroJurisdictionControl: function (grid, jurisdiction) {
		grid.append(this._createHTMLNode("label", { for: "citationMacroJurisdiction" }, "Jurisdiction"));
		let normalizedJurisdiction = Zotero.Utilities.Item.normalizeJurisdiction(jurisdiction, { silent: true });
		let input = this._createHTMLNode("input", {
			id: "citationMacroJurisdiction",
			type: "text",
			placeholder: "Type jurisdiction name or code"
		});
		input.dataset.value = normalizedJurisdiction || "";
		input.value = Zotero.Utilities.Item.jurisdictionNameFromID(normalizedJurisdiction, true) || normalizedJurisdiction || "";
		let results = this._createHTMLNode("select", {
			class: "citation-macro-typeahead-results",
			size: "5",
			hidden: "hidden"
		});
		let updateOptions = () => {
			results.replaceChildren();
			for (let row of Zotero.Utilities.Item.searchJurisdictions(input.value, { limit: 20 })) {
				results.append(this._createHTMLNode("option", {
					value: row.id
				}, `${row.name} (${row.id})`));
			}
			results.hidden = !results.children.length || document.activeElement != input;
		};
		let applySelectedJurisdiction = () => {
			let id = results.value;
			if (!id) {
				return;
			}
			input.dataset.value = id;
			input.value = Zotero.Utilities.Item.jurisdictionNameFromID(id, true) || id;
			results.hidden = true;
			this.updateCitationMacroValidation();
		};
		input.addEventListener("input", () => {
			input.dataset.value = "";
			updateOptions();
			this.updateCitationMacroValidation();
		});
		input.addEventListener("focus", updateOptions);
		input.addEventListener("blur", () => {
			setTimeout(() => {
				results.hidden = true;
			}, 150);
		});
		input.addEventListener("change", () => {
			let value = Zotero.Utilities.Item.normalizeJurisdiction(input.value, { silent: true });
			input.dataset.value = value || "";
			input.value = Zotero.Utilities.Item.jurisdictionNameFromID(value, true) || input.value;
			this.updateCitationMacroValidation();
		});
		results.addEventListener("change", applySelectedJurisdiction);
		results.addEventListener("mousedown", event => {
			event.preventDefault();
			if (event.target?.value) {
				results.value = event.target.value;
			}
			applySelectedJurisdiction();
		});
		updateOptions();
		let wrapper = this._createHTMLNode("div", { class: "citation-macro-typeahead" });
		wrapper.append(input, results);
		grid.append(wrapper);
	},

	_renderCitationMacroFieldsSection: function (definition) {
		let section = this._createHTMLNode("fieldset");
		section.append(this._createHTMLNode("legend", {}, "CSL Fields"));
		let table = this._createHTMLNode("table", { class: "citation-macro-table-editor" });
		table.append(this._createCitationMacroColumnGroup("fields"));
		table.append(this._createTableHeader(["Field", "Value Source", "Value", "Default Type", ""]));
		let tbody = this._createHTMLNode("tbody", { id: "citationMacroFields" });
		for (let [field, spec] of Object.entries(definition.fields || {})) {
			if (field == "jurisdiction") {
				continue;
			}
			this._appendCitationMacroTemplateRow(tbody, { name: field, spec, showDefaultLocatorType: true });
		}
		if (!tbody.children.length) {
			this._appendCitationMacroTemplateRow(tbody, { name: "", spec: { value: "" }, showDefaultLocatorType: true });
		}
		table.append(tbody);
		section.append(table, this._createCitationMacroRowButton("Add field", () => {
			this._appendCitationMacroTemplateRow(tbody, { name: "", spec: { value: "" }, showDefaultLocatorType: true });
			this.updateCitationMacroValidation();
		}));
		return section;
	},

	_renderCitationMacroURISection: function (definition) {
		let section = this._createHTMLNode("fieldset");
		section.append(this._createHTMLNode("legend", {}, "URI"));
		let grid = this._createHTMLNode("div", { class: "citation-macro-grid" });
		this._appendCitationMacroControl(grid, "Template", "citationMacroURITemplate", "text", definition.uri?.template || "");
		section.append(grid);
		let table = this._createHTMLNode("table", { class: "citation-macro-table-editor" });
		table.append(this._createCitationMacroColumnGroup("uri"));
		table.append(this._createTableHeader(["Placeholder", "Value Source", "Value", "Normalizers", ""]));
		let tbody = this._createHTMLNode("tbody", { id: "citationMacroURIFields" });
		let jurisdiction = definition.jurisdiction || this._getTemplateValue(definition.fields?.jurisdiction) || "";
		for (let [name, spec] of Object.entries(definition.uri?.fields || {})) {
			if (name == "jurisdiction" && this._getTemplateValue(spec) == jurisdiction) {
				continue;
			}
			this._appendCitationMacroTemplateRow(tbody, {
				name,
				spec,
				fieldSelect: false,
				allowTemplateSource: true
			});
		}
		table.append(tbody);
		section.append(table, this._createCitationMacroRowButton("Add URI placeholder", () => {
			this._appendCitationMacroTemplateRow(tbody, {
				name: "",
				spec: { capture: "" },
				fieldSelect: false,
				allowTemplateSource: true
			});
			this.updateCitationMacroValidation();
		}));
		return section;
	},

	_appendCitationMacroControl: function (grid, labelText, id, type, value) {
		grid.append(this._createHTMLNode("label", { for: id }, labelText));
		let input = type == "textarea"
			? this._createHTMLNode("textarea", { id, rows: "3" })
			: this._createHTMLNode("input", { id, type });
		input.value = value || "";
		input.addEventListener("input", () => this.updateCitationMacroValidation());
		grid.append(input);
	},

	_appendCitationMacroTemplateRow: function (
		tbody,
		{ name, spec, fieldSelect = true, allowTemplateSource = false, showDefaultLocatorType = false }
	) {
		let row = this._createHTMLNode("tr");
		let fieldName = fieldSelect
			? this._createCitationMacroFieldSelect(name || "", {
				className: "citation-macro-template-name"
			})
			: this._createHTMLNode("input", { class: "citation-macro-template-name", type: "text" });
		fieldName.value = name || "";
		let originalSourceValue = this._getTemplateSource(spec);
		let sourceValue = originalSourceValue;
		if (sourceValue == "template" && !allowTemplateSource) {
			sourceValue = "value";
		}
		let source = this._createCitationMacroSourceSelect(sourceValue, { allowTemplateSource });
		source.value = sourceValue;
		let templateValue = this._createHTMLNode("input", { class: "citation-macro-template-value", type: "text" });
		templateValue.value = this._getTemplateValue(spec, originalSourceValue);
		templateValue.hidden = sourceValue == "before" || sourceValue == "after";
		let optionControl = showDefaultLocatorType
			? this._createCitationMacroDefaultLocatorTypeSelect(spec?.defaultLocatorType || "")
			: this._createCitationMacroNormalizerSelect(spec?.normalizers || []);
		optionControl.classList.add(showDefaultLocatorType
			? "citation-macro-template-default-locator-type"
			: "citation-macro-template-normalizers");
		let updateValueVisibility = () => {
			let isCapture = source.value == "before" || source.value == "after";
			templateValue.hidden = isCapture;
			if (isCapture) {
				templateValue.value = "";
			}
			optionControl.hidden = showDefaultLocatorType && !isCapture;
		};
		updateValueVisibility();
		for (let input of [fieldName, source, templateValue, optionControl]) {
			input.addEventListener("input", () => this.updateCitationMacroValidation());
			input.addEventListener("change", () => this.updateCitationMacroValidation());
		}
		source.addEventListener("change", updateValueVisibility);
		row.append(
			this._wrapTableCell(fieldName),
			this._wrapTableCell(source),
			this._wrapTableCell(templateValue, "citation-macro-value-cell"),
			this._wrapTableCell(optionControl),
			this._wrapTableCell(this._createCitationMacroRowButton("Remove", () => {
				row.remove();
				this.updateCitationMacroValidation();
			}), "citation-macro-row-actions")
		);
		tbody.append(row);
	},

	_definitionFromCitationMacroForm: function () {
		let form = document.getElementById("citationMacroEditorForm");
		if (!form || !form.children.length) {
			return null;
		}
		let jurisdiction = this._formValue("citationMacroJurisdiction").trim();
		let jurisdictionInput = document.getElementById("citationMacroJurisdiction");
		if (jurisdictionInput?.dataset.value) {
			jurisdiction = jurisdictionInput.dataset.value;
		}
		jurisdiction = Zotero.Utilities.Item.normalizeJurisdiction(jurisdiction, { silent: true });
		let fields = this._templateRowsToObject("citationMacroFields");
		if (jurisdiction && !fields.jurisdiction) {
			fields.jurisdiction = { value: jurisdiction };
		}
		let uriFields = this._templateRowsToObject("citationMacroURIFields");
		let uriTemplate = this._formValue("citationMacroURITemplate").trim();
		if (jurisdiction && /\{jurisdiction\}|<jurisdiction>/.test(uriTemplate) && !uriFields.jurisdiction) {
			uriFields.jurisdiction = {
				value: jurisdiction,
				normalizers: ["uri-component"]
			};
		}
		return {
			id: this._formValue("citationMacroID").trim(),
			label: this._formValue("citationMacroLabel").trim(),
			enabled: !!document.getElementById("citationMacroEnabled")?.checked,
			priority: Number(this._formValue("citationMacroPriority")) || 0,
			itemType: this._getSelectedCitationMacroItemTypeName(),
			type: this._getSelectedCitationMacroCSLType(),
			jurisdiction,
			trigger: this._formValue("citationMacroTrigger").trim(),
			examples: this._formValue("citationMacroExamples").split(/\r?\n/).map(value => value.trim()).filter(Boolean),
			fields,
			uri: {
				template: uriTemplate,
				fields: uriFields
			}
		};
	},

	_templateRowsToObject: function (tbodyID) {
		let result = {};
		for (let row of document.querySelectorAll(`#${tbodyID} tr`)) {
			let name = row.querySelector(".citation-macro-template-name")?.value.trim();
			if (!name) {
				continue;
			}
			let source = row.querySelector(".citation-macro-template-source")?.value || "value";
			let value = row.querySelector(".citation-macro-template-value")?.value || "";
			let normalizers = this._getSelectedCitationMacroNormalizers(
				row.querySelector(".citation-macro-template-normalizers")
			);
			let spec;
			if (source == "before" || source == "after") {
				spec = { capture: source };
			}
			else {
				spec = { [source]: value };
			}
			if (normalizers.length) {
				spec.normalizers = normalizers;
			}
			let defaultLocatorType = row.querySelector(".citation-macro-template-default-locator-type")?.value || "";
			if ((source == "before" || source == "after") && defaultLocatorType && defaultLocatorType != "none") {
				spec.defaultLocatorType = defaultLocatorType;
			}
			result[name] = spec;
		}
		return result;
	},

	_formValue: function (id) {
		return document.getElementById(id)?.value || "";
	},

	_syncCitationMacroJSON: function (definition) {
		let editor = document.getElementById("citationMacroAdvancedEditor");
		if (!editor) {
			return;
		}
		editor.value = definition ? JSON.stringify(definition, null, 2) : "";
	},

	_getTemplateSource: function (spec) {
		if (typeof spec == "string") {
			return "value";
		}
		if (spec?.capture == "before" || spec?.capture == "after") {
			return spec.capture;
		}
		if (spec?.template !== undefined) {
			return "template";
		}
		return "value";
	},

	_getTemplateValue: function (spec, source = null) {
		if (typeof spec == "string") {
			return spec;
		}
		if (!spec || typeof spec != "object") {
			return "";
		}
		source = source || this._getTemplateSource(spec);
		if (source == "before" || source == "after") {
			return "";
		}
		return spec[source] == null ? "" : String(spec[source]);
	},

	_createTableHeader: function (labels) {
		let thead = this._createHTMLNode("thead");
		let row = this._createHTMLNode("tr");
		for (let label of labels) {
			row.append(this._createHTMLNode("th", {}, label));
		}
		thead.append(row);
		return thead;
	},

	_createCitationMacroColumnGroup: function (kind) {
		let colgroup = this._createHTMLNode("colgroup");
		let widths = kind == "fields"
			? ["28%", "18%", "28%", "14%", "12%"]
			: ["24%", "18%", "28%", "18%", "12%"];
		for (let width of widths) {
			colgroup.append(this._createHTMLNode("col", { style: `width: ${width};` }));
		}
		return colgroup;
	},

	_wrapTableCell: function (node, className = "") {
		let cell = this._createHTMLNode("td", { class: className });
		cell.append(node);
		return cell;
	},

	_createCitationMacroRowButton: function (label, onClick) {
		let button = this._createHTMLNode("button", { type: "button" }, label);
		button.addEventListener("click", event => {
			event.preventDefault();
			onClick(event);
		});
		return button;
	},

	_createCitationMacroSourceSelect: function (selectedSource, { allowTemplateSource = false } = {}) {
		let select = this._createHTMLNode("select", { class: "citation-macro-template-source" });
		let options = [
			["value", "Fixed text"],
			["before", "Before trigger"],
			["after", "After trigger"]
		];
		if (allowTemplateSource) {
			options.push(["template", "Template text"]);
		}
		for (let [value, label] of options) {
			select.append(this._createHTMLNode("option", { value }, label));
		}
		select.value = selectedSource || "value";
		return select;
	},

	_createCitationMacroNormalizerSelect: function (selectedNormalizers = []) {
		let options = Object.entries(JurisLitCitationMacros.normalizers)
			.filter(([id]) => id == "uri-component")
			.map(([id, normalizer]) => [id, normalizer.label || id]);
		return this._createCitationMacroMultiSelect(options, selectedNormalizers, {
			className: "citation-macro-normalizers",
			emptyLabel: "None"
		});
	},

	_createCitationMacroMultiSelect: function (options, selectedValues = [], { className = "", emptyLabel = "None" } = {}) {
		let wrapper = this._createHTMLNode("div", { class: `citation-macro-multiselect ${className}`.trim() });
		let selected = new Set(selectedValues || []);
		let button = this._createHTMLNode("button", {
			type: "button",
			class: "citation-macro-multiselect-button"
		});
		let menu = this._createHTMLNode("div", {
			class: "citation-macro-multiselect-menu",
			hidden: "hidden"
		});
		let updateButton = () => {
			let labels = options
				.filter(([value]) => selected.has(value))
				.map(([, label]) => label);
			button.textContent = labels.length ? labels.join(", ") : emptyLabel;
		};
		for (let [value, label] of options) {
			let checkbox = this._createHTMLNode("input", {
				type: "checkbox",
				value,
				class: "citation-macro-multiselect-option"
			});
			checkbox.checked = selected.has(value);
			checkbox.addEventListener("change", () => {
				if (checkbox.checked) {
					selected.add(value);
				}
				else {
					selected.delete(value);
				}
				updateButton();
				wrapper.dispatchEvent(new Event("change", { bubbles: true }));
			});
			let labelNode = this._createHTMLNode("label");
			labelNode.append(checkbox, this._createHTMLNode("span", {}, label));
			menu.append(labelNode);
		}
		button.addEventListener("click", event => {
			event.preventDefault();
			menu.hidden = !menu.hidden;
		});
		wrapper.addEventListener("focusout", event => {
			if (!wrapper.contains(event.relatedTarget)) {
				menu.hidden = true;
			}
		});
		updateButton();
		wrapper.append(button, menu);
		return wrapper;
	},

	_getSelectedCitationMacroNormalizers: function (control) {
		if (!control) {
			return [];
		}
		return [...control.querySelectorAll(".citation-macro-multiselect-option:checked")].map(option => option.value);
	},

	_createCitationMacroDefaultLocatorTypeSelect: function (selectedType = "") {
		let select = this._createHTMLNode("select");
		for (let [id, locatorType] of Object.entries(JurisLitCitationMacros.defaultLocatorTypes)) {
			select.append(this._createHTMLNode("option", { value: id }, locatorType.label || id));
		}
		select.value = selectedType || "none";
		return select;
	},

	_createCitationMacroFieldSelect: function (selectedField, { className = "" } = {}) {
		selectedField = CITATION_MACRO_FIELD_ALIASES[selectedField] || selectedField;
		let select = this._createHTMLNode("select", { class: className });
		select.append(this._createHTMLNode("option", { value: "" }, "Disabled"));
		let options = this._getCitationMacroFieldOptions(this._getSelectedCitationMacroItemTypeName());
		let hasSelected = !selectedField;
		for (let option of options) {
			let node = this._createHTMLNode("option", { value: option.cslField }, option.label);
			select.append(node);
			if (option.cslField == selectedField) {
				hasSelected = true;
			}
		}
		if (selectedField && !hasSelected) {
			select.append(this._createHTMLNode("option", { value: selectedField }, selectedField));
		}
		select.value = selectedField || "";
		return select;
	},

	_getCitationMacroFieldOptions: function (itemType) {
		let itemTypeID = this._getCitationMacroItemTypeID(itemType);
		let order = new Map();
		let visibleFields = [];
		if (itemTypeID && Zotero.JurisLitItemTypeFamilies) {
			let itemTypeName = Zotero.ItemTypes.getName(itemTypeID);
			let familyID = Zotero.JurisLitItemTypeFamilies.getFamilyIDForType(itemTypeID);
			visibleFields = CITATION_MACRO_ABOVE_LINE_FIELDS[itemTypeName]
				|| CITATION_MACRO_ABOVE_LINE_FIELDS[familyID]
				|| [];
			for (let i = 0; i < visibleFields.length; i++) {
				let resolved = this._resolveCitationMacroFieldName(visibleFields[i], itemTypeID);
				if (resolved) {
					order.set(resolved, i);
				}
			}
		}
		let fieldInfo = JurisLitCitationMacros.getKnownFieldInfo(itemType);
		let availableFields = new Set(fieldInfo.map(field => field.cslField));
		return fieldInfo
			.filter(field => {
				if (CITATION_MACRO_FIELD_ALIASES[field.cslField]
						&& availableFields.has(CITATION_MACRO_FIELD_ALIASES[field.cslField])) {
					return false;
				}
				if (!visibleFields.length) {
					return true;
				}
				return field.zoteroFields.some(name => order.has(name));
			})
			.map(field => {
				let zoteroField = field.zoteroFields[0];
				let orderedField = field.zoteroFields.find(name => order.has(name));
				if (orderedField) {
					zoteroField = orderedField;
				}
				let fieldID = Zotero.ItemFields.getID(zoteroField);
				let label = fieldID ? Zotero.ItemFields.getLocalizedString(fieldID) : field.cslField;
				if (field.cslField != zoteroField) {
					label = `${label} (${field.cslField})`;
				}
				return {
					cslField: field.cslField,
					label,
					order: Math.min(...field.zoteroFields.map(name => order.get(name) ?? 1000))
				};
			})
			.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
	},

	_resolveCitationMacroFieldName: function (fieldName, itemTypeID) {
		let fieldID = Zotero.ItemFields.getID(fieldName);
		if (!fieldID) {
			return null;
		}
		if (Zotero.ItemFields.isValidForType(fieldID, itemTypeID)) {
			return fieldName;
		}
		let typeFieldID = Zotero.ItemFields.getFieldIDFromTypeAndBase(itemTypeID, fieldID);
		return typeFieldID ? Zotero.ItemFields.getName(typeFieldID) : null;
	},

	_ensureCitationMacroItemTypeFamilies: function () {
		if (!Zotero.JurisLitItemTypeFamilies) {
			Services.scriptloader.loadSubScript(
				"chrome://zotero/content/elements/itemTypeFamilies.js",
				window
			);
		}
	},

	_setCitationMacroItemType: function (itemTypeName) {
		let definition = this._definitionFromCitationMacroForm();
		if (!definition) {
			return;
		}
		definition.itemType = itemTypeName;
		definition.type = Zotero.Schema.CSL_TYPE_MAPPINGS[itemTypeName] || itemTypeName;
		this._loadCitationMacroEditor(definition);
	},

	_getSelectedCitationMacroItemTypeName: function () {
		let value = document.getElementById("citationMacroItemType")?.value;
		if (value) {
			return Zotero.ItemTypes.getName(value) || value;
		}
		let itemTypeID = this._getCitationMacroItemTypeID(this._editingCitationMacroItemType);
		return Zotero.ItemTypes.getName(itemTypeID) || "document";
	},

	_getSelectedCitationMacroCSLType: function () {
		let itemTypeName = this._getSelectedCitationMacroItemTypeName();
		return Zotero.Schema.CSL_TYPE_MAPPINGS[itemTypeName] || itemTypeName;
	},

	_getCitationMacroItemTypeID: function (itemType) {
		if (!itemType) {
			return Zotero.ItemTypes.getID("document");
		}
		let itemTypeID = Zotero.ItemTypes.getID(itemType);
		if (itemTypeID) {
			return itemTypeID;
		}
		let zoteroTypes = Zotero.Schema.CSL_TYPE_MAPPINGS_REVERSE[itemType];
		return zoteroTypes?.length ? Zotero.ItemTypes.getID(zoteroTypes[0]) : Zotero.ItemTypes.getID("document");
	},

	_getCitationMacroItemTypeLabel: function (itemType) {
		let itemTypeID = this._getCitationMacroItemTypeID(itemType);
		return itemTypeID ? Zotero.ItemTypes.getLocalizedString(itemTypeID) : itemType || "";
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
