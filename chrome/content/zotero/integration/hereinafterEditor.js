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

(function () {
var { Zotero } = ChromeUtils.importESModule("chrome://zotero/content/zotero.mjs");

const content = document.querySelector('#content');
const italicButton = document.querySelector('#italic');
const smallCapsButton = document.querySelector('#small-caps');

function serializeNodes(nodes) {
	let html = "";
	for (let node of nodes) {
		if (node.nodeType === Node.TEXT_NODE) {
			// Store citeproc item-title markup. XML/display callers escape text at their boundaries.
			html += node.nodeValue.replace(/\u200B/g, "");
			continue;
		}
		if (node.nodeType !== Node.ELEMENT_NODE) {
			continue;
		}

		let childHTML = serializeNodes(node.childNodes);
		let tagName = node.localName.toLowerCase();
		let style = node.style || {};
		if (tagName === 'br') {
			html += " ";
		}
		else if (tagName === 'i' || tagName === 'em' || style.fontStyle === 'italic') {
			html += childHTML ? `<i>${childHTML}</i>` : "";
		}
		else if (tagName === 'span' && style.fontVariant === 'small-caps') {
			html += childHTML ? `<span style="font-variant:small-caps;">${childHTML}</span>` : "";
		}
		else {
			html += childHTML;
		}
	}
	return html.replace(/\s+/g, " ").trim();
}

function sanitizeHTML(html) {
	let doc = new DOMParser().parseFromString(`<div>${html || ""}</div>`, 'text/html');
	return serializeNodes(doc.body.firstChild.childNodes);
}

function insertHTML(html) {
	content.focus();
	document.execCommand('insertHTML', false, html);
	notifyChange();
}

function getSelectionRange() {
	let selection = window.getSelection();
	if (!selection.rangeCount) {
		return false;
	}
	let range = selection.getRangeAt(0);
	if (!content.contains(range.commonAncestorContainer)) {
		return false;
	}
	return range;
}

function getSmallCapsNode() {
	let selection = window.getSelection();
	if (!selection.anchorNode || !content.contains(selection.anchorNode)) {
		return false;
	}
	let node = selection.anchorNode.nodeType === Node.ELEMENT_NODE
		? selection.anchorNode
		: selection.anchorNode.parentElement;
	return node?.closest?.('span[style*="font-variant: small-caps"], span[style*="font-variant:small-caps"]');
}

function unwrapNode(node) {
	let range = document.createRange();
	range.selectNodeContents(node);
	let fragment = range.extractContents();
	node.replaceWith(fragment);
}

function toggleSmallCaps() {
	content.focus();
	let range = getSelectionRange();
	if (!range) {
		return;
	}
	let smallCapsNode = getSmallCapsNode();
	if (smallCapsNode) {
		unwrapNode(smallCapsNode);
		return;
	}

	let span = document.createElement('span');
	span.style.fontVariant = 'small-caps';
	if (range.collapsed) {
		span.textContent = "\u200B";
		range.insertNode(span);
		range.setStart(span.firstChild, 1);
		range.collapse(true);
	}
	else {
		span.append(range.extractContents());
		range.insertNode(span);
		range.selectNodeContents(span);
	}
	let selection = window.getSelection();
	selection.removeAllRanges();
	selection.addRange(range);
}

function updateToolbarState() {
	if (!content.isContentEditable || !getSelectionRange()) {
		italicButton.classList.remove('selected');
		smallCapsButton.classList.remove('selected');
		return;
	}
	italicButton.classList.toggle('selected', document.queryCommandState('italic'));
	smallCapsButton.classList.toggle('selected', !!getSmallCapsNode());
}

function notifyChange() {
	window.editor.onChange?.();
}

content.addEventListener('input', notifyChange);
content.addEventListener('focus', () => window.editor.onFocus?.());
content.addEventListener('blur', () => window.editor.onBlur?.());
content.addEventListener('paste', (event) => {
	event.preventDefault();
	let html = event.clipboardData?.getData('text/html');
	let text = event.clipboardData?.getData('text/plain') || "";
	insertHTML(html ? sanitizeHTML(html) : Zotero.Utilities.htmlSpecialChars(text));
});
content.addEventListener('keydown', (event) => {
	if (event.key === 'Enter') {
		event.preventDefault();
	}
});
document.addEventListener('selectionchange', updateToolbarState);

for (let button of [italicButton, smallCapsButton]) {
	button.addEventListener('mousedown', event => event.preventDefault());
}

italicButton.addEventListener('click', () => {
	if (!content.isContentEditable) {
		return;
	}
	content.focus();
	document.execCommand('italic');
	notifyChange();
	updateToolbarState();
});

smallCapsButton.addEventListener('click', () => {
	if (!content.isContentEditable) {
		return;
	}
	toggleSmallCaps();
	notifyChange();
	updateToolbarState();
});

window.editor = {
	onBlur: null,
	onChange: null,
	onFocus: null,

	setContent(html) {
		content.replaceChildren();
		Zotero.Utilities.Internal.renderItemTitle(html || "", content);
		updateToolbarState();
	},

	getContent() {
		return serializeNodes(content.childNodes);
	},

	setEnabled(enabled) {
		document.body.classList.toggle('disabled', !enabled);
		content.contentEditable = !!enabled;
		for (let button of [italicButton, smallCapsButton]) {
			button.disabled = !enabled;
		}
	},

	hasFocus() {
		return document.activeElement === content;
	}
};
})();
