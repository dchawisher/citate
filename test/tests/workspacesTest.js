"use strict";

describe("Zotero.Workspaces", function () {
	var userLibraryID;

	before(async function () {
		userLibraryID = Zotero.Libraries.userLibraryID;
		await Zotero.Workspaces.init();
	});

	// Remove all workspaces and erase their collections so tests are isolated
	async function cleanupWorkspaces() {
		for (let node of Zotero.Workspaces.getNodes()) {
			let containerID = node.collectionID;
			await Zotero.Workspaces.removeNode(node.id, { ownedDisposition: 'keep' });
			if (containerID) {
				let collection = Zotero.Collections.get(containerID);
				if (collection) {
					await collection.eraseTx();
				}
			}
		}
	}

	afterEach(async function () {
		await cleanupWorkspaces();
	});

	describe("#createWorkspace()", function () {
		it("should create a top-level container collection named after the workspace", async function () {
			let nodeID = await Zotero.Workspaces.createWorkspace("Smith v. Jones");
			let { node } = Zotero.Workspaces.getNode(nodeID);
			assert.equal(node.type, 'workspace');
			assert.isOk(node.collectionID);

			let container = Zotero.Collections.get(node.collectionID);
			assert.equal(container.name, "Smith v. Jones");
			assert.isFalse(!!container.parentID);
			assert.isTrue(Zotero.Workspaces.isContainerCollection(container.id));
			assert.isTrue(Zotero.Workspaces.isOwnedCollection(container.id));
		});

		it("should persist across a reload of the node tables", async function () {
			let nodeID = await Zotero.Workspaces.createWorkspace("Persisted");
			let rows = await Zotero.DB.queryAsync(
				"SELECT N.nodeID, N.nodeType, R.collectionID, R.owned "
				+ "FROM citateWorkspaceNodes N "
				+ "LEFT JOIN citateWorkspaceCollectionRefs R USING (nodeID) "
				+ "WHERE N.nodeID=?",
				[nodeID]
			);
			assert.lengthOf(rows, 1);
			assert.equal(rows[0].nodeType, 'workspace');
			assert.equal(rows[0].owned, 1);
			assert.isOk(rows[0].collectionID);
		});
	});

	describe("#createCollection()", function () {
		it("should create a matter collection as an immediate child of the container", async function () {
			let workspaceID = await Zotero.Workspaces.createWorkspace("Matter");
			let folderID = await Zotero.Workspaces.createFolder(workspaceID, "Depositions");
			// Created inside a nested folder, but the real collection is still
			// an immediate child of the container
			let nodeID = await Zotero.Workspaces.createCollection(folderID, "Exhibits");

			let { node } = Zotero.Workspaces.getNode(nodeID);
			assert.isTrue(node.owned);
			let collection = Zotero.Collections.get(node.collectionID);
			let container = Zotero.Collections.get(
				Zotero.Workspaces.getNode(workspaceID).node.collectionID
			);
			assert.equal(collection.parentID, container.id);
			assert.isTrue(Zotero.Workspaces.isOwnedCollection(collection.id));
			assert.isFalse(Zotero.Workspaces.isContainerCollection(collection.id));
		});
	});

	describe("#addCollectionRef()", function () {
		it("should reference a topical collection without modifying it", async function () {
			let topical = await createDataObject('collection', { name: "Torts" });
			let workspaceID = await Zotero.Workspaces.createWorkspace("Refs");
			let nodeID = await Zotero.Workspaces.addCollectionRef(workspaceID, topical.id);

			let { node } = Zotero.Workspaces.getNode(nodeID);
			assert.isFalse(node.owned);
			assert.isFalse(!!Zotero.Collections.get(topical.id).parentID);
			assert.isFalse(Zotero.Workspaces.isOwnedCollection(topical.id));
		});

		it("should refuse duplicate references within the same workspace", async function () {
			let topical = await createDataObject('collection');
			let workspaceID = await Zotero.Workspaces.createWorkspace("Dupes");
			await Zotero.Workspaces.addCollectionRef(workspaceID, topical.id);
			let secondID = await Zotero.Workspaces.addCollectionRef(workspaceID, topical.id);
			assert.isNull(secondID);
		});

		it("should refuse workspace-owned collections", async function () {
			let workspaceID = await Zotero.Workspaces.createWorkspace("A");
			let matterID = await Zotero.Workspaces.createCollection(workspaceID, "Owned");
			let matterCollectionID = Zotero.Workspaces.getNode(matterID).node.collectionID;
			let otherID = await Zotero.Workspaces.createWorkspace("B");
			let e = await getPromiseError(
				Zotero.Workspaces.addCollectionRef(otherID, matterCollectionID)
			);
			assert.ok(e);
		});
	});

	describe("#moveNode()", function () {
		it("should reparent a matter collection's real collection when moved to another workspace", async function () {
			let workspaceA = await Zotero.Workspaces.createWorkspace("A");
			let workspaceB = await Zotero.Workspaces.createWorkspace("B");
			let matterID = await Zotero.Workspaces.createCollection(workspaceA, "Movable");
			let collectionID = Zotero.Workspaces.getNode(matterID).node.collectionID;

			await Zotero.Workspaces.moveNode(matterID, workspaceB, 0);

			let containerB = Zotero.Workspaces.getNode(workspaceB).node.collectionID;
			assert.equal(Zotero.Collections.get(collectionID).parentID, containerB);
		});

		it("should not allow nesting workspaces", async function () {
			let workspaceA = await Zotero.Workspaces.createWorkspace("A");
			let workspaceB = await Zotero.Workspaces.createWorkspace("B");
			let e = await getPromiseError(
				Zotero.Workspaces.moveNode(workspaceA, workspaceB, 0)
			);
			assert.ok(e);
		});

		it("should turn a folder moved to the root into a workspace with a container", async function () {
			let workspaceID = await Zotero.Workspaces.createWorkspace("Parent");
			let folderID = await Zotero.Workspaces.createFolder(workspaceID, "Promoted");
			await Zotero.Workspaces.moveNode(folderID, null, 1);

			let { node } = Zotero.Workspaces.getNode(folderID);
			assert.equal(node.type, 'workspace');
			assert.isOk(node.collectionID);
			assert.equal(Zotero.Collections.get(node.collectionID).name, "Promoted");
			// Clean up the extra container
			let containerID = node.collectionID;
			await Zotero.Workspaces.removeNode(folderID, { ownedDisposition: 'keep' });
			await Zotero.Collections.get(containerID).eraseTx();
		});
	});

	describe("#rename()", function () {
		it("should rename the container collection along with the workspace", async function () {
			let workspaceID = await Zotero.Workspaces.createWorkspace("Old Name");
			await Zotero.Workspaces.rename(workspaceID, "New Name");
			let { node } = Zotero.Workspaces.getNode(workspaceID);
			assert.equal(node.name, "New Name");
			assert.equal(Zotero.Collections.get(node.collectionID).name, "New Name");
		});

		it("should rename the real collection for matter collection nodes", async function () {
			let workspaceID = await Zotero.Workspaces.createWorkspace("W");
			let matterID = await Zotero.Workspaces.createCollection(workspaceID, "Before");
			await Zotero.Workspaces.rename(matterID, "After");
			let collectionID = Zotero.Workspaces.getNode(matterID).node.collectionID;
			assert.equal(Zotero.Collections.get(collectionID).name, "After");
		});
	});

	describe("#removeNode()", function () {
		it("with 'keep' should leave the container and its children as normal collections", async function () {
			let workspaceID = await Zotero.Workspaces.createWorkspace("Keep Me");
			await Zotero.Workspaces.createCollection(workspaceID, "Child");
			let containerID = Zotero.Workspaces.getNode(workspaceID).node.collectionID;

			await Zotero.Workspaces.removeNode(workspaceID, { ownedDisposition: 'keep' });

			let container = Zotero.Collections.get(containerID);
			assert.isOk(container);
			assert.isFalse(container.deleted);
			assert.isFalse(Zotero.Workspaces.isContainerCollection(containerID));
			let children = Zotero.Collections.getByParent(containerID);
			assert.lengthOf(children, 1);
			assert.equal(children[0].name, "Child");

			await container.eraseTx();
		});

		it("with 'trash' should trash the container and matter collections", async function () {
			let workspaceID = await Zotero.Workspaces.createWorkspace("Trash Me");
			let matterID = await Zotero.Workspaces.createCollection(workspaceID, "Doomed");
			let containerID = Zotero.Workspaces.getNode(workspaceID).node.collectionID;
			let matterCollectionID = Zotero.Workspaces.getNode(matterID).node.collectionID;

			await Zotero.Workspaces.removeNode(workspaceID, { ownedDisposition: 'trash' });

			assert.isTrue(Zotero.Collections.get(containerID).deleted);
			assert.isTrue(Zotero.Collections.get(matterCollectionID).deleted);

			await Zotero.Collections.get(containerID).eraseTx();
		});

		it("should not touch referenced topical collections", async function () {
			let topical = await createDataObject('collection', { name: "Untouched" });
			let workspaceID = await Zotero.Workspaces.createWorkspace("Ref Holder");
			await Zotero.Workspaces.addCollectionRef(workspaceID, topical.id);

			await Zotero.Workspaces.removeNode(workspaceID, { ownedDisposition: 'trash' });

			let collection = Zotero.Collections.get(topical.id);
			assert.isOk(collection);
			assert.isFalse(collection.deleted);
		});
	});

	describe("adoption and pruning", function () {
		it("should adopt a real subcollection created under a container", async function () {
			let workspaceID = await Zotero.Workspaces.createWorkspace("Adopter");
			let containerID = Zotero.Workspaces.getNode(workspaceID).node.collectionID;

			let collection = await createDataObject('collection', {
				name: "External Child",
				parentID: containerID
			});

			let { node } = Zotero.Workspaces.getNode(workspaceID);
			let adopted = (node.children || []).find(
				child => child.type == 'collection' && child.collectionID == collection.id
			);
			assert.isOk(adopted);
			assert.isTrue(adopted.owned);
			assert.isTrue(Zotero.Workspaces.isOwnedCollection(collection.id));
		});

		it("should prune reference nodes when the collection is erased", async function () {
			let topical = await createDataObject('collection');
			let workspaceID = await Zotero.Workspaces.createWorkspace("Pruner");
			let refID = await Zotero.Workspaces.addCollectionRef(workspaceID, topical.id);

			await topical.eraseTx();

			assert.isNull(Zotero.Workspaces.getNode(refID));
		});

		it("should drop owned nodes when the collection is moved out of its container externally", async function () {
			let workspaceID = await Zotero.Workspaces.createWorkspace("Promoter");
			let matterID = await Zotero.Workspaces.createCollection(workspaceID, "Escapee");
			let collectionID = Zotero.Workspaces.getNode(matterID).node.collectionID;

			let collection = Zotero.Collections.get(collectionID);
			collection.parentID = null;
			await collection.saveTx();

			assert.isNull(Zotero.Workspaces.getNode(matterID));
			assert.isFalse(Zotero.Workspaces.isOwnedCollection(collectionID));

			await collection.eraseTx();
		});
	});

	describe("#getMemberCollectionIDs()", function () {
		it("should include the container, refs, owned collections, and real descendants of refs", async function () {
			let parent = await createDataObject('collection', { name: "Topical Parent" });
			let child = await createDataObject('collection', { parentID: parent.id });

			let workspaceID = await Zotero.Workspaces.createWorkspace("Members");
			await Zotero.Workspaces.addCollectionRef(workspaceID, parent.id);
			let matterID = await Zotero.Workspaces.createCollection(workspaceID, "M");
			let matterCollectionID = Zotero.Workspaces.getNode(matterID).node.collectionID;
			let containerID = Zotero.Workspaces.getNode(workspaceID).node.collectionID;

			let ids = Zotero.Workspaces.getMemberCollectionIDs(workspaceID);
			assert.includeMembers(ids, [containerID, parent.id, child.id, matterCollectionID]);
		});
	});

	describe("workspace CollectionTreeRow", function () {
		it("should return the union of member collections' items, deduplicated", async function () {
			let collectionA = await createDataObject('collection');
			let collectionB = await createDataObject('collection');
			let itemA = await createDataObject('item', { collections: [collectionA.id] });
			let itemB = await createDataObject('item', { collections: [collectionB.id] });
			let itemBoth = await createDataObject('item', {
				collections: [collectionA.id, collectionB.id]
			});

			let workspaceID = await Zotero.Workspaces.createWorkspace("Search");
			await Zotero.Workspaces.addCollectionRef(workspaceID, collectionA.id);
			await Zotero.Workspaces.addCollectionRef(workspaceID, collectionB.id);

			let row = new Zotero.CollectionTreeRow({}, 'workspace', {
				libraryID: userLibraryID,
				id: workspaceID,
				name: "Search",
				collectionIDs: Zotero.Workspaces.getMemberCollectionIDs(workspaceID)
			});
			row.setSearch('');

			let ids = await row.getSearchResults();
			assert.sameMembers(ids, [itemA.id, itemB.id, itemBoth.id]);
		});

		it("should return no items for an empty workspace", async function () {
			// An unrelated item that must not leak into the empty workspace
			await createDataObject('item');
			let workspaceID = await Zotero.Workspaces.createWorkspace("Empty");
			// The container itself is a member but has no items
			let row = new Zotero.CollectionTreeRow({}, 'workspace', {
				libraryID: userLibraryID,
				id: workspaceID,
				name: "Empty",
				collectionIDs: []
			});
			row.setSearch('');
			let ids = await row.getSearchResults();
			assert.lengthOf(ids, 0);
		});

		it("should refresh workspace views when items are added to a member collection", async function () {
			let win = await loadZoteroPane();
			try {
				let zp = win.ZoteroPane;
				let collection = await createDataObject('collection');
				let workspaceID = await Zotero.Workspaces.createWorkspace("Live");
				await Zotero.Workspaces.addCollectionRef(workspaceID, collection.id);

				let row = new Zotero.CollectionTreeRow({}, 'workspace', {
					libraryID: userLibraryID,
					id: workspaceID,
					name: "Live",
					collectionIDs: Zotero.Workspaces.getMemberCollectionIDs(workspaceID)
				});
				await zp.selectWorkspaceRow(row);
				await zp.itemsView.waitForLoad();
				assert.equal(zp.itemsView.rowCount, 0);

				let item = await createDataObject('item', { collections: [collection.id] });
				// collection-item notification triggers a workspace re-search
				await waitForItemsLoad(win);
				assert.isNumber(zp.itemsView.getRowIndexByID(item.id));
			}
			finally {
				win.close();
			}
		});

		it("should show workspace containers under the Workspace Items section, not the top level", async function () {
			let win = await loadZoteroPane();
			try {
				let zp = win.ZoteroPane;
				let cv = zp.collectionsView;
				let workspaceID = await Zotero.Workspaces.createWorkspace("Sectioned");
				let containerID = Zotero.Workspaces.getNode(workspaceID).node.collectionID;
				await cv.refresh();
				cv.tree.invalidate();

				let sectionIndex = cv.getRowIndexByID('WI' + userLibraryID);
				assert.isNumber(sectionIndex);
				// Container hidden while the section is collapsed
				assert.isFalse(cv.getRowIndexByID('C' + containerID));

				await cv.toggleOpenState(sectionIndex);
				assert.isNumber(cv.getRowIndexByID('C' + containerID));
			}
			finally {
				win.close();
			}
		});

		it("should respect quicksearch text", async function () {
			let collection = await createDataObject('collection');
			let match = await createDataObject('item', { collections: [collection.id] });
			match.setField('title', "Unique workspace search phrase");
			await match.saveTx();
			await createDataObject('item', { collections: [collection.id] });

			let workspaceID = await Zotero.Workspaces.createWorkspace("Quick");
			await Zotero.Workspaces.addCollectionRef(workspaceID, collection.id);

			let row = new Zotero.CollectionTreeRow({}, 'workspace', {
				libraryID: userLibraryID,
				id: workspaceID,
				name: "Quick",
				collectionIDs: Zotero.Workspaces.getMemberCollectionIDs(workspaceID)
			});
			row.setSearch('Unique workspace search phrase');

			let ids = await row.getSearchResults();
			assert.sameMembers(ids, [match.id]);
		});
	});
});
