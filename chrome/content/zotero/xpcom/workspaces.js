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

"use strict";

/**
 * Model layer for Citate Workspaces
 *
 * Owns the workspace node tree (workspaces, grouping folders, and collection
 * nodes), its persistence in citateWorkspaceNodes/citateWorkspaceCollectionRefs,
 * and the lifecycle of workspace-owned real collections:
 *
 * - Every workspace owns a real top-level "container" collection named after it,
 *   shown in the collection tree only under the "Workspace Items" section.
 * - Collections created inside a workspace ("matter collections") are real
 *   collections that are always immediate children of the workspace's container,
 *   regardless of their position in the workspace node tree.
 * - Collection nodes with owned=false are references to topical collections and
 *   never modify the referenced collection.
 *
 * The Workspaces pane and the collection tree are views over this model and
 * subscribe via addObserver().
 */
Zotero.Workspaces = new function () {
	const LEGACY_SETTINGS_SETTING = 'citateWorkspaces';
	const LEGACY_SETTINGS_KEY = 'tree';
	const LEGACY_PREF_KEY = 'citate.workspaces';

	var _nodes = [];
	var _initialized = false;
	var _initPromise = null;
	var _observers = new Set();
	var _persistPromise = Promise.resolve();
	var _notifierID = null;
	// Reentrancy guard so our own collection writes don't trigger
	// notify-driven reconciliation mid-mutation
	var _updating = 0;
	// collectionID -> workspace root node, for containers
	var _containersByCollectionID = new Map();
	// All owned collectionIDs (containers and matter collections)
	var _ownedCollectionIDs = new Set();

	//
	// Tree helpers (operate on plain node objects)
	//
	function cloneNodes(nodes) {
		return JSON.parse(JSON.stringify(nodes || []));
	}

	function makeID(prefix) {
		return prefix + '-' + Date.now().toString(36) + '-'
			+ Math.floor(Math.random() * 100000).toString(36);
	}

	function findNodeIn(nodes, nodeID, parent = null) {
		for (let node of nodes) {
			if (node.id == nodeID) {
				return { node, parent };
			}
			let found = findNodeIn(node.children || [], nodeID, node);
			if (found) {
				return found;
			}
		}
		return null;
	}

	function removeNodeIn(nodes, nodeID) {
		for (let i = 0; i < nodes.length; i++) {
			if (nodes[i].id == nodeID) {
				return nodes.splice(i, 1)[0];
			}
			let removed = removeNodeIn(nodes[i].children || [], nodeID);
			if (removed) {
				return removed;
			}
		}
		return null;
	}

	function forEachNode(nodes, fn, parent = null) {
		for (let node of nodes) {
			fn(node, parent);
			if (node.children) {
				forEachNode(node.children, fn, node);
			}
		}
	}

	function getRootWorkspace(nodeID) {
		for (let root of _nodes) {
			if (root.id == nodeID || findNodeIn(root.children || [], nodeID)) {
				return root;
			}
		}
		return null;
	}

	/**
	 * Sanitize a node tree read from the DB or a legacy source. Assumes all
	 * collections are loaded (init() runs after Zotero.Collections.loadAll()).
	 */
	function normalizeNodes(nodes, isRoot = true) {
		return cloneNodes(nodes).filter((node) => {
			if (!['workspace', 'folder', 'collection'].includes(node.type)) {
				return false;
			}
			if (!node.id) {
				node.id = makeID(node.type);
			}
			if (node.type == 'collection') {
				node.collectionID = parseInt(node.collectionID);
				node.owned = !!node.owned;
				let collection = Zotero.Collections.get(node.collectionID);
				if (!collection || collection.deleted) {
					return false;
				}
				delete node.children;
				delete node.name;
				return true;
			}
			// Roots are workspaces; nested containers are folders
			node.type = isRoot ? 'workspace' : 'folder';
			node.name = node.name || '';
			if (node.type == 'folder') {
				delete node.collectionID;
			}
			else {
				node.collectionID = node.collectionID ? parseInt(node.collectionID) : null;
				if (node.collectionID) {
					let collection = Zotero.Collections.get(node.collectionID);
					if (!collection || collection.deleted) {
						node.collectionID = null;
					}
				}
			}
			node.children = normalizeNodes(node.children || [], false);
			return true;
		});
	}

	function rebuildOwnershipMaps() {
		_containersByCollectionID = new Map();
		_ownedCollectionIDs = new Set();
		forEachNode(_nodes, (node) => {
			if (node.type == 'workspace' && node.collectionID) {
				_containersByCollectionID.set(node.collectionID, node);
				_ownedCollectionIDs.add(node.collectionID);
			}
			else if (node.type == 'collection' && node.owned) {
				_ownedCollectionIDs.add(node.collectionID);
			}
		});
	}

	//
	// Loading
	//
	function parseLegacyNodes(value) {
		try {
			return JSON.parse(value || '[]');
		}
		catch (e) {
			Zotero.logError(e);
			return [];
		}
	}

	async function loadLegacyNodes() {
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
			return { nodes: parseLegacyNodes(storedValue), found: true };
		}
		let prefValue = Zotero.Prefs.get(LEGACY_PREF_KEY);
		if (prefValue !== false && prefValue !== null && typeof prefValue !== 'undefined') {
			return { nodes: parseLegacyNodes(prefValue), found: true };
		}
		return { nodes: [], found: false };
	}

	function nodesFromRows(rows) {
		let entries = new Map();
		for (let row of rows) {
			let node = {
				id: row.nodeID,
				type: row.nodeType
			};
			if (node.type == 'collection') {
				node.collectionID = row.collectionID;
				node.owned = !!row.owned;
			}
			else {
				node.name = row.name || '';
				node.children = [];
				if (node.type == 'workspace' && row.collectionID) {
					node.collectionID = row.collectionID;
				}
			}
			entries.set(row.nodeID, { node, parentID: row.parentNodeID });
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
		return nodes;
	}

	async function loadNodes() {
		let rows = await Zotero.DB.queryAsync(
			"SELECT N.nodeID, N.parentNodeID, N.nodeType, N.name, N.orderIndex, "
			+ "R.collectionID, R.owned "
			+ "FROM citateWorkspaceNodes N "
			+ "LEFT JOIN citateWorkspaceCollectionRefs R USING (nodeID) "
			+ "ORDER BY N.parentNodeID IS NOT NULL, N.parentNodeID, N.orderIndex, N.nodeID"
		);
		if (rows.length) {
			return normalizeNodes(nodesFromRows(rows));
		}
		let legacy = await loadLegacyNodes();
		return normalizeNodes(legacy.nodes);
	}

	//
	// Persistence — full rewrite of the node tables, serialized and atomic
	//
	async function persistNodeRows(node, parentID, orderIndex) {
		await Zotero.DB.queryAsync(
			"INSERT INTO citateWorkspaceNodes "
			+ "(nodeID, parentNodeID, nodeType, name, orderIndex) VALUES (?, ?, ?, ?, ?)",
			[
				node.id,
				parentID,
				node.type,
				node.type == 'collection' ? null : node.name,
				orderIndex
			]
		);
		let refCollectionID = null;
		let owned = 0;
		if (node.type == 'collection') {
			refCollectionID = node.collectionID;
			owned = node.owned ? 1 : 0;
		}
		else if (node.type == 'workspace' && node.collectionID) {
			refCollectionID = node.collectionID;
			owned = 1;
		}
		if (refCollectionID) {
			await Zotero.DB.queryAsync(
				"INSERT INTO citateWorkspaceCollectionRefs (nodeID, collectionID, owned) "
				+ "VALUES (?, ?, ?)",
				[node.id, refCollectionID, owned]
			);
		}
		for (let i = 0; i < (node.children || []).length; i++) {
			await persistNodeRows(node.children[i], node.id, i);
		}
	}

	async function writeNodeTables() {
		await Zotero.DB.queryAsync("DELETE FROM citateWorkspaceCollectionRefs");
		await Zotero.DB.queryAsync("DELETE FROM citateWorkspaceNodes");
		for (let i = 0; i < _nodes.length; i++) {
			await persistNodeRows(_nodes[i], null, i);
		}
		await Zotero.DB.queryAsync(
			"DELETE FROM settings WHERE setting=? AND key=?",
			[LEGACY_SETTINGS_SETTING, LEGACY_SETTINGS_KEY]
		);
	}

	function schedulePersist() {
		_persistPromise = _persistPromise.then(async () => {
			try {
				if (Zotero.DB.inTransaction()) {
					await Zotero.DB.waitForTransaction();
				}
				await Zotero.DB.executeTransaction(writeNodeTables);
				Zotero.Prefs.clear(LEGACY_PREF_KEY);
			}
			catch (e) {
				Zotero.logError(e);
			}
		});
		return _persistPromise;
	}

	function notifyObservers() {
		for (let observer of _observers) {
			try {
				observer();
			}
			catch (e) {
				Zotero.logError(e);
			}
		}
	}

	/**
	 * Run a user-initiated mutation atomically: `fn` may save collections
	 * (via save(), not saveTx()) and mutate _nodes; ownership maps and node
	 * tables are written before the transaction commits, so notifier observers
	 * (including the collection tree) see a consistent model.
	 *
	 * Never call from a notifier callback — use scheduleNotifyChange() there.
	 */
	async function commitChange(fn) {
		_updating++;
		try {
			if (Zotero.DB.inTransaction()) {
				await Zotero.DB.waitForTransaction();
			}
			await Zotero.DB.executeTransaction(async () => {
				await fn();
				rebuildOwnershipMaps();
				await writeNodeTables();
			});
		}
		finally {
			_updating--;
		}
		Zotero.Prefs.clear(LEGACY_PREF_KEY);
		notifyObservers();
	}

	/**
	 * Persist a notifier-driven _nodes change without awaiting the write (the
	 * notifier may be running inside another transaction's commit path)
	 */
	function scheduleNotifyChange() {
		rebuildOwnershipMaps();
		schedulePersist();
		notifyObservers();
	}

	//
	// Owned-collection lifecycle
	//
	// Must be called within commitChange()
	async function createRealCollection(name, parentID) {
		let collection = new Zotero.Collection();
		collection.libraryID = Zotero.Libraries.userLibraryID;
		collection.name = name;
		collection.parentID = parentID;
		await collection.save({ skipSelect: true });
		return collection;
	}

	/**
	 * Make sure every workspace has a live container collection. Must be
	 * called within commitChange().
	 */
	async function ensureContainers() {
		let changed = false;
		for (let node of _nodes) {
			if (node.type != 'workspace') {
				continue;
			}
			let collection = node.collectionID ? Zotero.Collections.get(node.collectionID) : null;
			if (collection && !collection.deleted) {
				continue;
			}
			let created = await createRealCollection(node.name, null);
			node.collectionID = created.id;
			changed = true;
		}
		return changed;
	}

	/**
	 * Keep matter collections immediate children of their workspace's container,
	 * reparenting the real collections when nodes move across workspaces. Must
	 * be called within commitChange().
	 */
	async function reconcileOwnedParents() {
		for (let root of _nodes) {
			if (root.type != 'workspace' || !root.collectionID) {
				continue;
			}
			let ownedNodes = [];
			forEachNode([root], (node) => {
				if (node.type == 'collection' && node.owned) {
					ownedNodes.push(node);
				}
			});
			for (let node of ownedNodes) {
				let collection = Zotero.Collections.get(node.collectionID);
				if (!collection || collection.deleted) {
					continue;
				}
				if (collection.parentID != root.collectionID) {
					collection.parentID = root.collectionID;
					await collection.save({ skipSelect: true });
				}
			}
		}
	}

	//
	// Public API
	//
	this.init = function () {
		if (!_initPromise) {
			_initPromise = (async () => {
				_nodes = await loadNodes();
				rebuildOwnershipMaps();
				// Create containers for workspaces that lack one and rewrite
				// the tables so legacy sources are migrated and normalization
				// (which runs against fully loaded collections) is durable
				await commitChange(async () => {
					await ensureContainers();
					await reconcileOwnedParents();
				});
				_notifierID = Zotero.Notifier.registerObserver(this, ['collection'], 'workspaces', 25);
				_initialized = true;
			})();
		}
		return _initPromise;
	};

	this.uninit = function () {
		if (_notifierID) {
			Zotero.Notifier.unregisterObserver(_notifierID);
			_notifierID = null;
		}
		_observers.clear();
		_initialized = false;
		_initPromise = null;
	};

	this.addObserver = function (fn) {
		_observers.add(fn);
		return () => _observers.delete(fn);
	};

	this.getNodes = function () {
		return cloneNodes(_nodes);
	};

	this.getNode = function (nodeID) {
		let found = findNodeIn(_nodes, nodeID);
		if (!found) {
			return null;
		}
		return {
			node: cloneNodes([found.node])[0],
			parentID: found.parent ? found.parent.id : null
		};
	};

	//
	// Ownership queries (synchronous — used in render paths)
	//
	this.isContainerCollection = function (collectionID) {
		return _containersByCollectionID.has(collectionID);
	};

	this.isOwnedCollection = function (collectionID) {
		return _ownedCollectionIDs.has(collectionID);
	};

	this.hasContainerCollections = function () {
		return _containersByCollectionID.size > 0;
	};

	/**
	 * Container collections in workspace order, for the collection tree's
	 * "Workspace Items" section
	 */
	this.getContainerCollections = function () {
		let collections = [];
		for (let node of _nodes) {
			if (node.type != 'workspace' || !node.collectionID) {
				continue;
			}
			let collection = Zotero.Collections.get(node.collectionID);
			if (collection && !collection.deleted) {
				collections.push(collection);
			}
		}
		return collections;
	};

	this.getWorkspaceNodeIDForContainer = function (collectionID) {
		let node = _containersByCollectionID.get(collectionID);
		return node ? node.id : null;
	};

	/**
	 * All collectionIDs whose items a node aggregates: the workspace container,
	 * every referenced/owned collection beneath the node, and all of their real
	 * descendants. Trashed collections are excluded.
	 */
	this.getMemberCollectionIDs = function (nodeID) {
		let found = findNodeIn(_nodes, nodeID);
		if (!found) {
			return [];
		}
		let ids = new Set();
		let addWithDescendants = (collectionID) => {
			let collection = Zotero.Collections.get(collectionID);
			if (!collection || collection.deleted) {
				return;
			}
			ids.add(collectionID);
			for (let descendant of collection.getDescendents(false, 'collection')) {
				let descendantCollection = Zotero.Collections.get(descendant.id);
				if (descendantCollection && !descendantCollection.deleted) {
					ids.add(descendant.id);
				}
			}
		};
		forEachNode([found.node], (node) => {
			if (node.type == 'collection') {
				addWithDescendants(node.collectionID);
			}
			else if (node.type == 'workspace' && node.collectionID) {
				addWithDescendants(node.collectionID);
			}
		});
		return Array.from(ids);
	};

	/**
	 * Union of every workspace's members, for the "Workspace Items" tree row
	 */
	this.getAllMemberCollectionIDs = function () {
		let ids = new Set();
		for (let node of _nodes) {
			for (let id of this.getMemberCollectionIDs(node.id)) {
				ids.add(id);
			}
		}
		return Array.from(ids);
	};

	/**
	 * The real collection that items dropped on a node should be added to:
	 * a collection node's collection, or the containing workspace's container
	 * (the workspace "inbox") for workspace and folder nodes
	 */
	this.getDropTargetCollectionID = function (nodeID) {
		let found = findNodeIn(_nodes, nodeID);
		if (!found) {
			return null;
		}
		if (found.node.type == 'collection') {
			return found.node.collectionID;
		}
		let root = getRootWorkspace(nodeID);
		return root ? root.collectionID : null;
	};

	/**
	 * Whether a collection is already referenced (or owned) anywhere under the
	 * given root workspace — used to prevent duplicate refs within a workspace
	 */
	this.workspaceContainsCollection = function (rootNodeID, collectionID) {
		let root = _nodes.find(node => node.id == rootNodeID);
		if (!root) {
			return false;
		}
		let contains = false;
		forEachNode([root], (node) => {
			if (node.type == 'collection' && node.collectionID == collectionID) {
				contains = true;
			}
		});
		return contains || root.collectionID == collectionID;
	};

	//
	// Mutators
	//
	this.createWorkspace = async function (name) {
		let node = {
			id: makeID('workspace'),
			type: 'workspace',
			name,
			collectionID: null,
			children: []
		};
		await commitChange(async () => {
			let collection = await createRealCollection(name, null);
			node.collectionID = collection.id;
			_nodes.push(node);
		});
		return node.id;
	};

	this.createFolder = async function (parentNodeID, name) {
		let found = findNodeIn(_nodes, parentNodeID);
		if (!found || found.node.type == 'collection') {
			throw new Error("Invalid parent node " + parentNodeID);
		}
		let node = { id: makeID('folder'), type: 'folder', name, children: [] };
		await commitChange(() => {
			found.node.children.push(node);
		});
		return node.id;
	};

	/**
	 * Create a matter collection: a real collection filed under the workspace's
	 * container, with an owned node at the requested position
	 */
	this.createCollection = async function (parentNodeID, name) {
		let found = findNodeIn(_nodes, parentNodeID);
		if (!found || found.node.type == 'collection') {
			throw new Error("Invalid parent node " + parentNodeID);
		}
		let root = getRootWorkspace(parentNodeID);
		if (!root) {
			throw new Error("No workspace found for node " + parentNodeID);
		}
		let node = {
			id: makeID('collection'),
			type: 'collection',
			collectionID: null,
			owned: true
		};
		await commitChange(async () => {
			if (!root.collectionID) {
				await ensureContainers();
			}
			let collection = await createRealCollection(name, root.collectionID);
			node.collectionID = collection.id;
			found.node.children.push(node);
		});
		return node.id;
	};

	this.addCollectionRef = async function (parentNodeID, collectionID, index = null) {
		let found = findNodeIn(_nodes, parentNodeID);
		if (!found || found.node.type == 'collection') {
			throw new Error("Invalid parent node " + parentNodeID);
		}
		if (this.isOwnedCollection(collectionID)) {
			throw new Error("Workspace-owned collections cannot be added as references");
		}
		let collection = Zotero.Collections.get(collectionID);
		if (!collection || collection.deleted) {
			throw new Error("Collection " + collectionID + " not found");
		}
		let root = getRootWorkspace(parentNodeID);
		if (root && this.workspaceContainsCollection(root.id, collectionID)) {
			return null;
		}
		let node = {
			id: makeID('collection'),
			type: 'collection',
			collectionID,
			owned: false
		};
		await commitChange(() => {
			let children = found.node.children;
			if (index === null || index < 0 || index > children.length) {
				index = children.length;
			}
			children.splice(index, 0, node);
		});
		return node.id;
	};

	/**
	 * Move a node within the tree. Workspaces can only be reordered at the
	 * root; folders moved to the root become workspaces (and get containers).
	 */
	this.moveNode = async function (nodeID, parentNodeID, index) {
		let found = findNodeIn(_nodes, nodeID);
		if (!found) {
			return;
		}
		if (found.node.type == 'workspace' && parentNodeID) {
			throw new Error("Workspaces cannot be nested");
		}
		if (parentNodeID) {
			let parent = findNodeIn(_nodes, parentNodeID);
			if (!parent || parent.node.type == 'collection') {
				throw new Error("Invalid parent node " + parentNodeID);
			}
			// No cycles
			if (nodeID == parentNodeID || findNodeIn([found.node], parentNodeID)) {
				throw new Error("Cannot move a node into its own descendant");
			}
			if (found.node.type == 'collection') {
				let root = getRootWorkspace(parentNodeID);
				if (root && !found.node.owned
						&& this.workspaceContainsCollection(root.id, found.node.collectionID)
						&& getRootWorkspace(nodeID) != root) {
					// Already referenced in the target workspace
					return;
				}
			}
		}
		else if (found.node.type == 'collection') {
			throw new Error("Collection nodes must live inside a workspace");
		}

		await commitChange(async () => {
			let node = removeNodeIn(_nodes, nodeID);
			let targetChildren;
			if (parentNodeID) {
				targetChildren = findNodeIn(_nodes, parentNodeID).node.children;
				if (node.type == 'workspace') {
					// Unreachable per the guard above, but keep types coherent
					node.type = 'folder';
				}
			}
			else {
				targetChildren = _nodes;
				if (node.type == 'folder') {
					node.type = 'workspace';
					node.collectionID = null;
				}
			}
			if (index === null || index === undefined || index < 0 || index > targetChildren.length) {
				index = targetChildren.length;
			}
			targetChildren.splice(index, 0, node);
			await ensureContainers();
			await reconcileOwnedParents();
		});
	};

	this.rename = async function (nodeID, name) {
		let found = findNodeIn(_nodes, nodeID);
		if (!found || !name) {
			return;
		}
		let node = found.node;
		await commitChange(async () => {
			if (node.type == 'collection' || node.type == 'workspace') {
				let collection = node.collectionID
					? Zotero.Collections.get(node.collectionID)
					: null;
				if (collection && collection.name != name) {
					collection.name = name;
					await collection.save();
				}
			}
			if (node.type != 'collection') {
				node.name = name;
			}
		});
	};

	/**
	 * Remove a node.
	 *
	 * @param {String} nodeID
	 * @param {Object} [options]
	 * @param {String} [options.ownedDisposition='keep'] - What to do with owned
	 *     collections in the removed subtree: 'keep' promotes them to normal
	 *     top-level collections; 'trash' moves them to the trash
	 */
	this.removeNode = async function (nodeID, options = {}) {
		let ownedDisposition = options.ownedDisposition || 'keep';
		let found = findNodeIn(_nodes, nodeID);
		if (!found) {
			return;
		}
		let ownedCollectionIDs = [];
		forEachNode([found.node], (node) => {
			if (node.type == 'collection' && node.owned) {
				ownedCollectionIDs.push(node.collectionID);
			}
			else if (node.type == 'workspace' && node.collectionID) {
				ownedCollectionIDs.push(node.collectionID);
			}
		});
		let isWorkspace = found.node.type == 'workspace';
		await commitChange(async () => {
			removeNodeIn(_nodes, nodeID);
			for (let collectionID of ownedCollectionIDs) {
				let collection = Zotero.Collections.get(collectionID);
				if (!collection || collection.deleted) {
					continue;
				}
				if (ownedDisposition == 'trash') {
					// Trashing a collection trashes its descendants, so
					// collections later in the list may already be gone
					collection.deleted = true;
					await collection.save({ skipSelect: true });
				}
				else if (!isWorkspace) {
					// The workspace still exists, so break the collection out
					// of its container (otherwise adoption would re-add it);
					// it becomes a normal top-level collection
					collection.parentID = null;
					await collection.save({ skipSelect: true });
				}
				// Removing a whole workspace with 'keep' leaves the container
				// and its children intact as a normal collection subtree —
				// once unregistered they reappear in the main collections list
			}
		});
	};

	/**
	 * Whether removing this node touches real collections (drives the
	 * keep/trash prompt in the UI)
	 */
	this.nodeHasOwnedCollections = function (nodeID) {
		let found = findNodeIn(_nodes, nodeID);
		if (!found) {
			return false;
		}
		let has = false;
		forEachNode([found.node], (node) => {
			if ((node.type == 'collection' && node.owned)
					|| (node.type == 'workspace' && node.collectionID)) {
				has = true;
			}
		});
		return has;
	};

	//
	// Notifier — keeps the node tree consistent with real collection changes
	//
	this.notify = async function (event, type, ids, extraData) {
		if (type != 'collection' || !_initialized) {
			return;
		}
		if (_updating) {
			return;
		}
		let changed = false;

		if (event == 'delete') {
			for (let id of ids) {
				changed = pruneCollection(id) || changed;
			}
		}
		else if (event == 'add' || event == 'modify') {
			for (let id of ids) {
				let collection = Zotero.Collections.get(id);
				if (!collection || collection.deleted) {
					// Trashed (or unresolvable): drop any nodes pointing at it
					changed = pruneCollection(id) || changed;
					continue;
				}
				changed = reconcileCollection(collection) || changed;
			}
		}

		if (changed) {
			scheduleNotifyChange();
		}
		else if (event == 'modify') {
			// Renames and other changes only need a re-render
			notifyObservers();
		}
	};

	function pruneCollection(collectionID) {
		let changed = false;
		// Owned/ref collection nodes
		let doomed = [];
		forEachNode(_nodes, (node) => {
			if (node.type == 'collection' && node.collectionID == collectionID) {
				doomed.push(node.id);
			}
		});
		for (let nodeID of doomed) {
			removeNodeIn(_nodes, nodeID);
			changed = true;
		}
		// Workspace containers: unlink; a new container is created on demand
		for (let node of _nodes) {
			if (node.type == 'workspace' && node.collectionID == collectionID) {
				node.collectionID = null;
				changed = true;
			}
		}
		return changed;
	}

	/**
	 * Adopt real children of containers as owned nodes, and drop owned nodes
	 * whose collection was moved out of its container externally
	 */
	function reconcileCollection(collection) {
		let changed = false;
		let existing = null;
		forEachNode(_nodes, (node) => {
			if (node.type == 'collection' && node.collectionID == collection.id) {
				existing = node;
			}
		});
		let parentIsContainer = collection.parentID
			&& _containersByCollectionID.has(collection.parentID);

		if (parentIsContainer && !existing) {
			// Created (or moved) under a container from outside the pane —
			// adopt as a matter collection at the end of the workspace
			let workspaceNode = _containersByCollectionID.get(collection.parentID);
			workspaceNode.children.push({
				id: makeID('collection'),
				type: 'collection',
				collectionID: collection.id,
				owned: true
			});
			changed = true;
		}
		else if (parentIsContainer && existing && !existing.owned) {
			// A reference node exists but the collection now belongs to the
			// container's workspace — make the node owned and ensure it lives
			// in that workspace
			let workspaceNode = _containersByCollectionID.get(collection.parentID);
			existing.owned = true;
			if (getRootWorkspace(existing.id) != workspaceNode) {
				removeNodeIn(_nodes, existing.id);
				workspaceNode.children.push(existing);
			}
			changed = true;
		}
		else if (!parentIsContainer && existing && existing.owned) {
			// Moved out of its container externally — treat as promoted
			removeNodeIn(_nodes, existing.id);
			changed = true;
		}
		return changed;
	}
};
