/*
    ***** BEGIN LICENSE BLOCK *****
    
    Copyright © 2020 Corporation for Digital Scholarship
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

"use strict";

{
	const LIMITED_ITEM_TYPE_MENU_NAMES = new Set([
		'book',
		'bookSection',
		'case',
		'classic',
		'dictionaryEntry',
		'document',
		'journalArticle',
		'legalCommentary',
		'patent',
		'regulation',
		'statute',
		'webpage'
	]);

	const LIMITED_ITEM_TYPE_MENU_LABELS = {
		journalArticle: 'Article'
	};

	// The menulist CE is defined lazily. Create one now to get menulist defined,
	// allowing us to inherit from it.
	if (!customElements.get("menulist")) {
		delete document.createXULElement("menulist");
	}
	
	class ItemTypeMenuList extends customElements.get("menulist") {
		connectedCallback() {
			super.connectedCallback();
			
			if (this.delayConnectedCallback()) {
				return;
			}
			
			if (this.menupopup) {
				return;
			}

			this._itemTypeMenuModeObserverID = Zotero.Prefs.registerObserver('itemTypeMenuMode', () => {
				this._rebuildMenu(this.value);
			});
			this._rebuildMenu(this._preconnectedValue);
			
			if (this._preconnectedValue) {
				this.value = this._preconnectedValue;
			}
		}

		disconnectedCallback() {
			if (this._itemTypeMenuModeObserverID) {
				Zotero.Prefs.unregisterObserver(this._itemTypeMenuModeObserverID);
				this._itemTypeMenuModeObserverID = null;
			}
			super.disconnectedCallback?.();
		}

		_rebuildMenu(selectedValue) {
			let currentValue = selectedValue || this.value;

			this.textContent = '';

			let itemTypes = this._getItemTypes(currentValue);
			for (let itemType of itemTypes) {
				this.appendItem(itemType.localized, itemType.id);
			}

			if (currentValue) {
				super.value = currentValue;
			}
		}

		_getItemTypes(selectedValue) {
			let menuMode = Zotero.Prefs.get('itemTypeMenuMode');
			let limited = menuMode != 'full';
			let selectedTypeName = null;
			if (selectedValue) {
				selectedTypeName = Zotero.ItemTypes.getName(selectedValue);
			}

			let itemTypes = Zotero.ItemTypes.getTypes()
				.filter(itemType => !['attachment', 'note', 'annotation'].includes(itemType.name))
				.filter(itemType => !limited
					|| LIMITED_ITEM_TYPE_MENU_NAMES.has(itemType.name)
					|| itemType.name == selectedTypeName
				)
				.map(itemType => ({
					id: itemType.id,
					name: itemType.name,
					localized: this._getItemTypeMenuLabel(itemType.name, itemType.id, limited)
				}));

			let collation = Zotero.getLocaleCollation();
			itemTypes.sort((a, b) => collation.compareString(1, a.localized, b.localized));
			return itemTypes;
		}

		_getItemTypeMenuLabel(itemTypeName, itemTypeID, limited) {
			if (limited && LIMITED_ITEM_TYPE_MENU_LABELS[itemTypeName]) {
				return LIMITED_ITEM_TYPE_MENU_LABELS[itemTypeName];
			}
			return Zotero.ItemTypes.getLocalizedString(itemTypeID);
		}
		
		get value() {
			return super.value;
		}
		
		set value(value) {
			if (!this.itemCount) {
				this._preconnectedValue = value;
			}
			else {
				if (value && !this.querySelector(`menuitem[value="${CSS.escape(value)}"]`)) {
					this._rebuildMenu(value);
				}
				super.value = value;
			}
		}
	}
	
	customElements.define("menulist-item-types", ItemTypeMenuList, { extends: "menulist" });
}
