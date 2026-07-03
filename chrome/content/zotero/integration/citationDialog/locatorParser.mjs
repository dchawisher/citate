/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 Corporation for Digital Scholarship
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

export const CITATE_LOCATORS_KEY = "citate-locators";

const STRUCTURED_LOCATOR_VERSION = 2;
const RANGE_DASH = "\u2013";
const LITERAL_LOCATOR_LABEL = "literal";
const SECTION_SUFFIX_DEFAULT_SOURCE = "section-suffix-default";

const LABEL_DEFS = {
	page: {
		singular: ["page", "p", "p."],
		plural: ["pages", "pp", "pp."],
		short: "p.",
		shortPlural: "pp."
	},
	note: {
		singular: ["note", "n", "n."],
		plural: ["notes", "nn", "nn."],
		short: "n.",
		shortPlural: "nn."
	},
	line: {
		singular: ["line", "l", "l."],
		plural: ["lines", "ll", "ll."],
		short: "l.",
		shortPlural: "ll."
	},
	timestamp: {
		singular: ["timestamp", "time", "ts", "ts."],
		plural: ["timestamps", "times", "tss", "tss."],
		short: "ts.",
		shortPlural: "ts."
	},
	paragraph: {
		singular: ["paragraph", "para", "para.", "par", "par.", "\u00b6"],
		plural: ["paragraphs", "paras", "paras.", "pars", "pars.", "\u00b6\u00b6", "\u00b6 \u00b6"],
		short: "\u00b6",
		shortPlural: "\u00b6\u00b6"
	},
	section: {
		singular: ["section", "sec", "sec.", "\u00a7"],
		plural: ["sections", "secs", "secs.", "\u00a7\u00a7", "\u00a7 \u00a7"],
		short: "\u00a7",
		shortPlural: "\u00a7\u00a7"
	},
	"article-locator": {
		singular: ["article", "art", "art."],
		plural: ["articles", "arts", "arts."],
		short: "art.",
		shortPlural: "arts."
	},
	subsection: {
		singular: ["subsection", "subsec", "subsec."],
		plural: ["subsections", "subsecs", "subsecs."],
		short: "subsec.",
		shortPlural: "subsecs."
	},
	clause: {
		singular: ["clause", "cl", "cl."],
		plural: ["clauses", "cls", "cls."],
		short: "cl.",
		shortPlural: "cls."
	},
	rule: {
		singular: ["rule", "r", "r."],
		plural: ["rules", "rr", "rr."],
		short: "r.",
		shortPlural: "rr."
	},
	chapter: {
		singular: ["chapter", "chap", "chap."],
		plural: ["chapters", "chaps", "chaps."],
		short: "chap.",
		shortPlural: "chaps."
	},
	comment: {
		singular: ["comment", "cmt", "cmt."],
		plural: ["comments", "cmts", "cmts."],
		short: "cmt.",
		shortPlural: "cmts."
	},
	[LITERAL_LOCATOR_LABEL]: {
		singular: [],
		plural: [],
		short: "\u2014",
		shortPlural: "\u2014"
	}
};

const TOKEN_LABELS = (() => {
	let labels = new Map();
	for (let [label, def] of Object.entries(LABEL_DEFS)) {
		registerTokenAliases(labels, label, def);
	}
	return labels;
})();

function registerTokenAliases(labels, label, def) {
	for (let alias of def.singular) {
		let key = normalizeLabelToken(alias);
		if (key && !labels.has(key)) {
			labels.set(key, { label, plural: false });
		}
	}
	for (let alias of def.plural) {
		let key = normalizeLabelToken(alias);
		if (key && !labels.has(key)) {
			labels.set(key, { label, plural: true });
		}
	}
	// The canonical label name itself must round-trip: locator pills are
	// serialized back into parse text as their canonical label.
	if (label !== LITERAL_LOCATOR_LABEL) {
		let key = normalizeLabelToken(label);
		if (key && !labels.has(key)) {
			labels.set(key, { label, plural: false });
		}
	}
}

const EXTRACT_LABEL_PATTERN = [
	"paragraphs?", "paras?\\.?", "pars?\\.?", "\u00b6{1,2}",
	"sections?", "secs?\\.?", "\u00a7{1,2}",
	"subsections?", "subsecs?\\.?",
	"clauses?", "cls?\\.?",
	"chapters?", "chaps?\\.?",
	"pages?", "pp?\\.?",
	"notes?", "nn?\\.?",
	"lines?", "ll?\\.?",
	"timestamps?", "times?", "tss?\\.?",
	"comments?", "cmts?\\.?",
	"rules?", "rr?\\.?"
].join("|");

export const CitationLocatorParser = {
	parse(value, options = {}) {
		let defaultLabel = normalizeKnownLabel(options.defaultLabel) || "page";
		let raw = value == null ? "" : String(value);
		let text = normalizeInput(raw);
		if (!text) {
			return null;
		}

		let parsed = parseColonLineLocator(text, raw, defaultLabel)
			|| parseCompactParagraphLocator(text, raw, defaultLabel)
			|| parsePageLineLocator(text, raw, defaultLabel)
			|| parseSectionSuffixLocator(text, raw)
			|| parseDefaultSectionSuffixLocator(text, raw, defaultLabel, options.defaultMode)
			|| parseGeneralLocator(text, raw, defaultLabel);
		return parsed ? finalizeStructuredLocator(parsed) : null;
	},

	literal(value, raw = value) {
		value = value == null ? "" : String(value);
		return {
			version: STRUCTURED_LOCATOR_VERSION,
			raw: raw == null ? value : String(raw),
			groups: [{
				label: LITERAL_LOCATOR_LABEL,
				labelSource: LITERAL_LOCATOR_LABEL,
				explicitPlural: false,
				plural: false,
				entries: value ? [{ value }] : []
			}]
		};
	},

	isLiteral(structuredLocators) {
		let structured = normalizeStructuredLocator(structuredLocators, {
			allowEmptyGroups: true
		});
		return !!structured?.groups?.length && structured.groups[0].label === LITERAL_LOCATOR_LABEL;
	},

	fromLegacy(label, locator) {
		if (!locator) {
			return null;
		}
		let normalizedLabel = normalizeKnownLabel(label) || "page";
		let raw = label && label !== "page" ? `${getShortLabel(normalizedLabel)} ${locator}` : String(locator);
		return finalizeStructuredLocator({
			version: STRUCTURED_LOCATOR_VERSION,
			raw,
			groups: [{
				label: normalizedLabel,
				labelSource: label ? "legacy" : "inferred",
				explicitPlural: false,
				entries: splitListValues(String(locator))
			}]
		});
	},

	projectToLegacy(structuredLocators) {
		let structured = normalizeStructuredLocator(structuredLocators);
		if (!structured || !structured.groups.length) {
			return null;
		}
		let firstGroup = structured.groups[0];
		if (firstGroup.label === LITERAL_LOCATOR_LABEL) {
			return {
				label: null,
				locator: firstGroup.entries.map(entry => entry.value).join("")
			};
		}
		return {
			label: firstGroup.label || "page",
			locator: formatLegacyLocatorValue(structured)
		};
	},

	rawFromStructured(structuredLocators, label, locator) {
		let structured = normalizeStructuredLocator(structuredLocators);
		if (structured?.raw) {
			return structured.raw;
		}
		if (!locator) {
			return "";
		}
		let normalizedLabel = normalizeKnownLabel(label) || "page";
		return label && normalizedLabel !== "page" ? `${getShortLabel(normalizedLabel)} ${locator}` : String(locator);
	},

	extractLocatorFromText(value, options = {}) {
		let raw = value == null ? "" : String(value);
		let text = raw.trim();
		if (!text) {
			return null;
		}

		let colonMatch = /^(.*):\s*(\d+(?:[\s,\-\u2013]*\d*)*)\s*$/.exec(text);
		if (colonMatch) {
			let beforeColon = colonMatch[1].trim();
			let locator = colonMatch[2].trim();
			let colonIndex = raw.indexOf(":");
			let locatorIndex = raw.indexOf(locator, colonIndex);
			let fullLocatorString = raw.substring(colonIndex, locatorIndex + locator.length);
			let structuredLocators = this.parse(locator, { defaultLabel: "page" }) || this.fromLegacy("page", locator);
			return {
				label: "page",
				locator,
				structuredLocators,
				onlyLocator: beforeColon.length === 0,
				fullLocatorString
			};
		}

		let match = new RegExp(`(^|\\s)(${EXTRACT_LABEL_PATTERN})\\s*((?:\\d(?:[\\d.,\\s:\\-\\u2013]|\\([A-Za-z0-9]+\\))*)|(?:"[^"]+"|'[^']+'))\\s*$`, "i").exec(raw);
		if (!match) {
			return null;
		}
		let fullLocatorString = raw.substring(match.index + match[1].length).trimEnd();
		let locatorLabel = canonicalLabel(match[2]);
		let locatorValue = match[3].trim().replace(/^['"]|['"]$/g, "");
		if (!locatorLabel || !locatorValue) {
			return null;
		}
		let structuredLocators = /^['"]/.test(match[3].trim())
			? this.fromLegacy(locatorLabel, locatorValue)
			: this.parse(fullLocatorString, { defaultLabel: locatorLabel });
		return {
			label: locatorLabel,
			locator: locatorValue,
			structuredLocators,
			onlyLocator: raw.slice(0, match.index + match[1].length).trim().length === 0,
			fullLocatorString
		};
	},

	isOnlyNumberLocator(value) {
		return /^[\d\s,:\-\u2013]*\d[\d\s,:\-\u2013]*$/.test(String(value || ""));
	},

	getDisplayPieces(structuredLocators, options = {}) {
		let structured = normalizeStructuredLocator(structuredLocators, {
			allowEmptyGroups: !!options.allowEmptyGroups
		});
		if (!structured) {
			return [];
		}
		let pieces = [];
		for (let groupIndex = 0; groupIndex < structured.groups.length; groupIndex++) {
			let group = structured.groups[groupIndex];
			if (groupIndex) {
				pieces.push({ type: "text", text: ", " });
			}
			appendLocatorDisplay(pieces, group, [groupIndex]);
		}
		return pieces;
	},

	formatForPreview(structuredLocators) {
		let structured = normalizeStructuredLocator(structuredLocators);
		if (!structured) {
			return "";
		}
		return this.getDisplayPieces(structured).map(piece => piece.text).join("").replace(/\s+/g, " ").trim();
	},

	formatForBubble(structuredLocators) {
		let structured = normalizeStructuredLocator(structuredLocators);
		if (!structured) {
			return "";
		}
		let firstGroup = structured.groups[0];
		let locator = formatLegacyLocatorValue(structured);
		if (!locator) {
			return "";
		}
		if (firstGroup.label === LITERAL_LOCATOR_LABEL) {
			return locator;
		}
		if (firstGroup.labelSource === SECTION_SUFFIX_DEFAULT_SOURCE) {
			return locator;
		}
		return `${getShortLabel(firstGroup.label, firstGroup.plural)} ${locator}`
			.replace(/\s+/g, " ")
			.trim();
	},

	parseLabel(value) {
		let text = normalizeInput(value);
		if (!text) {
			return null;
		}
		let tokens = tokenize(text);
		let labelInfo = readTokenLabel(tokens, 0);
		if (!labelInfo || labelInfo.consumed !== tokens.length) {
			return null;
		}
		return {
			label: labelInfo.label,
			plural: labelInfo.plural
		};
	},

	hasCompletedLabelText(value) {
		return hasCompletedLabelText(value);
	},

	getTrailingCompletedLabel(value) {
		return getTrailingCompletedLabel(value);
	},

	emptyStructuredLabel(label, labelSource = "inferred", raw = "") {
		return {
			version: STRUCTURED_LOCATOR_VERSION,
			raw,
			groups: [{
				label: normalizeKnownLabel(label) || "page",
				labelSource,
				explicitPlural: false,
				plural: false,
				entries: []
			}]
		};
	},

	withLabelAtPath(structuredLocators, path, label) {
		let structured = normalizeStructuredLocator(structuredLocators, {
			allowEmptyGroups: true
		});
		let normalizedLabel = normalizeKnownLabel(label);
		if (!structured || !normalizedLabel || normalizedLabel === LITERAL_LOCATOR_LABEL) {
			return null;
		}
		structured = cloneStructuredLocator(structured);
		let group = getGroupAtPath(structured, path);
		if (!group) {
			return null;
		}
		group.label = normalizedLabel;
		group.labelSource = "explicit";
		group.explicitPlural = false;
		group.plural = false;
		// The original typed text no longer reflects the label; a stale raw
		// would re-parse to the old label (e.g. via locator undo).
		structured.raw = "";
		return finalizeStructuredLocator(structured, { allowEmptyGroups: true });
	},

	hasEntriesAtPath(structuredLocators, path) {
		let structured = normalizeStructuredLocator(structuredLocators, {
			allowEmptyGroups: true
		});
		let group = structured ? getGroupAtPath(structured, path) : null;
		return !!group?.entries?.length;
	},

	getLabelOptions() {
		return Object.entries(LABEL_DEFS)
			.filter(([label]) => label !== LITERAL_LOCATOR_LABEL)
			.map(([label, def]) => ({
				label,
				name: getLabelName(label),
				short: def.short,
				shortPlural: def.shortPlural || def.short
			}));
	},

	// Register locator labels that are not built into LABEL_DEFS (e.g. the
	// CSL locator terms exposed through Zotero.Cite.labels) so that typed
	// text and serialized label pills round-trip through parse() instead of
	// silently collapsing into a value under the default label.
	registerExternalLabels(options) {
		for (let option of options || []) {
			let label = String(option?.label || "").trim();
			if (!label || label === LITERAL_LOCATOR_LABEL) {
				continue;
			}
			let canonical = normalizeKnownLabel(label);
			if (LABEL_DEFS[label] || LABEL_DEFS[canonical]) {
				continue;
			}
			let name = String(option.name || "").trim();
			let short = String(option.short || "").trim();
			let singular = [label];
			for (let alias of [name.toLowerCase(), short.toLowerCase()]) {
				if (alias && !singular.includes(alias)) {
					singular.push(alias);
				}
			}
			let def = {
				singular,
				plural: [],
				short: short || name || label,
				shortPlural: option.shortPlural || short || name || label,
				name: name || undefined
			};
			LABEL_DEFS[label] = def;
			registerTokenAliases(TOKEN_LABELS, label, def);
		}
	},

	normalize(structuredLocators) {
		return finalizeStructuredLocator(structuredLocators);
	},

	clone(structuredLocators) {
		return cloneStructuredLocator(structuredLocators);
	},

	getStoredSectionLocatorLabel,
	getShortLabel,
	SECTION_SUFFIX_DEFAULT_SOURCE
};

function parseColonLineLocator(text, raw, defaultLabel) {
	if (!usesColonLineSublocator(defaultLabel)) {
		return null;
	}
	let match = /^(\d+)\s*:\s*(\d+)(?:\s*(?:to|\u2013)\s*(?:(\d+)\s*:\s*)?(\d+))?,?$/i.exec(text);
	if (!match) {
		return null;
	}
	let endParentValue = match[3] || "";
	let endLineValue = match[4] || "";
	let startLine = { value: match[2] };
	if (endLineValue && !endParentValue) {
		startLine.end = { value: endLineValue };
	}
	let entry = {
		value: match[1],
		sublocators: [{
			label: "line",
			labelSource: "punctuation",
			entries: [startLine]
		}]
	};
	if (endParentValue) {
		entry.end = {
			value: endParentValue,
			sublocators: [{
				label: "line",
				labelSource: "punctuation",
				entries: [{ value: endLineValue }]
			}]
		};
	}
	return makeStructured(raw, [{
		label: defaultLabel,
		labelSource: "inferred",
		entries: [entry]
	}]);
}

function parseCompactParagraphLocator(text, raw, defaultLabel) {
	let match = /^(\d+)\s*(\u00b6{1,2}|\u00b6\s+\u00b6)\s*(\d+)(?:\s*(?:to|\u2013)\s*(?:(\d+)\s*)?\u00b6{1,2}\s*(\d+))?$/i.exec(text);
	if (!match) {
		return null;
	}
	let explicitPlural = match[2].replace(/\s+/g, "") === "\u00b6\u00b6";
	let paragraphEntry = { value: match[3] };
	if (match[5] && !match[4]) {
		paragraphEntry.end = { value: match[5] };
	}
	let entry = {
		value: match[1],
		sublocators: [{
			label: "paragraph",
			labelSource: "explicit",
			explicitPlural,
			entries: [paragraphEntry]
		}]
	};
	if (match[4]) {
		entry.end = {
			value: match[4],
			sublocators: [{
				label: "paragraph",
				labelSource: "explicit",
				entries: [{ value: match[5] }]
			}]
		};
	}
	return makeStructured(raw, [{
		label: defaultLabel,
		labelSource: "inferred",
		entries: [entry]
	}]);
}

function parsePageLineLocator(text, raw, defaultLabel) {
	let normalized = text.replace(/(\d)to(?=\d)/gi, "$1 to ");
	let pageLabelPattern = "(?:(pages?|pp?\\.?)\\s*)?";
	let lineLabelPattern = "(?:lines?|ll?\\.?|l\\.?)";
	let match = new RegExp(`^${pageLabelPattern}(\\d+)\\s+${lineLabelPattern}\\s+(\\d+)\\s*(?:to|\\u2013)\\s*(?:(\\d+)\\s+${lineLabelPattern}\\s*)?(\\d+)$`, "i").exec(normalized);
	if (!match) {
		return null;
	}
	let startLine = { value: match[3] };
	if (!match[4]) {
		startLine.end = { value: match[5] };
	}
	let entry = {
		value: match[2],
		sublocators: [{
			label: "line",
			labelSource: "explicit",
			entries: [startLine]
		}]
	};
	if (match[4]) {
		entry.end = {
			value: match[4],
			sublocators: [{
				label: "line",
				labelSource: "explicit",
				entries: [{ value: match[5] }]
			}]
		};
	}
	return makeStructured(raw, [{
		label: "page",
		labelSource: match[1] ? "explicit" : (defaultLabel === "page" ? "inferred" : "explicit"),
		explicitPlural: !!match[1] && canonicalLabel(match[1], true)?.plural,
		entries: [entry]
	}]);
}

function parseSectionSuffixLocator(text, raw) {
	let labelInfo = readLeadingLabel(text);
	if (!labelInfo || labelInfo.label !== "section") {
		return null;
	}
	let value = text.slice(labelInfo.raw.length).trim();
	let match = /^([^,()\s]+)\s*(\([^)]+\))((?:\s*,\s*\([^)]+\))*)$/.exec(value);
	if (!match) {
		return null;
	}
	let suffixes = [match[2]];
	if (match[3]) {
		suffixes.push(...match[3].split(/\s*,\s*/).filter(Boolean));
	}
	return makeStructured(raw, [{
		label: "section",
		labelSource: "explicit",
		explicitPlural: labelInfo.plural,
		entries: [{
			value: match[1],
			sublocators: [{
				label: "subsection",
				labelSource: "punctuation",
				entries: suffixes.map(suffix => ({ value: suffix }))
			}]
		}]
	}]);
}

function parseDefaultSectionSuffixLocator(text, raw, defaultLabel, defaultMode) {
	if (defaultMode !== "section-suffix" || readLeadingLabel(text)) {
		return null;
	}
	let suffix = normalizeDefaultSectionSuffixValue(text);
	if (!suffix) {
		return null;
	}
	return makeStructured(raw, [{
		label: defaultLabel,
		labelSource: SECTION_SUFFIX_DEFAULT_SOURCE,
		explicitPlural: false,
		entries: splitListValues(suffix)
	}]);
}

function parseGeneralLocator(text, raw, defaultLabel) {
	let tokens = tokenize(text);
	if (!tokens.length) {
		return null;
	}
	let groups = [];
	let group = null;
	let activeSub = null;
	let currentEntry = null;
	let currentSubEntry = null;
	let afterComma = false;
	let pendingRange = false;

	for (let i = 0; i < tokens.length; i++) {
		let token = tokens[i];
		if (token === ",") {
			afterComma = true;
			pendingRange = false;
			continue;
		}
		if (/^(?:to|\u2013)$/i.test(token)) {
			pendingRange = true;
			afterComma = false;
			continue;
		}

		let labelInfo = readTokenLabel(tokens, i);
		if (labelInfo) {
			i += labelInfo.consumed - 1;
			if (!group || !group.entries.length) {
				group = makeGroup(labelInfo.label, "explicit", labelInfo.plural);
				groups.push(group);
				activeSub = null;
				currentEntry = null;
				currentSubEntry = null;
			}
			else if (labelInfo.label === group.label) {
				if (activeSub || currentEntry?.sublocators?.length) {
					group = makeGroup(labelInfo.label, "explicit", labelInfo.plural);
					groups.push(group);
				}
				else {
					group.explicitPlural = group.explicitPlural || labelInfo.plural;
				}
				activeSub = null;
				currentEntry = null;
				currentSubEntry = null;
			}
			else {
				currentEntry = currentEntry || group.entries[group.entries.length - 1];
				activeSub = ensureSublocator(currentEntry, labelInfo.label, "explicit", labelInfo.plural);
				currentSubEntry = null;
			}
			afterComma = false;
			pendingRange = false;
			continue;
		}

		if (!group) {
			group = makeGroup(defaultLabel, "inferred", false);
			groups.push(group);
		}

		let target = activeSub || group;
		let currentTargetEntry = activeSub ? currentSubEntry : currentEntry;
		if (pendingRange && currentTargetEntry) {
			currentTargetEntry.end = { value: cleanValueToken(token) };
		}
		else if (!currentTargetEntry || afterComma) {
			currentTargetEntry = { value: cleanValueToken(token) };
			target.entries.push(currentTargetEntry);
		}
		else {
			currentTargetEntry.value = `${currentTargetEntry.value} ${cleanValueToken(token)}`.trim();
		}

		if (activeSub) {
			currentSubEntry = currentTargetEntry;
		}
		else {
			currentEntry = currentTargetEntry;
		}
		afterComma = false;
		pendingRange = false;
	}

	if (!groups.length || !groups.some(candidate => candidate.entries.length)) {
		return null;
	}
	return makeStructured(raw, groups);
}

function makeStructured(raw, groups) {
	return {
		version: STRUCTURED_LOCATOR_VERSION,
		raw: raw == null ? "" : String(raw),
		groups
	};
}

function makeGroup(label, labelSource, explicitPlural = false) {
	return {
		label,
		labelSource,
		explicitPlural,
		entries: []
	};
}

function ensureSublocator(entry, label, labelSource, explicitPlural = false) {
	entry.sublocators ||= [];
	let sublocator = entry.sublocators.find(candidate => candidate.label === label);
	if (!sublocator) {
		sublocator = {
			label,
			labelSource,
			explicitPlural,
			entries: []
		};
		entry.sublocators.push(sublocator);
	}
	else {
		sublocator.explicitPlural = sublocator.explicitPlural || explicitPlural;
	}
	return sublocator;
}

function finalizeStructuredLocator(structured, { allowEmptyGroups = false } = {}) {
	let normalized = normalizeStructuredLocator(structured, { allowEmptyGroups });
	if (!normalized) {
		return null;
	}
	for (let group of normalized.groups) {
		finalizeLocatorGroup(group);
	}
	return normalized;
}

function finalizeLocatorGroup(group) {
	group.entries = group.entries.filter(entry => entry.value || entry.end || entry.sublocators?.length);
	for (let entry of group.entries) {
		if (group.label !== LITERAL_LOCATOR_LABEL) {
			entry.value = normalizeRangeValue(group.label, entry.value);
			if (entry.end) {
				entry.end.value = normalizeRangeValue(group.label, entry.end.value);
			}
		}
		for (let sublocator of entry.sublocators || []) {
			finalizeLocatorGroup(sublocator);
		}
		for (let sublocator of entry.end?.sublocators || []) {
			finalizeLocatorGroup(sublocator);
		}
	}
	// A compound endpoint (end with its own sublocators, e.g. 112:8–113:19)
	// pluralizes neither the head label nor the embedded label.
	group.plural = !!group.explicitPlural
		|| group.entries.length > 1
		|| group.entries.some(entry => (entry.end && !entry.end.sublocators.length) || isRangeValue(group.label, entry.value));
	return group;
}

function normalizeStructuredLocator(structured, { allowEmptyGroups = false } = {}) {
	if (!structured || typeof structured !== "object" || Array.isArray(structured)) {
		return null;
	}
	// Data written by a newer schema cannot be interpreted safely; callers
	// fall back to the legacy label/locator projection instead.
	let version = Number(structured.version) || 1;
	if (version > STRUCTURED_LOCATOR_VERSION) {
		return null;
	}
	let groups = Array.isArray(structured.groups) ? structured.groups : [];
	groups = groups.map(group => {
		let label = normalizeKnownLabel(group.label) || "page";
		return {
			label,
			labelSource: group.labelSource || "explicit",
			explicitPlural: !!group.explicitPlural,
			plural: !!group.plural,
			entries: Array.isArray(group.entries) ? group.entries.map(entry => normalizeEntry(entry, { allowEmptyGroups })) : []
		};
	}).filter(group => allowEmptyGroups || group.entries.length);
	if (!groups.length) {
		return null;
	}
	return {
		version: STRUCTURED_LOCATOR_VERSION,
		raw: structured.raw == null ? "" : String(structured.raw),
		groups
	};
}

// v1 entries expressed ranges as endValue on the entry, and compound range
// endpoints (112:8–113:19) as an endParentValue stored on the sublocator
// entry. v2 stores an explicit end point: { value, sublocators }.
function upgradeLegacyEntry(entry) {
	entry ||= {};
	if (entry.end && typeof entry.end === "object") {
		return entry;
	}
	if (entry.endValue == null && entry.endParentValue == null && !Array.isArray(entry.sublocators)) {
		return entry;
	}
	let endValue = entry.endValue == null ? "" : String(entry.endValue).trim();
	let qualified = null;
	let sublocators = (Array.isArray(entry.sublocators) ? entry.sublocators : []).map((group) => {
		let entries = Array.isArray(group?.entries) ? group.entries : [];
		let newEntries = entries.map((subEntry) => {
			subEntry ||= {};
			let subEnd = subEntry.endValue == null ? "" : String(subEntry.endValue).trim();
			let subEndParent = subEntry.endParentValue == null ? "" : String(subEntry.endParentValue).trim();
			if (!qualified && subEnd && subEndParent) {
				qualified = { group, endParentValue: subEndParent, endValue: subEnd };
				return { ...subEntry, endValue: "", endParentValue: "" };
			}
			return subEntry;
		});
		return { ...group, entries: newEntries };
	});
	let upgraded = { ...entry, sublocators };
	delete upgraded.endValue;
	delete upgraded.endParentValue;
	if (qualified) {
		upgraded.end = {
			value: qualified.endParentValue,
			sublocators: [{
				label: qualified.group.label,
				labelSource: qualified.group.labelSource || "explicit",
				entries: [{ value: qualified.endValue }]
			}]
		};
	}
	else if (endValue) {
		upgraded.end = { value: endValue };
	}
	return upgraded;
}

function normalizeEntry(entry, { allowEmptyGroups = false } = {}) {
	entry = upgradeLegacyEntry(entry);
	let normalized = {
		value: entry.value == null ? "" : String(entry.value).trim(),
		sublocators: normalizeSublocatorGroups(entry.sublocators, { allowEmptyGroups })
	};
	if (entry.end && typeof entry.end === "object") {
		let endValue = entry.end.value == null ? "" : String(entry.end.value).trim();
		if (endValue) {
			normalized.end = {
				value: endValue,
				sublocators: normalizeSublocatorGroups(entry.end.sublocators, { allowEmptyGroups })
			};
		}
	}
	return normalized;
}

function normalizeSublocatorGroups(groups, { allowEmptyGroups = false } = {}) {
	if (!Array.isArray(groups)) {
		return [];
	}
	return groups.map(group => ({
		label: normalizeKnownLabel(group.label) || group.label || "locator",
		labelSource: group.labelSource || "explicit",
		explicitPlural: !!group.explicitPlural,
		plural: !!group.plural,
		entries: Array.isArray(group.entries)
			? group.entries.map(subEntry => normalizeEntry(subEntry, { allowEmptyGroups }))
			: []
	})).filter(group => allowEmptyGroups || group.entries.length);
}

function normalizeInput(value) {
	return String(value || "")
		.replace(/\u00a0/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

function tokenize(text) {
	return text
		.replace(/(\d)to(?=\d)/gi, "$1 to ")
		.replace(/([0-9A-Za-z)\]])([\u00b6\u00a7])/g, "$1 $2")
		.replace(/([\u00b6\u00a7]{1,2})(?=\S)/g, "$1 ")
		.replace(/\b(p|pp|n|nn|l|ll|r|rr|ts|tss|cl|cls|cmt|cmts|sec|secs|subsec|subsecs|par|pars|para|paras|chap|chaps)\.(?=\d|\()/gi, "$1. ")
		.replace(/\b(p|pp|n|nn|l|ll|r|rr|ts|tss|cl|cls|cmt|cmts)(?=\d)/gi, "$1 ")
		.replace(/,/g, " , ")
		.replace(/\s+/g, " ")
		.trim()
		.split(" ")
		.filter(Boolean);
}

function readLeadingLabel(text) {
	let tokens = tokenize(text);
	if (!tokens.length) {
		return null;
	}
	let info = readTokenLabel(tokens, 0);
	if (!info) {
		return null;
	}
	return {
		label: info.label,
		plural: info.plural,
		raw: tokens.slice(0, info.consumed).join(" ")
	};
}

function readTokenLabel(tokens, index) {
	let token = tokens[index];
	if (!token) {
		return null;
	}
	let combined = token;
	if ((token === "\u00b6" || token === "\u00a7") && tokens[index + 1] === token) {
		combined = `${token} ${token}`;
	}
	let combinedInfo = TOKEN_LABELS.get(normalizeLabelToken(combined));
	if (combinedInfo) {
		return { ...combinedInfo, raw: combined, consumed: combined === token ? 1 : 2 };
	}
	let info = TOKEN_LABELS.get(normalizeLabelToken(token));
	return info ? { ...info, raw: token, consumed: 1 } : null;
}

function canonicalLabel(value, returnInfo = false) {
	let info = TOKEN_LABELS.get(normalizeLabelToken(value));
	if (returnInfo) {
		return info || null;
	}
	return info?.label || "";
}

function normalizeKnownLabel(label) {
	label = String(label || "").trim();
	if (!label) {
		return "";
	}
	if (label === LITERAL_LOCATOR_LABEL) {
		return LITERAL_LOCATOR_LABEL;
	}
	if (label === "article") {
		return "article-locator";
	}
	return LABEL_DEFS[label] ? label : canonicalLabel(label) || label;
}

function usesColonLineSublocator(label) {
	return normalizeKnownLabel(label) === "page";
}

function normalizeLabelToken(token) {
	return String(token || "")
		.toLowerCase()
		.replace(/\u00a0/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

function hasCompletedLabelText(value) {
	let text = String(value || "").replace(/\u00a0/g, " ");
	if (!text.trim()) {
		return false;
	}
	for (let def of Object.values(LABEL_DEFS)) {
		for (let alias of [...def.singular, ...def.plural]) {
			if (isCompletedLabelAlias(text, alias)) {
				return true;
			}
		}
	}
	return false;
}

function getTrailingCompletedLabel(value) {
	let text = String(value || "").replace(/\u00a0/g, " ");
	if (!text.trim()) {
		return null;
	}
	let aliases = [];
	for (let [label, def] of Object.entries(LABEL_DEFS)) {
		aliases.push(...def.singular.map(alias => ({ alias, label, plural: false })));
		aliases.push(...def.plural.map(alias => ({ alias, label, plural: true })));
	}
	aliases.sort((a, b) => normalizeLabelToken(b.alias).length - normalizeLabelToken(a.alias).length);
	for (let { alias, label, plural } of aliases) {
		if (isTrailingCompletedLabelAlias(text, alias)) {
			return { label, plural };
		}
	}
	return null;
}

function isCompletedLabelAlias(text, alias) {
	let normalizedAlias = normalizeLabelToken(alias);
	if (!normalizedAlias) {
		return false;
	}
	let escapedAlias = normalizedAlias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	let regex = new RegExp(`(^|\\s)${escapedAlias}(?=$|[\\s\\d.,:;\\-\\u2013()\\u00b6\\u00a7])`, "i");
	let match = regex.exec(text.toLowerCase());
	if (!match) {
		return false;
	}
	let matchedText = match[0].trim();
	let endsAtTextEnd = match.index + match[0].length == text.length;
	return !endsAtTextEnd || /[^\p{L}\p{N}]$/u.test(matchedText);
}

function isTrailingCompletedLabelAlias(text, alias) {
	let normalizedAlias = normalizeLabelToken(alias);
	if (!normalizedAlias) {
		return false;
	}
	let escapedAlias = normalizedAlias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	let regex = new RegExp(`(^|\\s)${escapedAlias}\\s*$`, "i");
	if (!regex.test(text.toLowerCase())) {
		return false;
	}
	return /\s$/.test(text) || /[^\p{L}\p{N}]$/u.test(normalizedAlias);
}

function cleanValueToken(token) {
	return String(token || "").replace(/^['"]|['"]$/g, "").trim();
}

function splitListValues(value) {
	return String(value || "")
		.split(/\s*,\s*/)
		.map(part => ({ value: part.trim() }))
		.filter(entry => entry.value);
}

function normalizeDefaultSectionSuffixValue(value) {
	let parts = String(value || "")
		.split(/\s*,\s*/)
		.map(part => normalizeDefaultSectionSuffixPart(part))
		.filter(Boolean);
	return parts.length ? parts.join(", ") : "";
}

function normalizeDefaultSectionSuffixPart(part) {
	part = String(part || "").trim();
	if (!part) {
		return "";
	}
	part = part
		.replace(/\u00a0/g, " ")
		.replace(/\s+(?=[\(\[])/g, "")
		.replace(/([\)\]])\s+(?=[\(\[])/g, "$1");
	if (/^[\(\[]/.test(part)) {
		return part.replace(/\s+/g, "");
	}
	let compact = part.replace(/\s+/g, "");
	let match = /^([A-Za-z0-9ivxlcdmIVXLCDM]+)\.?((?:[\(\[][^\)\]]+[\)\]])*)$/.exec(compact);
	if (!match) {
		return "";
	}
	return `(${match[1]})${match[2] || ""}`;
}

function normalizeRangeValue(label, value) {
	value = String(value || "").trim();
	if (!value) {
		return "";
	}
	value = value.replace(/(\d)\s+to\s+(?=\d)/gi, `$1${RANGE_DASH}`);
	value = value.replace(/(\d)to(?=\d)/gi, `$1${RANGE_DASH}`);
	value = value.replace(/\s*\u2013\s*/g, RANGE_DASH);
	return value;
}

function cloneStructuredLocator(structured) {
	return {
		version: structured.version,
		raw: structured.raw,
		groups: structured.groups.map(group => cloneLocatorGroup(group))
	};
}

function cloneLocatorGroup(group) {
	return {
		label: group.label,
		labelSource: group.labelSource,
		explicitPlural: group.explicitPlural,
		plural: group.plural,
		entries: group.entries.map(entry => cloneLocatorEntry(entry))
	};
}

function cloneLocatorEntry(entry) {
	let cloned = {
		value: entry.value,
		sublocators: (entry.sublocators || []).map(sublocator => cloneLocatorGroup(sublocator))
	};
	if (entry.end) {
		cloned.end = {
			value: entry.end.value,
			sublocators: (entry.end.sublocators || []).map(sublocator => cloneLocatorGroup(sublocator))
		};
	}
	return cloned;
}

function getGroupAtPath(structured, path) {
	let parts = String(path || "0").split(".");
	let group = structured.groups[Number(parts[0])];
	let index = 1;
	while (group && index < parts.length) {
		if (parts[index++] !== "entries") {
			return null;
		}
		let entry = group.entries[Number(parts[index++])];
		if (!entry || parts[index++] !== "sublocators") {
			return null;
		}
		group = (entry.sublocators || [])[Number(parts[index++])];
	}
	return group || null;
}

function isRangeValue(label, value) {
	value = String(value || "");
	return value.includes(RANGE_DASH);
}

function formatLegacyLocatorValue(structured) {
	let parts = [];
	for (let groupIndex = 0; groupIndex < structured.groups.length; groupIndex++) {
		let group = structured.groups[groupIndex];
		if (group.label === LITERAL_LOCATOR_LABEL) {
			parts.push(group.entries.map(entry => entry.value).join(""));
			continue;
		}
		let groupText = group.entries.map(entry => formatEntryForLegacy(entry, group.label)).filter(Boolean).join(", ");
		if (!groupText) {
			continue;
		}
		if (groupIndex === 0) {
			parts.push(groupText);
		}
		else {
			parts.push(`${getShortLabel(group.label, group.plural)} ${groupText}`);
		}
	}
	return parts.join(", ");
}

function formatEntryForLegacy(entry, groupLabel) {
	let compoundEnd = getCompoundEndpoint(entry);
	if (compoundEnd) {
		let parts = [entry.value];
		for (let sublocator of entry.sublocators || []) {
			let subText = sublocator.entries.map(subEntry => formatEntryValue(subEntry)).filter(Boolean).join(", ");
			if (subText) {
				parts.push(getShortLabel(sublocator.label, false), subText);
			}
		}
		parts.push("to", getShortLabel(groupLabel, false), compoundEnd.value);
		for (let sublocator of compoundEnd.sublocators) {
			let subText = sublocator.entries.map(subEntry => formatEntryValue(subEntry)).filter(Boolean).join(", ");
			if (subText) {
				parts.push(getShortLabel(sublocator.label, false), subText);
			}
		}
		return parts.filter(Boolean).join(" ");
	}
	let value = formatEntryValue(entry, { omitSublocators: true });
	for (let sublocator of entry.sublocators || []) {
		let subText = sublocator.entries.map(subEntry => formatEntryValue(subEntry)).filter(Boolean).join(", ");
		if (!subText) {
			continue;
		}
		if (sublocator.label === "subsection" && /^\(.+\)/.test(subText)) {
			value += subText.replace(/\s*,\s*/g, ", ");
		}
		else {
			value += ` ${getShortLabel(sublocator.label, sublocator.plural)} ${subText}`;
		}
	}
	return value;
}

function appendLocatorDisplay(pieces, group, path = []) {
	let labelText = getDisplayLabel(group.label, group.plural, group.labelSource);
	pieces.push({
		type: "pill",
		label: group.label,
		labelSource: group.labelSource,
		plural: group.plural,
		path: path.join("."),
		hasEntries: !!group.entries.length,
		inferred: ["inferred", "default", SECTION_SUFFIX_DEFAULT_SOURCE].includes(group.labelSource),
		literal: group.label === LITERAL_LOCATOR_LABEL,
		labelText,
		text: `[${labelText}]`
	});
	if (group.entries.length) {
		pieces.push({ type: "text", text: " " });
	}
	for (let entryIndex = 0; entryIndex < group.entries.length; entryIndex++) {
		let entry = group.entries[entryIndex];
		if (entryIndex) {
			pieces.push({ type: "text", text: ", " });
		}
		if (getCompoundEndpoint(entry)) {
			appendCompoundEndpointDisplay(pieces, group, entry, path, entryIndex);
			continue;
		}
		pieces.push({ type: "text", text: formatEntryValue(entry, { omitSublocators: true }) });
		for (let sublocatorIndex = 0; sublocatorIndex < (entry.sublocators || []).length; sublocatorIndex++) {
			let sublocator = entry.sublocators[sublocatorIndex];
			pieces.push({ type: "text", text: " " });
			appendLocatorDisplay(pieces, sublocator, path.concat(["entries", entryIndex, "sublocators", sublocatorIndex]));
		}
	}
}

function formatEntryValue(entry, { omitSublocators = false } = {}) {
	let value = entry.value || "";
	if (entry.end && !entry.end.sublocators?.length) {
		value += `${RANGE_DASH}${entry.end.value}`;
	}
	if (!omitSublocators) {
		for (let sublocator of entry.sublocators || []) {
			let subText = sublocator.entries.map(subEntry => formatEntryValue(subEntry)).filter(Boolean).join(", ");
			if (subText) {
				value += ` ${getShortLabel(sublocator.label, sublocator.plural)} ${subText}`;
			}
		}
	}
	return value.trim();
}

function getCompoundEndpoint(entry) {
	return entry.end?.sublocators?.length ? entry.end : null;
}

function appendCompoundEndpointDisplay(pieces, group, entry, groupPath, entryIndex) {
	pieces.push({ type: "text", text: entry.value });
	for (let sublocatorIndex = 0; sublocatorIndex < (entry.sublocators || []).length; sublocatorIndex++) {
		pieces.push({ type: "text", text: " " });
		appendLocatorDisplay(pieces, entry.sublocators[sublocatorIndex],
			groupPath.concat(["entries", entryIndex, "sublocators", sublocatorIndex]));
	}
	pieces.push({ type: "text", text: " to " });
	appendLocatorDisplay(pieces, {
		...group,
		plural: false,
		entries: [{
			value: entry.end.value,
			sublocators: entry.end.sublocators
		}]
	}, groupPath);
}

function getStoredSectionLocatorLabel(sectionValue) {
	let labelInfo = readLeadingLabel(String(sectionValue || ""));
	return labelInfo?.label || "section";
}

function getDisplayLabel(label, plural = false, labelSource = "") {
	if (labelSource === SECTION_SUFFIX_DEFAULT_SOURCE) {
		return "(#)";
	}
	return getShortLabel(label, plural);
}

function getLabelName(label) {
	label = normalizeKnownLabel(label);
	if (label === "article-locator") {
		return "Article";
	}
	if (LABEL_DEFS[label]?.name) {
		return LABEL_DEFS[label].name;
	}
	return label
		.split("-")
		.map(part => part.charAt(0).toUpperCase() + part.slice(1))
		.join(" ");
}

function getShortLabel(label, plural = false) {
	let def = LABEL_DEFS[normalizeKnownLabel(label)];
	if (!def) {
		return label || "";
	}
	return plural ? (def.shortPlural || def.short) : def.short;
}
