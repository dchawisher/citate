/*
    ***** BEGIN LICENSE BLOCK *****

    Copyright © 2026 Corporation for Digital Scholarship
                     Vienna, Virginia, USA
                     https://digitalscholar.org

    This file is part of Zotero.

    Zotero is free software: you can redistribute it and/or modify it under the
    terms of the GNU Affero General Public License as published by the Free
    Software Foundation, either version 3 of the License, or (at your option)
    any later version.

    Zotero is distributed in the hope that it will be useful, but WITHOUT ANY
    WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
    FOR A PARTICULAR PURPOSE.  See the GNU Affero General Public License for
    more details.

    You should have received a copy of the GNU Affero General Public License
    along with Zotero.  If not, see <http://www.gnu.org/licenses/>.

    ***** END LICENSE BLOCK *****
*/

'use strict';

(function () {
const React = require('react');
const ReactDOM = require('react-dom');
const PropTypes = require('prop-types');
const { CSSIcon } = require('components/icons');

const PREF_KEY = 'jurisLit.workspaces';
const LEGACY_SETTINGS_SETTING = 'jurisLitWorkspaces';
const LEGACY_SETTINGS_KEY = 'tree';
const WORKSPACE_NODE_TYPE = 'zotero/workspace-node';

function cloneNodes(nodes) {
	return JSON.parse(JSON.stringify(nodes || []));
}

function makeID(prefix) {
	return prefix + '-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 100000).toString(36);
}

function getNodeLabel(node) {
	if (node.type == 'collection') {
		let collection = Zotero.Collections.get(node.collectionID);
		return collection ? collection.name : Zotero.getString('pane.workspaces.missingCollection');
	}
	return node.name || Zotero.getString('pane.collections.untitled');
}

function promptForName(title, message, defaultName) {
	let value = { value: defaultName };
	let result = Services.prompt.prompt(window, title, message, value, null, {});
	if (!result || !value.value.trim()) {
		return null;
	}
	return value.value.trim();
}

function removeNode(nodes, nodeID) {
	for (let i = 0; i < nodes.length; i++) {
		let node = nodes[i];
		if (node.id == nodeID) {
			return nodes.splice(i, 1)[0];
		}
		let child = removeNode(node.children || [], nodeID);
		if (child) {
			return child;
		}
	}
	return null;
}

function findNode(nodes, nodeID, parent = null) {
	for (let node of nodes) {
		if (node.id == nodeID) {
			return { node, parent };
		}
		let found = findNode(node.children || [], nodeID, node);
		if (found) {
			return found;
		}
	}
	return null;
}

function isDescendant(nodes, nodeID, possibleDescendantID) {
	let found = findNode(nodes, nodeID);
	if (!found) {
		return false;
	}
	return !!findNode(found.node.children || [], possibleDescendantID);
}

function getTargetArray(nodes, parentID) {
	if (!parentID) {
		return nodes;
	}
	let found = findNode(nodes, parentID);
	return found?.node.children || null;
}

function appendMenuItem(popup, label, command, options = {}) {
	let item = document.createXULElement('menuitem');
	item.setAttribute('label', label);
	if (options.disabled) {
		item.setAttribute('disabled', true);
	}
	if (command) {
		item.addEventListener('command', command);
	}
	popup.appendChild(item);
	return item;
}

function appendMenuSeparator(popup) {
	popup.appendChild(document.createXULElement('menuseparator'));
}

function collectionAndDescendantIDs(collectionID) {
	let collection = Zotero.Collections.get(collectionID);
	if (!collection) {
		return [];
	}
	return [
		collectionID,
		...collection.getDescendents(false, 'collection').map(collection => collection.id)
	];
}

function collectNodeCollectionIDs(node, ids = new Set()) {
	if (node.type == 'collection') {
		for (let id of collectionAndDescendantIDs(node.collectionID)) {
			ids.add(id);
		}
		return ids;
	}
	for (let child of node.children || []) {
		collectNodeCollectionIDs(child, ids);
	}
	return ids;
}

function normalizeRows(nodes) {
	return cloneNodes(nodes).filter((node) => {
		if (!['workspace', 'folder', 'collection'].includes(node.type)) {
			return false;
		}
		if (!node.id) {
			node.id = makeID(node.type);
		}
		if (node.type == 'collection') {
			node.collectionID = parseInt(node.collectionID);
			if (!Zotero.Collections.get(node.collectionID)) {
				return false;
			}
		}
		if (node.type != 'collection') {
			node.children = normalizeRows(node.children || []);
		}
		else {
			delete node.children;
		}
		return true;
	});
}

Zotero.WorkspaceTreeRow = class WorkspaceTreeRow {
	constructor({ id, name, collectionIDs }) {
		this.id = id;
		this.name = name;
		this.collectionIDs = collectionIDs;
		this.type = 'workspace';
		this.view = {};
		this.visibilityGroup = 'default';
		this.ref = { libraryID: Zotero.Libraries.userLibraryID };
		this.editable = false;
		this.searchText = '';
		this.tags = new Set();
	}
	
	getName() {
		return this.name;
	}
	
	isLibrary() {
		return false;
	}

	isCollection() {
		return false;
	}

	isSearch() {
		return false;
	}

	isDuplicates() {
		return false;
	}

	isUnfiled() {
		return false;
	}

	isRecentlyRead() {
		return false;
	}

	isRetracted() {
		return false;
	}

	isTrash() {
		return false;
	}

	isHeader() {
		return false;
	}

	isPublications() {
		return false;
	}

	isGroup() {
		return false;
	}

	isFeed() {
		return false;
	}

	isFeeds() {
		return false;
	}

	isFeedsOrFeed() {
		return false;
	}

	isSeparator() {
		return false;
	}

	isBucket() {
		return false;
	}

	isShare() {
		return false;
	}

	isSortable() {
		return true;
	}
	
	hasJurisdictionFilter() {
		return Zotero.CollectionTreeRow.prototype.hasJurisdictionFilter.call(this);
	}
	
	setSearch(searchText, mode = null) {
		Zotero.CollectionTreeCache.clear();
		this.searchText = searchText;
		this.searchMode = mode;
	}
	
	setTags(tags) {
		Zotero.CollectionTreeCache.clear();
		this.tags = tags || new Set();
	}
	
	setJurisdictionFilter(filter) {
		Zotero.CollectionTreeRow.prototype.setJurisdictionFilter.call(this, filter);
	}
	
	isSearchMode() {
		return Zotero.CollectionTreeRow.prototype.isSearchMode.call(this);
	}
	
	hasActiveItemFilter() {
		return Zotero.CollectionTreeRow.prototype.hasActiveItemFilter.call(this);
	}
	
	async getSearchResults(asTempTable, options = {}) {
		let ids = [];
		let seen = new Set();
		for (let collectionID of this.collectionIDs) {
			let collection = Zotero.Collections.get(collectionID);
			if (!collection) {
				continue;
			}
			let row = new Zotero.CollectionTreeRow({}, 'collection', collection);
			row.searchText = this.searchText;
			row.searchMode = this.searchMode;
			row.tags = this.tags;
			if (!options.ignoreJurisdictionFilter) {
				row.jurisdictionFilter = this.jurisdictionFilter;
			}
			for (let id of await row.getSearchResults(false, options)) {
				if (!seen.has(id)) {
					seen.add(id);
					ids.push(id);
				}
			}
		}
		if (asTempTable) {
			return Zotero.Search.idsToTempTable(ids);
		}
		return ids;
	}
	
	async getItems() {
		let ids = await this.getSearchResults(false);
		return ids.length ? Zotero.Items.getAsync(ids) : [];
	}
	
	async getTags(types, tagIDs) {
		let tmpTable = await this.getSearchResults(true);
		try {
			return Zotero.Tags.getAllWithin({ tmpTable, types, tagIDs });
		}
		finally {
			await Zotero.DB.queryAsync(`DROP TABLE IF EXISTS ${tmpTable}`, false, { noCache: true });
		}
	}
	
	async getJurisdictionFilterData() {
		let tmpTable = await this.getSearchResults(true, { ignoreJurisdictionFilter: true });
		try {
			let jurisdictionFieldID = Zotero.ItemFields.getID('jurisdiction');
			let courtFieldID = Zotero.ItemFields.getID('court');
			let rows = await Zotero.DB.queryAsync(
				`SELECT DISTINCT JDV.value AS jurisdiction, CDV.value AS court
				${Zotero.CollectionTreeRow.prototype._getJurisdictionFilterSubjectJoinSQL.call(this, tmpTable)}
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
		}
		finally {
			await Zotero.DB.queryAsync(`DROP TABLE IF EXISTS ${tmpTable}`, false, { noCache: true });
		}
	}
};

Zotero.Workspaces = class WorkspacesContainer extends React.PureComponent {
	constructor(props) {
		super(props);
		this.collapsedRows = new Set();
		this.state = {
			nodes: props.initialNodes,
			selectedID: null,
			dropTarget: null
		};
	}
	
	componentDidMount() {
		this._notifierID = Zotero.Notifier.registerObserver(
			this,
			['collection'],
			'workspacesContainer',
			25
		);
	}
	
	componentDidCatch(error, info) {
		if (this._uninitialized) return;
		Zotero.debug("WorkspacesContainer: React threw an error");
		Zotero.logError(error);
		Zotero.debug(info);
		Zotero.crash();
	}
	
	notify() {
		this.setState({ nodes: normalizeRows(this.state.nodes) }, () => this.persist());
	}
	
	static parseNodes(value) {
		try {
			return normalizeRows(JSON.parse(value || '[]'));
		}
		catch (e) {
			Zotero.logError(e);
			return [];
		}
	}

	static nodesFromRows(rows) {
		let entries = new Map();
		for (let row of rows) {
			let node = {
				id: row.nodeID,
				type: row.nodeType
			};
			if (node.type == 'collection') {
				node.collectionID = row.collectionID;
			}
			else {
				node.name = row.name || '';
				node.children = [];
			}
			entries.set(row.nodeID, {
				node,
				parentID: row.parentNodeID
			});
		}

		let nodes = [];
		for (let row of rows) {
			let entry = entries.get(row.nodeID);
			let parent = entries.get(entry.parentID)?.node;
			if (parent && parent.type != 'collection') {
				parent.children.push(entry.node);
			}
			else {
				nodes.push(entry.node);
			}
		}
		return normalizeRows(nodes);
	}

	static async loadLegacyNodes() {
		let storedValue;
		try {
			storedValue = await Zotero.DB.valueQueryAsync(
				"SELECT value FROM settings WHERE setting=? AND key=?",
				[LEGACY_SETTINGS_SETTING, LEGACY_SETTINGS_KEY]
			);
		}
		catch (e) {
			Zotero.logError(e);
		}
		if (storedValue !== false && storedValue !== null && typeof storedValue !== 'undefined') {
			return {
				nodes: this.parseNodes(storedValue),
				found: true
			};
		}

		let prefValue = Zotero.Prefs.get(PREF_KEY);
		if (prefValue !== false && prefValue !== null && typeof prefValue !== 'undefined') {
			return {
				nodes: this.parseNodes(prefValue),
				found: true
			};
		}
		return { nodes: [], found: false };
	}

	static async loadNodes() {
		let rows;
		try {
			rows = await Zotero.DB.queryAsync(
				"SELECT N.nodeID, N.parentNodeID, N.nodeType, N.name, N.orderIndex, R.collectionID "
				+ "FROM jurisLitWorkspaceNodes N "
				+ "LEFT JOIN jurisLitWorkspaceCollectionRefs R USING (nodeID) "
				+ "ORDER BY N.parentNodeID IS NOT NULL, N.parentNodeID, N.orderIndex, N.nodeID"
			);
		}
		catch (e) {
			Zotero.logError(e);
			return (await this.loadLegacyNodes()).nodes;
		}
		if (rows.length) {
			return this.nodesFromRows(rows);
		}

		let legacy = await this.loadLegacyNodes();
		if (legacy.found) {
			try {
				await this.persistNodes(legacy.nodes);
			}
			catch (e) {
				Zotero.logError(e);
			}
		}
		return legacy.nodes;
	}

	static async persistNode(node, parentID, orderIndex) {
		await Zotero.DB.queryAsync(
			"INSERT INTO jurisLitWorkspaceNodes "
			+ "(nodeID, parentNodeID, nodeType, name, orderIndex) VALUES (?, ?, ?, ?, ?)",
			[
				node.id,
				parentID,
				node.type,
				node.type == 'collection' ? null : node.name,
				orderIndex
			]
		);
		if (node.type == 'collection') {
			await Zotero.DB.queryAsync(
				"INSERT INTO jurisLitWorkspaceCollectionRefs (nodeID, collectionID) VALUES (?, ?)",
				[node.id, node.collectionID]
			);
			return;
		}
		for (let i = 0; i < node.children.length; i++) {
			await this.persistNode(node.children[i], node.id, i);
		}
	}

	static async persistNodes(nodes) {
		nodes = normalizeRows(nodes);
		await Zotero.DB.executeTransaction(async () => {
			await Zotero.DB.queryAsync("DELETE FROM jurisLitWorkspaceCollectionRefs");
			await Zotero.DB.queryAsync("DELETE FROM jurisLitWorkspaceNodes");
			for (let i = 0; i < nodes.length; i++) {
				await this.persistNode(nodes[i], null, i);
			}
			await Zotero.DB.queryAsync(
				"DELETE FROM settings WHERE setting=? AND key=?",
				[LEGACY_SETTINGS_SETTING, LEGACY_SETTINGS_KEY]
			);
		});
		Zotero.Prefs.clear(PREF_KEY);
	}

	async persist(nodes = this.state.nodes) {
		try {
			await this.constructor.persistNodes(nodes);
		}
		catch (e) {
			Zotero.logError(e);
		}
	}
	
	setNodes(nodes, callback) {
		nodes = normalizeRows(nodes);
		this.setState({ nodes }, () => {
			this.persist(nodes);
			callback?.();
		});
	}

	addVirtualCollection(parentID) {
		let parent = parentID ? findNode(this.state.nodes, parentID)?.node : null;
		let name = promptForName(
			Zotero.getString('pane.workspaces.newFolder.title'),
			Zotero.getString('pane.workspaces.newFolder.message'),
			Zotero.getString('pane.workspaces.newFolder.default')
		);
		if (!name) {
			return;
		}
		let nodes = cloneNodes(this.state.nodes);
		let collection = { id: makeID('folder'), type: 'folder', name, children: [] };
		if (parent) {
			let target = findNode(nodes, parent.id)?.node;
			target.children = target.children || [];
			target.children.push(collection);
			this.collapsedRows.delete(target.id);
		}
		else {
			nodes.push(collection);
		}
		if (!parent) {
			collection.type = 'workspace';
		}
		this.setNodes(nodes);
	}
	
	addWorkspace = () => {
		let name = promptForName(
			Zotero.getString('pane.workspaces.newWorkspace.title'),
			Zotero.getString('pane.workspaces.newWorkspace.message'),
			Zotero.getString('pane.workspaces.newWorkspace.default')
		);
		if (!name) {
			return;
		}
		this.setNodes([
			...this.state.nodes,
			{ id: makeID('workspace'), type: 'workspace', name, children: [] }
		]);
	};
	
	addFolder = () => {
		let selected = findNode(this.state.nodes, this.state.selectedID);
		let parent = selected?.node;
		if (!parent || parent.type == 'collection') {
			parent = this.state.nodes[0];
		}
		if (!parent) {
			this.addWorkspace();
			return;
		}
		this.addVirtualCollection(parent.id);
	};
	
	renameNode(node) {
		if (!node || node.type == 'collection') {
			return;
		}
		let name = promptForName(
			Zotero.getString('pane.workspaces.rename.title'),
			Zotero.getString('pane.workspaces.rename.message'),
			getNodeLabel(node)
		);
		if (!name) {
			return;
		}
		let nodes = cloneNodes(this.state.nodes);
		let target = findNode(nodes, node.id)?.node;
		target.name = name;
		this.setNodes(nodes);
	}
	
	deleteSelected = () => {
		let selected = findNode(this.state.nodes, this.state.selectedID);
		if (!selected) {
			return;
		}
		this.deleteNode(selected.node);
	};
	
	deleteNode(node) {
		let confirmed = Services.prompt.confirm(
			window,
			Zotero.getString('pane.workspaces.delete.title'),
			Zotero.getString('pane.workspaces.delete.message', getNodeLabel(node))
		);
		if (!confirmed) {
			return;
		}
		let nodes = cloneNodes(this.state.nodes);
		removeNode(nodes, node.id);
		this.setNodes(nodes, () => {
			this.setState({ selectedID: null });
			this.props.onSelection(null);
		});
	}
	
	selectNode = (node, collectionID = null) => {
		this.setState({ selectedID: collectionID ? 'collection:' + collectionID : node.id });
		if (collectionID) {
			this.props.onCollectionSelected(collectionID);
			return;
		}
		let collectionIDs = Array.from(collectNodeCollectionIDs(node));
		this.props.onSelection(new Zotero.WorkspaceTreeRow({
			id: 'workspace-' + node.id,
			name: getNodeLabel(node),
			collectionIDs
		}));
	};
	
	clearSelection() {
		this.setState({ selectedID: null });
	}

	showCollectionInLibrary(collectionID) {
		this.setState({ selectedID: 'collection:' + collectionID });
		this.props.onCollectionSelected(collectionID);
	}
	
	openContextMenu = (event, { node = null, collectionID = null, removable = false } = {}) => {
		event.preventDefault();
		event.stopPropagation();
		if (node) {
			this.setState({
				selectedID: node.type == 'collection' ? 'collection:' + node.collectionID : node.id
			});
		}
		else if (collectionID) {
			this.setState({ selectedID: 'collection:' + collectionID });
		}
		
		let popup = this._contextMenu;
		if (!popup) {
			popup = this._contextMenu = document.createXULElement('menupopup');
			popup.id = 'zotero-workspaces-menu';
			document.documentElement.appendChild(popup);
		}
		popup.replaceChildren();
		
		if (!node && !collectionID) {
			appendMenuItem(
				popup,
				Zotero.getString('pane.workspaces.menu.newWorkspace'),
				this.addWorkspace
			);
		}
		else if (collectionID || node?.type == 'collection') {
			let realCollectionID = collectionID || node.collectionID;
			appendMenuItem(
				popup,
				Zotero.getString('pane.collections.showCollectionInLibrary'),
				() => this.showCollectionInLibrary(realCollectionID)
			);
			if (removable && node) {
				appendMenuSeparator(popup);
				appendMenuItem(
					popup,
					Zotero.getString('pane.workspaces.menu.remove'),
					() => this.deleteNode(node)
				);
			}
		}
		else {
			appendMenuItem(
				popup,
				Zotero.getString('pane.workspaces.menu.newVirtualCollection'),
				() => this.addVirtualCollection(node.id)
			);
			appendMenuSeparator(popup);
			appendMenuItem(
				popup,
				Zotero.getString('pane.workspaces.menu.rename'),
				() => this.renameNode(node)
			);
			appendMenuItem(
				popup,
				Zotero.getString('pane.workspaces.menu.remove'),
				() => this.deleteNode(node)
			);
		}
		
		popup.openPopupAtScreen(event.screenX + 1, event.screenY + 1, true);
	};
	
	toggleCollapsed = (nodeID, event) => {
		event.stopPropagation();
		if (this.collapsedRows.has(nodeID)) {
			this.collapsedRows.delete(nodeID);
		}
		else {
			this.collapsedRows.add(nodeID);
		}
		this.forceUpdate();
	};
	
	handleDragStart = (event, node) => {
		if (node.type == 'workspace' || node.type == 'folder' || node.type == 'collection') {
			event.dataTransfer.effectAllowed = 'copyMove';
			event.dataTransfer.setData(WORKSPACE_NODE_TYPE, node.id);
		}
	};
	
	getDropPosition(event, node) {
		let rect = event.currentTarget.getBoundingClientRect();
		let offset = event.clientY - rect.top;
		if (offset < rect.height * 0.25) {
			return 'before';
		}
		if (offset > rect.height * 0.75) {
			return 'after';
		}
		return node.type == 'collection' ? 'after' : 'inside';
	}
	
	canDrop(event, node, position) {
		let target = findNode(this.state.nodes, node.id);
		if (event.dataTransfer.getData('zotero/collection')) {
			if (position == 'inside') {
				return node.type != 'collection';
			}
			return !!target?.parent;
		}
		let draggedNodeID = event.dataTransfer.getData(WORKSPACE_NODE_TYPE);
		if (!draggedNodeID || draggedNodeID == node.id) {
			return false;
		}
		if (isDescendant(this.state.nodes, draggedNodeID, node.id)) {
			return false;
		}
		let dragged = findNode(this.state.nodes, draggedNodeID)?.node;
		if (!dragged) {
			return false;
		}
		if (position == 'inside') {
			return node.type != 'collection';
		}
		if (!target?.parent && dragged.type == 'collection') {
			return false;
		}
		return true;
	}
	
	handleDragOver = (event, node) => {
		let position = this.getDropPosition(event, node);
		if (!this.canDrop(event, node, position)) {
			return;
		}
		event.preventDefault();
		event.dataTransfer.dropEffect = event.dataTransfer.getData('zotero/collection') ? 'copy' : 'move';
		this.setState({ dropTarget: { id: node.id, position } });
	};
	
	handleDragLeave = () => {
		this.setState({ dropTarget: null });
	};
	
	handleDrop = (event, node) => {
		let position = this.getDropPosition(event, node);
		if (!this.canDrop(event, node, position)) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		let nodes = cloneNodes(this.state.nodes);
		let target = findNode(nodes, node.id);
		let parentID = position == 'inside' ? target.node.id : target.parent?.id || null;
		let targetArray = getTargetArray(nodes, parentID);
		let insertIndex = position == 'inside'
			? targetArray.length
			: targetArray.findIndex(child => child.id == target.node.id) + (position == 'after' ? 1 : 0);
		
		let draggedNodeID = event.dataTransfer.getData(WORKSPACE_NODE_TYPE);
		let droppedCollectionID = event.dataTransfer.getData('zotero/collection');
		let nodeToInsert;
		if (draggedNodeID) {
			nodeToInsert = removeNode(nodes, draggedNodeID);
			if (!nodeToInsert) {
				return;
			}
			target = findNode(nodes, node.id);
			parentID = position == 'inside' ? target.node.id : target.parent?.id || null;
			targetArray = getTargetArray(nodes, parentID);
			insertIndex = position == 'inside'
				? targetArray.length
				: targetArray.findIndex(child => child.id == target.node.id) + (position == 'after' ? 1 : 0);
			insertIndex = Math.min(insertIndex, targetArray.length);
		}
		else if (droppedCollectionID) {
			let collection = Zotero.Collections.get(parseInt(droppedCollectionID));
			if (!collection) {
				return;
			}
			nodeToInsert = {
				id: makeID('collection'),
				type: 'collection',
				collectionID: collection.id
			};
		}
		else {
			return;
		}
		if (nodeToInsert.type != 'collection') {
			nodeToInsert.type = parentID ? 'folder' : 'workspace';
		}
		targetArray.splice(insertIndex, 0, nodeToInsert);
		if (parentID) {
			this.collapsedRows.delete(parentID);
		}
		this.setState({ dropTarget: null });
		this.setNodes(nodes);
	};
	
	renderCollectionChildren(collectionID, depth) {
		let children = Zotero.Collections.getByParent(collectionID) || [];
		return children.map((collection) => {
			let selected = this.state.selectedID == 'collection:' + collection.id;
			return (
				<React.Fragment key={'real-collection:' + collection.id}>
					<button
						type="button"
						className={`workspace-row workspace-row-real-collection${selected ? ' selected' : ''}`}
						style={{ '--workspace-depth': String(depth) }}
						role="treeitem"
						aria-selected={selected ? 'true' : 'false'}
						onClick={() => this.selectNode(null, collection.id)}
						onContextMenu={event => this.openContextMenu(event, { collectionID: collection.id })}
					>
						<span className="workspace-disclosure-spacer" />
						<CSSIcon name="collection" className="workspace-row-icon" />
						<span className="workspace-label">{collection.name}</span>
					</button>
					{this.renderCollectionChildren(collection.id, depth + 1)}
				</React.Fragment>
			);
		});
	}
	
	renderNode(node, depth) {
		let label = getNodeLabel(node);
		let childRows = node.type == 'collection'
			? this.renderCollectionChildren(node.collectionID, depth + 1)
			: (node.children || []).map(child => this.renderNode(child, depth + 1));
		let collapsible = !!childRows.length;
		let collapsed = this.collapsedRows.has(node.id);
		let selected = node.type == 'collection'
			? this.state.selectedID == 'collection:' + node.collectionID
			: this.state.selectedID == node.id;
		let dropClass = '';
		if (this.state.dropTarget?.id == node.id) {
			dropClass = ' drop-' + this.state.dropTarget.position;
		}
		let onClick = node.type == 'collection'
			? () => this.selectNode(null, node.collectionID)
			: () => this.selectNode(node);
		let iconClassName = 'workspace-row-icon'
			+ (node.type == 'collection' ? '' : ' workspace-row-icon-virtual');
		return (
			<React.Fragment key={node.id}>
				<button
					type="button"
					className={`workspace-row workspace-row-${node.type}${selected ? ' selected' : ''}${dropClass}`}
					style={{ '--workspace-depth': String(depth) }}
					role="treeitem"
					aria-selected={selected ? 'true' : 'false'}
					aria-expanded={collapsible ? collapsed ? 'false' : 'true' : undefined}
					draggable="true"
					onClick={onClick}
					onContextMenu={event => this.openContextMenu(event, {
						node,
						removable: true
					})}
					onDragStart={event => this.handleDragStart(event, node)}
					onDragOver={event => this.handleDragOver(event, node)}
					onDragLeave={this.handleDragLeave}
					onDrop={event => this.handleDrop(event, node)}
				>
					{collapsible
						? <span
							className={`workspace-disclosure${collapsed ? '' : ' open'}`}
							onClick={event => this.toggleCollapsed(node.id, event)}
						/>
						: <span className="workspace-disclosure-spacer" />}
					<CSSIcon
						name={node.type == 'workspace' ? 'library' : 'collection'}
						className={iconClassName}
					/>
					<span className="workspace-label">{label}</span>
				</button>
				{collapsible && !collapsed ? childRows : null}
			</React.Fragment>
		);
	}
	
	render() {
		let selected = findNode(this.state.nodes, this.state.selectedID);
		return (
			<div className="workspaces">
				<div className="workspaces-header">
					<div className="workspaces-title">
						{Zotero.getString('pane.workspaces.title')}
					</div>
					<button
						type="button"
						className="workspaces-action"
						title={Zotero.getString('pane.workspaces.newWorkspace.title')}
						onClick={this.addWorkspace}
					>
						<CSSIcon name="plus" className="icon-16" />
					</button>
					<button
						type="button"
						className="workspaces-action"
						title={Zotero.getString('pane.workspaces.newFolder.title')}
						disabled={!this.state.nodes.length}
						onClick={this.addFolder}
					>
						<CSSIcon name="new-collection" className="icon-16" />
					</button>
					<button
						type="button"
						className="workspaces-action"
						title={Zotero.getString('pane.workspaces.delete.title')}
						disabled={!selected}
						onClick={this.deleteSelected}
					>
						<CSSIcon name="x-8" className="icon-16" />
					</button>
				</div>
				<div
					className="workspaces-list"
					role="tree"
					onDragOver={(event) => {
						if (!this.state.nodes.length && event.dataTransfer.getData('zotero/collection')) {
							event.preventDefault();
							event.dataTransfer.dropEffect = 'copy';
						}
					}}
					onDrop={(event) => {
						if (this.state.nodes.length || !event.dataTransfer.getData('zotero/collection')) {
							return;
						}
						let collection = Zotero.Collections.get(parseInt(event.dataTransfer.getData('zotero/collection')));
						if (!collection) {
							return;
						}
						event.preventDefault();
						this.setNodes([{
							id: makeID('workspace'),
							type: 'workspace',
							name: Zotero.getString('pane.workspaces.defaultWorkspaceName'),
							children: [{
								id: makeID('collection'),
								type: 'collection',
								collectionID: collection.id
							}]
						}]);
					}}
					onContextMenu={(event) => {
						if (event.target == event.currentTarget || event.target.classList.contains('workspaces-message')) {
							this.openContextMenu(event);
						}
					}}
				>
					{this.state.nodes.length
						? this.state.nodes.map(node => this.renderNode(node, 0))
						: <div className="workspaces-message">
							{Zotero.getString('pane.workspaces.empty')}
						</div>}
				</div>
			</div>
		);
	}
	
	static async init(domEl, opts) {
		var ref;
		let initialNodes = await WorkspacesContainer.loadNodes();
		await new Promise((resolve) => {
			let root = ReactDOM.createRoot(domEl);
			opts.root = root;
			root.render(<WorkspacesContainer {...opts} initialNodes={initialNodes} ref={(c) => {
				ref = c;
				resolve();
			}} />);
		});
		return ref;
	}
	
	uninit() {
		this._uninitialized = true;
		if (this._notifierID) {
			Zotero.Notifier.unregisterObserver(this._notifierID);
		}
		this._contextMenu?.remove();
		this.props.root.unmount();
	}
	
	static propTypes = {
		initialNodes: PropTypes.array.isRequired,
		onCollectionSelected: PropTypes.func.isRequired,
		onSelection: PropTypes.func.isRequired,
		root: PropTypes.object,
	};
};
})();
