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
const SEMANTIC_SNAPSHOT_CSS_VERSION = "1";
const SEMANTIC_SNAPSHOT_BLOCK_METADATA_VERSION = "1";
const SEMANTIC_SNAPSHOT_BLOCK_SELECTOR = [
	"h1", "h2", "h3", "h4", "h5", "h6", "p", "blockquote", "li", ".footnote"
].join(", ");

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
// semantic snapshot files so they are portable, and checked whenever the reader
// or reading-pane preview renders one. Current copies stay in place; legacy
// copies are updated in memory so old files pick up current styling.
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

export const CitateSemanticSnapshot = {
	CSS_ID: SEMANTIC_SNAPSHOT_CSS_ID,
	CSS_VERSION: SEMANTIC_SNAPSHOT_CSS_VERSION,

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
	 * Update (or append) the canonical stylesheet in a document. Return false
	 * when the embedded copy is already current so callers can avoid a needless
	 * restyle and layout pass.
	 *
	 * @param {Document} doc
	 */
	applyCSS(doc) {
		if (!doc?.head) {
			return false;
		}
		let style = doc.getElementById(SEMANTIC_SNAPSHOT_CSS_ID);
		if (style?.textContent === SEMANTIC_SNAPSHOT_CSS) {
			style.setAttribute("data-citate-css-version", SEMANTIC_SNAPSHOT_CSS_VERSION);
			return false;
		}
		if (!style) {
			style = doc.createElement("style");
			style.id = SEMANTIC_SNAPSHOT_CSS_ID;
			doc.head.appendChild(style);
		}
		style.setAttribute("data-citate-css-version", SEMANTIC_SNAPSHOT_CSS_VERSION);
		style.textContent = SEMANTIC_SNAPSHOT_CSS;
		return true;
	},

	/**
	 * Add a compact, presentation-independent block index to semantic snapshot
	 * documents. Condensed previews and annotation-gated search can then walk
	 * blocks in document order and compare indentation without querying computed
	 * styles for every candidate. Older snapshots are annotated in memory when
	 * opened, while new snapshots persist this metadata in their saved HTML.
	 *
	 * @param {Document} doc
	 * @return {Boolean} Whether metadata was added or refreshed
	 */
	applyBlockMetadata(doc) {
		let body = doc?.body;
		if (!this.isSemanticSnapshotBody(body)) {
			return false;
		}
		if (body.getAttribute("data-citate-block-metadata-version")
				=== SEMANTIC_SNAPSHOT_BLOCK_METADATA_VERSION) {
			return false;
		}

		let documentRoot = body.querySelector(":scope > .document");
		if (!documentRoot) {
			return false;
		}
		let blocks = Array.from(documentRoot.querySelectorAll(SEMANTIC_SNAPSHOT_BLOCK_SELECTOR))
			.filter(block => !block.closest(".documentHeader"));
		for (let [index, block] of blocks.entries()) {
			let level = parseInt(
				block.getAttribute("data-citate-nesting-level")
					|| block.getAttribute("data-juris-lit-nesting-level")
					|| ""
			);
			if (!Number.isFinite(level) || level <= 0) {
				level = 0;
				for (let className of block.classList) {
					let match = /^nestingLevel-(\d+)$/.exec(className);
					if (match) {
						level = parseInt(match[1]);
						break;
					}
				}
			}

			let listDepth = 0;
			for (let parent = block.parentElement; parent && parent !== body; parent = parent.parentElement) {
				if (parent.tagName === "UL" || parent.tagName === "OL") {
					listDepth++;
				}
			}
			block.setAttribute("data-citate-block-index", String(index));
			block.setAttribute("data-citate-block-indent", String(listDepth * 24 + level * 20));
		}
		body.setAttribute(
			"data-citate-block-metadata-version",
			SEMANTIC_SNAPSHOT_BLOCK_METADATA_VERSION
		);
		return true;
	},

	/**
	 * Keep indexed container blocks around retained nested blocks. Otherwise a
	 * highlighted paragraph inside a footnote/blockquote/list item can be kept
	 * while its independently indexed ancestor is hidden, making the retained
	 * content invisible.
	 *
	 * @param {Set<Element>} keptBlocks
	 * @param {Element[]} blocks
	 * @return {Set<Element>}
	 */
	addContainingBlockAncestors(keptBlocks, blocks) {
		let blockSet = new Set(blocks);
		for (let block of Array.from(keptBlocks)) {
			for (let parent = block?.parentElement; parent; parent = parent.parentElement) {
				if (blockSet.has(parent)) {
					keptBlocks.add(parent);
				}
			}
		}
		return keptBlocks;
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
			this.applyBlockMetadata(doc);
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
	 * a footnote (e.g. "n.5"), otherwise the page-number indicator or range
	 * governing the annotated text (e.g. "412" or "412–414").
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
			let textEnd = null;
			if (position.type === "CssSelector" && position.value) {
				target = doc.querySelector(position.value);
				if (position.refinedBy?.type === "TextPositionSelector") {
					textStart = position.refinedBy.start;
					textEnd = position.refinedBy.end;
				}
			}
			else if (position.type === "TextPositionSelector") {
				target = doc.body;
				textStart = position.start;
				textEnd = position.end;
			}
			if (!target) {
				return "";
			}
			let start = this._annotationStartPoint(doc, target, textStart);
			let startPoint = this._firstAnnotatedContentPoint(doc, target, start) || start;
			let footnoteLabel = this._footnoteLabelForPoint(startPoint);
			if (footnoteLabel) {
				return footnoteLabel;
			}
			let end = this._annotationStartPoint(doc, target, textEnd);
			let endPoint = this._lastAnnotatedContentPoint(doc, target, end) || end;
			let startIndicator = this._governingPageIndicator(doc, startPoint);
			let pageSeries = startIndicator ? this._pageIndicatorSeries(startIndicator) : null;
			let endIndicator = this._governingPageIndicator(doc, endPoint, pageSeries);
			let startLabel = this._cleanIndicatorLabel(startIndicator?.textContent);
			let endLabel = this._cleanIndicatorLabel(endIndicator?.textContent);
			if (startLabel && endLabel && startLabel !== endLabel) {
				return `${startLabel}–${endLabel}`;
			}
			return startLabel || endLabel;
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

	/**
	 * Find the last non-whitespace annotated character that isn't part of a
	 * locator indicator, stopping at the annotation's end point.
	 */
	_lastAnnotatedContentPoint(doc, target, end) {
		let restrictEnd = end.node.nodeType === TEXT_NODE;
		let point = null;
		for (let node of this._annotationTextNodes(target)) {
			let atEnd = restrictEnd && node === end.node;
			let text = node.nodeValue || "";
			let limit = atEnd ? Math.min(end.offset, text.length) : text.length;
			if (!node.parentElement?.closest(ANY_INDICATOR_SELECTOR)) {
				for (let i = limit - 1; i >= 0; i--) {
					if (!/\s/.test(text[i])) {
						point = { node, offset: i };
						break;
					}
				}
			}
			if (atEnd) {
				break;
			}
		}
		return point;
	},

	_annotationTextNodes(target) {
		let nodes = [];
		let visit = node => {
			for (let child of node.childNodes || []) {
				if (child.nodeType === TEXT_NODE) {
					nodes.push(child);
				}
				else {
					visit(child);
				}
			}
		};
		visit(target);
		return nodes;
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
	_governingPageIndicator(doc, point, pageSeries = null) {
		let governing = null;
		let visit = node => {
			if (node === point.node) {
				return true;
			}
			if (node.nodeType === ELEMENT_NODE
					&& node.matches?.(PAGE_INDICATOR_SELECTOR)
					&& (pageSeries === null || this._pageIndicatorSeries(node) === pageSeries)) {
				governing = node;
			}
			for (let child of node.childNodes || []) {
				if (visit(child)) {
					return true;
				}
			}
			return false;
		};
		visit(doc.body);
		return governing;
	},

	_pageIndicatorSeries(indicator) {
		let stars = (indicator?.textContent || "").match(/\[(\*+)/);
		return `stars:${stars ? stars[1].length : 0}`;
	},

	_cleanIndicatorLabel(text) {
		return (text || "").replace(/[[\]*]/g, "").trim();
	}
};
