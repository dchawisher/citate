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

window.ZoteroDocumentAuthorities = {
	init: async function (io) {
		this._io = io || {};
		this._items = this._io.items || [];
		this._selectedSourceIndex = 0;
		this._selectedEntryIndex = -1;
		this._filter = "";
		this._ensureAuthorityData();

		document.querySelector('#authority-source-search')
			.addEventListener('command', () => this.onFilter());
		document.querySelector('#authority-source-suppressed')
			.addEventListener('command', () => this.onSourceSuppressed());
		document.querySelector('#authority-source-category')
			.addEventListener('input', () => this.onSourceCategory());
		document.querySelector('#authority-clear-source')
			.addEventListener('click', () => this.clearSourceOverride());
		document.querySelector('#authority-add-default')
			.addEventListener('click', () => this.addDefaultEntry());
		document.querySelector('#authority-add-range')
			.addEventListener('click', () => this.addRangeEntries());
		document.querySelector('#authority-entry-short')
			.addEventListener('input', () => this.onEntryTextInput());
		document.querySelector('#authority-entry-long')
			.addEventListener('input', () => this.onEntryTextInput());
		window.addEventListener('dialogaccept', () => this.beforeAccept(), { once: true });

		this.refresh();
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
		if (this._io.normalizeAuthorities) {
			authorities = this._io.normalizeAuthorities(authorities);
		}
		this._io.authorities = authorities;
	},

	_markChanged: function () {
		this._io.authoritiesChanged = true;
		window.isPristine = false;
	},

	refresh: function () {
		this._ensureAuthorityData();
		this._sourceRows = this._buildSourceRows();
		this._refreshCollisions();
		this.renderSources();
		this.renderDetails();
		this.renderCategoryMappings();
		this.renderCollisions();
	},

	beforeAccept: function () {
		try {
			this._ensureAuthorityData();
			for (let [key, override] of Object.entries(this._io.authorities.sourceOverrides)) {
				let normalized = this._io.normalizeAuthorityOverride
					? this._io.normalizeAuthorityOverride(override)
					: override;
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

	onFilter: function () {
		this._filter = this._normalize(document.querySelector('#authority-source-search').value);
		this.renderSources();
	},

	_buildSourceRows: function () {
		let rows = [];
		for (let item of this._items) {
			let key = this._getSourceKey(item);
			let type = this._io.getAuthorityItemType(item);
			let override = this._getSourceOverride(item);
			let category = this._getEffectiveCategory(item);
			let title = item.getDisplayTitle ? item.getDisplayTitle() : item.getField('title');
			rows.push({
				item,
				key,
				type,
				title,
				override,
				category,
				hasRangeDrafts: this._hasRangeDrafts(item),
				status: this._getSourceStatus(override, category)
			});
		}
		return rows;
	},

	_getSourceStatus: function (override, category) {
		if (override?.suppressed || !category) {
			return "Suppressed";
		}
		if (override?.entries?.length) {
			return `${override.entries.length} entries`;
		}
		return `Category ${category}`;
	},

	renderSources: function () {
		let list = document.querySelector('#authority-source-list');
		list.replaceChildren();
		let rows = this._sourceRows || [];
		let visibleRows = rows.filter(row => {
			if (!this._filter) return true;
			return this._normalize(`${row.title} ${row.type} ${row.status}`).includes(this._filter);
		});
		if (!visibleRows.length) {
			list.appendChild(this._htmlDiv("authority-empty-row", "No cited sources"));
			return;
		}
		if (this._selectedSourceIndex >= rows.length) {
			this._selectedSourceIndex = 0;
		}
		for (let row of visibleRows) {
			let index = rows.indexOf(row);
			let elem = this._htmlDiv("authority-row" + (index === this._selectedSourceIndex ? " selected" : ""));
			elem.addEventListener('click', () => {
				this._selectedSourceIndex = index;
				this._selectedEntryIndex = -1;
				this.renderSources();
				this.renderDetails();
			});
			elem.appendChild(this._htmlDiv("authority-row-title", row.title || "(Untitled)"));
			let status = row.status;
			if (this._collisionSourceKeys?.has(row.key)) {
				status += " / collision";
			}
			elem.appendChild(this._htmlDiv("authority-row-status", status));
			list.appendChild(elem);
		}
	},

	renderDetails: function () {
		let row = this._getSelectedSourceRow();
		let title = document.querySelector('#authority-detail-title');
		let entriesList = document.querySelector('#authority-entry-list');
		entriesList.replaceChildren();
		document.querySelector('#authority-selected-entry').hidden = true;
		if (!row) {
			title.textContent = "No source selected";
			document.querySelector('#authority-add-range').hidden = true;
			return;
		}

		title.textContent = row.title || "(Untitled)";
		let override = this._getSourceOverride(row.item) || {};
		document.querySelector('#authority-source-suppressed').checked = !!override.suppressed;
		document.querySelector('#authority-source-category').value = override.category || "";
		document.querySelector('#authority-add-range').hidden = !row.hasRangeDrafts;

		let entries = this._getEditableEntries(row.item);
		if (!entries.length) {
			entriesList.appendChild(this._htmlDiv("authority-empty-row", "Default entry"));
			return;
		}
		for (let i = 0; i < entries.length; i++) {
			let entry = entries[i];
			let elem = this._htmlDiv("authority-entry-row" + (i === this._selectedEntryIndex ? " selected" : ""));
			elem.addEventListener('click', () => {
				this._selectedEntryIndex = i;
				this.renderDetails();
			});
			elem.appendChild(this._htmlDiv("authority-entry-main", entry.label || entry.canonicalKey || entry.source || "Authority entry"));

			let category = document.createElementNS("http://www.w3.org/1999/xhtml", "input");
			category.className = "html-input authority-entry-category";
			category.type = "text";
			category.inputMode = "numeric";
			category.value = entry.category || row.category || "";
			category.addEventListener('click', event => event.stopPropagation());
			category.addEventListener('input', () => {
				entry.category = parseInt(category.value) || "";
				this._saveEntries(row.item, entries);
			});
			elem.appendChild(category);

			let remove = document.createElementNS("http://www.w3.org/1999/xhtml", "button");
			remove.type = "button";
			remove.textContent = "Remove";
			remove.addEventListener('click', (event) => {
				event.stopPropagation();
				entries.splice(i, 1);
				this._selectedEntryIndex = -1;
				this._saveEntries(row.item, entries);
			});
			elem.appendChild(remove);
			entriesList.appendChild(elem);
		}
		this.renderEntryEditor(entries);
	},

	renderEntryEditor: function (entries) {
		let pane = document.querySelector('#authority-selected-entry');
		if (this._selectedEntryIndex < 0 || this._selectedEntryIndex >= entries.length) {
			pane.hidden = true;
			return;
		}
		let entry = entries[this._selectedEntryIndex];
		pane.hidden = false;
		document.querySelector('#authority-entry-short').value = entry.shortCitation || "";
		document.querySelector('#authority-entry-long').value = entry.longCitation || "";
	},

	renderCategoryMappings: function () {
		let container = document.querySelector('#authority-category-overrides');
		container.replaceChildren();
		let defaults = this._io.getAuthorityCategoryDefaults ? this._io.getAuthorityCategoryDefaults() : {};
		let types = new Set(Object.keys(defaults).concat(Object.keys(this._io.authorities.categoryOverrides || {})));
		for (let row of this._sourceRows || []) {
			if (row.type) {
				types.add(row.type);
			}
		}
		let rows = Array.from(types).map(type => ({
			type,
			label: this._getItemTypeLabel(type)
		})).sort((a, b) => a.label.localeCompare(b.label));
		for (let { type, label: typeLabel } of rows) {
			let row = this._htmlDiv("authority-category-row");
			let label = document.createElementNS("http://www.w3.org/1999/xhtml", "label");
			label.textContent = typeLabel;
			row.appendChild(label);

			let input = document.createElementNS("http://www.w3.org/1999/xhtml", "input");
			input.className = "html-input";
			input.type = "text";
			input.inputMode = "numeric";
			let override = this._io.authorities.categoryOverrides[type];
			input.value = override === false ? "" : (override || defaults[type] || "");
			row.appendChild(input);

			let suppress = document.createElementNS("http://www.w3.org/1999/xhtml", "input");
			suppress.type = "checkbox";
			suppress.checked = override === false;
			row.appendChild(suppress);

			let suppressLabel = document.createElementNS("http://www.w3.org/1999/xhtml", "span");
			suppressLabel.textContent = "Suppress";
			row.appendChild(suppressLabel);

			let update = () => {
				if (suppress.checked) {
					this._io.authorities.categoryOverrides[type] = false;
				}
				else if (input.value) {
					this._io.authorities.categoryOverrides[type] = parseInt(input.value);
				}
				else {
					delete this._io.authorities.categoryOverrides[type];
				}
				this._markChanged();
				this.refresh();
			};
			input.addEventListener('input', update);
			suppress.addEventListener('change', update);
			container.appendChild(row);
		}
	},

	renderCollisions: function () {
		let container = document.querySelector('#authority-collisions-list');
		container.replaceChildren();
		let groups = this._collisions || [];
		if (!groups.length) {
			container.appendChild(this._htmlDiv("authority-empty-row", "No collisions"));
			return;
		}
		for (let group of groups) {
			let elem = this._htmlDiv("authority-collision-row");
			let text = group.entries.map(entry => entry.label).join(" / ");
			elem.textContent = `${this._stripRTF(group.shortCitation)}: ${text}`;
			container.appendChild(elem);
		}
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
		this._markChanged();
		this.refresh();
	},

	addDefaultEntry: function () {
		let row = this._getSelectedSourceRow();
		if (!row) return;
		let entries = this._getEditableEntries(row.item);
		entries.push({
			id: `default-${Zotero.randomString(6)}`,
			source: "default",
			label: "Default entry",
			category: row.category || 1
		});
		this._saveEntries(row.item, entries);
	},

	addRangeEntries: function () {
		let row = this._getSelectedSourceRow();
		if (!row) return;
		let drafts = this._io.getAuthorityRangeDrafts ? this._io.getAuthorityRangeDrafts(row.item) : [];
		if (!drafts.length) {
			Services.prompt.alert(window, "Authorities", "No stored range or list can be safely split for this source.");
			return;
		}
		let entries = this._getEditableEntries(row.item).concat(drafts);
		this._saveEntries(row.item, entries);
	},

	onEntryTextInput: function () {
		let row = this._getSelectedSourceRow();
		if (!row) return;
		let entries = this._getEditableEntries(row.item);
		let entry = entries[this._selectedEntryIndex];
		if (!entry) return;
		entry.shortCitation = document.querySelector('#authority-entry-short').value;
		entry.longCitation = document.querySelector('#authority-entry-long').value;
		this._saveEntries(row.item, entries, { keepSelection: true });
	},

	_saveEntries: function (item, entries, { keepSelection = false } = {}) {
		let override = this._getMutableSourceOverride(item);
		override.entries = entries.map(entry => this._io.normalizeAuthorityEntry(entry)).filter(Boolean);
		this._saveSourceOverride(item, override, { keepSelection });
	},

	_saveSourceOverride: function (item, override, { keepSelection = false } = {}) {
		let key = this._getSourceKey(item);
		override = this._io.normalizeAuthorityOverride
			? this._io.normalizeAuthorityOverride(override)
			: override;
		if (override) {
			this._io.authorities.sourceOverrides[key] = override;
		}
		else {
			delete this._io.authorities.sourceOverrides[key];
		}
		if (!keepSelection) {
			this._selectedEntryIndex = -1;
		}
		this._markChanged();
		this.refresh();
	},

	_getEditableEntries: function (item) {
		let override = this._getSourceOverride(item);
		return override?.entries ? Zotero.Utilities.deepCopy(override.entries) : [];
	},

	_getMutableSourceOverride: function (item) {
		return Zotero.Utilities.deepCopy(this._getSourceOverride(item) || {});
	},

	_getSourceOverride: function (item) {
		return this._io.authorities.sourceOverrides[this._getSourceKey(item)] || null;
	},

	_getSourceKey: function (item) {
		return this._io.getAuthoritySourceKey ? this._io.getAuthoritySourceKey(item) : `${item.id}`;
	},

	_getEffectiveCategory: function (item) {
		return this._io.getAuthorityCategoryForItem ? this._io.getAuthorityCategoryForItem(item) : false;
	},

	_hasRangeDrafts: function (item) {
		if (this._io.hasAuthorityRangeDrafts) {
			return this._io.hasAuthorityRangeDrafts(item);
		}
		return !!this._io.getAuthorityRangeDrafts?.(item)?.length;
	},

	_getItemTypeLabel: function (type) {
		return this._io.getAuthorityItemTypeLabel ? this._io.getAuthorityItemTypeLabel(type) : type;
	},

	_getSelectedSourceRow: function () {
		return (this._sourceRows || [])[this._selectedSourceIndex] || null;
	},

	_refreshCollisions: function () {
		this._collisions = this._io.getAuthorityCollisions ? this._io.getAuthorityCollisions() : [];
		this._collisionSourceKeys = new Set();
		for (let group of this._collisions) {
			for (let entry of group.entries || []) {
				this._collisionSourceKeys.add(entry.sourceKey);
			}
		}
	},

	_htmlDiv: function (className, text = "") {
		let div = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
		div.className = className;
		div.textContent = text;
		return div;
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
