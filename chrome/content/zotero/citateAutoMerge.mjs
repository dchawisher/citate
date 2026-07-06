import { Zotero } from "chrome://zotero/content/zotero.mjs";
import { mergeItems } from "chrome://zotero/content/mergeItems.mjs";
import {
	getDocumentKey,
	getDocumentKeyLikePattern
} from "chrome://zotero/content/citateDocumentKeys.mjs";

// Items carrying this tag are never auto-merged, in either direction
export const NO_AUTO_MERGE_TAG = 'no-auto-merge';

// Fields where an existing item's values survive an auto-merge when they
// differ from the incoming translation. Everything else adopts the fresh
// translator output, so translator improvements land on re-import; these
// fields carry the user's manual judgment (e.g. how far a case name can be
// truncated) and always win.
const PROTECTED_FIELDS = ['title', 'shortTitle'];

/**
 * Merge freshly translated items into existing items that represent the same
 * document (per the citateDocumentKeys registry). The existing item survives
 * — its ID is what citations, relations and collections point at — but it
 * adopts the new import's metadata (except PROTECTED_FIELDS) and, in
 * mergeItems(), the new import's dateAdded and snapshot, so the result looks
 * and sorts like the item that was just imported.
 *
 * Returns the input array with merged-away items replaced by their masters.
 */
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
	let key = getDocumentKey(item.getField('url'));
	if (!key) {
		return false;
	}

	if (item.hasTag(NO_AUTO_MERGE_TAG)) {
		return false;
	}

	let matches = (await findItemsByDocumentKey(item, key))
		.filter(match => !match.hasTag(NO_AUTO_MERGE_TAG));
	if (!matches.length) {
		return false;
	}

	let masterItem = matches[0];
	let otherItems = matches.slice(1);
	otherItems.push(item);

	adoptTranslatedMetadata(masterItem, item);

	Zotero.debug(
		`Citate: auto-merging translated item ${item.key} into ${masterItem.key} by ${key}`
	);
	await mergeItems(masterItem, otherItems);
	return masterItem;
}

function adoptTranslatedMetadata(masterItem, newItem) {
	let protectedValues = new Map();
	for (let field of PROTECTED_FIELDS) {
		protectedValues.set(field, masterItem.getField(field));
	}

	let json = newItem.toJSON();
	// Only item data: identity, children, organization and history stay the
	// master's (mergeItems() merges tags/collections and sets dateAdded)
	delete json.key;
	delete json.version;
	delete json.dateAdded;
	delete json.dateModified;
	delete json.tags;
	delete json.relations;
	delete json.deleted;
	// fromJSON() clears collections when the key is missing, so pass the
	// master's own memberships through
	json.collections = masterItem.getCollections();

	masterItem.fromJSON(json);

	for (let [field, value] of protectedValues) {
		if (value && value != masterItem.getField(field)) {
			masterItem.setField(field, value);
		}
	}
}

async function findItemsByDocumentKey(item, key) {
	let likePattern = getDocumentKeyLikePattern(key);
	if (!likePattern) {
		return [];
	}

	let urlFieldID = Zotero.ItemFields.getID('url');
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
			likePattern
		],
		{ debug: false }
	);

	let ids = rows
		.filter(row => getDocumentKey(row.url) == key)
		.map(row => row.itemID);
	return ids.length ? Zotero.Items.getAsync(ids) : [];
}
