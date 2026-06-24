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
	if (!Zotero.JurisLitItemTypeFamilies) {
		Services.scriptloader.loadSubScript(
			"chrome://zotero/content/elements/itemTypeFamilies.js",
			window
		);
	}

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

			this._rebuildMenu(this._preconnectedValue);
			
			if (this._preconnectedValue) {
				this.value = this._preconnectedValue;
			}
		}

		disconnectedCallback() {
			super.disconnectedCallback?.();
		}

		_rebuildMenu(selectedValue) {
			let currentValue = selectedValue || this.value;

			this.textContent = '';

			let menuItems = this._getMenuItems(currentValue);
			for (let menuItem of menuItems) {
				this.appendItem(menuItem.localized, menuItem.id);
			}

			if (currentValue) {
				super.value = currentValue;
			}
		}

		_getMenuItems(selectedValue) {
			if (this.menuKind == 'family') {
				return Zotero.JurisLitItemTypeFamilies.getFamilies()
					.map(family => ({
						id: family.id,
						localized: family.label
					}));
			}

			let familyID = this.familyID;
			if (!familyID && selectedValue) {
				familyID = Zotero.JurisLitItemTypeFamilies.getFamilyIDForType(selectedValue);
			}
			let itemTypes = Zotero.JurisLitItemTypeFamilies.getTypesForFamily(familyID);
			if (selectedValue && !itemTypes.some(itemType => itemType.id == selectedValue)) {
				let selectedTypeName = Zotero.ItemTypes.getName(selectedValue);
				let selectedTypeID = Zotero.ItemTypes.getID(selectedTypeName);
				if (selectedTypeID) {
					itemTypes.push({
						id: selectedTypeID,
						name: selectedTypeName,
						localized: Zotero.ItemTypes.getLocalizedString(selectedTypeID)
					});
				}
			}
			return itemTypes;
		}

		get menuKind() {
			return this.getAttribute('data-juris-lit-menu') || 'subtype';
		}

		get familyID() {
			return this._familyID || this.getAttribute('data-juris-lit-family');
		}

		set familyID(value) {
			if (this._familyID == value) {
				return;
			}
			this._familyID = value;
			if (this.itemCount) {
				this._rebuildMenu(this.value);
			}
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
