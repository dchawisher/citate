#!/usr/bin/env node

import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const defaultConnectorDir = path.join(
	repoRoot,
	'translators',
	'.ci',
	'pull-request-check',
	'connectors',
	'build',
	'manifestv3'
);

const args = process.argv.slice(2);
let connectorDir = defaultConnectorDir;
for (let i = 0; i < args.length; i++) {
	if (args[i] === '--connector-dir') {
		connectorDir = path.resolve(args[++i]);
	}
	else if (args[i] === '-h' || args[i] === '--help') {
		console.log('Usage: node scripts/patch-westlaw-snapshot-connector.mjs [--connector-dir <path>]');
		process.exit(0);
	}
	else {
		console.error(`Unknown option: ${args[i]}`);
		process.exit(2);
	}
}

const manifestPath = path.join(connectorDir, 'manifest.json');
const connectorPath = path.join(connectorDir, 'connector.js');
const itemSaverPath = path.join(connectorDir, 'itemSaver.js');
const itemSaverBackgroundPath = path.join(connectorDir, 'itemSaver_background.js');
const pageSavingPath = path.join(connectorDir, 'inject', 'pageSaving.js');
const contentScriptName = 'juris-lit-westlaw-snapshot.js';
const contentScriptPath = path.join(connectorDir, contentScriptName);

if (!existsSync(manifestPath)) {
	console.error(`Connector manifest not found: ${manifestPath}`);
	console.error('Build the dev connector first with ./scripts/start-translator-dev-server.sh --build-connector');
	process.exit(1);
}

const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
manifest.content_scripts ||= [];
manifest.name = 'Juris-Lit Connector';
manifest.short_name = 'Juris-Lit';
manifest.description = 'Development connector for Juris-Lit translators';
manifest.homepage_url = 'https://github.com/dchawisher/juris-lit';
manifest.version_name = `${manifest.version} Juris-Lit dev`;
delete manifest.key;

if (manifest.action) {
	manifest.action.default_title = 'Save to Juris-Lit';
}
if (manifest.browser_action) {
	manifest.browser_action.default_title = 'Save to Juris-Lit';
}

const matches = [
	'https://*.westlaw.com/*',
	'https://*.westlawnext.com/*',
	'file:///*'
];

let entry = manifest.content_scripts.find(script =>
	Array.isArray(script.js) && script.js.includes(contentScriptName)
);

if (!entry) {
	entry = {
		matches,
		js: [contentScriptName],
		run_at: 'document_idle'
	};
	manifest.content_scripts.push(entry);
}
else {
	entry.matches = Array.from(new Set([...(entry.matches || []), ...matches]));
	entry.run_at ||= 'document_idle';
}

await mkdir(connectorDir, { recursive: true });
await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
await writeFile(contentScriptPath, contentScriptSource(), 'utf8');
await patchConnector();
await patchItemSaver();
await patchItemSaverBackground();
await patchPageSaving();

console.log(`Patched dev connector with Juris-Lit HTML debugging helpers: ${contentScriptPath}`);

async function patchConnector() {
	if (!existsSync(connectorPath)) {
		console.warn(`Connector core not found, skipping Juris-Lit dev capability patch: ${connectorPath}`);
		return;
	}

	let source = await readFile(connectorPath, 'utf8');
	let patched = replaceOnce(
		source,
		`			'canUserAddNote'`,
		`			'canUserAddNote',
			'jurisLitRawHTMLAttachments'`
	);

	if (patched !== source) {
		await writeFile(connectorPath, patched, 'utf8');
		console.log(`Patched dev connector to read Juris-Lit dev capabilities: ${connectorPath}`);
	}
}

async function patchItemSaver() {
	if (!existsSync(itemSaverPath)) {
		console.warn(`Connector item saver not found, skipping snapshotContent patch: ${itemSaverPath}`);
		return;
	}

	let source = await readFile(itemSaverPath, 'utf8');
	let patched = source;
	const rawHTMLAttachmentMethod = `	async _saveJurisLitRawHTMLAttachments(attachmentCallback) {
		for (let item of this._items) {
			await ItemSaver.saveJurisLitRawHTMLAttachmentToZotero(
				item.id,
				this._sessionID,
				this._jurisLitRawHTMLContent,
				attachmentCallback
			);
		}
	},`;
	const oldRawHTMLAttachmentMethod = `	async _saveJurisLitRawHTMLAttachments(attachmentCallback) {
		if (this._itemType === 'multiple') return;
		for (let item of this._items) {
			await ItemSaver.saveJurisLitRawHTMLAttachmentToZotero(
				item.id,
				this._sessionID,
				this._jurisLitRawHTMLContent,
				attachmentCallback
			);
		}
	},`;
	const rawHTMLStaticMethods = `ItemSaver.buildJurisLitRawHTMLContent = function(doc = document) {
	if (!doc.documentElement || !/html/i.test(doc.contentType || '')) return '';
	let doctype = doc.doctype ? new XMLSerializer().serializeToString(doc.doctype) + '\\n' : '';
	return doctype + doc.documentElement.outerHTML;
};

ItemSaver._jurisLitRawHTMLFilename = function() {
	let timestamp = new Date().toISOString()
		.replace(/\\.\\d{3}Z$/, 'Z')
		.replace(/[:]/g, '')
		.replace('T', '-');
	return JURIS_LIT_RAW_HTML_ATTACHMENT_FILENAME_PREFIX + timestamp + '.html';
};

ItemSaver._encodeJurisLitRawHTML = function(rawHTMLContent) {
	return Zotero.Utilities.Connector.arrayBufferToBase64(
		new TextEncoder().encode(rawHTMLContent).buffer
	);
};

ItemSaver.saveJurisLitRawHTMLAttachmentToZotero = async function(parentItemID, sessionID, rawHTMLContent, attachmentCallback = () => 0) {
	if (!rawHTMLContent || !await Zotero.Connector.getPref('jurisLitRawHTMLAttachments')) return;
	let attachment = {
		id: Zotero.Utilities.randomString(8),
		parentItem: parentItemID,
		title: JURIS_LIT_RAW_HTML_ATTACHMENT_TITLE,
		url: document.location.href,
		mimeType: 'text/html',
		data: this._encodeJurisLitRawHTML(rawHTMLContent),
		filename: this._jurisLitRawHTMLFilename(),
		jurisLitRawHTML: true
	};
	let debugContext = {
		sessionID,
		parentItemID,
		filename: attachment.filename,
		rawHTMLLength: rawHTMLContent.length,
		rawHTMLBytes: new TextEncoder().encode(rawHTMLContent).byteLength,
		url: attachment.url
	};
	try {
		Zotero.debug('[Juris-Lit Raw HTML] saveAttachment upload starting: ' + JSON.stringify(debugContext), 1);
		attachmentCallback(attachment, 0);
		await Zotero.ItemSaver.saveAttachmentToZotero(attachment, sessionID);
		Zotero.debug('[Juris-Lit Raw HTML] saveAttachment upload succeeded: ' + JSON.stringify(debugContext), 1);
		attachmentCallback(attachment, 100);
	}
	catch (e) {
		let status = e && typeof e.status !== 'undefined' ? e.status : null;
		let value = e && typeof e.value !== 'undefined' ? e.value : null;
		let message = e && e.message ? e.message : String(e);
		let details = '[Juris-Lit Raw HTML] saveAttachment upload failed: '
			+ JSON.stringify({ ...debugContext, status, value, message });
		Zotero.debug(details, 1);
		Zotero.logError(e);
		attachmentCallback(attachment, false, details);
	}
};`;
	const oldRawHTMLStaticMethods = `ItemSaver.buildJurisLitRawHTMLContent = function(doc = document) {
	if (!doc.documentElement || !/html/i.test(doc.contentType || '')) return '';
	let doctype = doc.doctype ? new XMLSerializer().serializeToString(doc.doctype) + '\\n' : '';
	return doctype + doc.documentElement.outerHTML;
};

ItemSaver._jurisLitRawHTMLFilename = function() {
	let timestamp = new Date().toISOString()
		.replace(/\\.\\d{3}Z$/, 'Z')
		.replace(/[:]/g, '')
		.replace('T', '-');
	return JURIS_LIT_RAW_HTML_ATTACHMENT_FILENAME_PREFIX + timestamp + '.html';
};

ItemSaver._encodeJurisLitRawHTML = function(rawHTMLContent) {
	return Zotero.Utilities.Connector.arrayBufferToBase64(
		new TextEncoder().encode(rawHTMLContent).buffer
	);
};

ItemSaver.saveJurisLitRawHTMLAttachmentToZotero = async function(parentItemID, sessionID, rawHTMLContent, attachmentCallback = () => 0) {
	if (!rawHTMLContent || !await Zotero.Connector.getPref('jurisLitRawHTMLAttachments')) return;
	let attachment = {
		id: Zotero.Utilities.randomString(8),
		parentItem: parentItemID,
		title: JURIS_LIT_RAW_HTML_ATTACHMENT_TITLE,
		url: document.location.href,
		mimeType: 'text/html',
		data: this._encodeJurisLitRawHTML(rawHTMLContent),
		filename: this._jurisLitRawHTMLFilename(),
		jurisLitRawHTML: true
	};
	try {
		attachmentCallback(attachment, 0);
		await Zotero.ItemSaver.saveAttachmentToZotero(attachment, sessionID);
		attachmentCallback(attachment, 100);
	}
	catch (e) {
		Zotero.logError(e);
		attachmentCallback(attachment, false, e);
	}
};`;

	patched = patched.replace(oldRawHTMLAttachmentMethod, rawHTMLAttachmentMethod);
	patched = collapseRepeatedBlock(patched, rawHTMLAttachmentMethod);
	patched = patched.replace(oldRawHTMLStaticMethods, rawHTMLStaticMethods);
	patched = patched
		.replaceAll("Zotero.warn('[Juris-Lit Raw HTML] saveAttachment upload starting: ' + JSON.stringify(debugContext));", "Zotero.debug('[Juris-Lit Raw HTML] saveAttachment upload starting: ' + JSON.stringify(debugContext), 1);")
		.replaceAll("Zotero.warn('[Juris-Lit Raw HTML] saveAttachment upload succeeded: ' + JSON.stringify(debugContext));", "Zotero.debug('[Juris-Lit Raw HTML] saveAttachment upload succeeded: ' + JSON.stringify(debugContext), 1);")
		.replaceAll("Zotero.warn(details);", "Zotero.debug(details, 1);");
	patched = patched.replace(
		/ItemSaver\.buildJurisLitRawHTMLContent = function\(doc = document\) \{[\s\S]*?\n\};\n\n\/\*\*\n \* Fetches an attachment in Safari content script\./,
		`${rawHTMLStaticMethods}

/**
 * Fetches an attachment in Safari content script.`
	);
	patched = collapseRepeatedBlock(patched, rawHTMLStaticMethods);

	patched = replaceOnce(
		patched,
		`const PRIMARY_ATTACHMENT_TYPES = new Set([
	'application/pdf',
	'application/epub+zip',
]);`,
		`const PRIMARY_ATTACHMENT_TYPES = new Set([
	'application/pdf',
	'application/epub+zip',
]);

const JURIS_LIT_RAW_HTML_ATTACHMENT_TITLE = '[Juris-Lit Debug] Raw Page HTML';
const JURIS_LIT_RAW_HTML_ATTACHMENT_FILENAME_PREFIX = 'juris-lit-raw-page-html-';`
	);

	patched = replaceOnce(
		patched,
		`		this._items = items;
		var payload = {
			sessionID: this._sessionID,
			uri: this._baseURI,
		};`,
		`		this._items = items;
		this._jurisLitRawHTMLContent = ItemSaver.buildJurisLitRawHTMLContent();
		var payload = {
			sessionID: this._sessionID,
			uri: this._baseURI,
		};`
	);

	patched = replaceOnce(
		patched,
		`					if (!zoteroSupportsAttachmentUpload) {
						payload.singleFile = true;
						attachment.singleFile = true;
					}`,
		`					let hasTranslatorSnapshotContent = !!attachment.snapshotContent;
					if (!zoteroSupportsAttachmentUpload && !hasTranslatorSnapshotContent) {
						payload.singleFile = true;
						attachment.singleFile = true;
					}`
	);

	patched = replaceOnce(
		patched,
		`					// If Zotero doesn't support attachment upload then we need to pass the snapshot
					// as an attachment to Zotero via saveItems endpoint.
					return !zoteroSupportsAttachmentUpload;`,
		`					// If Zotero doesn't support attachment upload then we need to pass ordinary
					// snapshots as attachments to Zotero via saveItems endpoint. Translator-provided
					// HTML is already the finished snapshot, so keep it for saveSingleFile below.
					return !zoteroSupportsAttachmentUpload && !hasTranslatorSnapshotContent;`
	);

	patched = replaceOnce(
		patched,
		`			let data = { items: this._items, sessionID: this._sessionID };
			data.snapshotContent = await Zotero.SingleFile.retrievePageData();
			data.url = this._items[0].url || document.location.href;
			data.title = this._snapshotAttachment.title;`,
		`			let data = { items: this._items, sessionID: this._sessionID };
			data.snapshotContent = this._snapshotAttachment.snapshotContent
				|| await Zotero.SingleFile.retrievePageData();
			data.url = this._snapshotAttachment.url || this._items[0].url || document.location.href;
			data.title = this._snapshotAttachment.title;`
	);

	patched = replaceOnce(
		patched,
		`		if (this._singleFile) {
			promises.push(this._executeSingleFile(attachmentCallback));
		}
		await Promise.all(promises);
	},`,
		`		if (this._singleFile) {
			promises.push(this._executeSingleFile(attachmentCallback));
		}
		await Promise.all(promises);
		await this._saveJurisLitRawHTMLAttachments(attachmentCallback);
	},`
	);

	patched = replaceOnce(
		patched,
		`	async _saveAttachmentsToZotero(attachmentCallback) {
		const shouldAttemptToDownloadOAAttachments = await Zotero.Connector.getPref('downloadAssociatedFiles')`,
		`${rawHTMLAttachmentMethod}

	async _saveAttachmentsToZotero(attachmentCallback) {
		const shouldAttemptToDownloadOAAttachments = await Zotero.Connector.getPref('downloadAssociatedFiles')`
	);

	if (!patched.includes(rawHTMLStaticMethods)) {
		patched = patched.replace(
			/\/\*\*\n \* Fetches an attachment in Safari content script\.\n \* ?\n \* Background page xhr on Safari doesn't send user's cookies, so we try to\n \* fetch the attachment in the content script\.\n \* @param \{Object\} attachment\n \*\//,
			`${rawHTMLStaticMethods}

/**
 * Fetches an attachment in Safari content script.
 *
 * Background page xhr on Safari doesn't send user's cookies, so we try to
 * fetch the attachment in the content script.
 * @param {Object} attachment
 */`
		);
		if (!patched.includes(rawHTMLStaticMethods)) {
			throw new Error('Unable to patch connector itemSaver.js; Safari attachment helper anchor not found');
		}
	}

	patched = replaceOnce(
		patched,
		`				attachment.filename = baseName+".html";
				attachment.data = await Zotero.SingleFile.retrievePageData();`,
		`				attachment.filename = baseName+".html";
				attachment.data = attachment.snapshotContent || await Zotero.SingleFile.retrievePageData();`
	);

	if (patched !== source) {
		await writeFile(itemSaverPath, patched, 'utf8');
		console.log(`Patched dev connector to preserve translator snapshotContent: ${itemSaverPath}`);
	}
}

async function patchItemSaverBackground() {
	if (!existsSync(itemSaverBackgroundPath)) {
		console.warn(`Connector background item saver not found, skipping raw HTML metadata patch: ${itemSaverBackgroundPath}`);
		return;
	}

	let source = await readFile(itemSaverBackgroundPath, 'utf8');
	let patched = replaceOnce(
		source,
		`		parentItemID: attachment.parentItem,
		title: this._rfc2047Encode(attachment.title),
	});`,
		`		parentItemID: attachment.parentItem,
		title: this._rfc2047Encode(attachment.title),
		filename: attachment.filename,
		jurisLitRawHTML: !!attachment.jurisLitRawHTML,
	});`
	);
	patched = replaceOnce(
		patched,
		`	return Zotero.Connector.callMethod({
		method: "saveAttachment",
		headers: {
			"Content-Type": \`\${attachment.mimeType}\`,
			"X-Metadata": metadata
		},
		queryString: \`sessionID=\${sessionID}\`
	}, arrayBuffer);`,
		`	let options = {
		method: "saveAttachment",
		headers: {
			"Content-Type": \`\${attachment.mimeType}\`,
			"X-Metadata": metadata
		},
		queryString: \`sessionID=\${sessionID}\`
	};
	if (attachment.jurisLitRawHTML) {
		options.timeout = 60e3;
	}
	return Zotero.Connector.callMethod(options, arrayBuffer);`
	);

	if (patched !== source) {
		await writeFile(itemSaverBackgroundPath, patched, 'utf8');
		console.log(`Patched dev connector to mark raw HTML uploads: ${itemSaverBackgroundPath}`);
	}
}

async function patchPageSaving() {
	if (!existsSync(pageSavingPath)) {
		console.warn(`Connector page saving script not found, skipping raw HTML webpage patch: ${pageSavingPath}`);
		return;
	}

	let source = await readFile(pageSavingPath, 'utf8');
	let patched = source;
	patched = replaceOnce(
		patched,
		`	async _saveAsWebpage({ title, saveSnapshot } = {}) {
		const supportsAttachmentUpload = await Zotero.Connector.getPref('supportsAttachmentUpload');
		const sessionID = this.sessionDetails.id;`,
		`	async _saveAsWebpage({ title, saveSnapshot } = {}) {
		const rawHTMLContent = Zotero.ItemSaver.buildJurisLitRawHTMLContent();
		const supportsAttachmentUpload = await Zotero.Connector.getPref('supportsAttachmentUpload');
		const sessionID = this.sessionDetails.id;`
	);
	patched = replaceOnce(
		patched,
		`			if (saveSnapshot) {
				await this._saveSingleFile(items[0], data);
			}

			Zotero.Messaging.sendMessage("progressWindow.done", [true]);`,
		`			if (saveSnapshot) {
				await this._saveSingleFile(items[0], data);
			}
			await Zotero.ItemSaver.saveJurisLitRawHTMLAttachmentToZotero(
				data.url,
				sessionID,
				rawHTMLContent,
				PageSaving._onAttachmentProgress
			);

			Zotero.Messaging.sendMessage("progressWindow.done", [true]);`
	);

	if (patched !== source) {
		await writeFile(pageSavingPath, patched, 'utf8');
		console.log(`Patched dev connector to save raw HTML for webpage saves: ${pageSavingPath}`);
	}
}

function replaceOnce(source, needle, replacement) {
	if (source.includes(replacement)) {
		return source;
	}
	if (!source.includes(needle)) {
		throw new Error(`Unable to patch connector file; expected text not found near: ${needle.slice(0, 80)}`);
	}
	return source.replace(needle, replacement);
}

function collapseRepeatedBlock(source, block) {
	return source.replace(new RegExp(`${escapeRegExp(block)}\\s*${escapeRegExp(block)}`, 'g'), block);
}

function escapeRegExp(string) {
	return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function contentScriptSource() {
	return String.raw`(() => {
	const BUTTON_ID = 'juris-lit-westlaw-html-snapshot';

	function isWestlawLikePage() {
		return /westlaw/i.test(location.href)
			|| /westlaw/i.test(document.title)
			|| !!document.querySelector('#co_document, [id^="co_document_metaInfo"], #co_docHeaderTitleLine');
	}

	function cleanFilenamePart(text) {
		return (text || 'document')
			.replace(/\s+/g, ' ')
			.trim()
			.slice(0, 80)
			.replace(/[^a-z0-9._-]+/gi, '-')
			.replace(/^-+|-+$/g, '')
			.toLowerCase() || 'document';
	}

	function documentSlug() {
		let metadata = document.querySelector('[id^="co_document_metaInfo"]');
		if (metadata && metadata.value) {
			try {
				let parsed = JSON.parse(metadata.value.replace(/\\"/g, '"'));
				let guid = parsed.docGuid || parsed.DocGuid || parsed.documentGuid || parsed.DocumentGuid;
				if (guid) return cleanFilenamePart(guid);
			}
			catch (e) {}
		}

		let title = document.querySelector('#co_docHeaderTitleLine, .co_title')?.textContent
			|| document.title
			|| 'westlaw-document';
		return cleanFilenamePart(title);
	}

	function snapshotFilename() {
		let timestamp = new Date().toISOString()
			.replace(/\.\d{3}Z$/, 'Z')
			.replace(/[:]/g, '')
			.replace('T', '-');
		return 'westlaw-' + timestamp + '-' + documentSlug() + '.html';
	}

	function renderedHTML() {
		return '<!doctype html>\n'
			+ '<!-- Captured for local Juris-Lit translator debugging. Do not commit raw Westlaw HTML. -->\n'
			+ '<!-- Source URL: ' + location.href.replace(/-->/g, '-- >') + ' -->\n'
			+ '<!-- Captured at: ' + new Date().toISOString() + ' -->\n'
			+ document.documentElement.outerHTML;
	}

	function saveSnapshot(button) {
		let blobURL = URL.createObjectURL(new Blob([renderedHTML()], { type: 'text/html' }));
		let link = document.createElement('a');
		link.href = blobURL;
		link.download = snapshotFilename();
		link.style.display = 'none';
		document.documentElement.appendChild(link);
		link.click();
		link.remove();
		setTimeout(() => URL.revokeObjectURL(blobURL), 30_000);

		let originalText = button.textContent;
		button.textContent = 'Saved Westlaw HTML';
		setTimeout(() => {
			button.textContent = originalText;
		}, 1800);
	}

	function addButton() {
		if (!isWestlawLikePage() || document.getElementById(BUTTON_ID)) return;

		let button = document.createElement('button');
		button.id = BUTTON_ID;
		button.type = 'button';
		button.textContent = 'Save Westlaw HTML';
		button.title = 'Download rendered HTML for local Juris-Lit translator debugging';
		button.style.cssText = [
			'position: fixed',
			'z-index: 2147483647',
			'right: 12px',
			'bottom: 12px',
			'padding: 8px 10px',
			'border: 1px solid #14532d',
			'border-radius: 4px',
			'background: #166534',
			'color: white',
			'font: 12px/1.2 system-ui, -apple-system, Segoe UI, sans-serif',
			'box-shadow: 0 2px 10px rgba(0, 0, 0, .25)',
			'cursor: pointer'
		].join(';');
		button.addEventListener('click', () => saveSnapshot(button));
		document.documentElement.appendChild(button);
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', addButton, { once: true });
	}
	else {
		addButton();
	}
})();` + '\n';
}
