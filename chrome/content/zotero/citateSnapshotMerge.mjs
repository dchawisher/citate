import { Zotero } from "chrome://zotero/content/zotero.mjs";
import { getDocumentKey } from "chrome://zotero/content/citateDocumentKeys.mjs";
import { CitateReadingDocuments } from "chrome://zotero/content/citateReadingDocuments.mjs";

const MIN_CONTAINED_ANNOTATION_TEXT_LENGTH = 20;

export function isCitateDebugAttachment(attachment) {
	return /^\[citate debug\]/i.test(attachment.getField('title') || '');
}

export async function setCitateReadingDocument(parentItem, readingItem) {
	if (!readingItem?.isSnapshotAttachment?.()) {
		return;
	}
	await CitateReadingDocuments.setReadingDocument(parentItem, readingItem);
}

export async function hasMatchingSnapshot(parentItemID, url) {
	let key = getDocumentKey(url);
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
			&& getDocumentKey(attachment.getField('url')) == key;
	});
}

/**
 * When a new snapshot of a registry-known document lands on an item, retire
 * the item's older snapshots of the same document: archive annotations that
 * don't carry over, move child notes, and trash the old snapshots (still
 * parented to the item, so restoring from the trash puts them back on it).
 */
export async function replaceMatchingSnapshots(parentItemID, newAttachment) {
	let key = getDocumentKey(newAttachment && newAttachment.getField('url'));
	if (!key
		|| !parentItemID
		|| !newAttachment
		|| newAttachment.deleted
		|| isCitateDebugAttachment(newAttachment)) {
		return false;
	}

	let parentItem = await Zotero.Items.getAsync(parentItemID);
	if (!parentItem || parentItem.deleted) {
		return false;
	}

	await setCitateReadingDocument(parentItem, newAttachment);

	let attachments = (await Zotero.Items.getAsync(parentItem.getAttachments(true)))
		.filter(attachment => {
			return attachment
				&& attachment.id != newAttachment.id
				&& !attachment.deleted
				&& attachment.isWebAttachment()
				&& !isCitateDebugAttachment(attachment)
				&& getDocumentKey(attachment.getField('url')) == key;
		});
	if (!attachments.length) {
		return false;
	}

	await Zotero.DB.executeTransaction(async function () {
		for (let oldAttachment of attachments) {
			await supersedeAttachment(oldAttachment, newAttachment);
		}
	});
	return true;
}

/**
 * Retire loser in favor of winner: archive the loser's annotations that have
 * no equivalent on the winner, trash its annotations, move its child notes to
 * the winner's parent, trash it, and record a replaced-item relation on the
 * winner. The loser keeps (or is given) the winner's parent so a trash
 * restore puts it back on the surviving item.
 *
 * Requires a transaction.
 */
export async function supersedeAttachment(loser, winner) {
	Zotero.DB.requireTransaction();

	await moveSnapshotChildren(loser, winner);

	let parentItemID = getAttachmentParentItemID(winner, loser);
	if (parentItemID && loser.parentItemID != parentItemID) {
		loser.parentItemID = parentItemID;
	}
	loser.deleted = true;
	await loser.save();

	winner.addRelation(
		Zotero.Relations.replacedItemPredicate,
		Zotero.URI.getItemURI(loser)
	);
	await winner.save();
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

function getNodePath(node) {
	let path = [];
	let current = node;
	while (current && current.parentNode) {
		let index = Array.prototype.indexOf.call(current.parentNode.childNodes, current);
		path.unshift(index);
		current = current.parentNode;
	}
	return path.join('/');
}

function serializeRemovedAnnotationParagraph(paragraph, annotationColors) {
	let clone = paragraph.cloneNode(true);
	for (let node of [clone, ...clone.querySelectorAll('*')]) {
		let selector = node.id ? `#${node.id}` : "";
		if (selector && annotationColors.has(selector)) {
			node.removeAttribute('id');
			node.removeAttribute('data-citate-annotation');
			node.removeAttribute('class');
			node.setAttribute('style', `background-color: ${annotationColors.get(selector)}`);
		}
		else {
			node.removeAttribute('id');
			node.removeAttribute('class');
			node.removeAttribute('style');
			node.removeAttribute('data-citate-annotation');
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

export function getAttachmentParentItemID(...attachments) {
	for (let attachment of attachments) {
		if (attachment && attachment.parentItemID) {
			return attachment.parentItemID;
		}
	}
	return false;
}
