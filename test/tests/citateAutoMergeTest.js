describe("Citate auto merge", function () {
	var autoMergeTranslatedItems;
	var NO_AUTO_MERGE_TAG;
	var getDocumentKey;
	var cleanDocumentURL;
	var getComparableURL;
	var hasMatchingSnapshot;

	before(() => {
		({ autoMergeTranslatedItems, NO_AUTO_MERGE_TAG } =
			ChromeUtils.importESModule("chrome://zotero/content/citateAutoMerge.mjs"));
		({ getDocumentKey, cleanDocumentURL, getComparableURL } =
			ChromeUtils.importESModule("chrome://zotero/content/citateDocumentKeys.mjs"));
		({ hasMatchingSnapshot } =
			ChromeUtils.importESModule("chrome://zotero/content/citateSnapshotMerge.mjs"));
	});

	it("should canonicalize Westlaw FullText URLs", function () {
		let url = "https://1.next.westlaw.com/Document/IABC123/View/FullText.html"
			+ "?transitionType=Default&contextData=(sc.Default)#co_anchor";
		assert.equal(
			cleanDocumentURL(url),
			"https://1.next.westlaw.com/Document/IABC123/View/FullText.html"
		);
		assert.equal(getDocumentKey(url), "westlaw:document:iabc123");
	});

	it("should not produce document keys for unregistered domains", function () {
		assert.equal(getDocumentKey("https://example.com/some/article.html"), "");
		assert.equal(
			cleanDocumentURL("https://example.com/some/article.html"),
			"https://example.com/some/article.html"
		);
	});

	it("should produce comparable URLs for the duplicates view", function () {
		// Registry key when available
		assert.equal(
			getComparableURL("https://1.next.westlaw.com/Document/IABC123/View/FullText.html?transitionType=Default"),
			"westlaw:document:iabc123"
		);
		// Normalized URL otherwise: fragment and tracking params stripped,
		// www and trailing slash removed
		assert.equal(
			getComparableURL("https://www.example.com/articles/foo/?utm_source=x&id=5#section"),
			getComparableURL("https://example.com/articles/foo?id=5")
		);
		// A bare host is too generic to compare
		assert.equal(getComparableURL("https://example.com/"), "");
		assert.equal(getComparableURL(""), "");
	});

	it("should merge a translated Westlaw duplicate into the existing item", async function () {
		let existingItem = await createDataObject('item', {
			itemType: 'case',
			title: 'Corrected Case Name'
		});
		existingItem.setField(
			'url',
			'https://1.next.westlaw.com/Document/IABC123/View/FullText.html?transitionType=Default'
		);
		await existingItem.saveTx();

		let importedItem = await createDataObject('item', {
			itemType: 'case',
			title: 'Imported Case Name'
		});
		importedItem.setField(
			'url',
			'https://1.next.westlaw.com/Document/IABC123/View/FullText.html?contextData=(sc.Default)'
		);
		await importedItem.saveTx();

		let mergedItems = await autoMergeTranslatedItems([importedItem]);
		assert.equal(mergedItems[0].id, existingItem.id);
		assert.isFalse(existingItem.deleted);
		assert.isTrue(importedItem.deleted);
		assert.equal(existingItem.getField('title'), 'Corrected Case Name');
	});

	it("should adopt the new import's metadata except protected fields", async function () {
		let existingItem = await createDataObject('item', {
			itemType: 'case',
			title: 'Corrected Case Name'
		});
		existingItem.setField(
			'url',
			'https://1.next.westlaw.com/Document/IADOPT/View/FullText.html'
		);
		existingItem.setField('shortTitle', 'Corrected Short Title');
		existingItem.setField('court', 'Old Court');
		existingItem.setField('dateDecided', '2001-01-01');
		await existingItem.saveTx();

		let importedItem = await createDataObject('item', {
			itemType: 'case',
			title: 'Imported Case Name'
		});
		importedItem.setField(
			'url',
			'https://1.next.westlaw.com/Document/IADOPT/View/FullText.html?transitionType=Default'
		);
		importedItem.setField('shortTitle', 'Imported Short Title');
		importedItem.setField('court', 'New Court');
		importedItem.setField('reporterVolume', '123');
		await importedItem.saveTx();

		let mergedItems = await autoMergeTranslatedItems([importedItem]);
		assert.equal(mergedItems[0].id, existingItem.id);

		// Protected fields keep the user's judgment
		assert.equal(existingItem.getField('title'), 'Corrected Case Name');
		assert.equal(existingItem.getField('shortTitle'), 'Corrected Short Title');
		// Everything else adopts the fresh translation
		assert.equal(existingItem.getField('court'), 'New Court');
		assert.equal(existingItem.getField('reporterVolume'), '123');
		// Fields absent from the new translation are cleared
		assert.equal(existingItem.getField('dateDecided'), '');
	});

	it("should adopt the new import's Date Added", async function () {
		let existingItem = await createDataObject('item', {
			itemType: 'case',
			setTitle: true,
			dateAdded: '2020-06-01 00:00:00'
		});
		existingItem.setField(
			'url',
			'https://1.next.westlaw.com/Document/IDATEADDED/View/FullText.html'
		);
		await existingItem.saveTx();

		let importedItem = await createDataObject('item', { itemType: 'case', setTitle: true });
		importedItem.setField(
			'url',
			'https://1.next.westlaw.com/Document/IDATEADDED/View/FullText.html?transitionType=Default'
		);
		await importedItem.saveTx();
		let importedDateAdded = importedItem.dateAdded;

		let mergedItems = await autoMergeTranslatedItems([importedItem]);
		assert.equal(mergedItems[0].id, existingItem.id);
		assert.equal(existingItem.dateAdded, importedDateAdded);
	});

	it("should not auto-merge into an item with the protection tag", async function () {
		let existingItem = await createDataObject('item', {
			itemType: 'case',
			setTitle: true,
			tags: [{ tag: NO_AUTO_MERGE_TAG }]
		});
		existingItem.setField(
			'url',
			'https://1.next.westlaw.com/Document/IPROTECTED/View/FullText.html'
		);
		await existingItem.saveTx();

		let importedItem = await createDataObject('item', { itemType: 'case', setTitle: true });
		importedItem.setField(
			'url',
			'https://1.next.westlaw.com/Document/IPROTECTED/View/FullText.html?transitionType=Default'
		);
		await importedItem.saveTx();

		let mergedItems = await autoMergeTranslatedItems([importedItem]);
		assert.equal(mergedItems[0].id, importedItem.id);
		assert.isFalse(existingItem.deleted);
		assert.isFalse(importedItem.deleted);
	});

	it("should replace an old Westlaw snapshot with the new snapshot after auto-merge", async function () {
		let snapshotContent = '<!doctype html><html><head><title>Westlaw Snapshot</title></head><body>'
			+ '<p>This is the full paragraph before '
			+ '<span id="removed-old">Removed old highlight</span>'
			+ ' and after the removed annotation.</p>'
			+ '</body></html>';

		let existingItem = await createDataObject('item', { itemType: 'case', setTitle: true });
		existingItem.setField(
			'url',
			'https://1.next.westlaw.com/Document/ISNAPSHOT/View/FullText.html'
		);
		await existingItem.saveTx();
		let existingSnapshot = await Zotero.Attachments.importFromSnapshotContent({
			parentItemID: existingItem.id,
			url: 'https://1.next.westlaw.com/Document/ISNAPSHOT/View/FullText.html',
			title: 'Westlaw Snapshot',
			snapshotContent
		});
		let oldMatchedAnnotation = await createAnnotation('highlight', existingSnapshot);
		oldMatchedAnnotation.annotationText = 'Retained old highlight';
		oldMatchedAnnotation.annotationColor = '#ffd400';
		await oldMatchedAnnotation.saveTx();
		let oldContainedAnnotation = await createAnnotation('highlight', existingSnapshot);
		oldContainedAnnotation.annotationText = 'Shorter annotation text that remains';
		oldContainedAnnotation.annotationColor = '#ff6666';
		await oldContainedAnnotation.saveTx();
		let oldUnmatchedAnnotation = await createAnnotation('highlight', existingSnapshot);
		oldUnmatchedAnnotation.annotationText = 'Removed old highlight';
		oldUnmatchedAnnotation.annotationColor = '#2ea8e5';
		oldUnmatchedAnnotation.annotationPosition = JSON.stringify({
			type: 'CssSelector',
			value: '#removed-old'
		});
		await oldUnmatchedAnnotation.saveTx();
		let note = await createDataObject('item', {
			itemType: 'note',
			parentItemID: existingItem.id,
			note: `Note linked to data-attachment-key="${existingSnapshot.key}"`
		});
		await Zotero.DB.queryAsync(
			"REPLACE INTO settings (setting, key, value) VALUES (?, ?, ?)",
			[
				'citateReadingDocument',
				`${existingItem.libraryID}/${existingItem.key}`,
				JSON.stringify({ type: "note", key: note.key })
			]
		);

		let importedItem = await createDataObject('item', { itemType: 'case', setTitle: true });
		importedItem.setField(
			'url',
			'https://1.next.westlaw.com/Document/ISNAPSHOT/View/FullText.html?transitionType=Default'
		);
		await importedItem.saveTx();
		let importedSnapshot = await Zotero.Attachments.importFromSnapshotContent({
			parentItemID: importedItem.id,
			url: 'https://1.next.westlaw.com/Document/ISNAPSHOT/View/FullText.html',
			title: 'Westlaw Snapshot',
			snapshotContent
		});
		let newAnnotation = await createAnnotation('highlight', importedSnapshot);
		newAnnotation.annotationText = 'Retained old highlight';
		newAnnotation.annotationColor = '#5fb236';
		await newAnnotation.saveTx();
		let newContainingAnnotation = await createAnnotation('highlight', importedSnapshot);
		newContainingAnnotation.annotationText = 'Longer replacement with shorter annotation text that remains inside it';
		await newContainingAnnotation.saveTx();

		let mergedItems = await autoMergeTranslatedItems([importedItem]);
		assert.equal(mergedItems[0].id, existingItem.id);
		assert.isTrue(existingSnapshot.deleted);
		// The superseded snapshot is trashed on the merged item, so restoring
		// it puts it back there
		assert.equal(existingSnapshot.parentItemID, existingItem.id);
		assert.isFalse(importedSnapshot.deleted);
		assert.equal(importedSnapshot.parentItemID, existingItem.id);
		assert.isTrue(oldMatchedAnnotation.deleted);
		assert.isTrue(oldContainedAnnotation.deleted);
		assert.isTrue(oldUnmatchedAnnotation.deleted);
		assert.isFalse(newAnnotation.deleted);
		assert.isFalse(newContainingAnnotation.deleted);
		assert.equal(newAnnotation.parentItemID, importedSnapshot.id);
		assert.equal(note.parentItemID, existingItem.id);
		assert.include(note.getNote(), existingSnapshot.key);
		assert.notInclude(note.getNote(), importedSnapshot.key);
		let readingDocument = JSON.parse(await Zotero.DB.valueQueryAsync(
			"SELECT value FROM settings WHERE setting=? AND key=?",
			['citateReadingDocument', `${existingItem.libraryID}/${existingItem.key}`]
		));
		assert.deepEqual(readingDocument, { type: "snapshot", key: importedSnapshot.key });
		let archivalNoteID = existingItem.getNotes(true)
			.find(id => Zotero.Items.get(id).getNote().includes('Removed annotations'));
		let archivalNote = Zotero.Items.get(archivalNoteID);
		assert.ok(archivalNote);
		assert.include(archivalNote.getNote(), '<h1>Removed annotations</h1>');
		assert.include(archivalNote.getNote(), 'This is the full paragraph before');
		assert.include(archivalNote.getNote(), 'Removed old highlight');
		assert.include(archivalNote.getNote(), 'and after the removed annotation.');
		assert.include(
			archivalNote.getNote(),
			'<span style="background-color: #2ea8e5">Removed old highlight</span>'
		);
		assert.include(archivalNote.getNote(), '#2ea8e5');
		assert.notInclude(archivalNote.getNote(), '<blockquote>');
		assert.notInclude(archivalNote.getNote(), 'Previous selector');
		assert.notInclude(archivalNote.getNote(), 'Retained old highlight');
		assert.notInclude(archivalNote.getNote(), 'Shorter annotation text that remains');
		assert.equal(existingItem.numAttachments(), 1);
	});

	it("should keep only the most recent Citate debug attachment", async function () {
		let content = getTestDataDirectory();
		content.append('snapshot');
		content.append('index.html');
		let snapshotContent = await Zotero.File.getContentsAsync(content);

		let existingItem = await createDataObject('item', { itemType: 'case', setTitle: true });
		existingItem.setField(
			'url',
			'https://1.next.westlaw.com/Document/IDEBUGHTML/View/FullText.html'
		);
		await existingItem.saveTx();
		let oldSnapshot = await Zotero.Attachments.importFromSnapshotContent({
			parentItemID: existingItem.id,
			url: 'https://1.next.westlaw.com/Document/IDEBUGHTML/View/FullText.html',
			title: 'Westlaw Snapshot',
			snapshotContent
		});
		let oldDebug = await Zotero.Attachments.importFromSnapshotContent({
			parentItemID: existingItem.id,
			url: 'https://1.next.westlaw.com/Document/IDEBUGHTML/View/FullText.html',
			title: '[Citate Debug] Raw Page HTML',
			snapshotContent
		});

		let importedItem = await createDataObject('item', { itemType: 'case', setTitle: true });
		importedItem.setField(
			'url',
			'https://1.next.westlaw.com/Document/IDEBUGHTML/View/FullText.html?transitionType=Default'
		);
		await importedItem.saveTx();
		let newSnapshot = await Zotero.Attachments.importFromSnapshotContent({
			parentItemID: importedItem.id,
			url: 'https://1.next.westlaw.com/Document/IDEBUGHTML/View/FullText.html',
			title: 'Westlaw Snapshot',
			snapshotContent
		});
		let newDebug = await Zotero.Attachments.importFromSnapshotContent({
			parentItemID: importedItem.id,
			url: 'https://1.next.westlaw.com/Document/IDEBUGHTML/View/FullText.html',
			title: '[Citate Debug] Raw Page HTML',
			snapshotContent
		});

		let mergedItems = await autoMergeTranslatedItems([importedItem]);

		assert.equal(mergedItems[0].id, existingItem.id);
		assert.isTrue(oldSnapshot.deleted);
		assert.isFalse(newSnapshot.deleted);
		// Only the most recent debug sidecar survives; the older one is
		// trashed on the merged item
		assert.isTrue(oldDebug.deleted);
		assert.equal(oldDebug.parentItemID, existingItem.id);
		assert.isFalse(newDebug.deleted);
		assert.equal(newSnapshot.parentItemID, existingItem.id);
		assert.equal(newDebug.parentItemID, existingItem.id);
	});

	it("should not merge different Westlaw documents", async function () {
		let existingItem = await createDataObject('item', { itemType: 'case', setTitle: true });
		existingItem.setField(
			'url',
			'https://1.next.westlaw.com/Document/IONE/View/FullText.html'
		);
		await existingItem.saveTx();

		let importedItem = await createDataObject('item', { itemType: 'case', setTitle: true });
		importedItem.setField(
			'url',
			'https://1.next.westlaw.com/Document/ITWO/View/FullText.html'
		);
		await importedItem.saveTx();

		let mergedItems = await autoMergeTranslatedItems([importedItem]);
		assert.equal(mergedItems[0].id, importedItem.id);
		assert.isFalse(existingItem.deleted);
		assert.isFalse(importedItem.deleted);
	});

	it("should detect matching Westlaw snapshots on a merged master item", async function () {
		let content = getTestDataDirectory();
		content.append('snapshot');
		content.append('index.html');
		let snapshotContent = await Zotero.File.getContentsAsync(content);

		let item = await createDataObject('item', { itemType: 'case', setTitle: true });
		await Zotero.Attachments.importFromSnapshotContent({
			parentItemID: item.id,
			url: 'https://1.next.westlaw.com/Document/ISNAPSHOTDETECT/View/FullText.html',
			title: 'Westlaw Snapshot',
			snapshotContent
		});

		assert.isTrue(await hasMatchingSnapshot(
			item.id,
			'https://1.next.westlaw.com/Document/ISNAPSHOTDETECT/View/FullText.html'
				+ '?transitionType=Default'
		));
		assert.isFalse(await hasMatchingSnapshot(
			item.id,
			'https://1.next.westlaw.com/Document/IDIFFERENT/View/FullText.html'
		));
	});

	it("should record recently merged masters and their sources", async function () {
		let existingItem = await createDataObject('item', { itemType: 'case', setTitle: true });
		existingItem.setField(
			'url',
			'https://1.next.westlaw.com/Document/IRECENT/View/FullText.html'
		);
		await existingItem.saveTx();

		let importedItem = await createDataObject('item', { itemType: 'case', setTitle: true });
		importedItem.setField(
			'url',
			'https://1.next.westlaw.com/Document/IRECENT/View/FullText.html?transitionType=Default'
		);
		await importedItem.saveTx();

		let mergedItems = await autoMergeTranslatedItems([importedItem]);
		assert.equal(mergedItems[0].id, existingItem.id);

		let masterIDs = await Zotero.Items.getRecentlyMergedMasters(existingItem.libraryID);
		assert.include(masterIDs, existingItem.id);

		let sources = await Zotero.Items.getMergedSourceItems(existingItem);
		assert.include(sources.map(source => source.id), importedItem.id);

		// Restoring the source removes the merge-tracking relation, which
		// drops the master from the recently-merged list
		importedItem.deleted = false;
		await importedItem.saveTx();
		masterIDs = await Zotero.Items.getRecentlyMergedMasters(existingItem.libraryID);
		assert.notInclude(masterIDs, existingItem.id);
	});
});
