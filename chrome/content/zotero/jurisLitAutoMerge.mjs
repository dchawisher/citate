import { Zotero } from "chrome://zotero/content/zotero.mjs";
import { mergeItems } from "chrome://zotero/content/mergeItems.mjs";

const WESTLAW_FULL_TEXT_RE = /\/Document\/([^/?#]+)\/View\/FullText\.html/i;
const MIN_CONTAINED_ANNOTATION_TEXT_LENGTH = 20;

export function getWestlawDocumentKey(url) {
	let parsedURL = parseURL(url);
	if (!parsedURL || !/westlaw/i.test(parsedURL.hostname)) {
		return "";
	}

	let match = parsedURL.pathname.match(WESTLAW_FULL_TEXT_RE);
	return match ? `westlaw:document:${match[1].toLowerCase()}` : "";
}

export function cleanWestlawFullTextURL(url) {
	let parsedURL = parseURL(url);
	if (!parsedURL || !/westlaw/i.test(parsedURL.hostname)) {
		return url || "";
	}

	let match = parsedURL.pathname.match(WESTLAW_FULL_TEXT_RE);
	if (!match) {
		return url || "";
	}

	return `${parsedURL.protocol}//${parsedURL.host}${match[0]}`;
}

export async function hasMatchingWestlawSnapshot(parentItemID, url) {
	let key = getWestlawDocumentKey(url);
	if (!key || !parentItemID) {
		return false;
	}

	let parentItem = await Zotero.Items.getAsync(parentItemID);
	if (!parentItem || parentItem.deleted) {
		return false;
	}

	let attachments = await Zotero.Items.getAsync(parentItem.getAttachments(true));
	return attachments.some(attachment => {
		return attachment
			&& !attachment.deleted
			&& attachment.isWebAttachment()
			&& getWestlawDocumentKey(attachment.getField('url')) == key;
	});
}

export async function replaceMatchingWestlawSnapshots(parentItemID, newAttachment) {
	let key = getWestlawDocumentKey(newAttachment && newAttachment.getField('url'));
	if (!key
		|| !parentItemID
		|| !newAttachment
		|| newAttachment.deleted) {
		return false;
	}
	let newIsSemantic = isJurisLitSemanticSnapshotAttachment(newAttachment);

	let parentItem = await Zotero.Items.getAsync(parentItemID);
	if (!parentItem || parentItem.deleted) {
		return false;
	}

	if (newIsSemantic) {
		await setJurisLitReadingDocument(parentItem, newAttachment);
	}

	let attachments = (await Zotero.Items.getAsync(parentItem.getAttachments(true)))
		.filter(attachment => {
			return attachment
				&& attachment.id != newAttachment.id
				&& !attachment.deleted
				&& attachment.isWebAttachment()
				&& isJurisLitSemanticSnapshotAttachment(attachment) == newIsSemantic
				&& getWestlawDocumentKey(attachment.getField('url')) == key;
		});
	if (!attachments.length) {
		return false;
	}

	await Zotero.DB.executeTransaction(async function () {
		for (let oldAttachment of attachments) {
			if (newIsSemantic) {
				await moveSnapshotChildren(oldAttachment, newAttachment);
			}
			oldAttachment.deleted = true;
			await oldAttachment.save();
			newAttachment.addRelation(
				Zotero.Relations.replacedItemPredicate,
				Zotero.URI.getItemURI(oldAttachment)
			);
			await newAttachment.save();
		}
	});
	return true;
}

async function setJurisLitReadingDocument(parentItem, readingItem) {
	if (!parentItem?.key || !readingItem?.key || !readingItem.isSnapshotAttachment?.()) {
		return;
	}
	await Zotero.DB.queryAsync(
		"REPLACE INTO settings (setting, key, value) VALUES (?, ?, ?)",
		[
			'jurisLitReadingDocument',
			`${parentItem.libraryID}/${parentItem.key}`,
			JSON.stringify({ type: 'snapshot', key: readingItem.key })
		]
	);
}

export async function autoMergeTranslatedItems(items) {
	let resolvedItems = [];
	for (let item of items) {
		if (!item || !item.isRegularItem || !item.isRegularItem() || item.deleted) {
			resolvedItems.push(item);
			continue;
		}

		try {
			resolvedItems.push((await autoMergeTranslatedItem(item)) || item);
		}
		catch (e) {
			Zotero.logError(e);
			resolvedItems.push(item);
		}
	}
	return resolvedItems;
}

async function autoMergeTranslatedItem(item) {
	let key = getWestlawDocumentKey(item.getField('url'));
	if (!key) {
		return false;
	}

	let matches = await findItemsByWestlawDocumentKey(item, key);
	if (!matches.length) {
		return false;
	}

	let masterItem = matches[0];
	let otherItems = matches.slice(1);
	otherItems.push(item);

	await moveNewWestlawSnapshotsToMaster(masterItem, otherItems);

	Zotero.debug(
		`Juris-Lit: auto-merging translated item ${item.key} into ${masterItem.key} by ${key}`
	);
	await mergeItems(masterItem, otherItems);
	return masterItem;
}

async function findItemsByWestlawDocumentKey(item, key) {
	let urlFieldID = Zotero.ItemFields.getID('url');
	let guid = key.replace(/^westlaw:document:/, '');
	let attachmentTypeID = Zotero.ItemTypes.getID('attachment');
	let noteTypeID = Zotero.ItemTypes.getID('note');
	let sql = "SELECT I.itemID, IDV.value AS url FROM items I "
		+ "JOIN itemData ID ON ID.itemID=I.itemID "
		+ "JOIN itemDataValues IDV ON IDV.valueID=ID.valueID "
		+ "WHERE I.libraryID=? AND I.itemID!=? AND I.itemTypeID NOT IN (?, ?) "
		+ "AND I.itemID NOT IN (SELECT itemID FROM deletedItems) "
		+ "AND ID.fieldID=? AND IDV.value LIKE ? "
		+ "ORDER BY I.dateAdded ASC, I.itemID ASC";
	let rows = await Zotero.DB.queryAsync(
		sql,
		[
			item.libraryID,
			item.id,
			attachmentTypeID,
			noteTypeID,
			urlFieldID,
			`%/Document/${guid}/View/FullText.html%`
		],
		{ debug: false }
	);

	let ids = rows
		.filter(row => getWestlawDocumentKey(row.url) == key)
		.map(row => row.itemID);
	return ids.length ? Zotero.Items.getAsync(ids) : [];
}

async function moveNewWestlawSnapshotsToMaster(masterItem, otherItems) {
	for (let otherItem of otherItems) {
		let attachments = await Zotero.Items.getAsync(otherItem.getAttachments(true));
		for (let attachment of attachments) {
			if (!attachment
				|| attachment.deleted
				|| !attachment.isWebAttachment()) {
				continue;
			}

			if (!getWestlawDocumentKey(attachment.getField('url'))) {
				continue;
			}

			attachment.parentItemID = masterItem.id;
			await attachment.save();
			await replaceMatchingWestlawSnapshots(masterItem.id, attachment);
		}
	}
}

async function moveSnapshotChildren(oldAttachment, newAttachment) {
	await archiveUnmatchedAnnotations(oldAttachment, newAttachment);
	await trashOldAnnotations(oldAttachment);
	await moveChildNotes(oldAttachment, newAttachment);
}

async function archiveUnmatchedAnnotations(oldAttachment, newAttachment) {
	if (!oldAttachment.isFileAttachment() || !newAttachment.isFileAttachment()) {
		return;
	}

	let oldAnnotations = getActiveAnnotations(oldAttachment);
	if (!oldAnnotations.length) {
		return;
	}

	let newAnnotationKeys = getActiveAnnotations(newAttachment)
		.map(getAnnotationTextKey)
		.filter(Boolean);

	let unmatchedAnnotations = [];
	for (let annotation of oldAnnotations) {
		let key = getAnnotationTextKey(annotation);
		let matchIndex = findMatchingAnnotationTextIndex(key, newAnnotationKeys);
		if (matchIndex != -1) {
			newAnnotationKeys.splice(matchIndex, 1);
			continue;
		}
		unmatchedAnnotations.push(annotation);
	}

	if (unmatchedAnnotations.length) {
		await createPreviousAnnotationsNote(oldAttachment, newAttachment, unmatchedAnnotations);
	}
}

async function createPreviousAnnotationsNote(oldAttachment, newAttachment, annotations) {
	let note = new Zotero.Item('note');
	note.libraryID = newAttachment.libraryID;
	note.parentItemID = getAttachmentParentItemID(newAttachment, oldAttachment);
	note.setNote(buildPreviousAnnotationsNote(oldAttachment, annotations));
	await note.save();
}

function buildPreviousAnnotationsNote(oldAttachment, annotations) {
	let parts = [
		'<h1>Removed annotations</h1>'
	];

	let paragraphHTML = buildRemovedAnnotationParagraphs(oldAttachment, annotations);
	if (paragraphHTML.length) {
		parts.push(...paragraphHTML);
	}
	else {
		for (let annotation of annotations.sort(compareAnnotations)) {
			let text = getAnnotationPlainText(annotation.annotationText);
			if (text) {
				parts.push(`<p>${highlightText(text, annotation.annotationColor)}</p>`);
			}
		}
	}

	return parts.join('\n');
}

function buildRemovedAnnotationParagraphs(oldAttachment, annotations) {
	let doc = getSnapshotDocument(oldAttachment);
	if (!doc) {
		return [];
	}

	let paragraphData = new Map();
	for (let annotation of annotations.sort(compareAnnotations)) {
		let node = getAnnotationNode(doc, annotation);
		let paragraph = node && getContainingParagraph(node);
		if (!paragraph) {
			continue;
		}
		let key = getNodePath(paragraph);
		if (!paragraphData.has(key)) {
			paragraphData.set(key, {
				paragraph,
				annotationColors: new Map()
			});
		}
		paragraphData.get(key).annotationColors.set(
			getAnnotationSelector(annotation),
			annotation.annotationColor || '#ffd400'
		);
	}

	return [...paragraphData.values()]
		.map(({ paragraph, annotationColors }) => {
			return serializeRemovedAnnotationParagraph(paragraph, annotationColors);
		})
		.filter(Boolean);
}

function getSnapshotDocument(attachment) {
	try {
		let path = attachment.getFilePath();
		if (!path) {
			return false;
		}
		let html = Zotero.File.getContents(path);
		let parser = new DOMParser();
		return parser.parseFromString(html, 'text/html');
	}
	catch (e) {
		Zotero.logError(e);
		return false;
	}
}

function getAnnotationNode(doc, annotation) {
	let selector = getAnnotationSelector(annotation);
	if (!selector) {
		return false;
	}

	try {
		return doc.querySelector(selector);
	}
	catch (e) {
		return false;
	}
}

function getContainingParagraph(node) {
	return node.closest('p, li, blockquote, h1, h2, h3, h4, h5, h6, .footnote')
		|| node.parentElement;
}

function serializeRemovedAnnotationParagraph(paragraph, annotationColors) {
	let clone = paragraph.cloneNode(true);
	for (let node of [clone, ...clone.querySelectorAll('*')]) {
		let selector = node.id ? `#${node.id}` : "";
		if (selector && annotationColors.has(selector)) {
			node.removeAttribute('id');
			node.removeAttribute('data-juris-lit-annotation');
			node.removeAttribute('class');
			node.setAttribute('style', `background-color: ${annotationColors.get(selector)}`);
		}
		else {
			node.removeAttribute('id');
			node.removeAttribute('class');
			node.removeAttribute('style');
			node.removeAttribute('data-juris-lit-annotation');
		}
	}
	return sanitizeRemovedAnnotationHTML(clone.outerHTML);
}

function sanitizeRemovedAnnotationHTML(html) {
	return html
		.replace(/<\/?(?:div|section|article)(?:\s[^>]*)?>/gi, '')
		.replace(/\s(?:data-[a-z0-9_-]+|aria-[a-z0-9_-]+|role|tabindex)="[^"]*"/gi, '');
}

function highlightText(text, color) {
	return `<span style="background-color: ${color || '#ffd400'}">${escapeHTML(text)}</span>`;
}

function getActiveAnnotations(attachment) {
	return attachment.getAnnotations(true)
		.filter(annotation => !annotation.deleted);
}

function getAnnotationTextKey(annotation) {
	return normalizeAnnotationText(annotation.annotationText);
}

function findMatchingAnnotationTextIndex(oldKey, newKeys) {
	if (!oldKey) {
		return -1;
	}

	let exactIndex = newKeys.findIndex(newKey => newKey == oldKey);
	if (exactIndex != -1) {
		return exactIndex;
	}

	if (oldKey.length < MIN_CONTAINED_ANNOTATION_TEXT_LENGTH) {
		return -1;
	}

	return newKeys.findIndex(newKey => {
		return newKey.length >= MIN_CONTAINED_ANNOTATION_TEXT_LENGTH
			&& (newKey.includes(oldKey) || oldKey.includes(newKey));
	});
}

function normalizeAnnotationText(text) {
	return getAnnotationPlainText(text)
		.replace(/\s+/g, ' ')
		.trim()
		.toLowerCase();
}

function getAnnotationPlainText(text) {
	if (!text) {
		return "";
	}
	return Zotero.Utilities.unescapeHTML(Zotero.Utilities.cleanTags(text))
		.replace(/\r\n?/g, '\n')
		.trim();
}

function getAnnotationSelector(annotation) {
	try {
		let position = JSON.parse(annotation.annotationPosition || '{}');
		return position && position.value || "";
	}
	catch (e) {
		return "";
	}
}

function compareAnnotations(a, b) {
	return Zotero.localeCompare(a.annotationSortIndex || '', b.annotationSortIndex || '')
		|| Zotero.localeCompare(a.key || '', b.key || '');
}

function escapeHTML(text) {
	return Zotero.Utilities.htmlSpecialChars(text);
}

async function trashOldAnnotations(oldAttachment) {
	if (!oldAttachment.isFileAttachment()) {
		return;
	}

	for (let annotation of oldAttachment.getAnnotations(true)) {
		if (!annotation.deleted) {
			annotation.deleted = true;
			await annotation.save({ skipEditCheck: true });
		}
	}
}

async function moveChildNotes(oldAttachment, newAttachment) {
	let noteIDs = oldAttachment.getNotes(true);
	let parentItemID = getAttachmentParentItemID(newAttachment, oldAttachment);
	for (let id of noteIDs) {
		let note = await Zotero.Items.getAsync(id);
		note.parentItemID = parentItemID;
		await note.save();
	}
}

function getAttachmentParentItemID(...attachments) {
	for (let attachment of attachments) {
		if (attachment && attachment.parentItemID) {
			return attachment.parentItemID;
		}
	}
	return false;
}

function isJurisLitSemanticSnapshotAttachment(attachment) {
	let doc = getSnapshotDocument(attachment);
	let body = doc && doc.body;
	return !!body && (
		body.classList.contains('juris-lit-semantic-snapshot')
		|| body.classList.contains('westlaw-snapshot')
	);
}

function parseURL(url) {
	if (!url || typeof url != 'string') {
		return false;
	}
	try {
		return new URL(url.trim());
	}
	catch (e) {
		return false;
	}
}
