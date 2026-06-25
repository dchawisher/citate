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

window.ZoteroDocumentManager = {
	_citationsInitialized: false,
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
		document.querySelector('#button-insert-bibliography')
			.addEventListener('command', () => this.insertBibliography());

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
			await ZoteroDocumentCitations.init();
		}
	},

	insertBibliography: function () {
		this._io.insertBibliography = true;
		document.querySelector('dialog').acceptDialog();
	}
};
