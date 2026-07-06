export const CITATION_MACRO_SETTING = "citateCitationMacro";
// Settings key holding the macro schema version. Historically "_seeded" with value "1";
// version 2 introduced the fixedFields/before/after definition shape.
export const CITATION_MACRO_SCHEMA_KEY = "_seeded";
export const CITATION_MACRO_SCHEMA_VERSION = 2;

export const DEFAULT_LOCATOR_TYPES = Object.freeze({
	none: {
		label: "None",
		prefix: ""
	},
	section: {
		label: "Section",
		prefix: "sec."
	},
	rule: {
		label: "Rule",
		prefix: "r."
	},
	paragraph: {
		label: "Paragraph",
		prefix: "para."
	},
	page: {
		label: "Page",
		prefix: "p."
	}
});

const COMPOUND_LOCATOR_LABELS = Object.freeze({
	"article-locator": true,
	clause: true,
	paragraph: true,
	part: true,
	rule: true,
	section: true,
	subparagraph: true,
	subsection: true
});

const EXPLICIT_LOCATOR_LABEL_PATTERN = "(?:\\u00A7{1,2}|sections?|secs?\\.?|rules?|r\\.?|paragraphs?|paras?\\.?|articles?|arts?\\.?|clauses?|cls?\\.?|parts?|pts?\\.?|subparagraphs?|subparas?\\.?|subsections?|subsecs?\\.?)";
const TRAILING_SUFFIX_PATTERN = "(?:(?:\\([^)]*\\)|\\[[^\\]]*\\])\\s*)+";

// A macro definition (schema version 2):
//   id            stable identifier; embedded in generated URIs, immutable after creation
//   label         display name
//   enabled       whether the macro participates in matching
//   trigger       literal text matched inside the typed "\..." segment
//   itemType      Zotero item type name; the CSL type is derived at build time
//   jurisdiction  jurisdiction key promoted into the CSL `jurisdiction` field and the URI
//   examples      sample inputs shown in the editor
//   fixedFields   { cslField: constantValue }
//   before/after  null, or { field: cslField, defaultLocatorType?: key of DEFAULT_LOCATOR_TYPES }
//                 mapping the text captured before/after the trigger
//   uriTemplate   custom URI template; empty string means the auto-generated template
export const DEFAULT_CITATION_MACROS = Object.freeze([
	{
		id: "ncgs",
		label: "N.C.G.S.",
		enabled: true,
		trigger: "ncgs",
		itemType: "statute",
		jurisdiction: "us:nc",
		examples: ["\\ncgs90-21.11", "\\ncgs 90-21.11"],
		fixedFields: {
			"container-title": "N.C.G.S."
		},
		before: null,
		after: {
			field: "section",
			defaultLocatorType: "section"
		},
		uriTemplate: ""
	},
	{
		id: "usc",
		label: "U.S.C.",
		enabled: true,
		trigger: "usc",
		itemType: "statute",
		jurisdiction: "us",
		examples: ["\\42usc1983", "\\42 usc 1983"],
		fixedFields: {
			"container-title": "U.S.C."
		},
		before: {
			field: "volume"
		},
		after: {
			field: "section",
			defaultLocatorType: "section"
		},
		uriTemplate: ""
	}
]);

export function looksLikeMacroInput(input) {
	return (input || "").trim().startsWith("\\");
}

// Extracts candidate macro tokens (backslash-prefixed, whitespace-delimited runs)
// from free-form text, e.g. a Word paragraph. Returns the exact substrings as they
// appear in the text, minus trailing sentence punctuation, so callers can both
// match them against definitions and locate them literally in the source document.
export function extractMacroTokens(text) {
	let tokens = [];
	if (!text) {
		return tokens;
	}
	let pattern = /\\[^\s\\]+/g;
	let match;
	while ((match = pattern.exec(text))) {
		let token = trimMacroTokenPunctuation(match[0]);
		if (token.length > 1) {
			tokens.push(token);
		}
	}
	return tokens;
}

function trimMacroTokenPunctuation(token) {
	for (;;) {
		let last = token[token.length - 1];
		if ("\".,;:!?'’”".includes(last)) {
			token = token.slice(0, -1);
			continue;
		}
		// Only trim unbalanced closers, so parenthetical sublocators like
		// "21.11(a)(1)" keep their closing bracket
		if ((last == ")" && countChar(token, "(") < countChar(token, ")"))
			|| (last == "]" && countChar(token, "[") < countChar(token, "]"))) {
			token = token.slice(0, -1);
			continue;
		}
		return token;
	}
}

function countChar(text, char) {
	let count = 0;
	for (let c of text) {
		if (c == char) {
			count++;
		}
	}
	return count;
}

// Matching order: longest trigger wins, ties broken by id
export function sortMacroDefinitions(definitions) {
	return [...definitions].sort((a, b) => {
		let length = String(b.trigger || "").length - String(a.trigger || "").length;
		if (length) return length;
		return String(a.id || "").localeCompare(String(b.id || ""));
	});
}

export function isLegacyMacroDefinition(definition) {
	if (!definition || typeof definition != "object" || Array.isArray(definition)) {
		return false;
	}
	if (definition.fixedFields || definition.before || definition.after) {
		return false;
	}
	return !!(definition.fields || definition.fieldTemplate || definition.uri || definition.uris);
}

export function normalizeMacroDefinition(definition) {
	if (!definition || typeof definition != "object" || Array.isArray(definition)) {
		throw new Error("Macro definition must be an object");
	}
	if (isLegacyMacroDefinition(definition)) {
		definition = migrateLegacyMacroDefinition(definition);
	}
	let id = String(definition.id || "").trim();
	return {
		id,
		label: String(definition.label || id).trim(),
		enabled: definition.enabled !== false,
		trigger: String(definition.trigger || id).trim(),
		itemType: String(definition.itemType || "").trim(),
		jurisdiction: String(definition.jurisdiction || "").trim(),
		examples: Array.isArray(definition.examples) ? definition.examples.map(String) : [],
		fixedFields: normalizeFixedFields(definition.fixedFields),
		before: normalizeCaptureMapping(definition.before),
		after: normalizeCaptureMapping(definition.after),
		uriTemplate: typeof definition.uriTemplate == "string" ? definition.uriTemplate.trim() : ""
	};
}

export function validateMacroDefinition(definition) {
	let normalized;
	try {
		normalized = normalizeMacroDefinition(definition);
	}
	catch (e) {
		return [e.message];
	}

	let errors = [];
	if (!normalized.id) {
		errors.push("Macro ID is required.");
	}
	else if (!/^[A-Za-z0-9._:-]+$/.test(normalized.id)) {
		errors.push("Macro ID can contain only letters, numbers, period, underscore, colon, and hyphen.");
	}
	if (!normalized.trigger) {
		errors.push("Trigger text is required.");
	}
	if (!normalized.itemType) {
		errors.push("Item type is required.");
	}
	for (let [field, value] of Object.entries(normalized.fixedFields)) {
		if (!field.trim()) {
			errors.push("Fixed field names cannot be empty.");
		}
		if (!String(value).length) {
			errors.push(`Fixed field '${field}' has no value.`);
		}
	}
	for (let capture of ["before", "after"]) {
		let mapping = normalized[capture];
		if (!mapping) {
			continue;
		}
		if (mapping.defaultLocatorType && !DEFAULT_LOCATOR_TYPES[mapping.defaultLocatorType]) {
			errors.push(`Capture '${capture}' references unknown default locator type '${mapping.defaultLocatorType}'.`);
		}
	}
	if (normalized.before && normalized.after && normalized.before.field == normalized.after.field) {
		errors.push("The before and after captures cannot map to the same field.");
	}
	if (!Object.keys(normalized.fixedFields).length && !normalized.before && !normalized.after) {
		errors.push("At least one fixed field or capture mapping is required.");
	}
	return errors;
}

export function getAutoURITemplate(definition) {
	let normalized = normalizeMacroDefinition(definition);
	let template = `citate:macro:${normalized.id}:{jurisdiction}`;
	if (normalized.before) {
		template += ":{before}";
	}
	if (normalized.after) {
		template += ":{after}";
	}
	return template;
}

export function matchMacroInput(definitions, input, { requireComplete = false, cslTypeMap = null } = {}) {
	let parsedInput = parseMacroInput(input, { requireComplete });
	if (!parsedInput) {
		return null;
	}

	let candidates = [];
	for (let definition of definitions) {
		let normalized;
		try {
			normalized = normalizeMacroDefinition(definition);
		}
		catch (e) {
			continue;
		}
		if (normalized.enabled && normalized.trigger) {
			candidates.push(normalized);
		}
	}

	for (let definition of sortMacroDefinitions(candidates)) {
		// The trigger may be preceded by digits or punctuation ("\42usc1983") but not by
		// a letter, so a longer word containing the trigger does not match
		let triggerRegExp = new RegExp(`(^|[^A-Za-z])(${escapeRegExp(definition.trigger)})`, "i");
		let match = triggerRegExp.exec(parsedInput.segment);
		if (!match) {
			continue;
		}
		let index = match.index + match[1].length;
		let before = parsedInput.segment.slice(0, index).trim();
		let after = parsedInput.segment.slice(index + definition.trigger.length).trim();
		return buildMacroCitation(definition, { before, after }, {
			rawInput: parsedInput.rawInput,
			trigger: definition.trigger
		}, { cslTypeMap });
	}
	return null;
}

export function buildMacroCitation(definition, captures, matchContext = {}, { cslTypeMap = null } = {}) {
	let normalized = normalizeMacroDefinition(definition);
	let sourceCaptures = {
		before: normalizeLegalRangeSeparators(captures.before ?? ""),
		after: normalizeLegalRangeSeparators(captures.after ?? "")
	};
	let locator = extractCompoundPincite(normalized, sourceCaptures);

	let capturedValues = {};
	for (let capture of ["before", "after"]) {
		let mapping = normalized[capture];
		if (!mapping) {
			continue;
		}
		capturedValues[capture] = applyDefaultLocatorType(sourceCaptures[capture], mapping.defaultLocatorType || "");
	}

	let itemData = {
		type: (cslTypeMap && cslTypeMap[normalized.itemType]) || normalized.itemType
	};
	if (normalized.jurisdiction) {
		itemData.jurisdiction = normalized.jurisdiction;
	}
	for (let [field, value] of Object.entries(normalized.fixedFields)) {
		value = String(value);
		if (value.length) {
			itemData[field] = value;
		}
	}
	for (let capture of ["before", "after"]) {
		let mapping = normalized[capture];
		if (mapping && capturedValues[capture]?.length) {
			itemData[mapping.field] = capturedValues[capture];
		}
	}

	let uri = interpolateTemplate(normalized.uriTemplate || getAutoURITemplate(normalized), {
		id: normalized.id,
		jurisdiction: encodeURIComponent(normalized.jurisdiction.toLowerCase()),
		before: encodeURIComponent(capturedValues.before ?? ""),
		after: encodeURIComponent(capturedValues.after ?? "")
	});
	return {
		definition: normalized,
		itemData,
		uris: [uri],
		uri,
		captures: sourceCaptures,
		originalCaptures: captures,
		locator,
		rawInput: matchContext.rawInput || "",
		trigger: matchContext.trigger || null
	};
}

export function interpolateTemplate(template, values = {}) {
	return String(template).replace(/\{([A-Za-z0-9_.:-]+)\}|<([A-Za-z0-9_.:-]+)>/g, (match, braceName, angleName) => {
		let name = braceName || angleName;
		return values[name] == null ? "" : String(values[name]);
	});
}

function normalizeFixedFields(fixedFields) {
	if (!fixedFields || typeof fixedFields != "object" || Array.isArray(fixedFields)) {
		return {};
	}
	let normalized = {};
	for (let [field, value] of Object.entries(fixedFields)) {
		field = String(field).trim();
		if (!field) {
			continue;
		}
		if (value && typeof value == "object" && !Array.isArray(value) && "value" in value) {
			value = value.value;
		}
		if (value === undefined || value === null || typeof value == "object") {
			continue;
		}
		normalized[field] = String(value);
	}
	return normalized;
}

function normalizeCaptureMapping(mapping) {
	if (!mapping) {
		return null;
	}
	if (typeof mapping == "string") {
		mapping = { field: mapping };
	}
	if (typeof mapping != "object" || Array.isArray(mapping)) {
		return null;
	}
	let field = String(mapping.field || "").trim();
	if (!field) {
		return null;
	}
	let normalized = { field };
	let defaultLocatorType = String(mapping.defaultLocatorType || "").trim();
	if (defaultLocatorType && defaultLocatorType != "none") {
		normalized.defaultLocatorType = defaultLocatorType;
	}
	return normalized;
}

function escapeRegExp(text) {
	return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeLegalRangeSeparators(value) {
	return String(value)
		.replace(/\u00a0/g, " ")
		.replace(/(\d[0-9A-Za-z().\-\[\]]*)\s+to\s+(?=[0-9A-Za-z.\(\[])/gi, "$1–")
		.replace(/([0-9)\]])to(?=[0-9.\(\[])/gi, "$1–");
}

function parseMacroInput(input, { requireComplete = false } = {}) {
	let rawInput = input || "";
	if (requireComplete && !/\s$/.test(rawInput)) {
		return null;
	}
	let slashIndex = rawInput.indexOf("\\");
	if (slashIndex == -1) {
		return null;
	}
	let segment = rawInput.slice(slashIndex + 1).trim();
	if (!segment) {
		return null;
	}
	return { rawInput, segment };
}

function extractCompoundPincite(definition, captures) {
	for (let capture of ["before", "after"]) {
		let mapping = definition[capture];
		if (!mapping || !captures[capture]) {
			continue;
		}
		let split = splitCompoundPinciteLocator(captures[capture], mapping.defaultLocatorType || mapping.field);
		if (!split) {
			continue;
		}
		captures[capture] = split.source;
		return {
			label: split.label,
			locator: split.locator
		};
	}
	return null;
}

export function splitCompoundPinciteLocator(value, defaultLocatorType = "") {
	let text = value == null ? "" : String(value).trim().replace(/\s+/g, " ");
	if (!text) {
		return null;
	}

	let explicitLocatorRegex = new RegExp(`^(.+?)\\s+(${EXPLICIT_LOCATOR_LABEL_PATTERN}\\s*${TRAILING_SUFFIX_PATTERN})$`, "i");
	let explicitLocatorMatch = explicitLocatorRegex.exec(text);
	if (explicitLocatorMatch) {
		let source = explicitLocatorMatch[1].trim();
		let locator = explicitLocatorMatch[2].trim();
		let sourceLabel = getCompoundSourceLabel(source, defaultLocatorType);
		let locatorLabel = getExplicitLocatorLabel(locator);
		if (source && labelsCanCompound(sourceLabel, locatorLabel)) {
			return {
				source,
				label: locatorLabel || sourceLabel,
				locator: stripExplicitLocatorLabel(locator)
			};
		}
		return null;
	}

	let suffixRegex = new RegExp(`^(.+?)\\s*(${TRAILING_SUFFIX_PATTERN})$`);
	let suffixMatch = suffixRegex.exec(text);
	if (!suffixMatch) {
		return null;
	}
	let source = suffixMatch[1].trim();
	let locator = suffixMatch[2].trim();
	let sourceLabel = getCompoundSourceLabel(source, defaultLocatorType);
	if (!source || !isCompoundLocatorLabel(sourceLabel)) {
		return null;
	}
	return { source, label: sourceLabel, locator };
}

function getCompoundSourceLabel(value, defaultLocatorType) {
	return getExplicitLocatorLabel(value) || canonicalLocatorLabel(defaultLocatorType);
}

function labelsCanCompound(sourceLabel, locatorLabel) {
	if (!isCompoundLocatorLabel(sourceLabel)) {
		return false;
	}
	return !locatorLabel || sourceLabel == locatorLabel;
}

function isCompoundLocatorLabel(label) {
	return !!COMPOUND_LOCATOR_LABELS[canonicalLocatorLabel(label)];
}

function getExplicitLocatorLabel(value) {
	let match = new RegExp(`^\\s*(${EXPLICIT_LOCATOR_LABEL_PATTERN})(?=\\s|\\d|[\\(\\[]|$)`, "i").exec(value || "");
	if (!match) {
		return "";
	}
	return canonicalLocatorLabel(match[1]);
}

function stripExplicitLocatorLabel(value) {
	return String(value || "")
		.replace(new RegExp(`^\\s*${EXPLICIT_LOCATOR_LABEL_PATTERN}\\s*`, "i"), "")
		.trim();
}

function canonicalLocatorLabel(label) {
	label = String(label || "").toLowerCase().replace(/\.$/, "");
	if (!label) {
		return "";
	}
	if (/^(?:§{1,2}|secs?|sections?)$/.test(label)) {
		return "section";
	}
	if (/^(?:r|rules?)$/.test(label)) {
		return "rule";
	}
	if (/^(?:paras?|paragraphs?)$/.test(label)) {
		return "paragraph";
	}
	if (/^(?:arts?|articles?)$/.test(label) || label == "article") {
		return "article-locator";
	}
	if (/^(?:cls?|clauses?)$/.test(label)) {
		return "clause";
	}
	if (/^(?:pts?|parts?)$/.test(label)) {
		return "part";
	}
	if (/^(?:subparas?|subparagraphs?)$/.test(label)) {
		return "subparagraph";
	}
	if (/^(?:subsecs?|subsections?)$/.test(label)) {
		return "subsection";
	}
	return label;
}

function applyDefaultLocatorType(value, defaultLocatorType) {
	let locatorType = DEFAULT_LOCATOR_TYPES[defaultLocatorType];
	let result = value == null ? "" : String(value).trim().replace(/\s+/g, " ");
	if (!locatorType || !locatorType.prefix || !result || hasExplicitLocatorType(result)) {
		return result;
	}
	return `${locatorType.prefix} ${result}`;
}

function hasExplicitLocatorType(value) {
	return new RegExp(`^\\s*(?:${EXPLICIT_LOCATOR_LABEL_PATTERN}|p\\.?|pp\\.?|pages?)(?=\\s|\\d|$)`, "i").test(value);
}

function clone(value) {
	return JSON.parse(JSON.stringify(value));
}

// ---------------------------------------------------------------------------
// Legacy (schema version 1) migration
//
// Version 1 definitions stored generic `fields`/`uri.fields` template maps with
// per-field capture specs and normalizer lists. Everything below exists only to
// convert stored v1 rows (and imported v1 JSON) into the v2 shape and is not
// used at match time.
// ---------------------------------------------------------------------------

const LEGACY_NORMALIZERS = {
	trim: value => value.trim(),
	"strip-leading-labels": value => value.replace(
		/^\s*(?:§{1,2}|secs?\.?|sections?)(?=\s|\d|$)\s*/i,
		""
	),
	"prefix-sec": (value) => {
		return /^\s*(?:§{1,2}|secs?\.?|sections?)(?=\s|\d|$)/i.test(value.trim())
			? value.trim()
			: `sec. ${value.trim()}`;
	},
	"normalize-spaces": value => value.replace(/\s+/g, " "),
	lowercase: value => value.toLowerCase(),
	"uri-component": value => encodeURIComponent(value)
};

export function migrateLegacyMacroDefinition(legacy) {
	if (!legacy || typeof legacy != "object" || Array.isArray(legacy)) {
		throw new Error("Macro definition must be an object");
	}
	legacy = clone(legacy);
	let id = String(legacy.id || "").trim();
	let itemType = String(legacy.itemType || legacy.type || "").trim();
	let jurisdiction = String(legacy.jurisdiction || "").trim();
	let trigger = String(legacy.trigger || legacy.literalTrigger || id).trim();
	if (id == "ncgs" || id == "usc") {
		itemType = !itemType || itemType == "legislation" ? "statute" : itemType;
		jurisdiction = jurisdiction || (id == "ncgs" ? "us:nc" : "us");
		trigger = trigger || id;
	}

	let fixedFields = {};
	let before = null;
	let after = null;
	let fields = legacy.fields || legacy.fieldTemplate || {};
	if (fields && typeof fields == "object" && !Array.isArray(fields)) {
		for (let [field, spec] of Object.entries(fields)) {
			spec = migrateLegacyTemplateSpec(id, field, spec);
			if (field == "jurisdiction") {
				if (!jurisdiction && spec && typeof spec == "object" && "value" in spec) {
					jurisdiction = String(spec.value).trim();
				}
				continue;
			}
			let migrated = migrateLegacyFieldSpec(field, spec);
			if (!migrated) {
				continue;
			}
			if (migrated.capture == "before") {
				before = before || migrated.mapping;
			}
			else if (migrated.capture == "after") {
				after = after || migrated.mapping;
			}
			else {
				fixedFields[field] = migrated.value;
			}
		}
	}
	if ((id == "ncgs" || id == "usc") && after?.field == "section" && !after.defaultLocatorType) {
		after.defaultLocatorType = "section";
	}

	let migrated = {
		id,
		label: String(legacy.label || id).trim(),
		enabled: legacy.enabled !== false,
		trigger,
		itemType,
		jurisdiction,
		examples: Array.isArray(legacy.examples) ? legacy.examples.map(String) : [],
		fixedFields,
		before,
		after,
		uriTemplate: ""
	};
	migrated.uriTemplate = migrateLegacyURITemplate(legacy, migrated);
	return migrated;
}

function migrateLegacyFieldSpec(field, spec) {
	if (spec === undefined || spec === null) {
		return null;
	}
	if (typeof spec == "string") {
		if (spec == "before" || spec == "after") {
			return { capture: spec, mapping: { field } };
		}
		// Interpolation of captures into field text is not representable in v2;
		// keep the literal parts of the template
		let value = interpolateTemplate(spec, {});
		return value.length ? { value } : null;
	}
	if (typeof spec != "object" || Array.isArray(spec)) {
		return null;
	}
	let defaultLocatorType = String(spec.defaultLocatorType || "").trim();
	if (Array.isArray(spec.normalizers) && spec.normalizers.includes("prefix-sec")) {
		defaultLocatorType = defaultLocatorType || "section";
	}
	if (spec.capture == "before" || spec.capture == "after") {
		let mapping = { field };
		if (defaultLocatorType && defaultLocatorType != "none") {
			mapping.defaultLocatorType = defaultLocatorType;
		}
		return { capture: spec.capture, mapping };
	}
	if ("value" in spec) {
		let value = applyLegacyContentNormalizers(String(spec.value), spec.normalizers);
		return value.length ? { value } : null;
	}
	if ("template" in spec) {
		let value = interpolateTemplate(spec.template, {});
		return value.length ? { value } : null;
	}
	// Unresolvable capture references produced no value in v1; drop them
	return null;
}

// v1 stored a few capture aliases before before/after captures existed
function migrateLegacyTemplateSpec(id, field, spec) {
	if (!spec || typeof spec != "object" || Array.isArray(spec) || !("capture" in spec)) {
		return spec;
	}
	let capture = spec.capture;
	if (capture == "value") {
		capture = "after";
	}
	else if (id == "usc" && capture == "title") {
		capture = "before";
	}
	else if ((id == "usc" || id == "ncgs") && capture == "section") {
		capture = "after";
	}
	return { ...spec, capture };
}

function applyLegacyContentNormalizers(value, normalizers) {
	for (let normalizerID of normalizers || []) {
		// prefix-sec became defaultLocatorType, and uri-component never applied to content fields
		if (normalizerID == "prefix-sec" || normalizerID == "uri-component") {
			continue;
		}
		let normalizer = LEGACY_NORMALIZERS[normalizerID];
		if (normalizer) {
			value = normalizer(value);
		}
	}
	return value;
}

function applyLegacyNormalizers(value, normalizers) {
	for (let normalizerID of normalizers || []) {
		let normalizer = LEGACY_NORMALIZERS[normalizerID];
		if (normalizer) {
			value = normalizer(value);
		}
	}
	return value;
}

function migrateLegacyURITemplate(legacy, migrated) {
	let uriConfig = legacy.uri || legacy.uriTemplate || legacy.uris;
	let template = "";
	let uriFields = {};
	if (typeof uriConfig == "string") {
		template = uriConfig;
	}
	else if (Array.isArray(uriConfig)) {
		template = String(uriConfig[0] || "");
	}
	else if (uriConfig && typeof uriConfig == "object") {
		template = String(uriConfig.template || uriConfig.value || "");
		if (uriConfig.fields && typeof uriConfig.fields == "object" && !Array.isArray(uriConfig.fields)) {
			uriFields = uriConfig.fields;
		}
	}
	template = template.trim();
	if (!template) {
		return "";
	}
	// v1 upgraded these seeded templates in place; apply the same upgrades here
	if (migrated.id == "ncgs" && template == "citate:macro:ncgs:{section}") {
		template = "citate:macro:ncgs:{jurisdiction}:{section}";
	}
	else if (migrated.id == "usc" && template == "citate:macro:usc:{title}:{section}") {
		template = "citate:macro:usc:{jurisdiction}:{title}:{section}";
	}

	let rewritten = template.replace(/\{([A-Za-z0-9_.:-]+)\}|<([A-Za-z0-9_.:-]+)>/g, (match, braceName, angleName) => {
		let name = braceName || angleName;
		if (name == "before" || name == "after" || name == "jurisdiction" || name == "id") {
			return `{${name}}`;
		}
		let spec = migrateLegacyTemplateSpec(migrated.id, name, uriFields[name]);
		if (typeof spec == "string") {
			return spec == "before" || spec == "after" ? `{${spec}}` : spec;
		}
		if (spec && typeof spec == "object" && !Array.isArray(spec)) {
			if (spec.capture == "before" || spec.capture == "after") {
				return `{${spec.capture}}`;
			}
			if ("value" in spec) {
				let value = String(spec.value);
				if (migrated.jurisdiction && value.toLowerCase() == migrated.jurisdiction.toLowerCase()) {
					return "{jurisdiction}";
				}
				return applyLegacyNormalizers(value, spec.normalizers);
			}
		}
		return match;
	});
	return rewritten == getAutoURITemplate(migrated) ? "" : rewritten;
}
