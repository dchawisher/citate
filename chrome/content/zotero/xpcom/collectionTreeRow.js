/*
    ***** BEGIN LICENSE BLOCK *****
    
    Copyright © 2015 Center for History and New Media
                     George Mason University, Fairfax, Virginia, USA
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

"use strict";

Zotero.CollectionTreeRow = function (collectionTreeView, type, ref, level, isOpen) {
	this.view = collectionTreeView;
	this.type = type;
	this.ref = ref;
	this.level = level || 0;
	this.isOpen = isOpen || false;
	this.onUnload = null;
}

Zotero.CollectionTreeRow.IDCounter = 0;


Zotero.CollectionTreeRow.prototype.__defineGetter__('id', function () {
	switch (this.type) {
		case 'library':
		case 'group':
		case 'feed':
			return 'L' + this.ref.libraryID;
		
		case 'collection':
			return 'C' + this.ref.id;
		
		case 'search':
			return 'S' + this.ref.id;
		
		case 'duplicates':
			return 'D' + this.ref.libraryID;
		
		case 'unfiled':
			return 'U' + this.ref.libraryID;
		
		case 'recentlyRead':
			return 'Y' + this.ref.libraryID;

		case 'recentlyMerged':
			return 'M' + this.ref.libraryID;

		case 'retracted':
			return 'R' + this.ref.libraryID;
		
		case 'publications':
			return 'P' + this.ref.libraryID;
			
		case 'trash':
			return 'T' + this.ref.libraryID;

		case 'workspace':
			return 'W' + this.ref.id;

		case 'workspaceItems':
			return 'WI' + this.ref.libraryID;

		case 'feeds':
			return 'F1';
		
		case 'header':
			switch (this.ref.id) {
				case 'group-libraries-header':
					return "HG";
			}
			break;
	}
	
	if (!this._id) {
		this._id = 'I' + Zotero.CollectionTreeRow.IDCounter++;
	}
	return this._id;
});

Zotero.CollectionTreeRow.prototype.isLibrary = function (includeGlobal)
{
	if (includeGlobal) {
		var global = ['library', 'group', 'feed'];
		return global.indexOf(this.type) != -1;
	}
	return this.type == 'library';
}

Zotero.CollectionTreeRow.prototype.isCollection = function ()
{
	return this.type == 'collection';
}

Zotero.CollectionTreeRow.prototype.isSearch = function ()
{
	return this.type == 'search';
}

Zotero.CollectionTreeRow.prototype.isDuplicates = function () {
	return this.type == 'duplicates';
}

Zotero.CollectionTreeRow.prototype.isUnfiled = function () {
	return this.type == 'unfiled';
}

Zotero.CollectionTreeRow.prototype.isRecentlyRead = function () {
	return this.type == 'recentlyRead';
}

Zotero.CollectionTreeRow.prototype.isRecentlyMerged = function () {
	return this.type == 'recentlyMerged';
}

Zotero.CollectionTreeRow.prototype.isRetracted = function () {
	return this.type == 'retracted';
}

Zotero.CollectionTreeRow.prototype.isTrash = function ()
{
	return this.type == 'trash';
}

Zotero.CollectionTreeRow.prototype.isHeader = function () {
	return this.type == 'header';
}

Zotero.CollectionTreeRow.prototype.isPublications = function () {
	return this.type == 'publications';
}

Zotero.CollectionTreeRow.prototype.isGroup = function () {
	return this.type == 'group';
}

Zotero.CollectionTreeRow.prototype.isFeed = function () {
	return this.type == 'feed';
}

Zotero.CollectionTreeRow.prototype.isFeeds = function () {
	return this.type == 'feeds';
}

Zotero.CollectionTreeRow.prototype.isFeedsOrFeed = function () {
	return this.isFeeds() || this.isFeed();
}

Zotero.CollectionTreeRow.prototype.isSeparator = function () {
	return this.type == 'separator';
}

Zotero.CollectionTreeRow.prototype.isBucket = function ()
{
	return this.type == 'bucket';
}

Zotero.CollectionTreeRow.prototype.isShare = function ()
{
	return this.type == 'share';
}

// An aggregated Citate workspace row (selected from the Workspaces pane).
// ref: { libraryID, id (node ID), name, collectionIDs }
Zotero.CollectionTreeRow.prototype.isWorkspace = function () {
	return this.type == 'workspace';
}

// The "Workspace Items" section of the collection tree, which contains
// workspace container collections. ref: { libraryID }
Zotero.CollectionTreeRow.prototype.isWorkspaceItems = function () {
	return this.type == 'workspaceItems';
}

Zotero.CollectionTreeRow.prototype.isContainer = function () {
	return this.isLibrary(true) || this.isCollection() || this.isPublications() || this.isBucket() || this.isFeeds() || this.isWorkspaceItems();
}



// Special
Zotero.CollectionTreeRow.prototype.isWithinGroup = function () {
	return this.ref && !this.isHeader()
		&& Zotero.Libraries.get(this.ref.libraryID).libraryType == 'group';
}

Zotero.CollectionTreeRow.prototype.isWithinEditableGroup = function () {
	if (!this.isWithinGroup()) {
		return false;
	}
	var groupID = Zotero.Groups.getGroupIDFromLibraryID(this.ref.libraryID);
	return Zotero.Groups.get(groupID).editable;
}

Zotero.CollectionTreeRow.prototype.__defineGetter__('editable', function () {
	if (this.isTrash() || this.isShare() || this.isBucket()) {
		return false;
	}
	if (this.isGroup() || this.isFeedsOrFeed()) {
		return this.ref.editable;
	}
	if (!this.isWithinGroup() || this.isPublications()) {
		return true;
	}
	var libraryID = this.ref.libraryID;
	if (this.isCollection() || this.isSearch() || this.isDuplicates() || this.isUnfiled() || this.isRecentlyRead() || this.isRetracted()) {
		var type = Zotero.Libraries.get(libraryID).libraryType;
		if (type == 'group') {
			var groupID = Zotero.Groups.getGroupIDFromLibraryID(libraryID);
			var group = Zotero.Groups.get(groupID);
			return group.editable;
		}
		throw ("Unknown library type '" + type + "' in Zotero.CollectionTreeRow.editable");
	}
	return false;
});

Zotero.CollectionTreeRow.prototype.__defineGetter__('filesEditable', function () {
	if (this.isTrash() || this.isShare() || this.isFeed()) {
		return false;
	}
	if (!this.isWithinGroup() || this.isPublications()) {
		return true;
	}
	var libraryID = this.ref.libraryID;
	if (this.isGroup()) {
		return this.ref.editable && this.ref.filesEditable;
	}
	if (this.isCollection() || this.isSearch() || this.isDuplicates() || this.isUnfiled() || this.isRecentlyRead() || this.isRetracted()) {
		var type = Zotero.Libraries.get(libraryID).libraryType;
		if (type == 'group') {
			var groupID = Zotero.Groups.getGroupIDFromLibraryID(libraryID);
			var group = Zotero.Groups.get(groupID);
			return group.editable && group.filesEditable;
		}
		throw ("Unknown library type '" + type + "' in Zotero.CollectionTreeRow.filesEditable");
	}
	return false;
});


Zotero.CollectionTreeRow.visibilityGroups = {'feed': 'feed', 'feeds': 'feeds', 'recentlyRead': 'recentlyRead'};


Zotero.CollectionTreeRow.prototype.__defineGetter__('visibilityGroup', function () {
	return Zotero.CollectionTreeRow.visibilityGroups[this.type] || 'default';
});


Zotero.CollectionTreeRow.prototype.getName = function ()
{
	switch (this.type) {
		case 'library':
			return Zotero.getString('pane.collections.library');
		
		case 'publications':
			return Zotero.getString('pane.collections.publications');
		
		case 'feeds':
			return Zotero.getString('pane.collections.feedLibraries');
		
		case 'trash':
			return Zotero.getString('pane.collections.trash');

		case 'workspaceItems':
			return Zotero.getString('pane.collections.workspaceItems');

		case 'header':
			return this.ref.label;
		
		case 'separator':
			return "";
		
		default:
			return this.ref.name;
	}
}

Zotero.CollectionTreeRow.prototype.getChildren = function () {
	if (this.isLibrary(true)) {
		return Zotero.Collections.getByLibrary(this.ref.libraryID);
	}
	else if (this.isCollection()) {
		return Zotero.Collections.getByParent(this.ref.id);
	}
	else if (this.isWorkspaceItems()) {
		return Zotero.Workspaces.getContainerCollections();
	}
	else if (this.isFeeds()) {
		return Zotero.Feeds.getAll().sort((a, b) => Zotero.localeCompare(a.name, b.name));
	}
}

// Returns the list of deleted collections in the trash.
// Subcollections of deleted collections are filtered out.
Zotero.CollectionTreeRow.prototype.getTrashedCollections = async function () {
	if (!this.isTrash()) {
		return [];
	}
	let deleted = await Zotero.Collections.getDeleted(this.ref.libraryID);

	let deletedParents = new Set();
	for (let d of deleted) {
		deletedParents.add(d.key);
	}
	return deleted.filter(d => !d.parentKey || !deletedParents.has(d.parentKey));
};


Zotero.CollectionTreeRow.prototype.getItems = async function () {
	switch (this.type) {
		// Fake results if this is a shared library
		case 'share':
			return this.ref.getAll();
		
		case 'bucket':
			return this.ref.getItems();
	}
	
	var ids = await this.getSearchResults();
	
	// Filter out items that exist in the items table (where search results come from) but that haven't
	// yet been registered. This helps prevent unloaded-data crashes when switching collections while
	// items are being added (e.g., during sync).
	var len = ids.length;
	ids = ids.filter(id => Zotero.Items.getLibraryAndKeyFromID(id));
	if (len > ids.length) {
		let diff = len - ids.length;
		Zotero.debug(`Not showing ${diff} unloaded item${diff != 1 ? 's' : ''}`);
	}
	
	if (!ids.length) {
		return []
	}
	
	return Zotero.Items.getAsync(ids);
};

Zotero.CollectionTreeRow.prototype.getSearchResults = async function (asTempTable, options = {}) {
	if (Zotero.CollectionTreeCache.lastTreeRow && Zotero.CollectionTreeCache.lastTreeRow.id !== this.id) {
		Zotero.CollectionTreeCache.clear();
	}
	
	if(!Zotero.CollectionTreeCache.lastResults) {
		let s = await this.getSearchObject();
		Zotero.CollectionTreeCache.error = false;
		try {
			Zotero.CollectionTreeCache.lastResults = await s.search();
		}
		catch (e) {
			Zotero.logError(e);
			Zotero.CollectionTreeCache.lastResults = [];
			// Flag error so ZoteroPane::onCollectionSelected() can show a message
			Zotero.CollectionTreeCache.error = true;
		}
		Zotero.CollectionTreeCache.lastTreeRow = this;
	}
	
	let results = Zotero.CollectionTreeCache.lastResults;
	if (!options.ignoreJurisdictionFilter) {
		if (this.hasJurisdictionFilter()) {
			results = await this._applyJurisdictionFilter(results);
		}
		if (this.hasItemTypeFilter()) {
			results = await this._applyItemTypeFilter(results);
		}
		if (this.hasImportanceFilter()) {
			results = await this._applyImportanceFilter(results);
		}
		if (this.hasImpactFilter()) {
			results = await this._applyImpactFilter(results);
		}
		if (this.hasDateFilter()) {
			results = await this._applyDateFilter(results);
		}
	}

	if(asTempTable) {
		if (!options.ignoreJurisdictionFilter && this.hasItemFilters()) {
			let key = this.getItemFilterKey();
			if (Zotero.CollectionTreeCache.lastJurisdictionFilterTempTableKey != key) {
				if (Zotero.CollectionTreeCache.lastJurisdictionFilterTempTable) {
					await Zotero.DB.queryAsync(
						"DROP TABLE IF EXISTS " + Zotero.CollectionTreeCache.lastJurisdictionFilterTempTable,
						false,
						{ noCache: true }
					);
				}
				Zotero.CollectionTreeCache.lastJurisdictionFilterTempTable = await Zotero.Search.idsToTempTable(results);
				Zotero.CollectionTreeCache.lastJurisdictionFilterTempTableKey = key;
			}
			return Zotero.CollectionTreeCache.lastJurisdictionFilterTempTable;
		}
		if(!Zotero.CollectionTreeCache.lastTempTable) {
			Zotero.CollectionTreeCache.lastTempTable = await Zotero.Search.idsToTempTable(results);
		}
		return Zotero.CollectionTreeCache.lastTempTable;
	}
	return results;
};

Zotero.CollectionTreeRow.prototype.getJurisdictionFilterKey = function () {
	let filter = this.jurisdictionFilter;
	if (!filter) {
		return '';
	}
	return JSON.stringify({
		groups: Array.from(filter.groups || []).sort(),
		jurisdictions: Array.from(filter.jurisdictions || []).sort(),
		courts: Array.from(filter.courts || []).sort(),
		includeMissing: filter.includeMissingFields !== false
	});
};

Zotero.CollectionTreeRow.prototype.hasJurisdictionFilter = function () {
	let filter = this.jurisdictionFilter;
	return !!(
		filter
		&& (
			(filter.groups && filter.groups.size)
			|| (filter.jurisdictions && filter.jurisdictions.size)
			|| (filter.courts && filter.courts.size)
		)
	);
};

Zotero.CollectionTreeRow.prototype.hasItemTypeFilter = function () {
	let filter = this.itemTypeFilter;
	return !!(filter && filter.itemTypeIDs && filter.itemTypeIDs.size);
};

Zotero.CollectionTreeRow.prototype.hasImportanceFilter = function () {
	let filter = this.importanceFilter;
	return !!(filter && (filter.min || filter.unrated));
};

Zotero.CollectionTreeRow.prototype.hasImpactFilter = function () {
	let filter = this.impactFilter;
	return !!(filter && filter.values && filter.values.size);
};

Zotero.CollectionTreeRow.prototype.hasDateFilter = function () {
	let filter = this.dateFilter;
	return !!(filter && (filter.start || filter.end));
};

Zotero.CollectionTreeRow.prototype.hasItemFilters = function () {
	return this.hasJurisdictionFilter() || this.hasItemTypeFilter()
		|| this.hasImportanceFilter() || this.hasImpactFilter()
		|| this.hasDateFilter();
};

Zotero.CollectionTreeRow.prototype.getItemFilterKey = function () {
	let itemTypeIDs = this.itemTypeFilter
		? Array.from(this.itemTypeFilter.itemTypeIDs).sort((a, b) => a - b)
		: [];
	return JSON.stringify({
		jurisdiction: this.getJurisdictionFilterKey(),
		itemTypeIDs,
		importance: this.importanceFilter
			? [this.importanceFilter.min || 0, !!this.importanceFilter.unrated]
			: null,
		impact: this.impactFilter
			? Array.from(this.impactFilter.values).sort()
			: [],
		date: this.dateFilter
			? [this.dateFilter.start || '', this.dateFilter.end || '']
			: null
	});
};

Zotero.CollectionTreeRow.prototype._applyItemTypeFilter = async function (ids) {
	if (!ids.length) {
		return [];
	}

	let itemTypeIDs = Array.from(this.itemTypeFilter.itemTypeIDs);
	if (!itemTypeIDs.length) {
		return ids;
	}

	let tmpTable = await Zotero.Search.idsToTempTable(ids);
	try {
		let sql = `SELECT I.itemID ${this._getJurisdictionFilterSubjectJoinSQL(tmpTable)} `
			+ `WHERE JFS.itemTypeID IN (${itemTypeIDs.map(() => '?').join(', ')})`;
		return await Zotero.DB.columnQueryAsync(sql, itemTypeIDs);
	}
	finally {
		await Zotero.DB.queryAsync(`DROP TABLE IF EXISTS ${tmpTable}`, false, { noCache: true });
	}
};

Zotero.CollectionTreeRow.prototype._applyImportanceFilter = async function (ids) {
	if (!ids.length) {
		return [];
	}

	let { min, unrated } = this.importanceFilter;
	let field = this._getFieldSupportSubquery('importance');
	let tmpTable = await Zotero.Search.idsToTempTable(ids);
	try {
		let sql = `SELECT I.itemID ${this._getJurisdictionFilterSubjectJoinSQL(tmpTable)} WHERE `;
		let params = [];
		if (unrated) {
			// Items that could have an importance but don't
			sql += `JFS.itemTypeID IN (${field.sql}) AND NOT EXISTS (`
				+ "SELECT 1 FROM itemData ID WHERE ID.itemID=JFS.itemID AND ID.fieldID=?)";
			params.push(field.fieldID, field.fieldID);
		}
		else {
			// Ratings are stored as text; matching the literal digits avoids
			// SQLite's TEXT-vs-INTEGER comparison pitfalls and skips any
			// nonstandard imported values
			let values = [];
			for (let i = Math.min(Math.max(min, 1), 5); i <= 5; i++) {
				values.push(String(i));
			}
			sql += "EXISTS (SELECT 1 FROM itemData ID JOIN itemDataValues IDV USING (valueID) "
				+ `WHERE ID.itemID=JFS.itemID AND ID.fieldID=? AND IDV.value IN (${values.map(() => '?').join(', ')}))`;
			params.push(field.fieldID, ...values);
		}
		return await Zotero.DB.columnQueryAsync(sql, params);
	}
	finally {
		await Zotero.DB.queryAsync(`DROP TABLE IF EXISTS ${tmpTable}`, false, { noCache: true });
	}
};

Zotero.CollectionTreeRow.prototype._applyImpactFilter = async function (ids) {
	if (!ids.length) {
		return [];
	}

	let values = Array.from(this.impactFilter.values);
	if (!values.length) {
		return ids;
	}

	let field = this._getFieldSupportSubquery('impact');
	let matchValues = values.filter(value => value != 'unset');
	let includeUnset = values.includes('unset');
	let tmpTable = await Zotero.Search.idsToTempTable(ids);
	try {
		let clauses = [];
		let params = [];
		if (matchValues.length) {
			clauses.push("EXISTS (SELECT 1 FROM itemData ID JOIN itemDataValues IDV USING (valueID) "
				+ `WHERE ID.itemID=JFS.itemID AND ID.fieldID=? AND LOWER(IDV.value) IN (${matchValues.map(() => '?').join(', ')}))`);
			params.push(field.fieldID, ...matchValues);
		}
		if (includeUnset) {
			clauses.push(`(JFS.itemTypeID IN (${field.sql}) AND NOT EXISTS (`
				+ "SELECT 1 FROM itemData ID WHERE ID.itemID=JFS.itemID AND ID.fieldID=?))");
			params.push(field.fieldID, field.fieldID);
		}
		let sql = `SELECT I.itemID ${this._getJurisdictionFilterSubjectJoinSQL(tmpTable)} `
			+ `WHERE (${clauses.join(' OR ')})`;
		return await Zotero.DB.columnQueryAsync(sql, params);
	}
	finally {
		await Zotero.DB.queryAsync(`DROP TABLE IF EXISTS ${tmpTable}`, false, { noCache: true });
	}
};

Zotero.CollectionTreeRow.prototype._applyDateFilter = async function (ids) {
	if (!ids.length) {
		return [];
	}

	let { start, end } = this.dateFilter;
	if (!start && !end) {
		return ids;
	}

	// The base date field plus every type-specific field mapped to it
	// (dateDecided, dateEnacted...). Multipart date values begin with the
	// sortable YYYY-MM-DD part.
	let fieldIDs = [
		Zotero.ItemFields.getID('date'),
		...(Zotero.ItemFields.getTypeFieldsFromBase('date') || [])
	];
	let tmpTable = await Zotero.Search.idsToTempTable(ids);
	try {
		let conditions = [];
		let params = [...fieldIDs];
		if (start) {
			conditions.push("SUBSTR(IDV.value, 1, 10) >= ?");
			params.push(start);
		}
		if (end) {
			conditions.push("SUBSTR(IDV.value, 1, 10) <= ?");
			params.push(end);
		}
		let sql = `SELECT I.itemID ${this._getJurisdictionFilterSubjectJoinSQL(tmpTable)} `
			+ "WHERE EXISTS (SELECT 1 FROM itemData ID JOIN itemDataValues IDV USING (valueID) "
			+ `WHERE ID.itemID=JFS.itemID AND ID.fieldID IN (${fieldIDs.map(() => '?').join(', ')}) `
			+ `AND ${conditions.join(' AND ')})`;
		return await Zotero.DB.columnQueryAsync(sql, params);
	}
	finally {
		await Zotero.DB.queryAsync(`DROP TABLE IF EXISTS ${tmpTable}`, false, { noCache: true });
	}
};

Zotero.CollectionTreeRow.prototype._getFieldSupportSubquery = function (fieldName) {
	let fieldID = Zotero.ItemFields.getID(fieldName);
	if (!fieldID) {
		throw new Error(`Unknown item field '${fieldName}'`);
	}
	return {
		fieldID,
		sql: "SELECT itemTypeID FROM itemTypeFieldsCombined WHERE fieldID=?"
	};
};

Zotero.CollectionTreeRow.prototype._getMissingJurisdictionFilterFieldSQL = function (field) {
	return `(JFS.itemTypeID NOT IN (${field.sql}) OR NOT EXISTS (`
		+ "SELECT 1 FROM itemData MFD "
		+ "WHERE MFD.itemID=JFS.itemID AND MFD.fieldID=?"
	+ "))";
};

Zotero.CollectionTreeRow.prototype._getJurisdictionFilterSubjectJoinSQL = function (tmpTable) {
	return `FROM ${tmpTable}
		JOIN items I USING (itemID)
		LEFT JOIN itemNotes JFN ON JFN.itemID=I.itemID
		LEFT JOIN itemAttachments JFA ON JFA.itemID=I.itemID
		LEFT JOIN itemAnnotations JFAN ON JFAN.itemID=I.itemID
		LEFT JOIN itemAttachments JFAPA ON JFAPA.itemID=JFAN.parentItemID
		JOIN items JFS ON JFS.itemID=COALESCE(
			JFAPA.parentItemID,
			JFN.parentItemID,
			JFA.parentItemID,
			JFAN.parentItemID,
			I.itemID
		)`;
};

Zotero.CollectionTreeRow.prototype._getJurisdictionFilterGroupMatches = function (groups) {
	let data = Zotero.Utilities.Item._loadJurisdictionData();
	let matches = [];
	
	if (groups.includes('federal')) {
		matches.push({ value: 'us', includeDescendants: false });
	}
	
	for (let row of data.searchRows) {
		if (row.id == 'us' || !row.id.startsWith('us:') || row.id.split(':').length != 2) {
			continue;
		}
		let federal = Zotero.Utilities.Item.isFederalJurisdiction(row.id);
		if ((groups.includes('federal') && federal) || (groups.includes('state') && !federal)) {
			matches.push({ value: row.id, includeDescendants: true });
		}
	}
	
	return matches;
};

Zotero.CollectionTreeRow.prototype._applyJurisdictionFilter = async function (ids) {
	if (!ids.length) {
		return [];
	}
	
	let filter = this.jurisdictionFilter;
	let groups = Array.from(filter.groups || []);
	let jurisdictionValues = Array.from(filter.jurisdictions || []);
	let courtKeys = Array.from(filter.courts || []);
	let includeMissingFields = filter.includeMissingFields !== false;
	if (!groups.length && !jurisdictionValues.length && !courtKeys.length) {
		return ids;
	}
	
	let tmpTable = await Zotero.Search.idsToTempTable(ids);
	let matchClauses = [];
	let params = [];
	
	let jurisdictionMatches = [
		...this._getJurisdictionFilterGroupMatches(groups),
		...jurisdictionValues.map(value => ({ value, includeDescendants: true }))
	];
	
	if (jurisdictionMatches.length) {
		let jurisdictionField = this._getFieldSupportSubquery('jurisdiction');
		let valueClauses = [];
		let valueParams = [];
		for (let match of jurisdictionMatches) {
			valueClauses.push("IDV.value=?");
			valueParams.push(match.value);
			if (match.includeDescendants) {
				valueClauses.push("IDV.value LIKE ? ESCAPE '\\'");
				valueParams.push(match.value.replace(/([%_\\])/g, '\\$1') + ':%');
			}
		}
		let matchSQL = "EXISTS ("
			+ "SELECT 1 FROM itemData ID "
			+ "JOIN itemDataValues IDV USING (valueID) "
			+ "WHERE ID.itemID=JFS.itemID AND ID.fieldID=? AND ("
			+ valueClauses.join(' OR ')
			+ "))";
		matchClauses.push(matchSQL);
		params.push(jurisdictionField.fieldID, ...valueParams);
		if (includeMissingFields) {
			matchClauses.push(this._getMissingJurisdictionFilterFieldSQL(jurisdictionField));
			params.push(jurisdictionField.fieldID, jurisdictionField.fieldID);
		}
	}
	
	if (courtKeys.length) {
		let courtField = this._getFieldSupportSubquery('court');
		let jurisdictionField = this._getFieldSupportSubquery('jurisdiction');
		let jurisdictionFieldID = Zotero.ItemFields.getID('jurisdiction');
		let valueClauses = [];
		let valueParams = [];
		for (let key of courtKeys) {
			let [jurisdiction, court] = key.split("\t");
			valueClauses.push(
				"(CDV.value=? AND EXISTS ("
					+ "SELECT 1 FROM itemData JID "
					+ "JOIN itemDataValues JIDV USING (valueID) "
					+ "WHERE JID.itemID=JFS.itemID AND JID.fieldID=? AND JIDV.value=?"
				+ "))"
			);
			valueParams.push(court, jurisdictionFieldID, jurisdiction);
		}
		let matchSQL = "EXISTS ("
			+ "SELECT 1 FROM itemData CD "
			+ "JOIN itemDataValues CDV USING (valueID) "
			+ "WHERE CD.itemID=JFS.itemID AND CD.fieldID=? AND ("
			+ valueClauses.join(' OR ')
			+ "))";
		matchClauses.push(matchSQL);
		params.push(courtField.fieldID, ...valueParams);
		if (includeMissingFields) {
			matchClauses.push(this._getMissingJurisdictionFilterFieldSQL(courtField));
			params.push(courtField.fieldID, courtField.fieldID);
			matchClauses.push(this._getMissingJurisdictionFilterFieldSQL(jurisdictionField));
			params.push(jurisdictionField.fieldID, jurisdictionField.fieldID);
		}
	}
	
	try {
		if (!matchClauses.length) {
			return [];
		}
		let sql = `SELECT I.itemID ${this._getJurisdictionFilterSubjectJoinSQL(tmpTable)} `
			+ `WHERE (${matchClauses.join(' OR ')})`;
		return await Zotero.DB.columnQueryAsync(sql, params);
	}
	finally {
		await Zotero.DB.queryAsync(`DROP TABLE IF EXISTS ${tmpTable}`, false, { noCache: true });
	}
};

/*
 * Returns the search object for the currently display
 *
 * This accounts for the collection, saved search, quicksearch, tags, etc.
 */
Zotero.CollectionTreeRow.prototype.getSearchObject = async function () {
	if (Zotero.CollectionTreeCache.lastTreeRow && Zotero.CollectionTreeCache.lastTreeRow.id !== this.id) {
		Zotero.CollectionTreeCache.clear();
	}
	
	if(Zotero.CollectionTreeCache.lastSearch) {
		return Zotero.CollectionTreeCache.lastSearch;
	}	
	
	var s;
	var includeScopeChildren = false;
	
	// Create/load the inner search
	if (this.isRecentlyRead()) {
		let ids = await Zotero.Items.getLastRead(this.ref.libraryID);
		let tmpTable = await Zotero.Search.idsToTempTable(ids, { idColumn: 'id' });
		s = new Zotero.Search();
		s.libraryID = this.ref.libraryID;
		s.addCondition('tempTable', 'is', tmpTable);
		this.onUnload = async function () {
			await Zotero.DB.queryAsync(`DROP TABLE IF EXISTS ${tmpTable}`, false, { noCache: true });
		};
	}
	else if (this.isRecentlyMerged()) {
		let ids = await Zotero.Items.getRecentlyMergedMasters(this.ref.libraryID);
		let tmpTable = await Zotero.Search.idsToTempTable(ids, { idColumn: 'id' });
		s = new Zotero.Search();
		s.libraryID = this.ref.libraryID;
		s.addCondition('tempTable', 'is', tmpTable);
		this.onUnload = async function () {
			await Zotero.DB.queryAsync(`DROP TABLE IF EXISTS ${tmpTable}`, false, { noCache: true });
		};
	}
	else if (this.ref instanceof Zotero.Search) {
		s = this.ref;
	}
	else if (this.isDuplicates()) {
		s = await this.ref.getSearchObject();
		let tmpTable;
		for (let id in s.conditions) {
			let c = s.conditions[id];
			if (c.condition == 'tempTable') {
				tmpTable = c.value;
				break;
			}
		}
		// Called by ItemTreeView::unregister()
		this.onUnload = async function () {
			await Zotero.DB.queryAsync(`DROP TABLE IF EXISTS ${tmpTable}`, false, { noCache: true });
		};
	}
	else {
		s = new Zotero.Search();
		if (!this.isFeeds()) {
			s.libraryID = this.ref.libraryID;
		}
		// Library root
		if (this.isLibrary(true)) {
			s.addCondition('noChildren', 'true');
			// Allow tag selector to match child items in "Title, Creator, Year" mode
			includeScopeChildren = true;
		}
		else if (this.isCollection()) {
			s.addCondition('noChildren', 'true');
			s.addCondition('collectionID', 'is', this.ref.id);
			if (Zotero.Prefs.get('recursiveCollections')) {
				s.addCondition('recursive', 'true');
			}
			// Allow tag selector to match child items in "Title, Creator, Year" mode
			includeScopeChildren = true;
		}
		else if (this.isWorkspace() || this.isWorkspaceItems()) {
			// Union of all member collections. Descendant collections are
			// already enumerated in collectionIDs, so no 'recursive' condition
			// — workspace views always aggregate their whole subtree,
			// independent of the recursiveCollections pref
			let collectionIDs = this.isWorkspace()
				? this.ref.collectionIDs || []
				: Zotero.Workspaces.getAllMemberCollectionIDs();
			s.addCondition('noChildren', 'true');
			if (collectionIDs.length) {
				s.addCondition('joinMode', 'any');
				for (let collectionID of collectionIDs) {
					s.addCondition('collectionID', 'is', collectionID);
				}
			}
			else {
				// No member collections — match nothing
				s.addCondition('itemID', 'is', 0);
			}
			// Allow tag selector to match child items in "Title, Creator, Year" mode
			includeScopeChildren = true;
		}
		else if (this.isPublications()) {
			s.addCondition('publications', 'true');
		}
		else if (this.isTrash()) {
			s.addCondition('deleted', 'true');
		}
		else if (this.isFeeds()) {
			s.addCondition('feed', 'true');
		}
		else {
			throw new Error('Invalid search mode ' + this.type);
		}
	}
	
	// Create the outer (filter) search
	var s2 = new Zotero.Search();
	if (this.isFeeds()) {
		s2.addCondition('feed', true);
	}
	else {
		s2.libraryID = this.ref.libraryID;
	}
	
	if (this.isTrash()) {
		s2.addCondition('deleted', 'true');
	}
	s2.setScope(s, includeScopeChildren);
	
	if (this.searchText) {
		let cond = 'quicksearch-'
			+ (this.searchMode || Zotero.Prefs.get('search.quicksearch-mode'));
		s2.addCondition(cond, 'contains', this.searchText);
	}
	
	if (this.tags){
		for (let tag of this.tags) {
			s2.addCondition('tag', 'is', tag);
		}
	}
	
	Zotero.CollectionTreeCache.lastTreeRow = this;
	Zotero.CollectionTreeCache.lastSearch = s2;
	return s2;
};

Zotero.CollectionTreeRow.prototype.getChildTags = function () {
	Zotero.warn("Zotero.CollectionTreeRow::getChildTags() is deprecated -- use getTags() instead");
	return this.getTags();
};

/**
 * Returns all the tags used by items in the current view
 *
 * @return {Promise<Object[]>}
 */
Zotero.CollectionTreeRow.prototype.getTags = async function (types, tagIDs) {
	switch (this.type) {
		// TODO: implement?
		case 'share':
			return [];
		
		case 'bucket':
			return [];
			
		case 'feeds':
			return [];
	}
	var results = await this.getSearchResults(true);
	return Zotero.Tags.getAllWithin({ tmpTable: results, types, tagIDs });
};

Zotero.CollectionTreeRow.prototype.getJurisdictionFilterData = async function () {
	switch (this.type) {
		case 'share':
		case 'bucket':
		case 'feeds':
			return { jurisdictions: [], courts: [] };
	}
	
	let tmpTable = await this.getSearchResults(true, { ignoreJurisdictionFilter: true });
	let jurisdictionFieldID = Zotero.ItemFields.getID('jurisdiction');
	let courtFieldID = Zotero.ItemFields.getID('court');
	let rows = await Zotero.DB.queryAsync(
		`SELECT DISTINCT JDV.value AS jurisdiction, CDV.value AS court
		${this._getJurisdictionFilterSubjectJoinSQL(tmpTable)}
		LEFT JOIN itemData JD ON JD.itemID=JFS.itemID AND JD.fieldID=?
		LEFT JOIN itemDataValues JDV ON JDV.valueID=JD.valueID
		LEFT JOIN itemData CD ON CD.itemID=JFS.itemID AND CD.fieldID=?
		LEFT JOIN itemDataValues CDV ON CDV.valueID=CD.valueID
		WHERE JDV.value IS NOT NULL OR CDV.value IS NOT NULL`,
		[jurisdictionFieldID, courtFieldID]
	);
	
	let jurisdictions = new Set();
	let courts = new Set();
	for (let row of rows) {
		let jurisdiction = Zotero.Utilities.Item.normalizeJurisdiction(
			row.jurisdiction,
			{ silent: true }
		);
		if (jurisdiction) {
			jurisdictions.add(jurisdiction);
			let parts = jurisdiction.split(':');
			while (parts.length > 1) {
				parts.pop();
				jurisdictions.add(parts.join(':'));
			}
		}
		
		if (row.court && jurisdiction) {
			let court = Zotero.Utilities.Item.normalizeCourt(
				row.court,
				jurisdiction,
				{ silent: true }
			);
			if (court) {
				courts.add(jurisdiction + "\t" + court);
			}
		}
	}
	
	return {
		jurisdictions: Array.from(jurisdictions),
		courts: Array.from(courts)
	};
};

Zotero.CollectionTreeRow.prototype.getItemTypeFilterData = async function () {
	switch (this.type) {
		case 'share':
		case 'bucket':
		case 'feeds':
			return { itemTypeIDs: [] };
	}

	let tmpTable = await this.getSearchResults(true, { ignoreJurisdictionFilter: true });
	let itemTypeIDs = await Zotero.DB.columnQueryAsync(
		`SELECT DISTINCT JFS.itemTypeID ${this._getJurisdictionFilterSubjectJoinSQL(tmpTable)}`
	);
	return { itemTypeIDs };
};


Zotero.CollectionTreeRow.prototype.setSearch = function (searchText, mode = null) {
	Zotero.CollectionTreeCache.clear();
	this.searchText = searchText;
	this.searchMode = mode;
}

Zotero.CollectionTreeRow.prototype.setTags = function (tags) {
	Zotero.CollectionTreeCache.clear();
	this.tags = tags;
}

Zotero.CollectionTreeRow.prototype.setJurisdictionFilter = function (filter) {
	Zotero.CollectionTreeCache.clear();
	this.jurisdictionFilter = {
		groups: new Set(filter?.groups || []),
		jurisdictions: new Set(filter?.jurisdictions || []),
		courts: new Set(filter?.courts || []),
		includeMissingFields: filter?.includeMissingFields !== false
	};
}

Zotero.CollectionTreeRow.prototype.setItemTypeFilter = function (filter) {
	Zotero.CollectionTreeCache.clear();
	this.itemTypeFilter = {
		itemTypeIDs: new Set(filter?.itemTypeIDs || [])
	};
}

Zotero.CollectionTreeRow.prototype.setImportanceFilter = function (filter) {
	Zotero.CollectionTreeCache.clear();
	this.importanceFilter = {
		min: filter?.min || null,
		unrated: !!filter?.unrated
	};
}

Zotero.CollectionTreeRow.prototype.setImpactFilter = function (filter) {
	Zotero.CollectionTreeCache.clear();
	this.impactFilter = {
		values: new Set(filter?.values || [])
	};
}

Zotero.CollectionTreeRow.prototype.setDateFilter = function (filter) {
	Zotero.CollectionTreeCache.clear();
	this.dateFilter = {
		start: filter?.start || null,
		end: filter?.end || null
	};
}

/*
 * Returns TRUE if saved search, quicksearch or tag filter
 */
Zotero.CollectionTreeRow.prototype.isSearchMode = function () {
	switch (this.type) {
		case 'search':
		case 'publications':
		case 'trash':
			return true;
	}
	
	// Quicksearch
	if (this.searchText != '') {
		return true;
	}
	
	// Tag filter
	if (this.tags && this.tags.size) {
		return true;
	}
	
	if (this.hasItemFilters()) {
		return true;
	}
}

Zotero.CollectionTreeRow.prototype.hasActiveItemFilter = function () {
	if (this.searchText != '') {
		return true;
	}

	if (this.tags && this.tags.size) {
		return true;
	}

	return this.hasItemFilters();
}

Zotero.CollectionTreeRow.prototype.isSortable = function () {
	return !this.isFeedsOrFeed() && !this.isRecentlyRead();
}

Zotero.CollectionTreeCache = {
	"lastTreeRow":null,
	"lastTempTable":null,
	"lastJurisdictionFilterTempTable":null,
	"lastJurisdictionFilterTempTableKey":null,
	"lastSearch":null,
	"lastResults":null,

	"clear": function () {
		this.lastTreeRow = null;
		this.lastSearch = null;
		for (let tableName of [this.lastTempTable, this.lastJurisdictionFilterTempTable]) {
			if (!tableName) {
				continue;
			}
			let id = Zotero.DB.addCallback('commit', async function () {
				await Zotero.DB.queryAsync(
					"DROP TABLE IF EXISTS " + tableName, false, { noCache: true }
				);
				Zotero.DB.removeCallback('commit', id);
			});
		}
		this.lastTempTable = null;
		this.lastJurisdictionFilterTempTable = null;
		this.lastJurisdictionFilterTempTableKey = null;
		this.lastResults = null;
	}
}
