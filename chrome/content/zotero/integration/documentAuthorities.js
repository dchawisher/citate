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

const TOA_CATEGORY_COUNT = 16;
const TOA_NAMED_CATEGORY_COUNT = 7;

/**
 * Controller for the Authorities tab of the document manager window.
 *
 * All authority edits are made against the dialog's working copy
 * (io.authorities) and are only committed to the document by the integration
 * session after the dialog is accepted.
 */
window.ZoteroDocumentAuthorities = {
	init: async function (io) {
		this._io = io;
		this._controller = io.controller;
		this._items = io.items || [];
		this._selectedSourceIndex = 0;
		this._selectedEntryIndex = -1;
		this._filter = "";
		this._ensureAuthorityData();
		await this._loadStrings();

		document.querySelector('#authority-source-search')
			.addEventListener('command', () => this.onFilter());
		document.querySelector('#authority-source-suppressed')
			.addEventListener('command', () => this.onSourceSuppressed());
		document.querySelector('#authority-source-category')
			.addEventListener('command', () => this.onSourceCategory());
		document.querySelector('#authority-clear-source')
			.addEventListener('command', () => this.clearSourceOverride());
		document.querySelector('#authority-add-default')
			.addEventListener('command', () => this.addDefaultEntry());
		document.querySelector('#authority-add-range')
			.addEventListener('command', () => this.addRangeEntries());
		document.querySelector('#authority-entry-short')
			.addEventListener('input', () => this.onEntryTextInput());
		document.querySelector('#authority-entry-long')
			.addEventListener('input', () => this.onEntryTextInput());
		window.addEventListener('dialogaccept', () => this.beforeAccept(), { once: true });

		this._initSections();
		this._initListNavigation(document.querySelector('#authority-source-list'),
			index => this.selectSource(index));
		this._initListNavigation(document.querySelector('#authority-entry-list'),
			index => this.selectEntry(index));
		this._buildSourceCategoryMenu();

		this._sourceRows = this._buildSourceRows();
		this._refreshCollisions();
		this.renderSources();
		this.renderDetails();
		this.renderCategoryMappings();
		this.renderCollisions();
	},

	_loadStrings: async function () {
		let categoryIDs = [];
		for (let n = 1; n <= TOA_CATEGORY_COUNT; n++) {
			if (n <= TOA_NAMED_CATEGORY_COUNT) {
				categoryIDs.push({ id: `integration-authorities-category-${n}` });
			}
			else {
				categoryIDs.push({ id: 'integration-authorities-category-generic', args: { number: n } });
			}
		}
		let stringIDs = {
			suppressed: 'integration-authorities-suppressed',
			default: 'integration-authorities-default',
			untitled: 'integration-authorities-untitled',
			noSources: 'integration-authorities-no-sources',
			noCollisions: 'integration-authorities-no-collisions',
			noSourceSelected: 'integration-authorities-no-source-selected',
			defaultEntry: 'integration-authorities-default-entry',
			entryFallback: 'integration-authorities-entry-fallback',
			remove: 'integration-authorities-remove-entry',
			collisionMarker: 'integration-authorities-collision-marker',
			splitUnavailable: 'integration-authorities-split-unavailable'
		};
		let keys = Object.keys(stringIDs);
		let values = await document.l10n.formatValues(
			categoryIDs.concat(keys.map(key => ({ id: stringIDs[key] })))
		);
		this._categoryLabels = {};
		for (let n = 1; n <= TOA_CATEGORY_COUNT; n++) {
			let name = values[n - 1];
			this._categoryLabels[n] = n <= TOA_NAMED_CATEGORY_COUNT ? `${n} – ${name}` : name;
		}
		this._str = {};
		keys.forEach((key, i) => this._str[key] = values[TOA_CATEGORY_COUNT + i]);
	},

	_ensureAuthorityData: function () {
		let authorities = this._io.authorities;
		if (!authorities || typeof authorities !== "object" || Array.isArray(authorities)) {
			authorities = {};
		}
		authorities.version = 1;
		authorities.sourceOverrides = authorities.sourceOverrides || {};
		authorities.categoryOverrides = authorities.categoryOverrides || {};
		authorities.collisionDecisions = authorities.collisionDecisions || {};
		this._io.authorities = this._controller.normalizeAuthorities(authorities);
	},

	_markChanged: function () {
		this._io.authoritiesChanged = true;
		window.isPristine = false;
	},

	beforeAccept: function () {
		try {
			this._ensureAuthorityData();
			for (let [key, override] of Object.entries(this._io.authorities.sourceOverrides)) {
				let normalized = this._controller.normalizeAuthorityOverride(override);
				if (normalized) {
					this._io.authorities.sourceOverrides[key] = normalized;
				}
				else {
					delete this._io.authorities.sourceOverrides[key];
				}
			}
		}
		catch (e) {
			Zotero.logError(e);
		}
	},

	//
	// Collapsible sections (Category Mappings, Collisions)
	//

	_initSections: function () {
		for (let section of document.querySelectorAll('.dm-section')) {
			section.classList.add('collapsed');
			section.querySelector('.dm-section-header').addEventListener('click', () => {
				section.classList.toggle('collapsed');
			});
		}
	},

	_setSectionCollapsed: function (id, collapsed) {
		document.querySelector(id).classList.toggle('collapsed', collapsed);
	},

	//
	// List keyboard navigation (roving aria-activedescendant listboxes)
	//

	_initListNavigation: function (list, select) {
		list.addEventListener('keydown', (event) => {
			let rows = [...list.querySelectorAll('[role="option"]')];
			if (!rows.length) return;
			let current = rows.findIndex(row => row.classList.contains('selected'));
			let next;
			switch (event.key) {
				case 'ArrowDown': next = Math.min(current + 1, rows.length - 1); break;
				case 'ArrowUp': next = Math.max(current - 1, 0); break;
				case 'Home': next = 0; break;
				case 'End': next = rows.length - 1; break;
				default: return;
			}
			event.preventDefault();
			if (next !== current && rows[next]) {
				select(parseInt(rows[next].dataset.index));
				rows[next].scrollIntoView({ block: 'nearest' });
			}
		});
	},

	_updateListSelection: function (list, selectedIndex) {
		let rows = list.querySelectorAll('[role="option"]');
		for (let row of rows) {
			let selected = parseInt(row.dataset.index) === selectedIndex;
			row.classList.toggle('selected', selected);
			row.setAttribute('aria-selected', selected ? 'true' : 'false');
			if (selected) {
				list.setAttribute('aria-activedescendant', row.id);
			}
		}
	},

	//
	// Source list
	//

	onFilter: function () {
		this._filter = this._normalize(document.querySelector('#authority-source-search').value);
		this.renderSources();
	},

	selectSource: function (index) {
		if (index === this._selectedSourceIndex) return;
		this._selectedSourceIndex = index;
		this._selectedEntryIndex = -1;
		this._updateListSelection(document.querySelector('#authority-source-list'), index);
		this.renderDetails();
	},

	_buildSourceRows: function () {
		let rows = [];
		for (let item of this._items) {
			let key = this._controller.getAuthoritySourceKey(item);
			let type = this._controller.getAuthorityItemType(item);
			let title = item.getDisplayTitle ? item.getDisplayTitle() : item.getField('title');
			rows.push({ item, key, type, title });
		}
		return rows;
	},

	_getRowCategory: function (row) {
		return this._controller.getAuthorityCategoryForItem(row.item, this._io.authorities);
	},

	_getSourceStatus: function (row) {
		let override = this._getSourceOverride(row.item);
		let category = this._getRowCategory(row);
		if (override?.suppressed || !category) {
			return this._str.suppressed;
		}
		if (override?.entries?.length) {
			return { l10n: 'integration-authorities-status-entries', args: { count: override.entries.length } };
		}
		return this._categoryLabels[category] || category;
	},

	renderSources: function () {
		let list = document.querySelector('#authority-source-list');
		list.replaceChildren();
		let rows = this._sourceRows || [];
		let visibleRows = rows.filter((row) => {
			if (!this._filter) return true;
			return this._normalize(`${row.title} ${row.type}`).includes(this._filter);
		});
		if (!visibleRows.length) {
			list.appendChild(this._htmlDiv("dm-empty-row", this._str.noSources));
			return;
		}
		for (let row of visibleRows) {
			let index = rows.indexOf(row);
			let elem = this._htmlDiv("dm-row authority-row");
			elem.id = `authority-source-row-${index}`;
			elem.dataset.index = index;
			elem.setAttribute('role', 'option');
			elem.addEventListener('click', () => this.selectSource(index));
			elem.appendChild(this._htmlDiv("dm-row-title", row.title || this._str.untitled));
			let status = this._htmlDiv("dm-row-status");
			this._applyStatus(status, row);
			elem.appendChild(status);
			list.appendChild(elem);
		}
		this._updateListSelection(list, this._selectedSourceIndex);
	},

	_applyStatus: function (elem, row) {
		elem.replaceChildren();
		// Fluent fills localized elements asynchronously, so keep the status text
		// in its own span and append the collision marker as a sibling
		let text = this._htmlSpan("dm-status-text");
		let status = this._getSourceStatus(row);
		if (status && typeof status === "object") {
			document.l10n.setAttributes(text, status.l10n, status.args);
		}
		else {
			text.textContent = status;
		}
		elem.appendChild(text);
		if (this._collisionSourceKeys?.has(row.key)) {
			elem.appendChild(this._htmlSpan("dm-collision-marker", this._str.collisionMarker));
		}
	},

	_updateSourceRowStatus: function (index) {
		let elem = document.querySelector(`#authority-source-row-${index} > .dm-row-status`);
		let row = (this._sourceRows || [])[index];
		if (elem && row) {
			this._applyStatus(elem, row);
		}
	},

	_updateAllSourceRowStatuses: function () {
		for (let i = 0; i < (this._sourceRows || []).length; i++) {
			this._updateSourceRowStatus(i);
		}
	},

	//
	// Detail pane
	//

	_buildSourceCategoryMenu: function () {
		let menulist = document.querySelector('#authority-source-category');
		let popup = menulist.menupopup;
		popup.replaceChildren();
		let defaultItem = document.createXULElement('menuitem');
		defaultItem.setAttribute('value', "");
		defaultItem.setAttribute('label', this._str.default);
		popup.appendChild(defaultItem);
		for (let n = 1; n <= TOA_CATEGORY_COUNT; n++) {
			let item = document.createXULElement('menuitem');
			item.setAttribute('value', `${n}`);
			item.setAttribute('label', this._categoryLabels[n]);
			popup.appendChild(item);
		}
	},

	renderDetails: function () {
		let row = this._getSelectedSourceRow();
		let title = document.querySelector('#authority-detail-title');
		let entriesList = document.querySelector('#authority-entry-list');
		entriesList.replaceChildren();
		document.querySelector('#authority-selected-entry').hidden = true;
		if (!row) {
			title.textContent = this._str.noSourceSelected;
			document.querySelector('#authority-add-range').hidden = true;
			return;
		}

		title.textContent = row.title || this._str.untitled;
		let override = this._getSourceOverride(row.item) || {};
		document.querySelector('#authority-source-suppressed').checked = !!override.suppressed;
		document.querySelector('#authority-source-category').value
			= override.category ? `${override.category}` : "";
		document.querySelector('#authority-add-range').hidden
			= !this._controller.getAuthorityRangeDrafts(row.item, this._io.authorities).length;

		this.renderEntries();
	},

	renderEntries: function () {
		let row = this._getSelectedSourceRow();
		let entriesList = document.querySelector('#authority-entry-list');
		entriesList.replaceChildren();
		if (!row) return;
		let entries = this._getEditableEntries(row.item);
		if (!entries.length) {
			entriesList.appendChild(this._htmlDiv("dm-empty-row", this._str.defaultEntry));
			this.renderEntryEditor(entries);
			return;
		}
		for (let i = 0; i < entries.length; i++) {
			let entry = entries[i];
			let elem = this._htmlDiv("dm-row authority-entry-row");
			elem.id = `authority-entry-row-${i}`;
			elem.dataset.index = i;
			elem.setAttribute('role', 'option');
			elem.addEventListener('click', () => this.selectEntry(i));
			elem.appendChild(this._htmlDiv("dm-row-title",
				entry.label || entry.canonicalKey || entry.source || this._str.entryFallback));

			let category = document.createXULElement('menulist');
			category.className = "authority-entry-category";
			category.setAttribute('native', 'true');
			let popup = document.createXULElement('menupopup');
			category.appendChild(popup);
			let inherit = document.createXULElement('menuitem');
			inherit.setAttribute('value', "");
			inherit.setAttribute('label', this._str.default);
			popup.appendChild(inherit);
			for (let n = 1; n <= TOA_CATEGORY_COUNT; n++) {
				let menuitem = document.createXULElement('menuitem');
				menuitem.setAttribute('value', `${n}`);
				menuitem.setAttribute('label', this._categoryLabels[n]);
				popup.appendChild(menuitem);
			}
			category.addEventListener('click', event => event.stopPropagation());
			category.addEventListener('command', (event) => {
				event.stopPropagation();
				let entries = this._getEditableEntries(row.item);
				if (!entries[i]) return;
				entries[i].category = parseInt(category.value) || "";
				this._saveEntries(row.item, entries);
			});
			elem.appendChild(category);

			let remove = document.createXULElement('button');
			remove.setAttribute('label', this._str.remove);
			remove.addEventListener('click', event => event.stopPropagation());
			remove.addEventListener('command', (event) => {
				event.stopPropagation();
				let entries = this._getEditableEntries(row.item);
				entries.splice(i, 1);
				this._selectedEntryIndex = -1;
				this._saveEntries(row.item, entries);
				this.renderEntries();
			});
			elem.appendChild(remove);
			entriesList.appendChild(elem);
		}
		// Setting menulist values only works after the elements are connected
		for (let i = 0; i < entries.length; i++) {
			let menulist = entriesList.querySelector(`#authority-entry-row-${i} > menulist`);
			menulist.value = entries[i].category ? `${entries[i].category}` : "";
		}
		this._updateListSelection(entriesList, this._selectedEntryIndex);
		this.renderEntryEditor(entries);
	},

	selectEntry: function (index) {
		this._selectedEntryIndex = index;
		this._updateListSelection(document.querySelector('#authority-entry-list'), index);
		this.renderEntryEditor(this._getEditableEntries(this._getSelectedSourceRow()?.item));
	},

	renderEntryEditor: function (entries) {
		let pane = document.querySelector('#authority-selected-entry');
		entries = entries || [];
		if (this._selectedEntryIndex < 0 || this._selectedEntryIndex >= entries.length) {
			pane.hidden = true;
			return;
		}
		let entry = entries[this._selectedEntryIndex];
		pane.hidden = false;
		document.querySelector('#authority-entry-short').value = entry.shortCitation || "";
		document.querySelector('#authority-entry-long').value = entry.longCitation || "";
	},

	onSourceSuppressed: function () {
		let row = this._getSelectedSourceRow();
		if (!row) return;
		let override = this._getMutableSourceOverride(row.item);
		override.suppressed = document.querySelector('#authority-source-suppressed').checked;
		this._saveSourceOverride(row.item, override);
	},

	onSourceCategory: function () {
		let row = this._getSelectedSourceRow();
		if (!row) return;
		let override = this._getMutableSourceOverride(row.item);
		let category = parseInt(document.querySelector('#authority-source-category').value);
		if (category) {
			override.category = category;
		}
		else {
			delete override.category;
		}
		this._saveSourceOverride(row.item, override);
	},

	clearSourceOverride: function () {
		let row = this._getSelectedSourceRow();
		if (!row) return;
		delete this._io.authorities.sourceOverrides[row.key];
		this._selectedEntryIndex = -1;
		this._afterAuthoritiesChanged();
		this.renderDetails();
	},

	addDefaultEntry: function () {
		let row = this._getSelectedSourceRow();
		if (!row) return;
		let entries = this._getEditableEntries(row.item);
		entries.push({
			id: `default-${Zotero.randomString(6)}`,
			source: "default",
			label: this._str.defaultEntry,
			category: this._getRowCategory(row) || 1
		});
		this._saveEntries(row.item, entries);
		this.renderEntries();
	},

	addRangeEntries: function () {
		let row = this._getSelectedSourceRow();
		if (!row) return;
		let drafts = this._controller.getAuthorityRangeDrafts(row.item, this._io.authorities);
		if (!drafts.length) {
			Services.prompt.alert(window, document.title, this._str.splitUnavailable);
			return;
		}
		let entries = this._getEditableEntries(row.item).concat(drafts);
		this._saveEntries(row.item, entries);
		this.renderEntries();
	},

	onEntryTextInput: function () {
		let row = this._getSelectedSourceRow();
		if (!row) return;
		let entries = this._getEditableEntries(row.item);
		let entry = entries[this._selectedEntryIndex];
		if (!entry) return;
		entry.shortCitation = document.querySelector('#authority-entry-short').value;
		entry.longCitation = document.querySelector('#authority-entry-long').value;
		this._saveEntries(row.item, entries);
	},

	_saveEntries: function (item, entries) {
		let override = this._getMutableSourceOverride(item);
		override.entries = entries.map(entry => this._controller.normalizeAuthorityEntry(entry)).filter(Boolean);
		this._saveSourceOverride(item, override);
	},

	_saveSourceOverride: function (item, override) {
		let key = this._controller.getAuthoritySourceKey(item);
		override = this._controller.normalizeAuthorityOverride(override);
		if (override) {
			this._io.authorities.sourceOverrides[key] = override;
		}
		else {
			delete this._io.authorities.sourceOverrides[key];
		}
		this._afterAuthoritiesChanged();
	},

	/**
	 * Applies the side effects of any authorities-data edit without rebuilding
	 * the lists the user may be interacting with: refresh row statuses and
	 * recompute collisions.
	 */
	_afterAuthoritiesChanged: function () {
		this._markChanged();
		this._refreshCollisions();
		this._updateAllSourceRowStatuses();
		this.renderCollisions();
	},

	//
	// Category mappings
	//

	renderCategoryMappings: function () {
		let container = document.querySelector('#authority-category-overrides');
		container.replaceChildren();
		let defaults = this._controller.getAuthorityCategoryDefaults();
		let types = new Set(Object.keys(defaults).concat(Object.keys(this._io.authorities.categoryOverrides || {})));
		for (let row of this._sourceRows || []) {
			if (row.type) {
				types.add(row.type);
			}
		}
		let rows = Array.from(types).map(type => ({
			type,
			label: this._controller.getAuthorityItemTypeLabel(type)
		})).sort((a, b) => a.label.localeCompare(b.label));
		for (let { type, label: typeLabel } of rows) {
			let row = this._htmlDiv("dm-row authority-category-row");
			let label = document.createElementNS("http://www.w3.org/1999/xhtml", "label");
			label.className = "dm-row-title";
			label.textContent = typeLabel;
			row.appendChild(label);

			let menulist = document.createXULElement('menulist');
			menulist.setAttribute('native', 'true');
			let popup = document.createXULElement('menupopup');
			menulist.appendChild(popup);
			let defaultCategory = defaults[type];
			let defaultItem = document.createXULElement('menuitem');
			defaultItem.setAttribute('value', "");
			defaultItem.setAttribute('label', defaultCategory
				? `${this._str.default} (${this._categoryLabels[defaultCategory] || defaultCategory})`
				: `${this._str.default} (${this._str.suppressed})`);
			popup.appendChild(defaultItem);
			for (let n = 1; n <= TOA_CATEGORY_COUNT; n++) {
				let menuitem = document.createXULElement('menuitem');
				menuitem.setAttribute('value', `${n}`);
				menuitem.setAttribute('label', this._categoryLabels[n]);
				popup.appendChild(menuitem);
			}
			let suppressItem = document.createXULElement('menuitem');
			suppressItem.setAttribute('value', "suppress");
			suppressItem.setAttribute('label', this._str.suppressed);
			popup.appendChild(suppressItem);

			menulist.addEventListener('command', () => {
				if (menulist.value === "suppress") {
					this._io.authorities.categoryOverrides[type] = false;
				}
				else if (menulist.value) {
					this._io.authorities.categoryOverrides[type] = parseInt(menulist.value);
				}
				else {
					delete this._io.authorities.categoryOverrides[type];
				}
				this._afterAuthoritiesChanged();
				// The selected source's effective category may have changed
				this.renderDetails();
			});
			row.appendChild(menulist);
			container.appendChild(row);
		}
		// Set values once connected
		for (let { type } of rows) {
			let index = rows.findIndex(r => r.type === type);
			let menulist = container.children[index].querySelector('menulist');
			let override = this._io.authorities.categoryOverrides[type];
			if (override === false) {
				menulist.value = "suppress";
			}
			else {
				menulist.value = override ? `${override}` : "";
			}
		}
	},

	//
	// Collisions
	//

	renderCollisions: function () {
		let container = document.querySelector('#authority-collisions-list');
		container.replaceChildren();
		let groups = this._collisions || [];
		let badge = document.querySelector('#authority-collisions-badge');
		badge.hidden = !groups.length;
		badge.textContent = `${groups.length}`;
		if (!groups.length) {
			container.appendChild(this._htmlDiv("dm-empty-row", this._str.noCollisions));
			return;
		}
		this._setSectionCollapsed('#authority-collisions-section', false);
		for (let group of groups) {
			let elem = this._htmlDiv("dm-row authority-collision-row");
			let text = group.entries.map(entry => entry.label).join(" / ");
			elem.textContent = `${this._stripRTF(group.shortCitation)}: ${text}`;
			container.appendChild(elem);
		}
	},

	_refreshCollisions: function () {
		this._collisions = this._controller.getAuthorityCollisions(this._items, this._io.authorities);
		this._collisionSourceKeys = new Set();
		for (let group of this._collisions) {
			for (let entry of group.entries || []) {
				this._collisionSourceKeys.add(entry.sourceKey);
			}
		}
	},

	//
	// Data access
	//

	_getEditableEntries: function (item) {
		if (!item) return [];
		let override = this._getSourceOverride(item);
		return override?.entries ? Zotero.Utilities.deepCopy(override.entries) : [];
	},

	_getMutableSourceOverride: function (item) {
		return Zotero.Utilities.deepCopy(this._getSourceOverride(item) || {});
	},

	_getSourceOverride: function (item) {
		return this._io.authorities.sourceOverrides[this._controller.getAuthoritySourceKey(item)] || null;
	},

	_getSelectedSourceRow: function () {
		return (this._sourceRows || [])[this._selectedSourceIndex] || null;
	},

	//
	// Utilities
	//

	_htmlDiv: function (className, text = "") {
		let div = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
		div.className = className;
		div.textContent = text;
		return div;
	},

	_htmlSpan: function (className, text = "") {
		let span = document.createElementNS("http://www.w3.org/1999/xhtml", "span");
		span.className = className;
		span.textContent = text;
		return span;
	},

	_normalize: function (text) {
		return (text || "").toString().toLowerCase().replace(/\s+/g, " ").trim();
	},

	_stripRTF: function (text) {
		return (text || "")
			.replace(/^\s*\{\\rtf\s*/i, "")
			.replace(/\}\s*$/g, "")
			.replace(/\\[a-z]+\d* ?/ig, "")
			.replace(/[{}\\]/g, "")
			.replace(/\s+/g, " ")
			.trim();
	}
};
