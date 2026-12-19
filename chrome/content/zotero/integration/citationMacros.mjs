import { Zotero } from "chrome://zotero/content/zotero.mjs";
import {
	CITATION_MACRO_SCHEMA_KEY,
	CITATION_MACRO_SCHEMA_VERSION,
	CITATION_MACRO_SETTING,
	DEFAULT_CITATION_MACROS,
	DEFAULT_LOCATOR_TYPES,
	extractMacroInputAtCursor,
	looksLikeMacroInput,
	matchMacroInput,
	normalizeMacroDefinition,
	validateMacroDefinition
} from "chrome://zotero/content/integration/citationMacrosCore.mjs";

export const CitateCitationMacros = {
	_definitions: null,

	async init() {
		await this._ensureUpToDate();
	},

	get defaultLocatorTypes() {
		return DEFAULT_LOCATOR_TYPES;
	},

	// Seed default definitions on first run and migrate stored legacy definitions
	// to the current schema version
	async _ensureUpToDate() {
		if (this._upToDate) {
			return;
		}
		let rows = await Zotero.DB.queryAsync(
			"SELECT key, value FROM settings WHERE setting=?",
			[CITATION_MACRO_SETTING]
		);
		let versionRow = rows.find(row => row.key == CITATION_MACRO_SCHEMA_KEY);
		let version = parseInt(versionRow?.value) || 0;
		if (version >= CITATION_MACRO_SCHEMA_VERSION) {
			this._upToDate = true;
			return;
		}

		let definitionRows = rows.filter(row => row.key != CITATION_MACRO_SCHEMA_KEY);
		await Zotero.DB.executeTransaction(async () => {
			if (!definitionRows.length) {
				for (let definition of DEFAULT_CITATION_MACROS) {
					await this._saveDefinitionRow(definition);
				}
			}
			else {
				for (let row of definitionRows) {
					try {
						let migrated = normalizeMacroDefinition(JSON.parse(row.value));
						migrated.itemType = this._canonicalizeItemType(migrated.itemType) || migrated.itemType;
						if (migrated.id && migrated.id != row.key) {
							await Zotero.DB.queryAsync(
								"DELETE FROM settings WHERE setting=? AND key=?",
								[CITATION_MACRO_SETTING, row.key]
							);
						}
						await this._saveDefinitionRow(migrated);
					}
					catch (e) {
						Zotero.logError(`Unable to migrate citation macro '${row.key}': ${e.message}`);
					}
				}
			}
			await this._writeSchemaVersion();
		});
		this._upToDate = true;
		this._definitions = null;
	},

	async getDefinitions({ includeDisabled = true } = {}) {
		await this._ensureUpToDate();
		if (!this._definitions) {
			let rows = await Zotero.DB.queryAsync(
				"SELECT key, value FROM settings WHERE setting=? ORDER BY key",
				[CITATION_MACRO_SETTING]
			);
			let definitions = [];
			for (let row of rows) {
				if (row.key == CITATION_MACRO_SCHEMA_KEY) {
					continue;
				}
				try {
					definitions.push(normalizeMacroDefinition(JSON.parse(row.value)));
				}
				catch (e) {
					Zotero.logError(e);
				}
			}
			definitions.sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
			this._definitions = definitions;
		}
		return this._definitions
			.filter(definition => includeDisabled || definition.enabled)
			.map(definition => JSON.parse(JSON.stringify(definition)));
	},

	/**
	 * @param definition Macro definition to save
	 * @param originalID When saving under a changed ID, the previously stored ID,
	 *     so the old row is removed instead of leaving a duplicate
	 */
	async saveDefinition(definition, { originalID = null } = {}) {
		await this._ensureUpToDate();
		let normalized = normalizeMacroDefinition(definition);
		normalized.itemType = this._canonicalizeItemType(normalized.itemType) || normalized.itemType;
		let errors = this.validateDefinition(normalized);
		if (errors.length) {
			throw new Error(errors.join("\n"));
		}
		await Zotero.DB.executeTransaction(async () => {
			if (originalID && originalID != normalized.id) {
				await Zotero.DB.queryAsync(
					"DELETE FROM settings WHERE setting=? AND key=?",
					[CITATION_MACRO_SETTING, originalID]
				);
			}
			await this._saveDefinitionRow(normalized);
		});
		this._definitions = null;
		return normalized;
	},

	async deleteDefinition(id) {
		await Zotero.DB.queryAsync(
			"DELETE FROM settings WHERE setting=? AND key=?",
			[CITATION_MACRO_SETTING, id]
		);
		this._definitions = null;
	},

	async importDefinitions(definitions, { replace = false } = {}) {
		await this._ensureUpToDate();
		if (!Array.isArray(definitions)) {
			definitions = [definitions];
		}
		if (!definitions.length) {
			return [];
		}
		let normalizedDefinitions = [];
		for (let definition of definitions) {
			let normalized = normalizeMacroDefinition(definition);
			normalized.itemType = this._canonicalizeItemType(normalized.itemType) || normalized.itemType;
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
			await this._writeSchemaVersion();
		});
		this._definitions = null;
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
			await this._writeSchemaVersion();
		});
		this._upToDate = true;
		this._definitions = null;
	},

	looksLikeInput(input) {
		return looksLikeMacroInput(input);
	},

	extractInputAtCursor(text) {
		return extractMacroInputAtCursor(text);
	},

	async matchInput(input, options = {}) {
		let definitions = await this.getDefinitions({ includeDisabled: false });
		return matchMacroInput(definitions, input, {
			...options,
			cslTypeMap: Zotero.Schema.CSL_TYPE_MAPPINGS
		});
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
		if (normalized.itemType && !itemTypeID) {
			errors.push(`Unknown item type '${normalized.itemType}'.`);
		}
		else if (itemTypeID) {
			let mappedFields = Object.keys(normalized.fixedFields);
			for (let capture of ["before", "after"]) {
				if (normalized[capture]) {
					mappedFields.push(normalized[capture].field);
				}
			}
			for (let field of mappedFields) {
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
			let validZoteroFields = !itemTypeID
				? zoteroFields
				: zoteroFields.filter((field) => {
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

	_canonicalizeItemType(itemType) {
		if (!itemType) {
			return false;
		}
		if (Zotero.ItemTypes.getID(itemType)) {
			return itemType;
		}
		let zoteroTypes = Zotero.Schema.CSL_TYPE_MAPPINGS_REVERSE[itemType];
		return zoteroTypes?.length ? zoteroTypes[0] : false;
	},

	_getItemTypeID(itemType) {
		let canonical = this._canonicalizeItemType(itemType);
		return canonical ? Zotero.ItemTypes.getID(canonical) : false;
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
	},

	async _writeSchemaVersion() {
		await Zotero.DB.queryAsync(
			"REPLACE INTO settings (setting, key, value) VALUES (?, ?, ?)",
			[CITATION_MACRO_SETTING, CITATION_MACRO_SCHEMA_KEY, String(CITATION_MACRO_SCHEMA_VERSION)]
		);
	}
};
