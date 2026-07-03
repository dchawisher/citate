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

/**
 * Top-level controller for the document manager window. Owns the tab strip,
 * the window-level actions (insert bibliography / table of authorities), and
 * the "Generate table of authorities entries" preference that lives on the
 * Authorities tab. The per-tab controllers are ZoteroDocumentCitations
 * (citationExplorer.js), ZoteroDocumentAuthorities (documentAuthorities.js),
 * and Zotero_File_Interface_Bibliography (bibliography.js).
 */
window.ZoteroDocumentManager = {
	_citationsInitialized: false,
	_authoritiesInitialized: false,
	_io: null,

	init: async function () {
		this._io = window.arguments?.[0];
		if (this._io?.wrappedJSObject) {
			this._io = this._io.wrappedJSObject;
		}
		if (!this._io) {
			this._io = {};
		}

		document.querySelector('#document-manager-tabs')
			.addEventListener('select', () => this.onSelectTab());
		document.querySelector('#button-insert-table-of-authorities')
			.addEventListener('command', () => this.insertTableOfAuthorities());
		document.querySelector('#button-insert-bibliography')
			.addEventListener('command', () => this.insertBibliography());

		let toaCheckbox = document.querySelector('#tableOfAuthorities');
		toaCheckbox.checked = !!this._io.tableOfAuthoritiesEnabled;
		toaCheckbox.addEventListener('command', () => {
			window.isPristine = false;
		});
		window.addEventListener('dialogaccept', () => {
			this._io.tableOfAuthoritiesEnabled = toaCheckbox.checked;
		});

		await Zotero_File_Interface_Bibliography.init();
		this.selectInitialTab();
		await this.onSelectTab();
	},

	selectInitialTab: function () {
		let tabIndex = {
			citations: 0,
			authorities: 1,
			preferences: 2
		}[this._io.initialTab] ?? 0;
		document.querySelector('#document-manager-tabs').selectedIndex = tabIndex;
	},

	onSelectTab: async function () {
		let tabbox = document.querySelector('#document-manager-tabs');
		if (tabbox.selectedIndex === 0 && !this._citationsInitialized) {
			this._citationsInitialized = true;
			await ZoteroDocumentCitations.init(this._io);
		}
		else if (tabbox.selectedIndex === 1 && !this._authoritiesInitialized) {
			this._authoritiesInitialized = true;
			await ZoteroDocumentAuthorities.init(this._io);
		}
	},

	insertBibliography: function () {
		this._io.insertBibliography = true;
		document.querySelector('dialog').acceptDialog();
	},

	insertTableOfAuthorities: function () {
		this._io.insertTableOfAuthorities = true;
		document.querySelector('dialog').acceptDialog();
	}
};
