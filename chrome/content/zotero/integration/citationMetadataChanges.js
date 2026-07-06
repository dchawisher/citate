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

var Zotero_CitationMetadataChanges = new function () {
	var io;

	this.load = function () {
		io = window.arguments[0];
		if (io.wrappedJSObject) {
			io = io.wrappedJSObject;
		}

		let list = document.getElementById('citation-metadata-changes-list');
		for (let change of io.changes) {
			list.appendChild(buildRow(change));
		}

		document.addEventListener('dialogaccept', () => this.accept());
	};

	this.setAllChecked = function (checked) {
		for (let checkbox of document.querySelectorAll('#citation-metadata-changes-list checkbox')) {
			checkbox.checked = checked;
		}
	};

	this.accept = function () {
		// io.keepIndices was initialized to "keep everything" by the caller,
		// so cancel/close needs no handling; accept narrows it to the
		// unchecked rows
		let keepIndices = [];
		let rows = document.querySelectorAll('#citation-metadata-changes-list richlistitem');
		rows.forEach((row, i) => {
			let checkbox = row.querySelector('checkbox');
			if (!checkbox.checked) {
				keepIndices.push(io.changes[i].index);
			}
		});
		io.keepIndices = keepIndices;
	};

	function buildRow(change) {
		let row = document.createXULElement('richlistitem');

		let checkbox = document.createXULElement('checkbox');
		checkbox.setAttribute('checked', 'true');
		checkbox.setAttribute('native', 'true');
		row.appendChild(checkbox);

		let texts = document.createElement('div');
		texts.className = 'change-texts';
		texts.appendChild(buildLine('old', 'integration-citationMetadataChanges-old', change.oldText));
		texts.appendChild(buildLine('new', 'integration-citationMetadataChanges-new',
			rtfToPlainText(change.newText)));
		row.appendChild(texts);

		return row;
	}

	function buildLine(cls, l10nID, text) {
		let line = document.createElement('div');
		line.className = 'change-line ' + cls;
		let label = document.createElement('span');
		label.className = 'change-label';
		document.l10n.setAttributes(label, l10nID);
		let content = document.createElement('span');
		content.className = 'change-text';
		content.textContent = text;
		line.appendChild(label);
		line.appendChild(content);
		return line;
	}

	/**
	 * Strip RTF control words and groups for display. The rendered citation
	 * arrives as RTF; formatting (italics, small caps) is dropped — the point
	 * is to show what the text will say.
	 */
	function rtfToPlainText(rtf) {
		if (!rtf) {
			return "";
		}
		return rtf
			// Protect escaped literals
			.replace(/\\\\/g, '\x00')
			.replace(/\\{/g, '\x01')
			.replace(/\\}/g, '\x02')
			// Unicode escapes
			.replace(/\\uc0 ?/g, '')
			.replace(/\\u(-?\d+) ?/g, (m, code) => {
				let cp = parseInt(code);
				if (cp < 0) {
					cp += 65536;
				}
				try {
					return String.fromCodePoint(cp);
				}
				catch (e) {
					return '';
				}
			})
			.replace(/\\'([0-9a-fA-F]{2})/g, (m, hex) => String.fromCharCode(parseInt(hex, 16)))
			// Remaining control words, group braces
			.replace(/\\[a-zA-Z]+-?\d* ?/g, '')
			.replace(/[{}]/g, '')
			// Restore escaped literals
			.replace(/\x00/g, '\\')
			.replace(/\x01/g, '{')
			.replace(/\x02/g, '}');
	}
};
