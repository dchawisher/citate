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

//
// Workspaces pane — a view over the Zotero.Workspaces model. All data and
// persistence live in chrome/content/zotero/xpcom/workspaces.js; this file
// only renders the node tree and translates user gestures into model calls.
//
(function () {
const React = require('react');
const ReactDOM = require('react-dom');
const PropTypes = require('prop-types');
const { CSSIcon } = require('components/icons');

const WORKSPACE_NODE_TYPE = 'zotero/workspace-node';
const COLLAPSED_PREF_KEY = 'citate.workspaces.collapsedNodes';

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

function parseItemIDs(dataTransfer) {
	let data = dataTransfer.getData('zotero/item');
	if (!data) {
		return [];
	}
	return data.split(',').map(id => parseInt(id)).filter(id => !isNaN(id));
}

Zotero.WorkspacesPane = class WorkspacesPane extends React.PureComponent {
	constructor(props) {
		super(props);
		try {
			this.collapsedRows = new Set(JSON.parse(Zotero.Prefs.get(COLLAPSED_PREF_KEY) || '[]'));
		}
		catch (e) {
			this.collapsedRows = new Set();
		}
		this._lastEmittedMemberIDs = null;
		this.state = {
			nodes: props.initialNodes,
			selectedID: null,
			dropTarget: null
		};
	}

	componentDidMount() {
		this._unobserve = Zotero.Workspaces.addObserver(() => this.handleModelChange());
	}

	componentDidCatch(error, info) {
		if (this._uninitialized) return;
		Zotero.debug("WorkspacesPane: React threw an error");
		Zotero.logError(error);
		Zotero.debug(info);
		Zotero.crash();
	}

	uninit() {
		this._uninitialized = true;
		if (this._unobserve) {
			this._unobserve();
			this._unobserve = null;
		}
		this._contextMenu?.remove();
		this.props.root.unmount();
	}

	handleModelChange() {
		if (this._uninitialized) {
			return;
		}
		let nodes = Zotero.Workspaces.getNodes();
		this.setState({ nodes }, () => {
			let selectedID = this.state.selectedID;
			if (!selectedID || selectedID.startsWith('collection:')) {
				return;
			}
			let found = findNode(nodes, selectedID);
			if (!found) {
				// Selected node is gone
				this.setState({ selectedID: null });
				this.props.onSelection(null);
				return;
			}
			// If the selected node's membership changed (e.g. a collection was
			// added to the workspace), re-emit so the items view updates
			let memberIDs = Zotero.Workspaces.getMemberCollectionIDs(selectedID);
			let key = memberIDs.slice().sort((a, b) => a - b).join(',');
			if (this._lastEmittedMemberIDs !== null && key != this._lastEmittedMemberIDs) {
				this.selectNode(found.node);
			}
		});
	}

	saveCollapsedState() {
		try {
			Zotero.Prefs.set(COLLAPSED_PREF_KEY, JSON.stringify(Array.from(this.collapsedRows)));
		}
		catch (e) {
			Zotero.logError(e);
		}
	}

	//
	// Selection
	//
	makeWorkspaceRow(node) {
		let row = new Zotero.CollectionTreeRow({}, 'workspace', {
			libraryID: Zotero.Libraries.userLibraryID,
			id: node.id,
			name: getNodeLabel(node),
			collectionIDs: Zotero.Workspaces.getMemberCollectionIDs(node.id)
		});
		row.searchText = '';
		row.tags = new Set();
		return row;
	}

	selectNode = (node, collectionID = null) => {
		// Collection rows show their items in place — the main collection
		// tree's selection and expansion state are left alone
		if (collectionID || node.type == 'collection') {
			let realCollectionID = collectionID || node.collectionID;
			let collection = Zotero.Collections.get(realCollectionID);
			if (!collection) {
				return;
			}
			this.setState({
				selectedID: node ? node.id : 'collection:' + realCollectionID
			});
			this._lastEmittedMemberIDs = null;
			let row = new Zotero.CollectionTreeRow({}, 'collection', collection);
			row.searchText = '';
			row.tags = new Set();
			this.props.onSelection(row);
			return;
		}
		this.setState({ selectedID: node.id });
		let row = this.makeWorkspaceRow(node);
		this._lastEmittedMemberIDs = row.ref.collectionIDs.slice().sort((a, b) => a - b).join(',');
		this.props.onSelection(row);
	};

	clearSelection() {
		this._lastEmittedMemberIDs = null;
		this.setState({ selectedID: null });
	}

	showCollectionInLibrary(collectionID) {
		this.setState({ selectedID: 'collection:' + collectionID });
		this._lastEmittedMemberIDs = null;
		this.props.onCollectionSelected(collectionID);
	}

	//
	// Node actions (all mutate via the model)
	//
	addWorkspace = async () => {
		let name = promptForName(
			Zotero.getString('pane.workspaces.newWorkspace.title'),
			Zotero.getString('pane.workspaces.newWorkspace.message'),
			Zotero.getString('pane.workspaces.newWorkspace.default')
		);
		if (!name) {
			return;
		}
		try {
			await Zotero.Workspaces.createWorkspace(name);
		}
		catch (e) {
			Zotero.logError(e);
		}
	};

	getTargetParentNode() {
		let selected = this.state.selectedID && !this.state.selectedID.startsWith('collection:')
			? findNode(this.state.nodes, this.state.selectedID)
			: null;
		let parent = selected?.node;
		if (!parent || parent.type == 'collection') {
			parent = this.state.nodes[0];
		}
		return parent || null;
	}

	addCollection = async (parentNodeID = null) => {
		let parent = parentNodeID
			? findNode(this.state.nodes, parentNodeID)?.node
			: this.getTargetParentNode();
		if (!parent) {
			await this.addWorkspace();
			return;
		}
		let name = promptForName(
			Zotero.getString('pane.workspaces.newCollection.title'),
			Zotero.getString('pane.workspaces.newCollection.message'),
			Zotero.getString('pane.workspaces.newCollection.default')
		);
		if (!name) {
			return;
		}
		try {
			this.collapsedRows.delete(parent.id);
			await Zotero.Workspaces.createCollection(parent.id, name);
		}
		catch (e) {
			Zotero.logError(e);
		}
	};

	addFolder = async (parentNodeID = null) => {
		let parent = parentNodeID
			? findNode(this.state.nodes, parentNodeID)?.node
			: this.getTargetParentNode();
		if (!parent) {
			await this.addWorkspace();
			return;
		}
		let name = promptForName(
			Zotero.getString('pane.workspaces.newFolder.title'),
			Zotero.getString('pane.workspaces.newFolder.message'),
			Zotero.getString('pane.workspaces.newFolder.default')
		);
		if (!name) {
			return;
		}
		try {
			this.collapsedRows.delete(parent.id);
			await Zotero.Workspaces.createFolder(parent.id, name);
		}
		catch (e) {
			Zotero.logError(e);
		}
	};

	renameNode = async (node) => {
		if (!node || (node.type == 'collection' && !node.owned)) {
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
		try {
			await Zotero.Workspaces.rename(node.id, name);
		}
		catch (e) {
			Zotero.logError(e);
		}
	};

	deleteSelected = () => {
		if (!this.state.selectedID || this.state.selectedID.startsWith('collection:')) {
			return;
		}
		let selected = findNode(this.state.nodes, this.state.selectedID);
		if (!selected) {
			return;
		}
		this.deleteNode(selected.node);
	};

	async deleteNode(node) {
		let label = getNodeLabel(node);
		let options = {};
		if (Zotero.Workspaces.nodeHasOwnedCollections(node.id)) {
			// Removing real collections: offer to keep them (as normal
			// collections) or move them to the trash
			let ps = Services.prompt;
			let buttonFlags = ps.BUTTON_POS_0 * ps.BUTTON_TITLE_IS_STRING
				+ ps.BUTTON_POS_1 * ps.BUTTON_TITLE_CANCEL
				+ ps.BUTTON_POS_2 * ps.BUTTON_TITLE_IS_STRING;
			let index = ps.confirmEx(
				window,
				Zotero.getString('pane.workspaces.delete.title'),
				Zotero.getString('pane.workspaces.deleteOwned.message', label),
				buttonFlags,
				Zotero.getString('pane.workspaces.deleteOwned.keep'),
				null,
				Zotero.getString('pane.workspaces.deleteOwned.trash'),
				null,
				{}
			);
			if (index == 1) {
				return;
			}
			options.ownedDisposition = index == 2 ? 'trash' : 'keep';
		}
		else {
			let confirmed = Services.prompt.confirm(
				window,
				Zotero.getString('pane.workspaces.delete.title'),
				Zotero.getString('pane.workspaces.delete.message', label)
			);
			if (!confirmed) {
				return;
			}
		}
		try {
			await Zotero.Workspaces.removeNode(node.id, options);
		}
		catch (e) {
			Zotero.logError(e);
		}
		if (this.state.selectedID == node.id) {
			this.setState({ selectedID: null });
			this.props.onSelection(null);
		}
	}

	//
	// Context menus
	//
	openContextMenu = (event, { node = null, collectionID = null } = {}) => {
		event.preventDefault();
		event.stopPropagation();
		if (node) {
			this.setState({
				selectedID: node.id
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
			let hasItems = false;
			// Owned collections live only in the Workspaces pane, so there's
			// no library location to jump to
			if (!Zotero.Workspaces.isOwnedCollection(realCollectionID)) {
				appendMenuItem(
					popup,
					Zotero.getString('pane.collections.showCollectionInLibrary'),
					() => this.showCollectionInLibrary(realCollectionID)
				);
				hasItems = true;
			}
			if (node) {
				if (node.owned) {
					appendMenuItem(
						popup,
						Zotero.getString('pane.workspaces.menu.rename'),
						() => this.renameNode(node)
					);
					hasItems = true;
				}
				if (hasItems) {
					appendMenuSeparator(popup);
				}
				appendMenuItem(
					popup,
					Zotero.getString(node.owned
						? 'pane.workspaces.menu.remove'
						: 'pane.workspaces.menu.removeReference'),
					() => this.deleteNode(node)
				);
			}
		}
		else {
			appendMenuItem(
				popup,
				Zotero.getString('pane.workspaces.menu.newCollection'),
				() => this.addCollection(node.id)
			);
			appendMenuItem(
				popup,
				Zotero.getString('pane.workspaces.menu.newFolder'),
				() => this.addFolder(node.id)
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

		if (!popup.childElementCount) {
			return;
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
		this.saveCollapsedState();
		this.forceUpdate();
	};

	//
	// Keyboard navigation
	//
	handleListKeyDown = (event) => {
		let rows = Array.from(event.currentTarget.querySelectorAll('.workspace-row'));
		if (!rows.length) {
			return;
		}
		let index = rows.indexOf(document.activeElement);
		if (event.key == 'ArrowDown' || event.key == 'ArrowUp') {
			event.preventDefault();
			let next = event.key == 'ArrowDown'
				? Math.min(index + 1, rows.length - 1)
				: Math.max(index - 1, 0);
			rows[next].focus();
		}
		else if (event.key == 'ArrowLeft' || event.key == 'ArrowRight') {
			let nodeID = document.activeElement?.dataset?.nodeId;
			if (!nodeID) {
				return;
			}
			event.preventDefault();
			let collapsed = this.collapsedRows.has(nodeID);
			if ((event.key == 'ArrowLeft' && !collapsed) || (event.key == 'ArrowRight' && collapsed)) {
				this.toggleCollapsed(nodeID, event);
			}
		}
		else if (event.key == 'Delete' || (Zotero.isMac && event.key == 'Backspace')) {
			event.preventDefault();
			this.deleteSelected();
		}
	};

	//
	// Drag and drop
	//
	handleDragStart = (event, node) => {
		event.dataTransfer.effectAllowed = 'copyMove';
		event.dataTransfer.setData(WORKSPACE_NODE_TYPE, node.id);
	};

	getDropPosition(event, node) {
		// Item drops always target the row's collection
		if (event.dataTransfer.types.includes('zotero/item')) {
			return 'inside';
		}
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

	getRootNodeID(nodeID) {
		for (let root of this.state.nodes) {
			if (root.id == nodeID || findNode(root.children || [], nodeID)) {
				return root.id;
			}
		}
		return null;
	}

	canDrop(event, node, position) {
		let target = findNode(this.state.nodes, node.id);
		if (!target) {
			return false;
		}
		// Items: droppable on any node that maps to a collection
		if (event.dataTransfer.types.includes('zotero/item')) {
			return !!Zotero.Workspaces.getDropTargetCollectionID(node.id);
		}
		// Real collections dragged from the collection tree
		if (event.dataTransfer.getData('zotero/collection')) {
			let collectionID = parseInt(event.dataTransfer.getData('zotero/collection'));
			if (Zotero.Workspaces.isOwnedCollection(collectionID)) {
				return false;
			}
			let parentID = position == 'inside' ? node.id : target.parent?.id;
			if (!parentID) {
				return false;
			}
			if (position == 'inside' && node.type == 'collection') {
				return false;
			}
			let rootID = this.getRootNodeID(parentID);
			if (rootID && Zotero.Workspaces.workspaceContainsCollection(rootID, collectionID)) {
				return false;
			}
			return true;
		}
		// Workspace nodes dragged within the pane
		let draggedNodeID = event.dataTransfer.getData(WORKSPACE_NODE_TYPE);
		if (!draggedNodeID || draggedNodeID == node.id) {
			return false;
		}
		let dragged = findNode(this.state.nodes, draggedNodeID);
		if (!dragged) {
			return false;
		}
		// No dropping into own descendants
		if (findNode([dragged.node], node.id) && dragged.node.id != node.id) {
			return false;
		}
		// Workspaces can only be reordered at the root
		if (dragged.node.type == 'workspace') {
			return position != 'inside' && !target.parent;
		}
		if (position == 'inside') {
			return node.type != 'collection';
		}
		// Collection nodes can't sit at the root
		if (!target.parent && dragged.node.type == 'collection') {
			return false;
		}
		// Moving a ref into a workspace that already contains that collection
		if (dragged.node.type == 'collection') {
			let targetRootID = this.getRootNodeID(position == 'inside' ? node.id : (target.parent?.id || node.id));
			let sourceRootID = this.getRootNodeID(draggedNodeID);
			if (targetRootID && targetRootID != sourceRootID && !dragged.node.owned
					&& Zotero.Workspaces.workspaceContainsCollection(targetRootID, dragged.node.collectionID)) {
				return false;
			}
		}
		return true;
	}

	handleDragOver = (event, node) => {
		let position = this.getDropPosition(event, node);
		if (!this.canDrop(event, node, position)) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		event.dataTransfer.dropEffect = event.dataTransfer.types.includes(WORKSPACE_NODE_TYPE)
			? 'move'
			: 'copy';
		if (this.state.dropTarget?.id != node.id || this.state.dropTarget?.position != position) {
			this.setState({ dropTarget: { id: node.id, position } });
		}
	};

	handleDragLeave = (event) => {
		// Ignore transitions between children of the same row
		if (event.currentTarget.contains(event.relatedTarget)) {
			return;
		}
		this.setState({ dropTarget: null });
	};

	handleDrop = async (event, node) => {
		let position = this.getDropPosition(event, node);
		this.setState({ dropTarget: null });
		if (!this.canDrop(event, node, position)) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();

		try {
			// Item drops
			let itemIDs = parseItemIDs(event.dataTransfer);
			if (itemIDs.length) {
				let collectionID = Zotero.Workspaces.getDropTargetCollectionID(node.id);
				await this.addItemsToCollection(collectionID, itemIDs);
				return;
			}

			let target = findNode(this.state.nodes, node.id);
			let parentID = position == 'inside' ? node.id : (target.parent?.id || null);
			let siblings = position == 'inside'
				? (target.node.children || [])
				: (target.parent ? target.parent.children : this.state.nodes);
			let index = position == 'inside'
				? siblings.length
				: siblings.findIndex(child => child.id == node.id) + (position == 'after' ? 1 : 0);

			// Collection dragged from the collection tree
			let droppedCollectionID = event.dataTransfer.getData('zotero/collection');
			if (droppedCollectionID) {
				if (parentID) {
					this.collapsedRows.delete(parentID);
					this.saveCollapsedState();
				}
				await Zotero.Workspaces.addCollectionRef(
					parentID, parseInt(droppedCollectionID), index
				);
				return;
			}

			// Node moved within the pane
			let draggedNodeID = event.dataTransfer.getData(WORKSPACE_NODE_TYPE);
			if (draggedNodeID) {
				// Adjust for the dragged node's removal from the same array
				let draggedIndex = siblings.findIndex(child => child.id == draggedNodeID);
				if (draggedIndex != -1 && draggedIndex < index) {
					index--;
				}
				if (parentID) {
					this.collapsedRows.delete(parentID);
					this.saveCollapsedState();
				}
				await Zotero.Workspaces.moveNode(draggedNodeID, parentID, index);
			}
		}
		catch (e) {
			Zotero.logError(e);
		}
	};

	async addItemsToCollection(collectionID, itemIDs) {
		let collection = collectionID ? Zotero.Collections.get(collectionID) : null;
		if (!collection || !collection.editable) {
			return;
		}
		let ids = Zotero.Items.get(itemIDs)
			.filter(item => item.libraryID == collection.libraryID && item.isTopLevelItem())
			.map(item => item.id);
		if (ids.length) {
			await collection.addItems(ids);
		}
	}

	handleRealCollectionDragOver = (event, collectionID) => {
		if (!event.dataTransfer.types.includes('zotero/item')) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		event.dataTransfer.dropEffect = 'copy';
	};

	handleRealCollectionDrop = async (event, collectionID) => {
		let itemIDs = parseItemIDs(event.dataTransfer);
		if (!itemIDs.length) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		try {
			await this.addItemsToCollection(collectionID, itemIDs);
		}
		catch (e) {
			Zotero.logError(e);
		}
	};

	//
	// Rendering
	//
	renderCollectionChildren(collectionID, depth, level, linked) {
		let children = (Zotero.Collections.getByParent(collectionID) || [])
			.filter(collection => !collection.deleted);
		return children.map((collection, i) => {
			let selected = this.state.selectedID == 'collection:' + collection.id;
			return (
				<React.Fragment key={'real-collection:' + collection.id}>
					<button
						type="button"
						className={`workspace-row workspace-row-real-collection${selected ? ' selected' : ''}`}
						style={{ '--workspace-depth': String(depth) }}
						title={Zotero.getString(linked
							? 'pane.workspaces.tooltip.reference'
							: 'pane.workspaces.tooltip.collection')}
						role="treeitem"
						aria-level={level}
						aria-posinset={i + 1}
						aria-setsize={children.length}
						aria-selected={selected ? 'true' : 'false'}
						onClick={() => this.selectNode(null, collection.id)}
						onContextMenu={event => this.openContextMenu(event, { collectionID: collection.id })}
						onDragOver={event => this.handleRealCollectionDragOver(event, collection.id)}
						onDrop={event => this.handleRealCollectionDrop(event, collection.id)}
					>
						<span className="workspace-disclosure-spacer" />
						{linked
							? <span className="workspace-row-icon workspace-icon-linked">
								<CSSIcon name="collection" className="workspace-icon-linked-base" />
								<CSSIcon name="link" className="workspace-ref-badge" />
							</span>
							: <CSSIcon name="collection" className="workspace-row-icon" />}
						<span className="workspace-label">{collection.name}</span>
					</button>
					{this.renderCollectionChildren(collection.id, depth + 1, level + 1, linked)}
				</React.Fragment>
			);
		});
	}

	renderNodeIcon(node) {
		if (node.type == 'workspace') {
			return <CSSIcon name="library" className="workspace-row-icon" />;
		}
		if (node.type == 'folder') {
			return <CSSIcon name="folder" className="workspace-row-icon workspace-icon-folder" />;
		}
		if (node.owned) {
			return <CSSIcon name="collection" className="workspace-row-icon" />;
		}
		// A reference to a library collection — collection icon with a link badge
		return (
			<span className="workspace-row-icon workspace-icon-linked">
				<CSSIcon name="collection" className="workspace-icon-linked-base" />
				<CSSIcon name="link" className="workspace-ref-badge" />
			</span>
		);
	}

	getNodeTooltip(node) {
		if (node.type == 'workspace') {
			return Zotero.getString('pane.workspaces.tooltip.workspace');
		}
		if (node.type == 'folder') {
			return Zotero.getString('pane.workspaces.tooltip.folder');
		}
		return Zotero.getString(node.owned
			? 'pane.workspaces.tooltip.collection'
			: 'pane.workspaces.tooltip.reference');
	}

	renderNode(node, depth, level, posinset, setsize) {
		let label = getNodeLabel(node);
		let childRows = node.type == 'collection'
			? this.renderCollectionChildren(node.collectionID, depth + 1, level + 1, !node.owned)
			: (node.children || []).map((child, i) => this.renderNode(
				child, depth + 1, level + 1, i + 1, node.children.length
			));
		let collapsible = !!childRows.length;
		let collapsed = this.collapsedRows.has(node.id);
		let selected = this.state.selectedID == node.id;
		let dropClass = '';
		if (this.state.dropTarget?.id == node.id) {
			dropClass = ' drop-' + this.state.dropTarget.position;
		}
		let typeClass = node.type == 'collection' && !node.owned
			? 'workspace-row-reference'
			: `workspace-row-${node.type}`;
		return (
			<React.Fragment key={node.id}>
				<button
					type="button"
					className={`workspace-row ${typeClass}${selected ? ' selected' : ''}${dropClass}`}
					style={{ '--workspace-depth': String(depth) }}
					data-node-id={node.id}
					title={this.getNodeTooltip(node)}
					role="treeitem"
					aria-level={level}
					aria-posinset={posinset}
					aria-setsize={setsize}
					aria-selected={selected ? 'true' : 'false'}
					aria-expanded={collapsible ? collapsed ? 'false' : 'true' : undefined}
					draggable="true"
					onClick={() => this.selectNode(node)}
					onContextMenu={event => this.openContextMenu(event, { node })}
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
					{this.renderNodeIcon(node)}
					<span className="workspace-label">{label}</span>
				</button>
				{collapsible && !collapsed ? childRows : null}
			</React.Fragment>
		);
	}

	render() {
		let hasNodeSelection = this.state.selectedID
			&& !this.state.selectedID.startsWith('collection:')
			&& !!findNode(this.state.nodes, this.state.selectedID);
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
						title={Zotero.getString('pane.workspaces.newCollection.title')}
						disabled={!this.state.nodes.length}
						onClick={() => this.addCollection()}
					>
						<CSSIcon name="new-collection" className="icon-16" />
					</button>
					<button
						type="button"
						className="workspaces-action"
						title={Zotero.getString('pane.workspaces.delete.title')}
						disabled={!hasNodeSelection}
						onClick={this.deleteSelected}
					>
						<CSSIcon name="x-8" className="icon-16" />
					</button>
				</div>
				<div
					className="workspaces-list"
					role="tree"
					onKeyDown={this.handleListKeyDown}
					onDragOver={(event) => {
						if (!this.state.nodes.length && event.dataTransfer.getData('zotero/collection')) {
							event.preventDefault();
							event.dataTransfer.dropEffect = 'copy';
						}
					}}
					onDrop={async (event) => {
						if (this.state.nodes.length || !event.dataTransfer.getData('zotero/collection')) {
							return;
						}
						let collectionID = parseInt(event.dataTransfer.getData('zotero/collection'));
						let collection = Zotero.Collections.get(collectionID);
						if (!collection || Zotero.Workspaces.isOwnedCollection(collectionID)) {
							return;
						}
						event.preventDefault();
						try {
							let workspaceID = await Zotero.Workspaces.createWorkspace(
								Zotero.getString('pane.workspaces.defaultWorkspaceName')
							);
							await Zotero.Workspaces.addCollectionRef(workspaceID, collectionID);
						}
						catch (e) {
							Zotero.logError(e);
						}
					}}
					onContextMenu={(event) => {
						if (event.target == event.currentTarget || event.target.classList.contains('workspaces-message')) {
							this.openContextMenu(event);
						}
					}}
				>
					{this.state.nodes.length
						? this.state.nodes.map((node, i) => this.renderNode(
							node, 0, 1, i + 1, this.state.nodes.length
						))
						: <div className="workspaces-message">
							{Zotero.getString('pane.workspaces.empty')}
						</div>}
				</div>
			</div>
		);
	}

	static async init(domEl, opts) {
		var ref;
		await Zotero.Workspaces.init();
		let initialNodes = Zotero.Workspaces.getNodes();
		await new Promise((resolve) => {
			let root = ReactDOM.createRoot(domEl);
			opts.root = root;
			root.render(<WorkspacesPane {...opts} initialNodes={initialNodes} ref={(c) => {
				ref = c;
				resolve();
			}} />);
		});
		return ref;
	}

	static propTypes = {
		initialNodes: PropTypes.array.isRequired,
		onCollectionSelected: PropTypes.func.isRequired,
		onSelection: PropTypes.func.isRequired,
		root: PropTypes.object,
	};
};
})();
