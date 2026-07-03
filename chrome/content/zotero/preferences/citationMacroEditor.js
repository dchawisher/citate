/*
    ***** BEGIN LICENSE BLOCK *****

    Copyright © 2026 Citate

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

var { CitateCitationMacros } = ChromeUtils.importESModule("chrome://zotero/content/integration/citationMacros.mjs");
var {
	DEFAULT_LOCATOR_TYPES,
	getAutoURITemplate,
	matchMacroInput,
	normalizeMacroDefinition
} = ChromeUtils.importESModule("chrome://zotero/content/integration/citationMacrosCore.mjs");

// Item-pane "above the line" fields shown in the field dropdowns, in item-pane order.
// Keyed by item type or item type family.
const CITATION_MACRO_ABOVE_LINE_FIELDS = {
	case: [
		"caseName",
		"shortTitle",
		"dateDecided",
		"jurisdiction",
		"court",
		"division",
		"history",
		"reporterVolume",
		"yearAsVolume",
		"reporter",
		"archive",
		"firstPage",
		"archiveLocation",
		"callNumber",
		"docketNumber",
		"documentName",
		"documentNumber",
		"filingDate"
	],
	code: [
		"title", "shortTitle", "jurisdiction", "date", "codeNumber", "volume", "code", "section", "number"
	],
	article: [
		"title",
		"shortTitle",
		"date",
		"volume",
		"codeNumber",
		"publicationTitle",
		"code",
		"issue",
		"pages",
		"DOI",
		"url"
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
		"title",
		"shortTitle",
		"date",
		"publicationTitle",
		"number",
		"medium",
		"publisher",
		"place",
		"runningTime",
		"url"
	],
	webpage: [
		"title", "shortTitle", "date", "publicationTitle", "type", "url", "accessDate"
	],
	other: [
		"title",
		"shortTitle",
		"date",
		"type",
		"publicationTitle",
		"number",
		"publisher",
		"place",
		"medium",
		"versionNumber",
		"url"
	]
};

const CITATION_MACRO_FIELD_ALIASES = {
	shortTitle: "title-short"
};

var io = window.arguments[0];

var Zotero_CitationMacroEditor = {
	init: function () {
		if (!Zotero.CitateItemTypeFamilies) {
			Services.scriptloader.loadSubScript(
				"chrome://zotero/content/elements/itemTypeFamilies.js",
				window
			);
		}
		this._isNew = !!io.isNew;
		this._existingIDs = new Set(io.existingIDs || []);

		let definition;
		try {
			definition = normalizeMacroDefinition(io.definition || {});
		}
		catch (e) {
			Zotero.logError(e);
			definition = normalizeMacroDefinition({ id: "", itemType: "statute" });
		}
		// Auto-derive the ID from the trigger until the user edits the ID directly
		this._idEdited = !this._isNew || !!definition.id;
		if (!this._isNew) {
			document.getElementById("macro-editor-id").readOnly = true;
		}

		this._wireEvents();
		this._loadDefinition(definition);

		let testInput = document.getElementById("macro-editor-test-input");
		if (definition.examples.length) {
			testInput.placeholder = definition.examples[0];
		}
	},

	_wireEvents: function () {
		document.addEventListener("dialogaccept", (event) => {
			let definition = this._buildDefinition();
			let errors = this._validate(definition);
			if (errors.length) {
				event.preventDefault();
				this._renderValidation(errors);
				return;
			}
			io.definition = definition;
			io.ok = true;
		});

		for (let id of ["macro-editor-label", "macro-editor-uri-template", "macro-editor-examples", "macro-editor-enabled"]) {
			document.getElementById(id).addEventListener("input", () => this.update());
			document.getElementById(id).addEventListener("change", () => this.update());
		}

		let trigger = document.getElementById("macro-editor-trigger");
		trigger.addEventListener("input", () => {
			if (!this._idEdited) {
				document.getElementById("macro-editor-id").value = this._makeIDFromTrigger(trigger.value);
			}
			this.update();
		});

		let idInput = document.getElementById("macro-editor-id");
		idInput.addEventListener("input", () => {
			this._idEdited = true;
			this.update();
		});

		document.getElementById("macro-editor-family").addEventListener("change", (event) => {
			let itemTypeName = Zotero.CitateItemTypeFamilies.getDefaultTypeForFamily(event.target.value);
			this._setItemType(Zotero.ItemTypes.getID(itemTypeName));
		});
		document.getElementById("macro-editor-item-type").addEventListener("change", (event) => {
			this._setItemType(parseInt(event.target.value));
		});

		document.getElementById("macro-editor-add-fixed").addEventListener("click", (event) => {
			event.preventDefault();
			this._appendFixedFieldRow("", "");
			this.update();
		});

		for (let capture of ["before", "after"]) {
			let fieldSelect = document.getElementById(`macro-editor-${capture}-field`);
			fieldSelect.addEventListener("change", () => {
				this._updateCaptureLocatorState(capture);
				this.update();
			});
			document.getElementById(`macro-editor-${capture}-locator`).addEventListener("change", () => this.update());
		}

		let json = document.getElementById("macro-editor-json");
		json.addEventListener("input", () => {
			this._jsonDirty = true;
		});
		document.getElementById("macro-editor-apply-json").addEventListener("click", (event) => {
			event.preventDefault();
			this._applyJSON();
		});

		document.getElementById("macro-editor-test-input").addEventListener("input", () => this._updateTest());

		this._wireJurisdictionTypeahead();
	},

	_wireJurisdictionTypeahead: function () {
		let input = document.getElementById("macro-editor-jurisdiction");
		let results = document.getElementById("macro-editor-jurisdiction-results");
		let updateOptions = () => {
			results.replaceChildren();
			for (let row of Zotero.Utilities.Item.searchJurisdictions(input.value, { limit: 20 })) {
				let option = document.createElementNS("http://www.w3.org/1999/xhtml", "option");
				option.value = row.id;
				option.textContent = `${row.name} (${row.id})`;
				results.append(option);
			}
			results.hidden = !results.children.length || document.activeElement != input;
		};
		let applySelected = () => {
			let id = results.value;
			if (!id) {
				return;
			}
			input.dataset.value = id;
			input.value = Zotero.Utilities.Item.jurisdictionNameFromID(id, true) || id;
			results.hidden = true;
			this.update();
		};
		input.addEventListener("input", () => {
			input.dataset.value = "";
			updateOptions();
			this.update();
		});
		input.addEventListener("focus", updateOptions);
		input.addEventListener("blur", (event) => {
			if (event.relatedTarget != results) {
				results.hidden = true;
			}
		});
		input.addEventListener("keydown", (event) => {
			if (event.key == "ArrowDown" && !results.hidden && results.children.length) {
				event.preventDefault();
				results.focus();
				results.selectedIndex = 0;
			}
			else if (event.key == "Escape" && !results.hidden) {
				event.preventDefault();
				results.hidden = true;
			}
		});
		input.addEventListener("change", () => {
			if (input.dataset.value) {
				return;
			}
			let value = Zotero.Utilities.Item.normalizeJurisdiction(input.value, { silent: true });
			input.dataset.value = value || "";
			input.value = Zotero.Utilities.Item.jurisdictionNameFromID(value, true) || input.value;
			this.update();
		});
		results.addEventListener("keydown", (event) => {
			if (event.key == "Enter") {
				event.preventDefault();
				event.stopPropagation();
				applySelected();
				input.focus();
			}
			else if (event.key == "Escape") {
				event.preventDefault();
				results.hidden = true;
				input.focus();
			}
		});
		results.addEventListener("mousedown", (event) => {
			event.preventDefault();
			if (event.target?.value) {
				results.value = event.target.value;
			}
			applySelected();
		});
	},

	_loadDefinition: function (definition) {
		document.getElementById("macro-editor-label").value = definition.label;
		document.getElementById("macro-editor-trigger").value = definition.trigger;
		document.getElementById("macro-editor-enabled").checked = definition.enabled;
		document.getElementById("macro-editor-id").value = definition.id;
		document.getElementById("macro-editor-uri-template").value = definition.uriTemplate;
		document.getElementById("macro-editor-examples").value = definition.examples.join("\n");

		this._itemTypeID = this._getItemTypeID(definition.itemType);
		this._populateTypeSelects();

		let jurisdictionInput = document.getElementById("macro-editor-jurisdiction");
		let normalizedJurisdiction = Zotero.Utilities.Item.normalizeJurisdiction(definition.jurisdiction, { silent: true })
			|| definition.jurisdiction;
		jurisdictionInput.dataset.value = normalizedJurisdiction || "";
		jurisdictionInput.value = Zotero.Utilities.Item.jurisdictionNameFromID(normalizedJurisdiction, true)
			|| normalizedJurisdiction || "";

		let tbody = document.getElementById("macro-editor-fixed-fields");
		tbody.replaceChildren();
		for (let [field, value] of Object.entries(definition.fixedFields)) {
			this._appendFixedFieldRow(field, value);
		}
		if (!tbody.children.length) {
			this._appendFixedFieldRow("", "");
		}

		for (let capture of ["before", "after"]) {
			let mapping = definition[capture];
			this._populateFieldSelect(
				document.getElementById(`macro-editor-${capture}-field`),
				mapping?.field || "",
				{ allowNone: true }
			);
			let locator = document.getElementById(`macro-editor-${capture}-locator`);
			this._populateLocatorSelect(locator, mapping?.defaultLocatorType || "none");
			this._updateCaptureLocatorState(capture);
		}

		this._jsonDirty = false;
		this.update();
	},

	_buildDefinition: function () {
		let fixedFields = {};
		for (let row of document.querySelectorAll("#macro-editor-fixed-fields tr")) {
			let field = row.querySelector(".macro-editor-field-select")?.value.trim();
			let value = row.querySelector(".macro-editor-field-value")?.value ?? "";
			if (field) {
				fixedFields[field] = value;
			}
		}
		let definition = {
			id: document.getElementById("macro-editor-id").value.trim(),
			label: document.getElementById("macro-editor-label").value.trim(),
			enabled: document.getElementById("macro-editor-enabled").checked,
			trigger: document.getElementById("macro-editor-trigger").value.trim().replace(/^\\+/, ""),
			itemType: Zotero.ItemTypes.getName(this._itemTypeID) || "document",
			jurisdiction: document.getElementById("macro-editor-jurisdiction").dataset.value || "",
			examples: document.getElementById("macro-editor-examples").value
				.split(/\r?\n/).map(value => value.trim()).filter(Boolean),
			fixedFields,
			before: null,
			after: null,
			uriTemplate: document.getElementById("macro-editor-uri-template").value.trim()
		};
		for (let capture of ["before", "after"]) {
			let field = document.getElementById(`macro-editor-${capture}-field`).value;
			if (!field) {
				continue;
			}
			let mapping = { field };
			let locatorType = document.getElementById(`macro-editor-${capture}-locator`).value;
			if (locatorType && locatorType != "none") {
				mapping.defaultLocatorType = locatorType;
			}
			definition[capture] = mapping;
		}
		return definition;
	},

	update: function () {
		let definition = this._buildDefinition();
		if (!this._jsonDirty) {
			document.getElementById("macro-editor-json").value = JSON.stringify(definition, null, 2);
		}
		try {
			document.getElementById("macro-editor-uri-template").placeholder = getAutoURITemplate(definition);
		}
		catch (e) {}
		let errors = this._validate(definition);
		this._renderValidation(errors);
		document.getElementById("citation-macro-editor").getButton("accept").disabled = !!errors.length;
		this._updateTest();
	},

	_validate: function (definition) {
		let errors = CitateCitationMacros.validateDefinition(definition);
		if (definition.id && this._existingIDs.has(definition.id)) {
			errors.push(Zotero.getString("citation-macro-editor-duplicate-id"));
		}
		return errors;
	},

	_renderValidation: function (errors) {
		let validation = document.getElementById("macro-editor-validation");
		validation.hidden = !errors.length;
		validation.textContent = errors.join("\n");
	},

	_updateTest: function () {
		let output = document.getElementById("macro-editor-test-output");
		let input = document.getElementById("macro-editor-test-input").value;
		output.replaceChildren();
		if (!input.trim()) {
			return;
		}
		let match = null;
		try {
			match = matchMacroInput([this._buildDefinition()], input, {
				cslTypeMap: Zotero.Schema.CSL_TYPE_MAPPINGS
			});
		}
		catch (e) {}
		if (!match) {
			let line = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
			line.className = "macro-editor-test-no-match";
			line.textContent = Zotero.getString("citation-macro-editor-test-no-match");
			output.append(line);
			return;
		}
		let appendLine = (name, value) => {
			let line = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
			let nameNode = document.createElementNS("http://www.w3.org/1999/xhtml", "span");
			nameNode.className = "macro-editor-test-name";
			nameNode.textContent = `${name}: `;
			line.append(nameNode, value);
			output.append(line);
		};
		for (let [field, value] of Object.entries(match.itemData)) {
			appendLine(field, value);
		}
		if (match.locator) {
			appendLine(
				Zotero.getString("citation-macro-editor-test-locator"),
				`${match.locator.label} ${match.locator.locator}`
			);
		}
		appendLine("URI", match.uri);
	},

	_applyJSON: function () {
		let json = document.getElementById("macro-editor-json");
		let definition;
		try {
			definition = normalizeMacroDefinition(JSON.parse(json.value));
		}
		catch (e) {
			this._renderValidation([`${Zotero.getString("citation-macro-editor-invalid-json")}: ${e.message}`]);
			return;
		}
		this._idEdited = true;
		this._loadDefinition(definition);
	},

	_setItemType: function (itemTypeID) {
		if (!itemTypeID) {
			return;
		}
		this._itemTypeID = itemTypeID;
		this._populateTypeSelects();
		// Rebuild field dropdowns for the new type, keeping current selections
		for (let row of document.querySelectorAll("#macro-editor-fixed-fields tr")) {
			let select = row.querySelector(".macro-editor-field-select");
			this._populateFieldSelect(select, select.value, { allowNone: true });
		}
		for (let capture of ["before", "after"]) {
			let select = document.getElementById(`macro-editor-${capture}-field`);
			this._populateFieldSelect(select, select.value, { allowNone: true });
			this._updateCaptureLocatorState(capture);
		}
		this.update();
	},

	_populateTypeSelects: function () {
		let familyID = Zotero.CitateItemTypeFamilies.getFamilyIDForType(this._itemTypeID);
		let familySelect = document.getElementById("macro-editor-family");
		familySelect.replaceChildren();
		for (let family of Zotero.CitateItemTypeFamilies.getFamilies()) {
			let option = document.createElementNS("http://www.w3.org/1999/xhtml", "option");
			option.value = family.id;
			option.textContent = family.label;
			familySelect.append(option);
		}
		familySelect.value = familyID;

		let types = Zotero.CitateItemTypeFamilies.getTypesForFamily(familyID);
		let typeSelect = document.getElementById("macro-editor-item-type");
		typeSelect.replaceChildren();
		for (let itemType of types) {
			let option = document.createElementNS("http://www.w3.org/1999/xhtml", "option");
			option.value = itemType.id;
			option.textContent = itemType.localized;
			typeSelect.append(option);
		}
		typeSelect.value = this._itemTypeID;
		let hidden = types.length <= 1;
		typeSelect.hidden = hidden;
		document.getElementById("macro-editor-item-type-label").hidden = hidden;
	},

	_appendFixedFieldRow: function (field, value) {
		let tbody = document.getElementById("macro-editor-fixed-fields");
		let row = document.createElementNS("http://www.w3.org/1999/xhtml", "tr");

		let fieldCell = document.createElementNS("http://www.w3.org/1999/xhtml", "td");
		let select = document.createElementNS("http://www.w3.org/1999/xhtml", "select");
		select.className = "macro-editor-field-select";
		this._populateFieldSelect(select, field, { allowNone: true });
		select.addEventListener("change", () => this.update());
		fieldCell.append(select);

		let valueCell = document.createElementNS("http://www.w3.org/1999/xhtml", "td");
		let input = document.createElementNS("http://www.w3.org/1999/xhtml", "input");
		input.type = "text";
		input.className = "macro-editor-field-value";
		input.value = value;
		input.addEventListener("input", () => this.update());
		valueCell.append(input);

		let removeCell = document.createElementNS("http://www.w3.org/1999/xhtml", "td");
		removeCell.className = "macro-editor-row-actions";
		let remove = document.createElementNS("http://www.w3.org/1999/xhtml", "button");
		remove.type = "button";
		remove.textContent = Zotero.getString("general.remove");
		remove.addEventListener("click", (event) => {
			event.preventDefault();
			row.remove();
			this.update();
		});
		removeCell.append(remove);

		row.append(fieldCell, valueCell, removeCell);
		tbody.append(row);
	},

	_populateFieldSelect: function (select, selectedField, { allowNone = false } = {}) {
		selectedField = CITATION_MACRO_FIELD_ALIASES[selectedField] || selectedField;
		select.replaceChildren();
		if (allowNone) {
			let option = document.createElementNS("http://www.w3.org/1999/xhtml", "option");
			option.value = "";
			option.textContent = Zotero.getString(select.classList.contains("macro-editor-field-select")
				? "citation-macro-editor-field-none"
				: "citation-macro-editor-capture-none");
			select.append(option);
		}
		let options = this._getFieldOptions();
		let hasSelected = !selectedField;
		for (let fieldOption of options) {
			let option = document.createElementNS("http://www.w3.org/1999/xhtml", "option");
			option.value = fieldOption.cslField;
			option.textContent = fieldOption.label;
			select.append(option);
			if (fieldOption.cslField == selectedField) {
				hasSelected = true;
			}
		}
		if (selectedField && !hasSelected) {
			let option = document.createElementNS("http://www.w3.org/1999/xhtml", "option");
			option.value = selectedField;
			option.textContent = selectedField;
			select.append(option);
		}
		select.value = selectedField || "";
	},

	_populateLocatorSelect: function (select, selectedType) {
		select.replaceChildren();
		for (let [id, locatorType] of Object.entries(DEFAULT_LOCATOR_TYPES)) {
			let option = document.createElementNS("http://www.w3.org/1999/xhtml", "option");
			option.value = id;
			try {
				option.textContent = Zotero.getString(`citation-macro-editor-locator-${id}`);
			}
			catch (e) {
				option.textContent = locatorType.label;
			}
			select.append(option);
		}
		select.value = selectedType || "none";
	},

	_updateCaptureLocatorState: function (capture) {
		let field = document.getElementById(`macro-editor-${capture}-field`).value;
		document.getElementById(`macro-editor-${capture}-locator`).disabled = !field;
	},

	_getFieldOptions: function () {
		let itemTypeID = this._itemTypeID;
		let itemTypeName = Zotero.ItemTypes.getName(itemTypeID) || "document";
		let order = new Map();
		let familyID = Zotero.CitateItemTypeFamilies.getFamilyIDForType(itemTypeID);
		let visibleFields = CITATION_MACRO_ABOVE_LINE_FIELDS[itemTypeName]
			|| CITATION_MACRO_ABOVE_LINE_FIELDS[familyID]
			|| [];
		for (let i = 0; i < visibleFields.length; i++) {
			let resolved = this._resolveFieldName(visibleFields[i], itemTypeID);
			if (resolved) {
				order.set(resolved, i);
			}
		}
		let fieldInfo = CitateCitationMacros.getKnownFieldInfo(itemTypeName);
		let availableFields = new Set(fieldInfo.map(field => field.cslField));
		return fieldInfo
			.filter((field) => {
				if (CITATION_MACRO_FIELD_ALIASES[field.cslField]
						&& availableFields.has(CITATION_MACRO_FIELD_ALIASES[field.cslField])) {
					return false;
				}
				if (!visibleFields.length) {
					return true;
				}
				return field.zoteroFields.some(name => order.has(name));
			})
			.map((field) => {
				let zoteroField = field.zoteroFields.find(name => order.has(name)) || field.zoteroFields[0];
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

	_resolveFieldName: function (fieldName, itemTypeID) {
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

	_getItemTypeID: function (itemType) {
		if (itemType) {
			let itemTypeID = Zotero.ItemTypes.getID(itemType);
			if (itemTypeID) {
				return itemTypeID;
			}
			let zoteroTypes = Zotero.Schema.CSL_TYPE_MAPPINGS_REVERSE[itemType];
			if (zoteroTypes?.length) {
				return Zotero.ItemTypes.getID(zoteroTypes[0]);
			}
		}
		return Zotero.ItemTypes.getID("document");
	},

	_makeIDFromTrigger: function (trigger) {
		return trigger.trim().toLowerCase().replace(/^\\+/, "")
.replace(/[^a-z0-9._:-]+/g, "-")
.replace(/^-+|-+$/g, "");
	}
};
