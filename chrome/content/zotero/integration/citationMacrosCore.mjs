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

export const DEFAULT_CITATION_MACROS = Object.freeze([
	{
		id: "ncgs",
		label: "N.C.G.S.",
		enabled: true,
		priority: 100,
		itemType: "legislation",
		examples: ["\\ncgs90-21.11", "\\ncgs 90-21.11"],
		patterns: [
			{
				regex: "^\\\\ncgs\\s*(?<section>.+)$",
				flags: "i"
			}
		],
		fields: {
			"container-title": { value: "N.C.G.S." },
			section: {
				capture: "section",
				normalizers: ["trim", "strip-leading-labels", "normalize-spaces", "prefix-sec"]
			}
		},
		uri: {
			template: "juris-lit:macro:ncgs:{section}",
			fields: {
				section: {
					capture: "section",
					normalizers: ["trim", "strip-leading-labels", "normalize-spaces", "lowercase", "uri-component"]
				}
			}
		}
	},
	{
		id: "usc",
		label: "U.S.C.",
		enabled: true,
		priority: 90,
		itemType: "legislation",
		examples: ["\\42usc1983", "\\42 usc 1983"],
		patterns: [
			{
				regex: "^\\\\(?<title>\\d+)\\s*u\\.?s\\.?c\\.?\\s*(?<section>.+)$",
				flags: "i"
			}
		],
		fields: {
			volume: {
				capture: "title",
				normalizers: ["trim", "normalize-spaces"]
			},
			"container-title": { value: "U.S.C." },
			section: {
				capture: "section",
				normalizers: ["trim", "strip-leading-labels", "normalize-spaces", "prefix-sec"]
			}
		},
		uri: {
			template: "juris-lit:macro:usc:{title}:{section}",
			fields: {
				title: {
					capture: "title",
					normalizers: ["trim", "normalize-spaces", "lowercase", "uri-component"]
				},
				section: {
					capture: "section",
					normalizers: ["trim", "strip-leading-labels", "normalize-spaces", "lowercase", "uri-component"]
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
	normalized.examples = Array.isArray(normalized.examples) ? normalized.examples.map(String) : [];
	normalized.patterns = normalizePatterns(normalized.patterns || normalized.regexPatterns || normalized.regex);
	normalized.fields = normalized.fields || normalized.fieldTemplate || {};
	normalized.uri = normalizeURIConfig(normalized.uri || normalized.uriTemplate || normalized.uris);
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
	if (!normalized.patterns.length) {
		errors.push("At least one regex pattern is required.");
	}
	for (let pattern of normalized.patterns) {
		try {
			compilePattern(pattern);
		}
		catch (e) {
			errors.push(`Invalid regex pattern '${pattern.regex}': ${e.message}`);
		}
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

export function matchMacroInput(definitions, input) {
	let query = (input || "").trim();
	if (!looksLikeMacroInput(query)) {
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
		for (let pattern of normalized.patterns) {
			let regex;
			try {
				regex = compilePattern(pattern);
			}
			catch (e) {
				continue;
			}
			let match = regex.exec(query);
			if (!match) {
				continue;
			}
			return buildMacroCitation(normalized, collectCaptures(match), {
				rawInput: query,
				pattern
			});
		}
	}
	return null;
}

export function buildMacroCitation(definition, captures, matchContext = {}) {
	let normalized = normalizeMacroDefinition(definition);
	let itemData = {
		type: normalized.type || normalized.itemType
	};
	for (let [field, template] of Object.entries(normalized.fields)) {
		let value = resolveTemplateSpec(template, captures, field);
		if (value === undefined || value === null) {
			continue;
		}
		value = String(value);
		if (!value.length) {
			continue;
		}
		itemData[field] = value;
	}

	let uri = buildURI(normalized.uri, captures);
	return {
		definition: normalized,
		itemData,
		uris: [uri],
		uri,
		captures,
		rawInput: matchContext.rawInput || "",
		pattern: matchContext.pattern || null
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

function normalizePatterns(patterns) {
	if (!patterns) {
		return [];
	}
	if (typeof patterns == "string") {
		return [{ regex: patterns, flags: "" }];
	}
	if (!Array.isArray(patterns)) {
		patterns = [patterns];
	}
	return patterns.map(pattern => {
		if (typeof pattern == "string") {
			return { regex: pattern, flags: "" };
		}
		return {
			regex: String(pattern.regex || pattern.pattern || ""),
			flags: String(pattern.flags || "")
		};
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
}

function compilePattern(pattern) {
	if (!pattern.regex) {
		throw new Error("Missing regex text");
	}
	return new RegExp(pattern.regex, pattern.flags || "");
}

function collectCaptures(match) {
	let captures = {};
	for (let i = 1; i < match.length; i++) {
		captures[String(i)] = match[i];
	}
	if (match.groups) {
		Object.assign(captures, match.groups);
	}
	return captures;
}

function resolveTemplateSpec(template, captures, defaultCaptureName) {
	let value;
	let normalizers = [];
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
	return applyNormalizers(value, normalizers);
}

function buildURI(uriConfig, captures) {
	let values = {};
	for (let [name, template] of Object.entries(uriConfig.fields || {})) {
		values[name] = resolveTemplateSpec(template, captures, name);
	}
	return interpolateTemplate(uriConfig.template, { ...captures, ...values });
}

function clone(value) {
	return JSON.parse(JSON.stringify(value));
}
