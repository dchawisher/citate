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
	}
};
