/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 Corporation for Digital Scholarship
					 Vienna, Virginia, USA
					 https://www.zotero.org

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

// Citate semantic snapshot rendering. Zotero core owns the semantic snapshot
// stylesheet; translators supply schema markup only. The schema is documented
// in docs/semantic-snapshots.md.

const SEMANTIC_SNAPSHOT_CSS_ID = "citate-semantic-snapshot-css";

// `citate-semantic-snapshot` is the current marker. `westlaw-snapshot` and
// `juris-lit-semantic-snapshot` are markers from older saved snapshots that
// must keep rendering.
const SEMANTIC_SNAPSHOT_BODY_CLASSES = [
	"citate-semantic-snapshot",
	"juris-lit-semantic-snapshot",
	"westlaw-snapshot"
];

const BODY = `body:is(${SEMANTIC_SNAPSHOT_BODY_CLASSES.map(cls => "." + cls).join(", ")})`;

const NESTING_LEVEL_RULES = Array.from({ length: 12 }, (_, i) => {
	let level = i + 1;
	return `${BODY} .nestingLevel-${level} { padding-inline-start: ${level * 1.25}rem; }`;
}).join("\n");

// The canonical semantic snapshot stylesheet. It is embedded into saved
// semantic snapshot files so they are portable, and re-injected (replacing any
// embedded copy) whenever the reader or the reading-pane preview renders a
// semantic snapshot or a note, so old files always pick up current styling.
const SEMANTIC_SNAPSHOT_CSS = `
html:has(> ${BODY}) {
	background: #faf6ee;
}

${BODY} {
	margin: 0;
	color: #241f1a;
	background: #faf6ee;
	font-family: Georgia, 'Times New Roman', serif;
	font-size: var(--citate-note-font-size, 14px) !important;
	line-height: 1.55;
	min-height: 100vh;
	box-sizing: border-box;
}

${BODY} > .document {
	box-sizing: border-box;
	max-width: 585px;
	margin: 0 auto;
	padding: 3rem 2rem 4rem;
}

${BODY} .documentHeader {
	border-bottom: 1px solid #d8cdbd;
	margin-bottom: 2rem;
	padding-bottom: 1rem;
}

${BODY} h1 {
	font-size: 1.65em;
	line-height: 1.25;
	margin: 0 0 .75rem;
}

${BODY} h2 {
	font-size: 1.2em;
	margin: 2rem 0 .75rem;
}

${BODY} h3 {
	font-size: 1.1em;
	margin: 1.6rem 0 .6rem;
}

${BODY} h4 {
	font-size: 1em;
	margin: 1.3rem 0 .45rem;
	text-transform: uppercase;
	letter-spacing: .04em;
}

${BODY} p {
	margin: .7rem 0;
}

${BODY} .citation {
	color: #665b4d;
	font-size: .92em;
	font-weight: 600;
}

${BODY} :is(.source, .metadata, .opinionAuthor, .subdocumentByline) {
	color: #665b4d;
	font-size: .92em;
}

${BODY} :is(.opinionAuthor, .subdocumentByline) {
	font-variant: small-caps;
}

${BODY} .source a {
	color: inherit;
	text-decoration: underline;
	text-decoration-thickness: .06em;
	text-underline-offset: .12em;
}

${BODY} :is(.opinion, .subdocument) {
	margin: 1.5rem 0;
}

/* Toned boxes: a thin border slightly darker than the fill, no left gutter
   accent. The box extends 1.4rem into the reader's 2rem side margin, and its
   inline padding matches that extension so the text inside keeps the full
   column width. */
${BODY} :is(.opinion.concurrence, .opinion.dissent, .opinion.separate, .subdocument[class*="tone-"]) {
	border: 1px solid;
	border-radius: 4px;
	padding: .85rem 1.4rem;
	margin-inline: -1.4rem;
}

${BODY} :is(.opinion.concurrence, .subdocument.tone-blue) {
	background: #edf7fb;
	border-color: #b6d3e0;
}

${BODY} :is(.opinion.separate, .subdocument.tone-orange) {
	background: #f7ead9;
	border-color: #ddc49e;
}

${BODY} .subdocument.tone-green {
	background: #ecf4e9;
	border-color: #c6dabe;
}

/* Red comes after blue/orange so combined kinds (concurrence-dissent) read as dissents */
${BODY} :is(.opinion.dissent, .subdocument.tone-red) {
	background: #fff0ee;
	border-color: #e8c4bd;
}

/* Important blocks (e.g. Restatement rule text) get a border but no fill */
${BODY} .subdocument.tone-important {
	border-color: #d3ab4a;
}

${BODY} .pageNumber {
	color: #745c35;
	font-weight: 700;
	margin-right: .2rem;
}

${BODY} .prefixPageNumber {
	color: #8a7d6c;
	font-size: .88em;
	font-weight: 400;
}

${BODY} .locatorIndicator:not(.pageNumber) {
	color: #8a7d6c;
	font-size: .82em;
	font-weight: 600;
}

${BODY} .footnote {
	color: #51483c;
	font-size: .9em;
	margin: .25rem 0 .9rem 2rem;
}

${BODY} .footnoteNumber {
	color: #745c35;
	font-weight: 700;
}

${BODY} blockquote {
	border-left: 3px solid #d8cdbd;
	margin: .8rem 0 .8rem 1.2rem;
	padding-left: 1rem;
}

${NESTING_LEVEL_RULES}

/* Notes rendered in the reading-pane snapshot shell share the snapshot look,
   but fill the pane instead of using the full-reader column layout */
${BODY}.citate-note-preview > .document {
	max-width: none;
	margin: 0;
	padding: 0;
}
`;

// Inline locator indicators generated by the snapshot translators: page
// numbers like "[*412]" and footnote numbers like "[n.5]"
const PAGE_INDICATOR_SELECTOR = ".pageNumber, .locatorIndicator";
const ANY_INDICATOR_SELECTOR = `${PAGE_INDICATOR_SELECTOR}, .footnoteNumber`;

// DOM spec constants; the Node/NodeFilter globals aren't guaranteed to be
// exposed in this module's scope
const ELEMENT_NODE = 1; // Node.ELEMENT_NODE
const TEXT_NODE = 3; // Node.TEXT_NODE
const SHOW_TEXT = 0x4; // NodeFilter.SHOW_TEXT
const DOCUMENT_POSITION_PRECEDING = 0x2; // Node.DOCUMENT_POSITION_PRECEDING

export const CitateSemanticSnapshot = {
	CSS_ID: SEMANTIC_SNAPSHOT_CSS_ID,

	BODY_CLASSES: SEMANTIC_SNAPSHOT_BODY_CLASSES,

	// `body:is(...)` selector matching all current and legacy semantic snapshot markers
	BODY_SELECTOR: BODY,

	CSS: SEMANTIC_SNAPSHOT_CSS,

	isSemanticSnapshotBody(body) {
		return !!body && SEMANTIC_SNAPSHOT_BODY_CLASSES.some(cls => body.classList.contains(cls));
	},

	isSemanticSnapshotHTML(html) {
		if (!html || typeof html != "string") {
			return false;
		}
		let match = /<body\b[^>]*\bclass\s*=\s*["']([^"']*)["']/i.exec(html);
		if (!match) {
			return false;
		}
		let classes = match[1].split(/\s+/);
		return SEMANTIC_SNAPSHOT_BODY_CLASSES.some(cls => classes.includes(cls));
	},

	/**
	 * Replace (or append) the canonical stylesheet in a document
	 *
	 * @param {Document} doc
	 */
	applyCSS(doc) {
		if (!doc?.head) {
			return;
		}
		doc.getElementById(SEMANTIC_SNAPSHOT_CSS_ID)?.remove();
		let style = doc.createElement("style");
		style.id = SEMANTIC_SNAPSHOT_CSS_ID;
		style.textContent = SEMANTIC_SNAPSHOT_CSS;
		doc.head.appendChild(style);
	},

	/**
	 * Embed the canonical stylesheet into semantic snapshot HTML at save time
	 * so the saved file is readable outside the reader. Non-semantic HTML is
	 * returned unchanged.
	 *
	 * @param {String} snapshotContent
	 * @return {String}
	 */
	embedCSSInSnapshotContent(snapshotContent) {
		if (!this.isSemanticSnapshotHTML(snapshotContent)) {
			return snapshotContent;
		}
		try {
			let doc = new DOMParser().parseFromString(snapshotContent, "text/html");
			if (!this.isSemanticSnapshotBody(doc.body)) {
				return snapshotContent;
			}
			this.applyCSS(doc);
			return "<!DOCTYPE html>\n" + doc.documentElement.outerHTML;
		}
		catch (e) {
			globalThis.Zotero?.debug?.(`Failed to embed semantic snapshot CSS: ${e}`, 2);
			return snapshotContent;
		}
	},

	/**
	 * Derive an annotation page label from the locator indicators in a
	 * semantic snapshot: the footnote number when the annotation sits inside
	 * a footnote (e.g. "n.5"), otherwise the page-number indicator governing
	 * the first annotated character (e.g. "412").
	 *
	 * @param {Document} doc - Semantic snapshot document
	 * @param {Object} position - WADM annotation position: a CssSelector,
	 *     optionally refined by a TextPositionSelector, or a bare
	 *     TextPositionSelector rooted at the body
	 * @return {String} Page label, or "" when none applies
	 */
	getAnnotationPageLabel(doc, position) {
		try {
			if (!this.isSemanticSnapshotBody(doc?.body) || !position) {
				return "";
			}
			let target = null;
			let textStart = null;
			if (position.type === "CssSelector" && position.value) {
				target = doc.querySelector(position.value);
				if (position.refinedBy?.type === "TextPositionSelector") {
					textStart = position.refinedBy.start;
				}
			}
			else if (position.type === "TextPositionSelector") {
				target = doc.body;
				textStart = position.start;
			}
			if (!target) {
				return "";
			}
			let start = this._annotationStartPoint(doc, target, textStart);
			let point = this._firstAnnotatedContentPoint(doc, target, start) || start;
			return this._footnoteLabelForPoint(point) || this._governingPageLabel(doc, point);
		}
		catch (e) {
			globalThis.Zotero?.debug?.(`Failed to derive semantic snapshot page label: ${e}`, 2);
			return "";
		}
	},

	/**
	 * Resolve a TextPositionSelector start offset to a text node and offset,
	 * mirroring the reader's textPositionToRange(): cumulative text node
	 * lengths under the root, last matching node wins on boundaries
	 */
	_annotationStartPoint(doc, target, textStart) {
		if (!Number.isFinite(textStart) || textStart < 0) {
			return { node: target, offset: 0 };
		}
		let iter = doc.createNodeIterator(target, SHOW_TEXT);
		let pos = 0;
		let point = null;
		let node;
		while ((node = iter.nextNode())) {
			let length = node.nodeValue?.length || 0;
			let offset = textStart - pos;
			if (offset >= 0 && offset <= length) {
				point = { node, offset };
			}
			pos += length;
			if (pos > textStart) {
				break;
			}
		}
		return point || { node: target, offset: 0 };
	},

	/**
	 * Find the first non-whitespace annotated character that isn't itself
	 * part of a locator indicator, scanning forward from the start point
	 * within the annotated element. A leading "[*412]" marker is part of a
	 * highlight's text, but the passage the user annotated begins after it —
	 * and that marker then governs the passage.
	 */
	_firstAnnotatedContentPoint(doc, target, start) {
		let iter = doc.createNodeIterator(target, SHOW_TEXT);
		let reached = start.node.nodeType !== TEXT_NODE;
		let node;
		while ((node = iter.nextNode())) {
			let offset = 0;
			if (!reached) {
				if (node !== start.node) {
					continue;
				}
				reached = true;
				offset = start.offset;
			}
			if (node.parentElement?.closest(ANY_INDICATOR_SELECTOR)) {
				continue;
			}
			let text = node.nodeValue || "";
			for (let i = offset; i < text.length; i++) {
				if (!/\s/.test(text[i])) {
					return { node, offset: i };
				}
			}
		}
		return null;
	},

	_footnoteLabelForPoint(point) {
		let elem = point.node.nodeType === ELEMENT_NODE ? point.node : point.node.parentElement;
		let footnote = elem?.closest?.(".footnote");
		if (!footnote) {
			return "";
		}
		let label = this._cleanIndicatorLabel(footnote.querySelector(".footnoteNumber")?.textContent);
		// "[n.]" is the translator's placeholder for an unnumbered footnote
		return label === "n." ? "" : label;
	},

	/**
	 * The page indicator governing a point is the last one preceding it in
	 * document order
	 */
	_governingPageLabel(doc, point) {
		let governing = null;
		for (let indicator of doc.querySelectorAll(PAGE_INDICATOR_SELECTOR)) {
			if (indicator.contains(point.node)) {
				continue;
			}
			if (!(point.node.compareDocumentPosition(indicator) & DOCUMENT_POSITION_PRECEDING)) {
				// querySelectorAll is in document order; nothing later precedes
				break;
			}
			governing = indicator;
		}
		return governing ? this._cleanIndicatorLabel(governing.textContent) : "";
	},

	_cleanIndicatorLabel(text) {
		return (text || "").replace(/[[\]*]/g, "").trim();
	}
};
