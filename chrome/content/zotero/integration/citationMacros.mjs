import { Zotero } from "chrome://zotero/content/zotero.mjs";
import {
	CITATION_MACRO_SEEDED_KEY,
	CITATION_MACRO_SETTING,
	DEFAULT_CITATION_MACROS,
	DEFAULT_LOCATOR_TYPES,
	NORMALIZERS,
	looksLikeMacroInput,
	matchMacroInput,
	normalizeMacroDefinition,
	sortMacroDefinitions,
	validateMacroDefinition
} from "chrome://zotero/content/integration/citationMacrosCore.mjs";

const CORE_FIELD_NAMES = new Set(["id", "type"]);

export const JurisLitCitationMacros = {
	async init() {
		await this.ensureSeeded();
	},

	get normalizers() {
		return NORMALIZERS;
	},

	get defaultLocatorTypes() {
		return DEFAULT_LOCATOR_TYPES;
	},

	async ensureSeeded() {
		let seeded = await Zotero.DB.valueQueryAsync(
			"SELECT value FROM settings WHERE setting=? AND key=?",
			[CITATION_MACRO_SETTING, CITATION_MACRO_SEEDED_KEY]
		);
		if (seeded) {
			return;
		}

		await Zotero.DB.executeTransaction(async () => {
			for (let definition of DEFAULT_CITATION_MACROS) {
				await this._saveDefinitionRow(definition);
			}
			await Zotero.DB.queryAsync(
				"REPLACE INTO settings (setting, key, value) VALUES (?, ?, ?)",
				[CITATION_MACRO_SETTING, CITATION_MACRO_SEEDED_KEY, "1"]
			);
		});
	},

	async getDefinitions({ includeDisabled = true } = {}) {
		await this.ensureSeeded();
		let rows = await Zotero.DB.queryAsync(
			"SELECT key, value FROM settings WHERE setting=? ORDER BY key",
			[CITATION_MACRO_SETTING]
		);
		let definitions = [];
		for (let row of rows) {
			if (row.key == CITATION_MACRO_SEEDED_KEY) {
				continue;
			}
			try {
				let definition = normalizeMacroDefinition(JSON.parse(row.value));
				if (includeDisabled || definition.enabled) {
					definitions.push(definition);
				}
			}
			catch (e) {
				Zotero.logError(e);
			}
		}
		return sortMacroDefinitions(definitions);
	},

	async saveDefinition(definition) {
		let normalized = normalizeMacroDefinition(definition);
		let errors = this.validateDefinition(normalized);
		if (errors.length) {
			throw new Error(errors.join("\n"));
		}
		await this._saveDefinitionRow(normalized);
		return normalized;
	},

	async deleteDefinition(id) {
		await Zotero.DB.queryAsync(
			"DELETE FROM settings WHERE setting=? AND key=?",
			[CITATION_MACRO_SETTING, id]
		);
	},

	async importDefinitions(definitions, { replace = false } = {}) {
		if (!Array.isArray(definitions)) {
			definitions = [definitions];
		}
		if (!definitions.length) {
			return [];
		}
		let normalizedDefinitions = [];
		for (let definition of definitions) {
			let normalized = normalizeMacroDefinition(definition);
			let errors = this.validateDefinition(normalized);
			if (errors.length) {
				throw new Error(`Macro '${normalized.id || "(unknown)"}' is invalid:\n${errors.join("\n")}`);
			}
			normalizedDefinitions.push(normalized);
		}

		await Zotero.DB.executeTransaction(async () => {
			if (replace) {
				await Zotero.DB.queryAsync(
					"DELETE FROM settings WHERE setting=?",
					[CITATION_MACRO_SETTING]
				);
			}
			for (let definition of normalizedDefinitions) {
				await this._saveDefinitionRow(definition);
			}
			await Zotero.DB.queryAsync(
				"REPLACE INTO settings (setting, key, value) VALUES (?, ?, ?)",
				[CITATION_MACRO_SETTING, CITATION_MACRO_SEEDED_KEY, "1"]
			);
		});
		return normalizedDefinitions;
	},

	async resetDefaults() {
		await Zotero.DB.executeTransaction(async () => {
			await Zotero.DB.queryAsync(
				"DELETE FROM settings WHERE setting=?",
				[CITATION_MACRO_SETTING]
			);
			for (let definition of DEFAULT_CITATION_MACROS) {
				await this._saveDefinitionRow(definition);
			}
			await Zotero.DB.queryAsync(
				"REPLACE INTO settings (setting, key, value) VALUES (?, ?, ?)",
				[CITATION_MACRO_SETTING, CITATION_MACRO_SEEDED_KEY, "1"]
			);
		});
	},

	looksLikeInput(input) {
		return looksLikeMacroInput(input);
	},

	async matchInput(input, options = {}) {
		return matchMacroInput(await this.getDefinitions({ includeDisabled: false }), input, options);
	},

	validateDefinition(definition) {
		let errors = validateMacroDefinition(definition);
		let normalized;
		try {
			normalized = normalizeMacroDefinition(definition);
		}
		catch (e) {
			return errors;
		}

		let itemTypeID = this._getItemTypeID(normalized.itemType);
		if (!itemTypeID) {
			errors.push(`Unknown item type '${normalized.itemType}'.`);
		}
		else {
			for (let field of Object.keys(normalized.fields || {})) {
				if (CORE_FIELD_NAMES.has(field)) {
					continue;
				}
				if (!this._fieldIsValidForType(field, itemTypeID)) {
					errors.push(`Field '${field}' is not valid for item type '${normalized.itemType}'.`);
				}
			}
		}
		return errors;
	},

	getKnownFieldInfo(itemType) {
		let itemTypeID = this._getItemTypeID(itemType);
		let fields = [];
		for (let [cslField, zoteroFields] of this._getCSLFieldMappings()) {
			let validZoteroFields = !itemTypeID ? zoteroFields : zoteroFields.filter(field => {
				let fieldID = Zotero.ItemFields.getID(field);
				if (!fieldID) {
					return false;
				}
				if (Zotero.ItemFields.isBaseField(fieldID)) {
					fieldID = Zotero.ItemFields.getFieldIDFromTypeAndBase(itemTypeID, fieldID);
				}
				return fieldID && Zotero.ItemFields.isValidForType(fieldID, itemTypeID);
			});
			if (validZoteroFields.length) {
				fields.push({
					cslField,
					zoteroFields: validZoteroFields
				});
			}
		}
		fields.sort((a, b) => a.cslField.localeCompare(b.cslField));
		return fields;
	},

	_getItemTypeID(itemType) {
		if (!itemType) {
			return false;
		}
		let itemTypeID = Zotero.ItemTypes.getID(itemType);
		if (itemTypeID) {
			return itemTypeID;
		}
		let zoteroTypes = Zotero.Schema.CSL_TYPE_MAPPINGS_REVERSE[itemType];
		return zoteroTypes?.length ? Zotero.ItemTypes.getID(zoteroTypes[0]) : false;
	},

	_fieldIsValidForType(cslField, itemTypeID) {
		for (let [mappedCSLField, zoteroFields] of this._getCSLFieldMappings()) {
			if (mappedCSLField != cslField) {
				continue;
			}
			for (let field of zoteroFields) {
				let fieldID = Zotero.ItemFields.getID(field);
				if (!fieldID) {
					continue;
				}
				if (Zotero.ItemFields.isBaseField(fieldID)) {
					fieldID = Zotero.ItemFields.getFieldIDFromTypeAndBase(itemTypeID, fieldID);
				}
				if (fieldID && Zotero.ItemFields.isValidForType(fieldID, itemTypeID)) {
					return true;
				}
			}
			return false;
		}
		return false;
	},

	_getCSLFieldMappings() {
		let mappings = new Map();
		for (let [cslField, zoteroFields] of Object.entries(Zotero.Schema.CSL_TEXT_MAPPINGS)) {
			mappings.set(cslField, Array.isArray(zoteroFields) ? zoteroFields : [zoteroFields]);
		}
		for (let [cslField, zoteroField] of Object.entries(Zotero.Schema.CSL_DATE_MAPPINGS)) {
			mappings.set(cslField, Array.isArray(zoteroField) ? zoteroField : [zoteroField]);
		}
		return mappings;
	},

	async _saveDefinitionRow(definition) {
		let normalized = normalizeMacroDefinition(definition);
		await Zotero.DB.queryAsync(
			"REPLACE INTO settings (setting, key, value) VALUES (?, ?, ?)",
			[CITATION_MACRO_SETTING, normalized.id, JSON.stringify(normalized, null, 2)]
		);
	}
};
