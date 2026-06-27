export const CITATION_MACRO_SETTING = "jurisLitCitationMacro";
export const CITATION_MACRO_SEEDED_KEY = "_seeded";

export const NORMALIZERS = Object.freeze({
	trim: {
		label: "Trim whitespace",
		apply: value => value.trim()
	},
	"strip-leading-labels": {
		label: "Strip leading labels",
		apply: value => value.replace(
			/^\s*(?:\u00A7{1,2}|secs?\.?|sections?)(?=\s|\d|$)\s*/i,
			""
		)
	},
	"prefix-sec": {
		label: "Prefix with sec.",
		apply: value => /^\s*(?:\u00A7{1,2}|secs?\.?|sections?)(?=\s|\d|$)/i.test(value.trim())
			? value.trim()
			: `sec. ${value.trim()}`
	},
	"normalize-spaces": {
		label: "Normalize internal spacing",
		apply: value => value.replace(/\s+/g, " ")
	},
	lowercase: {
		label: "Lowercase",
		apply: value => value.toLowerCase()
	},
	"uri-component": {
		label: "URI component",
		apply: value => encodeURIComponent(value)
	}
});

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

export const DEFAULT_CITATION_MACROS = Object.freeze([
	{
		id: "ncgs",
		label: "N.C.G.S.",
		enabled: true,
		priority: 100,
		itemType: "statute",
		type: "legislation",
		jurisdiction: "us:nc",
		trigger: "ncgs",
		examples: ["\\ncgs90-21.11", "\\ncgs 90-21.11"],
		fields: {
			jurisdiction: { value: "us:nc" },
			"container-title": { value: "N.C.G.S." },
			section: {
				capture: "after",
				defaultLocatorType: "section"
			}
		},
		uri: {
			template: "juris-lit:macro:ncgs:{jurisdiction}:{section}",
			fields: {
				jurisdiction: {
					value: "us:nc",
					normalizers: ["lowercase", "uri-component"]
				},
				section: {
					capture: "after",
					defaultLocatorType: "section",
					normalizers: ["uri-component"]
				}
			}
		}
	},
	{
		id: "usc",
		label: "U.S.C.",
		enabled: true,
		priority: 90,
		itemType: "statute",
		type: "legislation",
		jurisdiction: "us",
		trigger: "usc",
		examples: ["\\42usc1983", "\\42 usc 1983"],
		fields: {
			jurisdiction: { value: "us" },
			volume: {
				capture: "before"
			},
			"container-title": { value: "U.S.C." },
			section: {
				capture: "after",
				defaultLocatorType: "section"
			}
		},
		uri: {
			template: "juris-lit:macro:usc:{jurisdiction}:{title}:{section}",
			fields: {
				jurisdiction: {
					value: "us",
					normalizers: ["lowercase", "uri-component"]
				},
				title: {
					capture: "before",
					normalizers: ["uri-component"]
				},
				section: {
					capture: "after",
					defaultLocatorType: "section",
					normalizers: ["uri-component"]
				}
			}
		}
	}
]);

export function looksLikeMacroInput(input) {
	return (input || "").trim().startsWith("\\");
}

export function sortMacroDefinitions(definitions) {
	return [...definitions].sort((a, b) => {
		let priority = (Number(b.priority) || 0) - (Number(a.priority) || 0);
		if (priority) return priority;
		return String(a.id || "").localeCompare(String(b.id || ""));
	});
}

export function normalizeMacroDefinition(definition) {
	if (!definition || typeof definition != "object" || Array.isArray(definition)) {
		throw new Error("Macro definition must be an object");
	}
	let normalized = clone(definition);
	normalized.id = String(normalized.id || "").trim();
	normalized.label = String(normalized.label || normalized.id || "").trim();
	normalized.enabled = normalized.enabled !== false;
	normalized.priority = Number(normalized.priority) || 0;
	normalized.itemType = String(normalized.itemType || normalized.type || "").trim();
	normalized.type = String(normalized.type || normalized.itemType || "").trim();
	normalized.jurisdiction = String(normalized.jurisdiction || "").trim();
	normalized.trigger = String(normalized.trigger || normalized.literalTrigger || normalized.id || "").trim();
	normalized.examples = Array.isArray(normalized.examples) ? normalized.examples.map(String) : [];
	normalized.fields = normalized.fields || normalized.fieldTemplate || {};
	applyKnownMacroDefaults(normalized);
	normalized.fields = normalizeLegacyCaptureFields(normalized.id, normalized.fields);
	if (normalized.jurisdiction && !normalized.fields.jurisdiction) {
		normalized.fields = {
			...normalized.fields,
			jurisdiction: { value: normalized.jurisdiction }
		};
	}
	normalized.uri = normalizeURIConfig(normalized.uri || normalized.uriTemplate || normalized.uris);
	applyKnownMacroURIDefaults(normalized);
	normalized.uri.fields = normalizeLegacyCaptureFields(normalized.id, normalized.uri.fields || {});
	return normalized;
}

export function validateMacroDefinition(definition) {
	let errors = [];
	let normalized;
	try {
		normalized = normalizeMacroDefinition(definition);
	}
	catch (e) {
		return [e.message];
	}

	if (!normalized.id) {
		errors.push("Macro ID is required.");
	}
	if (!/^[A-Za-z0-9._:-]+$/.test(normalized.id)) {
		errors.push("Macro ID can contain only letters, numbers, period, underscore, colon, and hyphen.");
	}
	if (!normalized.itemType) {
		errors.push("itemType is required.");
	}
	if (!normalized.trigger) {
		errors.push("Trigger text is required.");
	}
	if (!normalized.fields || typeof normalized.fields != "object" || Array.isArray(normalized.fields)) {
		errors.push("fields must be an object.");
	}
	else if (!Object.keys(normalized.fields).length) {
		errors.push("At least one field template entry is required.");
	}
	else {
		for (let [field, template] of Object.entries(normalized.fields)) {
			validateTemplateSpec(template, `fields.${field}`, errors);
		}
	}
	if (!normalized.uri || !normalized.uri.template) {
		errors.push("uri.template is required.");
	}
	else if (normalized.uri.fields) {
		for (let [name, template] of Object.entries(normalized.uri.fields)) {
			validateTemplateSpec(template, `uri.fields.${name}`, errors);
		}
	}

	return errors;
}

export function matchMacroInput(definitions, input, { requireComplete = false } = {}) {
	let parsedInput = parseMacroInput(input, { requireComplete });
	if (!parsedInput) {
		return null;
	}

	for (let definition of sortMacroDefinitions(definitions)) {
		let normalized;
		try {
			normalized = normalizeMacroDefinition(definition);
		}
		catch (e) {
			continue;
		}
		if (!normalized.enabled) {
			continue;
		}
		let trigger = normalized.trigger.toLowerCase();
		let index = parsedInput.segment.toLowerCase().indexOf(trigger);
		if (index == -1) {
			continue;
		}
		let before = parsedInput.segment.slice(0, index).trim();
		let after = parsedInput.segment.slice(index + normalized.trigger.length).trim();
		return buildMacroCitation(normalized, { before, after }, {
			rawInput: parsedInput.rawInput,
			trigger: normalized.trigger
		});
	}
	return null;
}

export function buildMacroCitation(definition, captures, matchContext = {}) {
	let normalized = normalizeMacroDefinition(definition);
	let sourceCaptures = { ...captures };
	normalizeCaptureRangeSeparators(sourceCaptures);
	let locator = extractCompoundPincite(normalized, sourceCaptures);
	let itemData = {
		type: normalized.type || normalized.itemType
	};
	for (let [field, template] of Object.entries(normalized.fields)) {
		let value = resolveTemplateSpec(template, sourceCaptures, field);
		if (value === undefined || value === null) {
			continue;
		}
		value = String(value);
		if (!value.length) {
			continue;
		}
		itemData[field] = value;
	}

	let uri = buildURI(normalized.uri, sourceCaptures);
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

export function applyNormalizers(value, normalizerIDs = []) {
	let result = value == null ? "" : String(value);
	for (let normalizerID of normalizerIDs || []) {
		let normalizer = NORMALIZERS[normalizerID];
		if (!normalizer) {
			throw new Error(`Unknown normalizer '${normalizerID}'`);
		}
		result = normalizer.apply(result);
	}
	return result;
}

export function interpolateTemplate(template, values = {}) {
	return String(template).replace(/\{([A-Za-z0-9_.:-]+)\}|<([A-Za-z0-9_.:-]+)>/g, (match, braceName, angleName) => {
		let name = braceName || angleName;
		return values[name] == null ? "" : String(values[name]);
	});
}

function normalizeURIConfig(uriConfig) {
	if (typeof uriConfig == "string") {
		return { template: uriConfig, fields: {} };
	}
	if (Array.isArray(uriConfig)) {
		return { template: String(uriConfig[0] || ""), fields: {} };
	}
	if (!uriConfig || typeof uriConfig != "object") {
		return { template: "", fields: {} };
	}
	return {
		template: String(uriConfig.template || uriConfig.value || ""),
		fields: uriConfig.fields || {}
	};
}

function normalizeCaptureRangeSeparators(captures) {
	for (let capture of ["before", "after"]) {
		if (captures[capture] !== undefined && captures[capture] !== null) {
			captures[capture] = normalizeLegalRangeSeparators(captures[capture]);
		}
	}
}

function normalizeLegalRangeSeparators(value) {
	return String(value)
		.replace(/\u00a0/g, " ")
		.replace(/(\d[0-9A-Za-z().\-\[\]]*)\s+to\s+(?=[0-9A-Za-z.\(\[])/gi, "$1\u2013")
		.replace(/([0-9)\]])to(?=[0-9.\(\[])/gi, "$1\u2013");
}

function applyKnownMacroDefaults(definition) {
	if (definition.id == "ncgs") {
		definition.itemType = definition.itemType == "legislation" ? "statute" : definition.itemType;
		definition.type = "legislation";
		definition.jurisdiction ||= "us:nc";
		definition.trigger ||= "ncgs";
		definition.fields.jurisdiction ||= { value: "us:nc" };
		if (definition.fields.section?.capture == "after") {
			definition.fields.section.defaultLocatorType ||= "section";
		}
	}
	else if (definition.id == "usc") {
		definition.itemType = definition.itemType == "legislation" ? "statute" : definition.itemType;
		definition.type = "legislation";
		definition.jurisdiction ||= "us";
		definition.trigger ||= "usc";
		definition.fields.jurisdiction ||= { value: "us" };
		if (definition.fields.section?.capture == "after") {
			definition.fields.section.defaultLocatorType ||= "section";
		}
	}
}

function applyKnownMacroURIDefaults(definition) {
	if (definition.id == "ncgs") {
		if (!definition.uri.template || definition.uri.template == "juris-lit:macro:ncgs:{section}") {
			definition.uri.template = "juris-lit:macro:ncgs:{jurisdiction}:{section}";
		}
		definition.uri.fields.jurisdiction ||= {
			value: "us:nc",
			normalizers: ["lowercase", "uri-component"]
		};
		if (definition.uri.fields.section?.capture == "after") {
			definition.uri.fields.section.defaultLocatorType ||= "section";
		}
	}
	else if (definition.id == "usc") {
		if (!definition.uri.template || definition.uri.template == "juris-lit:macro:usc:{title}:{section}") {
			definition.uri.template = "juris-lit:macro:usc:{jurisdiction}:{title}:{section}";
		}
		definition.uri.fields.jurisdiction ||= {
			value: "us",
			normalizers: ["lowercase", "uri-component"]
		};
		if (definition.uri.fields.section?.capture == "after") {
			definition.uri.fields.section.defaultLocatorType ||= "section";
		}
	}
}

function normalizeLegacyCaptureFields(id, fields) {
	if (!fields || typeof fields != "object" || Array.isArray(fields)) {
		return fields || {};
	}
	let normalized = {};
	for (let [field, spec] of Object.entries(fields)) {
		normalized[field] = normalizeLegacyCaptureSpec(id, field, spec);
	}
	return normalized;
}

function normalizeLegacyCaptureSpec(id, field, spec) {
	if (!spec || typeof spec != "object" || Array.isArray(spec) || !("capture" in spec)) {
		return spec;
	}
	spec = normalizeLegacyTemplateSpec(spec);
	let capture = spec.capture;
	if (capture == "before" || capture == "after") {
		return spec;
	}
	let mappedCapture = null;
	if (capture == "value") {
		mappedCapture = "after";
	}
	else if (id == "usc" && capture == "title") {
		mappedCapture = "before";
	}
	else if ((id == "usc" || id == "ncgs") && capture == "section") {
		mappedCapture = "after";
	}
	if (!mappedCapture) {
		return spec;
	}
	return {
		...spec,
		capture: mappedCapture
	};
}

function normalizeLegacyTemplateSpec(spec) {
	let normalizers = spec.normalizers;
	if (!Array.isArray(normalizers) || !normalizers.includes("prefix-sec")) {
		return spec;
	}
	let next = {
		...spec,
		defaultLocatorType: spec.defaultLocatorType || "section"
	};
	next.normalizers = normalizers.filter(
		normalizer => !["trim", "strip-leading-labels", "normalize-spaces", "prefix-sec"].includes(normalizer)
	);
	if (!next.normalizers.length) {
		delete next.normalizers;
	}
	return next;
}

function validateTemplateSpec(template, path, errors) {
	if (template == null) {
		errors.push(`${path} is empty.`);
		return;
	}
	if (typeof template == "string") {
		return;
	}
	if (typeof template != "object" || Array.isArray(template)) {
		errors.push(`${path} must be a string or object.`);
		return;
	}
	if (!("value" in template) && !("capture" in template) && !("template" in template)) {
		errors.push(`${path} must define value, capture, or template.`);
	}
	if (template.normalizers !== undefined) {
		if (!Array.isArray(template.normalizers)) {
			errors.push(`${path}.normalizers must be an array.`);
		}
		else {
			for (let normalizerID of template.normalizers) {
				if (!NORMALIZERS[normalizerID]) {
					errors.push(`${path}.normalizers references unknown normalizer '${normalizerID}'.`);
				}
			}
		}
	}
	if (template.defaultLocatorType !== undefined && !DEFAULT_LOCATOR_TYPES[template.defaultLocatorType]) {
		errors.push(`${path}.defaultLocatorType references unknown default type '${template.defaultLocatorType}'.`);
	}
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

function resolveTemplateSpec(template, captures, defaultCaptureName) {
	let value;
	let normalizers = [];
	let defaultLocatorType = "";
	if (typeof template == "string") {
		if (/\{[A-Za-z0-9_.:-]+\}|<[A-Za-z0-9_.:-]+>/.test(template)) {
			value = interpolateTemplate(template, captures);
		}
		else if (captures[template] !== undefined) {
			value = captures[template];
		}
		else if (captures[defaultCaptureName] !== undefined) {
			value = captures[defaultCaptureName];
		}
		else {
			value = template;
		}
	}
	else if (template && typeof template == "object" && !Array.isArray(template)) {
		normalizers = template.normalizers || [];
		defaultLocatorType = template.defaultLocatorType || "";
		if ("value" in template) {
			value = template.value;
		}
		else if ("capture" in template) {
			value = captures[template.capture];
		}
		else if ("template" in template) {
			value = interpolateTemplate(template.template, captures);
		}
	}

	if (value === undefined || value === null) {
		return value;
	}
	value = applyDefaultLocatorType(value, defaultLocatorType);
	return applyNormalizers(value, normalizers);
}

function buildURI(uriConfig, captures) {
	let values = {};
	for (let [name, template] of Object.entries(uriConfig.fields || {})) {
		values[name] = resolveTemplateSpec(template, captures, name);
	}
	return interpolateTemplate(uriConfig.template, { ...captures, ...values });
}

function extractCompoundPincite(definition, captures) {
	for (let [field, template] of Object.entries(definition.fields || {})) {
		let captureName = getTemplateCaptureName(template, captures, field);
		if (!captureName) {
			continue;
		}
		let defaultLocatorType = typeof template == "object" && template && !Array.isArray(template)
			? template.defaultLocatorType
			: "";
		let split = splitCompoundPinciteLocator(captures[captureName], defaultLocatorType || field);
		if (!split) {
			continue;
		}
		captures[captureName] = split.source;
		return {
			label: split.label,
			locator: split.locator
		};
	}
	return null;
}

function getTemplateCaptureName(template, captures, defaultCaptureName) {
	if (typeof template == "string") {
		if (/\{[A-Za-z0-9_.:-]+\}|<[A-Za-z0-9_.:-]+>/.test(template)) {
			return "";
		}
		if (captures[template] !== undefined) {
			return template;
		}
		return captures[defaultCaptureName] !== undefined ? defaultCaptureName : "";
	}
	if (!template || typeof template != "object" || Array.isArray(template) || !template.capture) {
		return null;
	}
	return captures[template.capture] !== undefined ? template.capture : "";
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
	if (/^(?:\u00a7{1,2}|secs?|sections?)$/.test(label)) {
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
