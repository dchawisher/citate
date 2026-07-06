/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 Corporation for Digital Scholarship
					 Vienna, Virginia, USA
					 https://www.zotero.org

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

import { Zotero } from "chrome://zotero/content/zotero.mjs";
import { CitateSemanticSnapshot } from "chrome://zotero/content/citateSemanticSnapshot.mjs";

const READING_DOCUMENT_SETTING = 'citateReadingDocument';
const SEMANTIC_SNAPSHOT_SETTING = 'citateSemanticSnapshot';
// The <body> class marker appears near the top of the file; reading the head
// is enough to classify a snapshot during lazy migration of old attachments
const SEMANTIC_SNIFF_MAX_BYTES = 262144;

// parentItemID -> readingItemID, or null when resolution found nothing.
// Keeps item selection from re-querying the DB on every render.
const _readingDocumentCache = new Map();
// snapshot attachment itemID -> boolean
const _semanticVerdictCache = new Map();

let _notifierID = null;

function _ensureObserver() {
	if (_notifierID || !Zotero.Notifier) {
		return;
	}
	_notifierID = Zotero.Notifier.registerObserver({
		notify(event, type, ids, extraData) {
			if (type != 'item') {
				return;
			}
			for (let id of ids) {
				_semanticVerdictCache.delete(id);
				// The id may be a cached parent...
				_readingDocumentCache.delete(id);
				// ...the parent of an added/modified child...
				let parentID = Zotero.Items.get(id)?.parentID;
				if (parentID) {
					_readingDocumentCache.delete(parentID);
				}
				// ...or a deleted item that some parent resolved to
				for (let [cachedParentID, readingItemID] of _readingDocumentCache) {
					if (readingItemID === id) {
						_readingDocumentCache.delete(cachedParentID);
					}
				}
			}
			if (event == 'delete') {
				_cleanUpSettingsRows(ids, extraData);
			}
		}
	}, ['item'], 'citateReadingDocuments');
}

// Register eagerly: consumers (ItemDetails) register their own item observers
// after importing this module, and cache invalidation must run before their
// notify handlers re-read the cache. The lazy _ensureObserver() calls below
// are a fallback for the rare case where Zotero.Notifier isn't up yet.
_ensureObserver();

// Erased items report their libraryID/key via extraData; drop their persisted
// reading-document choice and semantic verdict so the settings table doesn't
// accumulate orphaned rows
async function _cleanUpSettingsRows(ids, extraData) {
	try {
		let keys = ids
			.map(id => extraData?.[id])
			.filter(data => data?.libraryID && data?.key)
			.map(data => `${data.libraryID}/${data.key}`);
		if (!keys.length) {
			return;
		}
		let placeholders = keys.map(() => '?').join(',');
		await Zotero.DB.queryAsync(
			`DELETE FROM settings WHERE setting IN (?, ?) AND key IN (${placeholders})`,
			[READING_DOCUMENT_SETTING, SEMANTIC_SNAPSHOT_SETTING, ...keys]
		);
	}
	catch (e) {
		Zotero.logError(e);
	}
}

function _getSettingKey(item) {
	return `${item.libraryID}/${item.key}`;
}

function _isDebugSnapshot(attachment) {
	return Zotero.Attachments.isCitateRawHTMLDebugAttachment?.(attachment);
}

async function _sniffSemanticSnapshot(attachment) {
	let path = await attachment.getFilePathAsync();
	if (!path) {
		throw new Error(`No file for attachment ${attachment.libraryKey}`);
	}
	let html = await Zotero.File.getContentsAsync(
		path, attachment.attachmentCharset || 'utf-8', SEMANTIC_SNIFF_MAX_BYTES
	);
	return CitateSemanticSnapshot.isSemanticSnapshotHTML(html);
}

export const CitateReadingDocuments = {
	/**
	 * Whether an item can serve as the reading document of the given parent:
	 * a non-trashed child note, snapshot attachment, or PDF attachment
	 */
	isValidForParent(parentItem, item) {
		return !!(item
			&& parentItem
			&& !item.deleted
			&& item.parentID == parentItem.id
			&& (item.isNote?.() || item.isSnapshotAttachment?.() || item.isPDFAttachment?.()));
	},

	/**
	 * Resolve the reading document for an item: the explicitly chosen document
	 * if one was persisted and is still valid, otherwise the first PDF,
	 * otherwise the best snapshot (semantic before generic), otherwise a lone
	 * child note. Results are cached and invalidated by item notifications.
	 *
	 * @param {Zotero.Item} parentItem
	 * @return {Promise<Zotero.Item|null>}
	 */
	async getReadingDocument(parentItem) {
		_ensureObserver();
		if (!parentItem?.isRegularItem() || parentItem.isFeedItem) {
			return null;
		}
		if (_readingDocumentCache.has(parentItem.id)) {
			let cachedID = _readingDocumentCache.get(parentItem.id);
			if (cachedID === null) {
				return null;
			}
			let cachedItem = Zotero.Items.get(cachedID);
			if (this.isValidForParent(parentItem, cachedItem)) {
				return cachedItem;
			}
			_readingDocumentCache.delete(parentItem.id);
		}
		let item = await this._resolve(parentItem);
		_readingDocumentCache.set(parentItem.id, item ? item.id : null);
		return item;
	},

	/**
	 * Persist an explicit reading-document choice for a parent item
	 */
	async setReadingDocument(parentItem, readingItem) {
		_ensureObserver();
		if (!this.isValidForParent(parentItem, readingItem)) {
			return false;
		}
		let type;
		if (readingItem.isNote()) {
			type = 'note';
		}
		else if (readingItem.isSnapshotAttachment()) {
			type = 'snapshot';
		}
		else {
			type = 'pdf';
		}
		await Zotero.DB.queryAsync(
			"REPLACE INTO settings (setting, key, value) VALUES (?, ?, ?)",
			[
				READING_DOCUMENT_SETTING,
				_getSettingKey(parentItem),
				JSON.stringify({ type, key: readingItem.key })
			]
		);
		_readingDocumentCache.set(parentItem.id, readingItem.id);
		return true;
	},

	/**
	 * Whether a snapshot attachment is a Citate semantic snapshot. The verdict
	 * is stamped at import time; attachments from before stamping existed are
	 * classified once by reading the file head and the verdict is persisted,
	 * so each attachment is sniffed at most once for its lifetime.
	 */
	async isSemanticSnapshot(attachment) {
		if (!attachment?.isSnapshotAttachment?.()) {
			return false;
		}
		_ensureObserver();
		if (_semanticVerdictCache.has(attachment.id)) {
			return _semanticVerdictCache.get(attachment.id);
		}
		let value = await Zotero.DB.valueQueryAsync(
			"SELECT value FROM settings WHERE setting=? AND key=?",
			[SEMANTIC_SNAPSHOT_SETTING, _getSettingKey(attachment)]
		);
		if (value === '0' || value === '1') {
			let verdict = value === '1';
			_semanticVerdictCache.set(attachment.id, verdict);
			return verdict;
		}
		// Lazy migration for attachments saved before verdicts were stamped
		let verdict;
		try {
			verdict = await _sniffSemanticSnapshot(attachment);
		}
		catch (e) {
			// Missing/unreadable file (e.g. not yet downloaded): don't persist
			// a verdict, so a later attempt can classify it correctly
			Zotero.debug(`Unable to classify Citate snapshot attachment ${attachment.id}: ${e}`, 2);
			return false;
		}
		await this.stampSemanticSnapshot(attachment, verdict);
		return verdict;
	},

	/**
	 * Record whether a snapshot attachment is a semantic snapshot. Called at
	 * import time, when the content is already in hand.
	 */
	async stampSemanticSnapshot(attachment, isSemantic) {
		if (!attachment?.key) {
			return;
		}
		await Zotero.DB.queryAsync(
			"REPLACE INTO settings (setting, key, value) VALUES (?, ?, ?)",
			[SEMANTIC_SNAPSHOT_SETTING, _getSettingKey(attachment), isSemantic ? '1' : '0']
		);
		_semanticVerdictCache.set(attachment.id, !!isSemantic);
	},

	async _resolve(parentItem) {
		let persisted = await this._getPersistedChoice(parentItem);
		if (persisted) {
			return persisted;
		}

		let attachments = Zotero.Items.get(parentItem.getAttachments(true))
			.filter(attachment => this.isValidForParent(parentItem, attachment)
				&& !_isDebugSnapshot(attachment));

		let pdf = attachments.find(attachment => attachment.isPDFAttachment());
		if (pdf) {
			return pdf;
		}

		let snapshots = attachments.filter(attachment => attachment.isSnapshotAttachment());
		if (snapshots.length) {
			for (let snapshot of snapshots) {
				if (await this.isSemanticSnapshot(snapshot)) {
					return snapshot;
				}
			}
			return snapshots[0];
		}

		let noteIDs = parentItem.getNotes();
		if (noteIDs.length == 1) {
			let note = Zotero.Items.get(noteIDs[0]);
			if (this.isValidForParent(parentItem, note)) {
				return note;
			}
		}
		return null;
	},

	async _getPersistedChoice(parentItem) {
		let value = await Zotero.DB.valueQueryAsync(
			"SELECT value FROM settings WHERE setting=? AND key=?",
			[READING_DOCUMENT_SETTING, _getSettingKey(parentItem)]
		);
		if (!value) {
			return null;
		}
		let data;
		try {
			data = JSON.parse(value);
		}
		catch (e) {
			Zotero.logError(e);
			return null;
		}
		if (!data?.key || !['note', 'snapshot', 'pdf'].includes(data.type)) {
			return null;
		}
		let item = Zotero.Items.getByLibraryAndKey(parentItem.libraryID, data.key);
		if (!this.isValidForParent(parentItem, item)) {
			await this._clearPersistedChoice(parentItem);
			return null;
		}
		if ((data.type == 'note' && item.isNote())
				|| (data.type == 'snapshot' && item.isSnapshotAttachment())
				|| (data.type == 'pdf' && item.isPDFAttachment())) {
			return item;
		}
		await this._clearPersistedChoice(parentItem);
		return null;
	},

	// Lazy cleanup: a persisted choice that no longer resolves is dead weight
	async _clearPersistedChoice(parentItem) {
		try {
			await Zotero.DB.queryAsync(
				"DELETE FROM settings WHERE setting=? AND key=?",
				[READING_DOCUMENT_SETTING, _getSettingKey(parentItem)]
			);
		}
		catch (e) {
			Zotero.logError(e);
		}
	}
};
