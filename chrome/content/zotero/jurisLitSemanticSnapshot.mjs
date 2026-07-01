const SEMANTIC_SNAPSHOT_VERSION = "1";
const DEFAULT_TITLE = "Semantic Snapshot";
const DEFUDDLE_RESOURCE = "resource://zotero/defuddle.js";
const SKIP_SELECTOR = [
	"script",
	"style",
	"template",
	"noscript",
	"iframe",
	"svg",
	"canvas",
	"form",
	"button",
	"input",
	"select",
	"textarea",
	"nav",
	"aside",
	"[role='navigation']",
	"[role='banner']",
	"[role='complementary']",
	"[aria-hidden='true']"
].join(",");
const SKIP_CLASS_RE = /\b(?:ad|ads|advert|banner|cookie|footer|header|menu|modal|nav|newsletter|promo|related|search|share|sidebar|social|sponsor|toolbar)\b/i;
const CONTENT_SELECTORS = [
	"article",
	"main",
	"[role='main']",
	".article",
	".article-body",
	".entry-content",
	".post-content",
	".story-body",
	".content",
	"#content"
];
const INLINE_TAGS = new Set(["A", "B", "BR", "CODE", "EM", "I", "SMALL", "SPAN", "STRONG", "SUB", "SUP", "U"]);
const ALLOWED_SUBDOCUMENT_TONES = new Set([
	"default",
	"neutral",
	"majority",
	"concurrence",
	"dissent",
	"separate",
	"source",
	"red",
	"blue",
	"orange",
	"green",
	"important"
]);
let defuddleConstructor;
let defuddleLoadAttempted = false;

export const JurisLitSemanticSnapshot = {
	VERSION: SEMANTIC_SNAPSHOT_VERSION,

	buildFromSnapshotContent(snapshotContent, options = {}) {
		if (!snapshotContent || typeof snapshotContent != "string") {
			return "";
		}
		let started = Date.now();
		debugSemanticSnapshot(`Generic builder starting; inputBytes=${snapshotContent.length}; url=${cleanString(options.url)}`);
		let parseStarted = Date.now();
		let doc = new DOMParser().parseFromString(snapshotContent, "text/html");
		debugSemanticSnapshot(`Generic DOM parse finished in ${Date.now() - parseStarted}ms`);
		let extractStarted = Date.now();
		let model = this.extractModelFromDocument(doc, options);
		debugSemanticSnapshot(`Generic model extraction finished in ${Date.now() - extractStarted}ms`);
		let outputStarted = Date.now();
		let output = this.buildFromModel(model);
		debugSemanticSnapshot(`Generic output build finished in ${Date.now() - outputStarted}ms; outputBytes=${output ? output.length : 0}; total=${Date.now() - started}ms`);
		return output;
	},

	buildFromModel(model = {}) {
		if (!model || typeof model != "object") {
			return "";
		}
		let doc = new DOMParser().parseFromString("<!DOCTYPE html><html><head></head><body></body></html>", "text/html");
		doc.documentElement.setAttribute("lang", cleanString(model.lang) || "en");
		buildHead(doc, model);
		doc.body.className = "juris-lit-semantic-snapshot";
		let state = { annotationIndex: 0 };

		let main = doc.createElement("main");
		main.className = "document";
		doc.body.appendChild(main);

		let header = buildHeader(doc, model);
		if (header) {
			main.appendChild(header);
		}

		for (let subdocument of asArray(model.subdocuments)) {
			let node = buildSubdocument(doc, subdocument, state);
			if (node) {
				main.appendChild(node);
			}
		}
		for (let block of asArray(model.blocks)) {
			let node = buildBlock(doc, block, state);
			if (node) {
				main.appendChild(node);
			}
		}

		return cleanString(main.textContent) ? "<!DOCTYPE html>\n" + doc.documentElement.outerHTML : "";
	},

	extractModelFromDocument(doc, options = {}) {
		let defuddleModel = extractModelWithDefuddle(doc, options);
		if (defuddleModel) {
			debugSemanticSnapshot("Generic extraction used Defuddle");
			return defuddleModel;
		}

		let fallbackStarted = Date.now();
		let title = cleanString(options.title)
			|| getMetaContent(doc, "meta[property='og:title'], meta[name='twitter:title']")
			|| cleanTitle(doc.title)
			|| DEFAULT_TITLE;
		let url = cleanString(options.url)
			|| getMetaContent(doc, "link[rel='canonical']")
			|| getMetaContent(doc, "meta[property='og:url']")
			|| doc.URL
			|| "";
		let root = findContentRoot(doc);
		let blocks = extractBlocks(root || doc.body, 0);
		let model = {
			title,
			url,
			header: {
				title,
				lines: [
					{
						role: "source",
						text: url
					}
				].filter(line => line.text)
			},
			blocks
		};
		debugSemanticSnapshot(`Generic fallback extraction finished in ${Date.now() - fallbackStarted}ms; blocks=${blocks.length}`);
		return model;
	},

	isSemanticSnapshotHTML(html) {
		return /<body\b[^>]*\bclass\s*=\s*["'][^"']*\bjuris-lit-semantic-snapshot\b/i.test(html || "");
	}
};

function extractModelWithDefuddle(doc, options = {}) {
	let started = Date.now();
	let Defuddle = getDefuddleConstructor();
	if (!Defuddle) {
		debugSemanticSnapshot(`Defuddle unavailable; elapsed=${Date.now() - started}ms`);
		return null;
	}

	let url = cleanString(options.url)
		|| getMetaContent(doc, "link[rel='canonical']")
		|| getMetaContent(doc, "meta[property='og:url']")
		|| doc.URL
		|| "";
	let cloneStarted = Date.now();
	let sourceDoc = doc.cloneNode(true);
	debugSemanticSnapshot(`Defuddle source clone finished in ${Date.now() - cloneStarted}ms`);
	let result;
	try {
		let parseStarted = Date.now();
		debugSemanticSnapshot(`Defuddle parse starting; url=${url}`);
		result = new Defuddle(sourceDoc, {
			url,
			markdown: false,
			removeImages: true,
			useAsync: false
		}).parse();
		debugSemanticSnapshot(`Defuddle parse finished in ${Date.now() - parseStarted}ms`);
	}
	catch (e) {
		debugSemanticSnapshot(`Defuddle parse failed in ${Date.now() - started}ms: ${e}`);
		return null;
	}
	if (!result || !cleanString(result.content)) {
		debugSemanticSnapshot(`Defuddle returned no content in ${Date.now() - started}ms`);
		return null;
	}

	let contentDoc = new DOMParser().parseFromString(
		'<!DOCTYPE html><html><head></head><body><main id="juris-lit-defuddle-root"></main></body></html>',
		"text/html"
	);
	let root = contentDoc.getElementById("juris-lit-defuddle-root");
	root.innerHTML = result.content;
	let blocks = extractBlocks(root, 0);
	if (!blocks.length) {
		debugSemanticSnapshot(`Defuddle content produced no blocks in ${Date.now() - started}ms`);
		return null;
	}

	let title = cleanString(options.title)
		|| cleanString(result.title)
		|| cleanTitle(doc.title)
		|| DEFAULT_TITLE;
	let headerLines = [];
	let sourceParts = [result.site, result.domain].map(cleanString).filter(Boolean);
	if (sourceParts.length) {
		headerLines.push({
			role: "source",
			text: Array.from(new Set(sourceParts)).join(" / ")
		});
	}
	if (result.author) {
		headerLines.push({
			role: "metadata",
			text: cleanString(result.author)
		});
	}
	if (result.published) {
		headerLines.push({
			role: "metadata",
			text: cleanString(result.published)
		});
	}
	if (url) {
		headerLines.push({
			role: "source",
			text: url
		});
	}

	let model = {
		title,
		url,
		lang: cleanString(result.language),
		header: {
			title,
			lines: headerLines
		},
		blocks
	};
	debugSemanticSnapshot(`Defuddle model ready in ${Date.now() - started}ms; blocks=${blocks.length}`);
	return model;
}

function debugSemanticSnapshot(message) {
	try {
		globalThis.Zotero?.debug?.(`[Juris-Lit semantic snapshots] ${message}`, 1);
	}
	catch (e) {}
}

function getDefuddleConstructor() {
	if (defuddleLoadAttempted) {
		return defuddleConstructor;
	}
	defuddleLoadAttempted = true;
	try {
		let { Services } = ChromeUtils.importESModule("resource://gre/modules/Services.sys.mjs");
		let scope = {};
		Services.scriptloader.loadSubScript(DEFUDDLE_RESOURCE, scope, "UTF-8");
		defuddleConstructor = scope.Defuddle
			|| scope.module?.exports
			|| scope.exports?.Defuddle
			|| scope.exports?.default;
	}
	catch (e) {
		defuddleConstructor = null;
	}
	return typeof defuddleConstructor == "function" ? defuddleConstructor : null;
}

function buildHead(doc, model) {
	let head = doc.head;
	appendMeta(doc, head, "charset", "utf-8");
	let title = doc.createElement("title");
	title.textContent = cleanString(model.title) || DEFAULT_TITLE;
	head.appendChild(title);
	appendMeta(doc, head, "name", "juris-lit-semantic-snapshot-version", SEMANTIC_SNAPSHOT_VERSION);
	if (model.url) {
		appendMeta(doc, head, "name", "juris-lit-source-url", model.url);
	}
}

function buildHeader(doc, model) {
	let headerData = model.header || {};
	let title = cleanString(headerData.title) || cleanString(model.title);
	let lines = asArray(headerData.lines);
	if (!title && !lines.length) {
		return null;
	}

	let header = doc.createElement("header");
	header.className = "documentHeader";
	if (title) {
		let h1 = doc.createElement("h1");
		h1.textContent = title;
		header.appendChild(h1);
	}
	for (let line of lines) {
		let text = cleanString(line && line.text);
		if (!text) {
			continue;
		}
		let p = doc.createElement("p");
		p.className = headerLineClass(line.role);
		p.textContent = text;
		header.appendChild(p);
	}
	return header;
}

function buildSubdocument(doc, subdocument, state) {
	if (!subdocument || typeof subdocument != "object") {
		return null;
	}
	let section = doc.createElement("section");
	let tone = cleanTone(subdocument.tone);
	section.className = `subdocument opinion tone-${tone} ${tone}`;
	section.setAttribute("data-juris-lit-subdocument", "");
	if (tone == "important" || subdocument.neverCollapse) {
		section.setAttribute("data-juris-lit-never-collapse", "");
	}
	if (subdocument.title) {
		let h2 = doc.createElement("h2");
		h2.textContent = cleanString(subdocument.title);
		section.appendChild(h2);
	}
	if (subdocument.byline) {
		let byline = doc.createElement("p");
		byline.className = "subdocumentByline opinionAuthor";
		byline.setAttribute("data-juris-lit-condensed-head", cleanString(subdocument.bylineCondensedHead) || "subdocument-byline");
		byline.textContent = cleanString(subdocument.byline);
		section.appendChild(byline);
	}
	for (let block of asArray(subdocument.blocks)) {
		let node = buildBlock(doc, block, state);
		if (node) {
			section.appendChild(node);
		}
	}
	return cleanString(section.textContent) ? section : null;
}

function buildBlock(doc, block, state) {
	if (!block || typeof block != "object") {
		return null;
	}
	state = state || { annotationIndex: 0 };
	switch (block.type) {
		case "heading":
			return buildHeading(doc, block, state);
		case "paragraph":
			return buildParagraph(doc, block, state);
		case "quoteBlock":
			return buildQuoteBlock(doc, block, state);
		case "list":
			return buildList(doc, block, state);
		case "listItem":
			return buildListItem(doc, block, state);
		case "locatorIndicator":
			return buildLocatorIndicator(doc, block);
		case "footnote":
			return buildFootnote(doc, block, state);
		case "subdocument":
			return buildSubdocument(doc, block, state);
		case "pre":
			return buildPreformatted(doc, block);
		case "table":
			return buildTable(doc, block);
		default:
			return buildParagraph(doc, block, state);
	}
}

function buildHeading(doc, block, state) {
	let level = clampInteger(block.level, 1, 6, 2);
	let heading = doc.createElement(`h${level}`);
	appendContent(doc, heading, block, state);
	applyAnnotationSeed(heading, block, state);
	return cleanString(heading.textContent) ? heading : null;
}

function buildParagraph(doc, block, state) {
	let p = doc.createElement("p");
	applyNesting(p, block);
	applyCondensedHead(p, block);
	appendLeadingLocators(doc, p, block);
	appendContent(doc, p, block, state);
	applyAnnotationSeed(p, block, state);
	return cleanString(p.textContent) || p.querySelector(".locatorIndicator") ? p : null;
}

function buildQuoteBlock(doc, block, state) {
	let quote = doc.createElement("blockquote");
	applyNesting(quote, block);
	for (let child of asArray(block.blocks)) {
		let node = buildBlock(doc, child, state);
		if (node) {
			quote.appendChild(node);
		}
	}
	if (!quote.childNodes.length) {
		appendContent(doc, quote, block, state);
	}
	applyAnnotationSeed(quote, block, state);
	return cleanString(quote.textContent) ? quote : null;
}

function buildList(doc, block, state) {
	let list = doc.createElement(block.ordered ? "ol" : "ul");
	applyNesting(list, block);
	for (let item of asArray(block.items)) {
		let node = buildListItem(doc, item, state);
		if (node) {
			list.appendChild(node);
		}
	}
	return cleanString(list.textContent) ? list : null;
}

function buildListItem(doc, block, state) {
	let item = doc.createElement("li");
	applyNesting(item, block);
	appendContent(doc, item, block, state);
	for (let child of asArray(block.blocks)) {
		let node = buildBlock(doc, child, state);
		if (node) {
			item.appendChild(node);
		}
	}
	applyAnnotationSeed(item, block, state);
	return cleanString(item.textContent) ? item : null;
}

function buildLocatorIndicator(doc, block) {
	let span = doc.createElement("span");
	span.className = locatorClass(block);
	span.textContent = cleanString(block.text || block.label || block.value);
	return span.textContent ? span : null;
}

function buildFootnote(doc, block, state) {
	let footnote = doc.createElement("div");
	footnote.className = "footnote";
	appendLeadingLocators(doc, footnote, block);
	if (block.marker) {
		let marker = doc.createElement("span");
		marker.className = "footnoteNumber";
		marker.textContent = cleanString(block.marker);
		footnote.appendChild(marker);
		footnote.appendChild(doc.createTextNode(" "));
	}
	appendContent(doc, footnote, block, state);
	for (let child of asArray(block.blocks)) {
		let node = buildBlock(doc, child, state);
		if (node) {
			footnote.appendChild(node);
		}
	}
	applyAnnotationSeed(footnote, block, state);
	return cleanString(footnote.textContent) ? footnote : null;
}

function buildPreformatted(doc, block) {
	let pre = doc.createElement("pre");
	let code = doc.createElement("code");
	code.textContent = cleanString(block.text);
	pre.appendChild(code);
	return code.textContent ? pre : null;
}

function buildTable(doc, block) {
	let table = doc.createElement("table");
	for (let row of asArray(block.rows)) {
		let tr = doc.createElement("tr");
		for (let cell of asArray(row)) {
			let td = doc.createElement("td");
			td.textContent = cleanString(cell);
			tr.appendChild(td);
		}
		if (tr.childNodes.length) {
			table.appendChild(tr);
		}
	}
	return table.querySelector("td") ? table : null;
}

function appendContent(doc, parent, block, state) {
	if (Array.isArray(block.content)) {
		for (let part of block.content) {
			appendInline(doc, parent, part, state);
		}
	}
	else if (block.text) {
		parent.appendChild(doc.createTextNode(cleanString(block.text)));
	}
}

function appendInline(doc, parent, part, state) {
	if (typeof part == "string") {
		parent.appendChild(doc.createTextNode(part));
		return;
	}
	if (!part || typeof part != "object") {
		return;
	}
	if (part.type == "locatorIndicator") {
		let locator = buildLocatorIndicator(doc, part);
		if (locator) {
			parent.appendChild(locator);
		}
		return;
	}
	let tag = inlineTag(part.type || part.tag);
	if (!tag) {
		parent.appendChild(doc.createTextNode(cleanString(part.text)));
		return;
	}
	let node = doc.createElement(tag);
	if (tag == "a" && part.href) {
		node.setAttribute("href", cleanURL(part.href));
	}
	appendContent(doc, node, part, state);
	applyAnnotationSeed(node, part, state);
	parent.appendChild(node);
}

function appendLeadingLocators(doc, parent, block) {
	for (let locator of asArray(block.locatorIndicators)) {
		let node = buildLocatorIndicator(doc, locator);
		if (node) {
			parent.appendChild(node);
		}
	}
}

function extractBlocks(root, nestingLevel) {
	let blocks = [];
	for (let node of Array.from(root?.children || [])) {
		if (shouldSkipElement(node)) {
			continue;
		}
		let block = extractBlock(node, nestingLevel);
		if (Array.isArray(block)) {
			blocks.push(...block);
		}
		else if (block) {
			blocks.push(block);
		}
	}
	if (!blocks.length && cleanString(root?.textContent)) {
		blocks.push({ type: "paragraph", text: cleanString(root.textContent) });
	}
	return blocks;
}

function extractBlock(node, nestingLevel) {
	let tag = node.tagName;
	if (/^H[1-6]$/.test(tag)) {
		return {
			type: "heading",
			level: parseInt(tag[1]),
			content: extractInlineContent(node)
		};
	}
	if (tag == "P") {
		return {
			type: "paragraph",
			content: extractInlineContent(node),
			nestingLevel
		};
	}
	if (tag == "BLOCKQUOTE") {
		return {
			type: "quoteBlock",
			blocks: extractBlocks(node, nestingLevel + 1),
			nestingLevel
		};
	}
	if (tag == "UL" || tag == "OL") {
		return {
			type: "list",
			ordered: tag == "OL",
			items: Array.from(node.children)
				.filter(child => child.tagName == "LI" && !shouldSkipElement(child))
				.map(child => ({
					type: "listItem",
					content: extractInlineContent(child),
					blocks: extractBlocks(child, nestingLevel + 1),
					nestingLevel: nestingLevel + 1
				})),
			nestingLevel
		};
	}
	if (tag == "PRE") {
		return {
			type: "pre",
			text: node.textContent
		};
	}
	if (tag == "TABLE") {
		return extractTable(node);
	}
	if (isFootnoteElement(node)) {
		return {
			type: "footnote",
			text: cleanString(node.textContent)
		};
	}
	if (tag == "DIV" || tag == "SECTION" || tag == "ARTICLE" || tag == "MAIN") {
		return extractBlocks(node, nestingLevel);
	}
	let text = cleanString(node.textContent);
	return text ? { type: "paragraph", text, nestingLevel } : null;
}

function extractInlineContent(node) {
	let content = [];
	for (let child of Array.from(node.childNodes || [])) {
		if (child.nodeType == Node.TEXT_NODE) {
			if (child.nodeValue) {
				content.push(child.nodeValue);
			}
			continue;
		}
		if (child.nodeType != Node.ELEMENT_NODE || shouldSkipElement(child)) {
			continue;
		}
		let tag = child.tagName;
		if (tag == "BR") {
			content.push({ type: "br" });
		}
		else if (INLINE_TAGS.has(tag)) {
			content.push({
				type: tag.toLowerCase(),
				text: cleanString(child.textContent),
				href: tag == "A" ? child.href || child.getAttribute("href") : undefined
			});
		}
		else {
			content.push(cleanString(child.textContent));
		}
	}
	return content.length ? content : [cleanString(node.textContent)];
}

function extractTable(table) {
	let rows = Array.from(table.querySelectorAll("tr"))
		.map(row => Array.from(row.querySelectorAll("th,td")).map(cell => cleanString(cell.textContent)).filter(Boolean))
		.filter(row => row.length);
	return rows.length ? { type: "table", rows } : null;
}

function findContentRoot(doc) {
	let candidates = [];
	for (let selector of CONTENT_SELECTORS) {
		candidates.push(...Array.from(doc.querySelectorAll(selector)));
	}
	candidates.push(doc.body);
	return candidates
		.filter(Boolean)
		.filter(candidate => !shouldSkipElement(candidate))
		.sort((a, b) => scoreContentNode(b) - scoreContentNode(a))[0];
}

function scoreContentNode(node) {
	let textLength = cleanString(node.textContent).length;
	let linkLength = Array.from(node.querySelectorAll("a"))
		.reduce((total, link) => total + cleanString(link.textContent).length, 0);
	return textLength - Math.round(linkLength * 0.65);
}

function shouldSkipElement(node) {
	if (!node || node.nodeType != Node.ELEMENT_NODE) {
		return true;
	}
	if (node.matches(SKIP_SELECTOR)) {
		return true;
	}
	let cls = node.className && typeof node.className == "string" ? node.className : "";
	let id = node.id || "";
	return SKIP_CLASS_RE.test(`${cls} ${id}`);
}

function isFootnoteElement(node) {
	let cls = node.className && typeof node.className == "string" ? node.className : "";
	let role = node.getAttribute("role") || "";
	return /\b(?:footnote|endnote)\b/i.test(`${cls} ${role}`);
}

function applyNesting(node, block) {
	let level = clampInteger(block.nestingLevel, 0, 12, 0);
	if (level) {
		node.setAttribute("data-juris-lit-nesting-level", String(level));
		node.classList.add(`nestingLevel-${level}`);
	}
}

function applyCondensedHead(node, block) {
	if (block.condensedHead) {
		node.setAttribute("data-juris-lit-condensed-head", cleanString(block.condensedHead));
	}
}

function applyAnnotationSeed(node, block, state) {
	let seed = block && (block.annotationSeed || block.annotation);
	if (!seed || typeof seed != "object") {
		return;
	}
	state.annotationIndex++;
	let text = cleanString(seed.text) || cleanString(node.textContent);
	let color = cleanColor(seed.color) || "#ffd400";
	if (!text) {
		return;
	}
	let id = cleanID(seed.id || node.id) || `juris-lit-annotation-${state.annotationIndex}`;
	if (!node.id) {
		node.id = id;
	}
	let position = seed.position && seed.position.type && seed.position.value
		? {
			type: cleanString(seed.position.type),
			value: cleanString(seed.position.value)
		}
		: {
			type: "CssSelector",
			value: "#" + id
		};
	let annotation = {
		type: cleanString(seed.type) || "highlight",
		text,
		color,
		isExternal: false,
		sortIndex: cleanString(seed.sortIndex) || String(state.annotationIndex).padStart(7, "0"),
		position
	};
	node.setAttribute("data-juris-lit-annotation", encodeURIComponent(JSON.stringify(annotation)));
}

function headerLineClass(role) {
	role = cleanString(role);
	if (role == "citation") {
		return "citation";
	}
	if (role == "source") {
		return "source";
	}
	return "metadata";
}

function locatorClass(block) {
	let kind = cleanString(block.kind) || "locator";
	let classes = ["locatorIndicator"];
	if (kind == "page" || kind == "star-page") {
		classes.push("pageNumber");
	}
	if (block.prefix) {
		classes.push("prefixPageNumber");
	}
	classes.push(`locator-${kind.replace(/[^a-z0-9_-]/gi, "-")}`);
	return classes.join(" ");
}

function inlineTag(tag) {
	tag = cleanString(tag).toLowerCase();
	if (tag == "b") return "strong";
	if (tag == "i") return "em";
	if (tag == "br") return "br";
	return ["a", "code", "em", "small", "span", "strong", "sub", "sup", "u"].includes(tag) ? tag : "";
}

function cleanTone(tone) {
	tone = cleanString(tone) || "default";
	return ALLOWED_SUBDOCUMENT_TONES.has(tone) ? tone : "default";
}

function appendMeta(doc, head, attr, name, value) {
	let meta = doc.createElement("meta");
	meta.setAttribute(attr, name);
	if (value !== undefined) {
		meta.setAttribute("content", cleanString(value));
	}
	head.appendChild(meta);
}

function getMetaContent(doc, selector) {
	let node = doc.querySelector(selector);
	return cleanString(node?.content || node?.href || node?.getAttribute("content") || node?.getAttribute("href"));
}

function cleanTitle(title) {
	return cleanString(title).replace(/\s+[-|]\s+.*$/, "");
}

function cleanURL(url) {
	try {
		return new URL(cleanString(url)).href;
	}
	catch (e) {
		return "";
	}
}

function cleanID(value) {
	value = cleanString(value).replace(/[^A-Za-z0-9_-]/g, "-").replace(/^-+/, "");
	return /^[A-Za-z]/.test(value) ? value : "";
}

function cleanColor(value) {
	value = cleanString(value).toLowerCase();
	return /^#[0-9a-f]{6}$/.test(value) ? value : "";
}

function cleanString(value) {
	return (value || "").toString().replace(/\s+/g, " ").trim();
}

function asArray(value) {
	return Array.isArray(value) ? value : [];
}

function clampInteger(value, min, max, fallback) {
	value = parseInt(value);
	if (!Number.isFinite(value)) {
		return fallback;
	}
	return Math.min(Math.max(value, min), max);
}
