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
	if (!Zotero.CitateItemTypeFamilies) {
		const EXCLUDED_ITEM_TYPES = new Set(['attachment', 'note', 'annotation']);
		const FAMILY_DEFINITIONS = [
			{
				id: 'case',
				label: 'Case',
				layout: 'case',
				defaultType: 'case',
				types: ['case']
			},
			{
				id: 'code',
				label: 'Code',
				layout: 'code',
				defaultType: 'statute',
				types: ['bill', 'statute', 'constitutionalProvision', 'regulation', 'legalCommentary']
			},
			{
				id: 'article',
				label: 'Article',
				layout: 'article',
				defaultType: 'journalArticle',
				types: [
					'bookSection',
					'conferencePaper',
					'dictionaryEntry',
					'encyclopediaArticle',
					'gazette',
					'journalArticle',
					'magazineArticle',
					'newspaperArticle'
				]
			},
			{
				id: 'majorText',
				label: 'Major Text',
				layout: 'majorText',
				defaultType: 'book',
				types: ['book', 'classic', 'standard', 'treaty']
			},
			{
				id: 'document',
				label: 'Document',
				layout: 'document',
				defaultType: 'document',
				types: ['document']
			},
			{
				id: 'recording',
				label: 'Recording',
				layout: 'recording',
				defaultType: 'audioRecording',
				types: [
					'audioRecording',
					'hearing',
					'interview',
					'podcast',
					'radioBroadcast',
					'tvBroadcast',
					'videoRecording'
				]
			},
			{
				id: 'webpage',
				label: 'Web Page',
				layout: 'webpage',
				defaultType: 'webpage',
				types: ['blogPost', 'forumPost', 'webpage']
			},
			{
				id: 'other',
				label: 'Other',
				layout: 'other',
				defaultType: 'artwork',
				types: [
					'artwork',
					'dataset',
					'email',
					'film',
					'instantMessage',
					'letter',
					'manuscript',
					'map',
					'patent',
					'preprint',
					'presentation',
					'report',
					'computerProgram',
					'thesis'
				]
			}
		];
		const FAMILIES_BY_ID = new Map(FAMILY_DEFINITIONS.map(family => [family.id, family]));
		const FAMILY_IDS_BY_TYPE = new Map();
		for (let family of FAMILY_DEFINITIONS) {
			for (let typeName of family.types) {
				FAMILY_IDS_BY_TYPE.set(typeName, family.id);
			}
		}

		Zotero.CitateItemTypeFamilies = {
			getFamilies() {
				return FAMILY_DEFINITIONS.filter(family => this.getTypesForFamily(family.id).length);
			},

			getFamily(familyID) {
				return FAMILIES_BY_ID.get(familyID) || FAMILIES_BY_ID.get('other');
			},

			getFamilyIDForType(itemType) {
				let itemTypeName = this.getItemTypeName(itemType);
				return FAMILY_IDS_BY_TYPE.get(itemTypeName) || 'other';
			},

			getLayoutForType(itemType) {
				return this.getFamily(this.getFamilyIDForType(itemType)).layout;
			},

			getDefaultTypeForFamily(familyID) {
				let family = this.getFamily(familyID);
				if (family.defaultType && Zotero.ItemTypes.getID(family.defaultType)) {
					return family.defaultType;
				}
				return this.getTypesForFamily(family.id)[0]?.name || 'document';
			},

			getTypesForFamily(familyID) {
				let family = this.getFamily(familyID);
				let typeNames = family.types.slice();
				if (family.id == 'other') {
					for (let itemType of Zotero.ItemTypes.getTypes()) {
						if (!EXCLUDED_ITEM_TYPES.has(itemType.name)
								&& !FAMILY_IDS_BY_TYPE.has(itemType.name)) {
							typeNames.push(itemType.name);
						}
					}
				}

				let seen = new Set();
				return typeNames
					.filter(typeName => {
						if (seen.has(typeName) || !Zotero.ItemTypes.getID(typeName)) {
							return false;
						}
						seen.add(typeName);
						return true;
					})
					.map(typeName => {
						let id = Zotero.ItemTypes.getID(typeName);
						return {
							id,
							name: typeName,
							localized: Zotero.ItemTypes.getLocalizedString(id)
						};
					});
			},

			getItemTypeName(itemType) {
				if (!itemType) {
					return null;
				}
				if (typeof itemType == 'number' || /^[0-9]+$/.test(itemType)) {
					return Zotero.ItemTypes.getName(itemType);
				}
				return itemType;
			}
		};
	}
}
