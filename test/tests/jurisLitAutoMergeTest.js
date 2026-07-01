describe("Juris-Lit auto merge", function () {
	var autoMergeTranslatedItems;
	var cleanWestlawFullTextURL;
	var getWestlawDocumentKey;
	var hasMatchingWestlawSnapshot;

	before(() => {
		({
			autoMergeTranslatedItems,
			cleanWestlawFullTextURL,
			getWestlawDocumentKey,
			hasMatchingWestlawSnapshot
		} =
			ChromeUtils.importESModule("chrome://zotero/content/jurisLitAutoMerge.mjs"));
	});

	it("should canonicalize Westlaw FullText URLs", function () {
		let url = "https://1.next.westlaw.com/Document/IABC123/View/FullText.html"
			+ "?transitionType=Default&contextData=(sc.Default)#co_anchor";
		assert.equal(
			cleanWestlawFullTextURL(url),
			"https://1.next.westlaw.com/Document/IABC123/View/FullText.html"
		);
		assert.equal(getWestlawDocumentKey(url), "westlaw:document:iabc123");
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

	it("should replace an old Westlaw semantic snapshot with the new semantic snapshot after auto-merge", async function () {
		let snapshotContent = '<!doctype html><html><head><title>Westlaw Snapshot</title></head>'
			+ '<body class="westlaw-snapshot juris-lit-semantic-snapshot">'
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
				'jurisLitReadingDocument',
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
			['jurisLitReadingDocument', `${existingItem.libraryID}/${existingItem.key}`]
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
		assert.equal(existingItem.numAttachments(true), 1);
	});

	it("should replace Westlaw full and semantic snapshots separately", async function () {
		let content = getTestDataDirectory();
		content.append('snapshot');
		content.append('index.html');
		let fullSnapshotContent = await Zotero.File.getContentsAsync(content);
		let semanticSnapshotContent = '<!doctype html><html><head><title>Westlaw Semantic Snapshot</title></head>'
			+ '<body class="westlaw-snapshot juris-lit-semantic-snapshot"><main class="document">'
			+ '<p>Semantic snapshot</p>'
			+ '</main></body></html>';

		let existingItem = await createDataObject('item', { itemType: 'case', setTitle: true });
		existingItem.setField(
			'url',
			'https://1.next.westlaw.com/Document/ISPLITSNAP/View/FullText.html'
		);
		await existingItem.saveTx();
		let oldFullSnapshot = await Zotero.Attachments.importFromSnapshotContent({
			parentItemID: existingItem.id,
			url: 'https://1.next.westlaw.com/Document/ISPLITSNAP/View/FullText.html',
			title: 'Westlaw Full Snapshot',
			snapshotContent: fullSnapshotContent
		});
		let oldSemanticSnapshot = await Zotero.Attachments.importFromSnapshotContent({
			parentItemID: existingItem.id,
			url: 'https://1.next.westlaw.com/Document/ISPLITSNAP/View/FullText.html',
			title: 'Westlaw Semantic Snapshot',
			snapshotContent: semanticSnapshotContent
		});

		let importedItem = await createDataObject('item', { itemType: 'case', setTitle: true });
		importedItem.setField(
			'url',
			'https://1.next.westlaw.com/Document/ISPLITSNAP/View/FullText.html?transitionType=Default'
		);
		await importedItem.saveTx();
		let newFullSnapshot = await Zotero.Attachments.importFromSnapshotContent({
			parentItemID: importedItem.id,
			url: 'https://1.next.westlaw.com/Document/ISPLITSNAP/View/FullText.html',
			title: 'Westlaw Full Snapshot',
			snapshotContent: fullSnapshotContent
		});
		let newSemanticSnapshot = await Zotero.Attachments.importFromSnapshotContent({
			parentItemID: importedItem.id,
			url: 'https://1.next.westlaw.com/Document/ISPLITSNAP/View/FullText.html',
			title: 'Westlaw Semantic Snapshot',
			snapshotContent: semanticSnapshotContent
		});

		let mergedItems = await autoMergeTranslatedItems([importedItem]);

		assert.equal(mergedItems[0].id, existingItem.id);
		assert.isTrue(oldFullSnapshot.deleted);
		assert.isTrue(oldSemanticSnapshot.deleted);
		assert.isFalse(newFullSnapshot.deleted);
		assert.isFalse(newSemanticSnapshot.deleted);
		assert.equal(newFullSnapshot.parentItemID, existingItem.id);
		assert.equal(newSemanticSnapshot.parentItemID, existingItem.id);
		assert.equal(existingItem.numAttachments(true), 2);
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

		assert.isTrue(await hasMatchingWestlawSnapshot(
			item.id,
			'https://1.next.westlaw.com/Document/ISNAPSHOTDETECT/View/FullText.html'
				+ '?transitionType=Default'
		));
		assert.isFalse(await hasMatchingWestlawSnapshot(
			item.id,
			'https://1.next.westlaw.com/Document/IDIFFERENT/View/FullText.html'
		));
	});
});
