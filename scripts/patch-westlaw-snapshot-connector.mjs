#!/usr/bin/env node

import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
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
const zoteroConfigPath = path.join(connectorDir, 'zotero_config.js');
const itemSaverPath = path.join(connectorDir, 'itemSaver.js');
const itemSaverBackgroundPath = path.join(connectorDir, 'itemSaver_background.js');
const pageSavingPath = path.join(connectorDir, 'inject', 'pageSaving.js');
const connectorSchemaPath = path.join(connectorDir, 'utilities', 'resource', 'zoteroTypeSchemaData.js');
const connectorIconSourceDir = path.join(scriptDir, 'assets', 'citate-connector-icons');
const citateConnectorSchemaPath = path.join(
	repoRoot,
	'chrome',
	'content',
	'zotero',
	'xpcom',
	'translate',
	'modules',
	'utilities',
	'resource',
	'zoteroTypeSchemaData.js'
);
const contentScriptName = 'citate-westlaw-snapshot.js';
const contentScriptPath = path.join(connectorDir, contentScriptName);
const LEGAL_ITEM_TYPE_ICON_ALIASES = {
	classic: 'book',
	gazette: 'newspaperArticle',
	legalCommentary: 'bookSection',
	regulation: 'statute',
	treaty: 'standard'
};
const CONNECTOR_ICON_FILES = [
	'Icon-16.png',
	'Icon-48.png',
	'Icon-96.png',
	'Icon-128.png'
];

if (!existsSync(manifestPath)) {
	console.error(`Connector manifest not found: ${manifestPath}`);
	console.error('Build the dev connector first with ./scripts/start-translator-dev-server.sh --build-connector');
	process.exit(1);
}

const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
manifest.content_scripts ||= [];
manifest.name = 'Citate Connector';
manifest.short_name = 'Citate';
manifest.description = 'Development connector for Citate translators';
manifest.homepage_url = 'https://github.com/dchawisher/citate';
manifest.version_name = `${manifest.version} Citate dev`;
delete manifest.key;

if (manifest.action) {
	manifest.action.default_title = 'Save to Citate';
}
if (manifest.browser_action) {
	manifest.browser_action.default_title = 'Save to Citate';
}

manifest.content_scripts = manifest.content_scripts
	.map(script => ({
		...script,
		js: Array.isArray(script.js)
			? script.js.filter(js => js !== contentScriptName)
			: script.js
	}))
	.filter(script => !Array.isArray(script.js) || script.js.length);

await mkdir(connectorDir, { recursive: true });
await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
await rm(contentScriptPath, { force: true });
await patchConnectorIcons();
await patchZoteroConfig();
await patchConnector();
await patchItemSaver();
await patchItemSaverBackground();
await patchPageSaving();
await patchLegalItemTypeIcons();

console.log('Patched dev connector with Citate debugging helpers');

// The CI build bakes ALWAYS_FETCH_FROM_REPOSITORY: true so browser tests always
// pull translators from the localhost:8085 server. For interactive development we
// want the stock client-first behavior instead: fetch translators from the running
// Citate (which hot-syncs them from the repo via citate.translators.sourceDir),
// falling back to the 8085 server only when Citate isn't running.
async function patchZoteroConfig() {
	if (!existsSync(zoteroConfigPath)) {
		console.warn(`Connector config not found, skipping client-first translator patch: ${zoteroConfigPath}`);
		return;
	}

	let source = await readFile(zoteroConfigPath, 'utf8');
	let patched = replaceOnce(
		source,
		'ALWAYS_FETCH_FROM_REPOSITORY: true',
		'ALWAYS_FETCH_FROM_REPOSITORY: false'
	);

	if (patched !== source) {
		await writeFile(zoteroConfigPath, patched, 'utf8');
		console.log(`Patched dev connector to prefer translators from the running Citate: ${zoteroConfigPath}`);
	}
}

async function patchConnector() {
	if (!existsSync(connectorPath)) {
		console.warn(`Connector core not found, skipping Citate dev capability patch: ${connectorPath}`);
		return;
	}

	let source = await readFile(connectorPath, 'utf8');
	let patched = replaceOnce(
		source,
		`			'canUserAddNote'`,
		`			'canUserAddNote',
			'citateRawHTMLAttachments'`
	);

	if (patched !== source) {
		await writeFile(connectorPath, patched, 'utf8');
		console.log(`Patched dev connector to read Citate dev capabilities: ${connectorPath}`);
	}
}

async function patchItemSaver() {
	if (!existsSync(itemSaverPath)) {
		console.warn(`Connector item saver not found, skipping snapshotContent patch: ${itemSaverPath}`);
		return;
	}

	let source = await readFile(itemSaverPath, 'utf8');
	let patched = source;
	const oldSemanticSnapshotDebugPrefix = ['[Juris', 'Lit semantic snapshots]'].join('-');
	patched = patched.replaceAll(oldSemanticSnapshotDebugPrefix, '[Citate semantic snapshots]');
	const rawHTMLAttachmentMethod = `	async _saveCitateRawHTMLAttachments(attachmentCallback) {
		for (let item of this._items) {
			await ItemSaver.saveCitateRawHTMLAttachmentToZotero(
				item.id,
				this._sessionID,
				this._citateRawHTMLContent,
				attachmentCallback
			);
		}
	},`;
	const oldRawHTMLAttachmentMethod = `	async _saveCitateRawHTMLAttachments(attachmentCallback) {
		if (this._itemType === 'multiple') return;
		for (let item of this._items) {
			await ItemSaver.saveCitateRawHTMLAttachmentToZotero(
				item.id,
				this._sessionID,
				this._citateRawHTMLContent,
				attachmentCallback
			);
		}
	},`;
	const rawHTMLStaticMethods = `ItemSaver.buildCitateRawHTMLContent = function(doc = document) {
	if (!doc.documentElement || !/html/i.test(doc.contentType || '')) return '';
	let doctype = doc.doctype ? new XMLSerializer().serializeToString(doc.doctype) + '\\n' : '';
	return doctype + doc.documentElement.outerHTML;
};

ItemSaver._citateRawHTMLFilename = function() {
	let timestamp = new Date().toISOString()
		.replace(/\\.\\d{3}Z$/, 'Z')
		.replace(/[:]/g, '')
		.replace('T', '-');
	return CITATE_RAW_HTML_ATTACHMENT_FILENAME_PREFIX + timestamp + '.html';
};

ItemSaver._encodeCitateRawHTML = function(rawHTMLContent) {
	return Zotero.Utilities.Connector.arrayBufferToBase64(
		new TextEncoder().encode(rawHTMLContent).buffer
	);
};

ItemSaver.saveCitateRawHTMLAttachmentToZotero = async function(parentItemID, sessionID, rawHTMLContent, attachmentCallback = () => 0) {
	if (!rawHTMLContent || !await Zotero.Connector.getPref('citateRawHTMLAttachments')) return;
	let attachment = {
		id: Zotero.Utilities.randomString(8),
		parentItem: parentItemID,
		title: CITATE_RAW_HTML_ATTACHMENT_TITLE,
		url: document.location.href,
		mimeType: 'text/html',
		data: this._encodeCitateRawHTML(rawHTMLContent),
		filename: this._citateRawHTMLFilename(),
		citateRawHTML: true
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
		Zotero.debug('[Citate Raw HTML] saveAttachment upload starting: ' + JSON.stringify(debugContext), 1);
		attachmentCallback(attachment, 0);
		await Zotero.ItemSaver.saveAttachmentToZotero(attachment, sessionID);
		Zotero.debug('[Citate Raw HTML] saveAttachment upload succeeded: ' + JSON.stringify(debugContext), 1);
		attachmentCallback(attachment, 100);
	}
	catch (e) {
		let status = e && typeof e.status !== 'undefined' ? e.status : null;
		let value = e && typeof e.value !== 'undefined' ? e.value : null;
		let message = e && e.message ? e.message : String(e);
		let details = '[Citate Raw HTML] saveAttachment upload failed: '
			+ JSON.stringify({ ...debugContext, status, value, message });
		Zotero.debug(details, 1);
		Zotero.logError(e);
		attachmentCallback(attachment, false, details);
	}
};`;
	const oldRawHTMLStaticMethods = `ItemSaver.buildCitateRawHTMLContent = function(doc = document) {
	if (!doc.documentElement || !/html/i.test(doc.contentType || '')) return '';
	let doctype = doc.doctype ? new XMLSerializer().serializeToString(doc.doctype) + '\\n' : '';
	return doctype + doc.documentElement.outerHTML;
};

ItemSaver._citateRawHTMLFilename = function() {
	let timestamp = new Date().toISOString()
		.replace(/\\.\\d{3}Z$/, 'Z')
		.replace(/[:]/g, '')
		.replace('T', '-');
	return CITATE_RAW_HTML_ATTACHMENT_FILENAME_PREFIX + timestamp + '.html';
};

ItemSaver._encodeCitateRawHTML = function(rawHTMLContent) {
	return Zotero.Utilities.Connector.arrayBufferToBase64(
		new TextEncoder().encode(rawHTMLContent).buffer
	);
};

ItemSaver.saveCitateRawHTMLAttachmentToZotero = async function(parentItemID, sessionID, rawHTMLContent, attachmentCallback = () => 0) {
	if (!rawHTMLContent || !await Zotero.Connector.getPref('citateRawHTMLAttachments')) return;
	let attachment = {
		id: Zotero.Utilities.randomString(8),
		parentItem: parentItemID,
		title: CITATE_RAW_HTML_ATTACHMENT_TITLE,
		url: document.location.href,
		mimeType: 'text/html',
		data: this._encodeCitateRawHTML(rawHTMLContent),
		filename: this._citateRawHTMLFilename(),
		citateRawHTML: true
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
		.replaceAll("Zotero.warn('[Citate Raw HTML] saveAttachment upload starting: ' + JSON.stringify(debugContext));", "Zotero.debug('[Citate Raw HTML] saveAttachment upload starting: ' + JSON.stringify(debugContext), 1);")
		.replaceAll("Zotero.warn('[Citate Raw HTML] saveAttachment upload succeeded: ' + JSON.stringify(debugContext));", "Zotero.debug('[Citate Raw HTML] saveAttachment upload succeeded: ' + JSON.stringify(debugContext), 1);")
		.replaceAll("Zotero.warn(details);", "Zotero.debug(details, 1);");
	patched = patched.replace(
		/ItemSaver\.buildCitateRawHTMLContent = function\(doc = document\) \{[\s\S]*?\n\};\n\n\/\*\*\n \* Fetches an attachment in Safari content script\./,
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

const CITATE_RAW_HTML_ATTACHMENT_TITLE = '[Citate Debug] Raw Page HTML';
const CITATE_RAW_HTML_ATTACHMENT_FILENAME_PREFIX = 'citate-raw-page-html-';`
	);

	patched = replaceOnce(
		patched,
		`		this._items = items;
		var payload = {
			sessionID: this._sessionID,
			uri: this._baseURI,
		};`,
		`		this._items = items;
		this._citateRawHTMLContent = ItemSaver.buildCitateRawHTMLContent();
		var payload = {
			sessionID: this._sessionID,
			uri: this._baseURI,
		};`
	);

	if (!patched.includes('let hasTranslatorSnapshotContent = !!')) {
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
	}

	if (!patched.includes('return !zoteroSupportsAttachmentUpload && !hasTranslatorSnapshotContent;')) {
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
	}

	if (!patched.includes('data.snapshotContent = this._snapshotAttachment.snapshotContent')
			&& !patched.includes('let semanticSnapshotContent = this._snapshotAttachment.semanticSnapshotContent')) {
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
	}

	if (!patched.includes('await this._saveCitateRawHTMLAttachments(attachmentCallback);')) {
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
		await this._saveCitateRawHTMLAttachments(attachmentCallback);
	},`
		);
	}

	if (!patched.includes('async _saveCitateRawHTMLAttachments')) {
		patched = replaceOnce(
			patched,
			`	async _saveAttachmentsToZotero(attachmentCallback) {
		const shouldAttemptToDownloadOAAttachments = await Zotero.Connector.getPref('downloadAssociatedFiles')`,
			`${rawHTMLAttachmentMethod}

	async _saveAttachmentsToZotero(attachmentCallback) {
		const shouldAttemptToDownloadOAAttachments = await Zotero.Connector.getPref('downloadAssociatedFiles')`
		);
	}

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

	if (!patched.includes('attachment.data = attachment.snapshotContent || await Zotero.SingleFile.retrievePageData();')) {
		patched = replaceOnce(
			patched,
			`				attachment.filename = baseName+".html";
				attachment.data = await Zotero.SingleFile.retrievePageData();`,
			`				attachment.filename = baseName+".html";
				attachment.data = attachment.snapshotContent || await Zotero.SingleFile.retrievePageData();`
		);
	}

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
	let patched = source;
	if (!patched.includes('citateRawHTML: !!attachment.citateRawHTML')) {
		if (patched.includes('jurisLitRawHTML: !!attachment.jurisLitRawHTML,')) {
			patched = patched.replace(
				`		jurisLitRawHTML: !!attachment.jurisLitRawHTML,`,
				`		jurisLitRawHTML: !!attachment.jurisLitRawHTML,
		citateRawHTML: !!attachment.citateRawHTML,`
			);
		}
		else {
			patched = replaceOnce(
				patched,
				`		parentItemID: attachment.parentItem,
		title: this._rfc2047Encode(attachment.title),
	});`,
				`		parentItemID: attachment.parentItem,
		title: this._rfc2047Encode(attachment.title),
		filename: attachment.filename,
		citateRawHTML: !!attachment.citateRawHTML,
	});`
			);
		}
	}
	if (patched.includes('if (attachment.jurisLitRawHTML) {')) {
		patched = patched.replace(
			'if (attachment.jurisLitRawHTML) {',
			'if (attachment.jurisLitRawHTML || attachment.citateRawHTML) {'
		);
	}
	else if (!patched.includes('attachment.jurisLitRawHTML || attachment.citateRawHTML')
			&& !patched.includes('if (attachment.citateRawHTML) {')) {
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
	if (attachment.citateRawHTML) {
		options.timeout = 60e3;
	}
	return Zotero.Connector.callMethod(options, arrayBuffer);`
		);
	}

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
	if (!patched.includes('buildCitateRawHTMLContent')) {
		if (patched.includes('const rawHTMLContent = Zotero.ItemSaver.buildJurisLitRawHTMLContent();')) {
			patched = patched.replace(
				`		const rawHTMLContent = Zotero.ItemSaver.buildJurisLitRawHTMLContent();`,
				`		const rawHTMLContent = Zotero.ItemSaver.buildJurisLitRawHTMLContent();
		const citateRawHTMLContent = Zotero.ItemSaver.buildCitateRawHTMLContent();`
			);
		}
		else {
			patched = replaceOnce(
				patched,
				`	async _saveAsWebpage({ title, saveSnapshot } = {}) {
		const supportsAttachmentUpload = await Zotero.Connector.getPref('supportsAttachmentUpload');
		const sessionID = this.sessionDetails.id;`,
				`	async _saveAsWebpage({ title, saveSnapshot } = {}) {
		const rawHTMLContent = Zotero.ItemSaver.buildCitateRawHTMLContent();
		const supportsAttachmentUpload = await Zotero.Connector.getPref('supportsAttachmentUpload');
		const sessionID = this.sessionDetails.id;`
			);
		}
	}
	if (!patched.includes('saveCitateRawHTMLAttachmentToZotero')) {
		if (patched.includes('saveJurisLitRawHTMLAttachmentToZotero')) {
			patched = patched.replace(
				`			await Zotero.ItemSaver.saveJurisLitRawHTMLAttachmentToZotero(
				data.url,
				sessionID,
				rawHTMLContent,
				PageSaving._onAttachmentProgress
			);`,
				`			await Zotero.ItemSaver.saveJurisLitRawHTMLAttachmentToZotero(
				data.url,
				sessionID,
				rawHTMLContent,
				PageSaving._onAttachmentProgress
			);
			await Zotero.ItemSaver.saveCitateRawHTMLAttachmentToZotero(
				data.url,
				sessionID,
				citateRawHTMLContent,
				PageSaving._onAttachmentProgress
			);`
			);
		}
		else {
			patched = replaceOnce(
				patched,
				`			if (saveSnapshot) {
				await this._saveSingleFile(items[0], data);
			}

			Zotero.Messaging.sendMessage("progressWindow.done", [true]);`,
				`			if (saveSnapshot) {
				await this._saveSingleFile(items[0], data);
			}
			await Zotero.ItemSaver.saveCitateRawHTMLAttachmentToZotero(
				data.url,
				sessionID,
				rawHTMLContent,
				PageSaving._onAttachmentProgress
			);

			Zotero.Messaging.sendMessage("progressWindow.done", [true]);`
			);
		}
	}

	if (patched !== source) {
		await writeFile(pageSavingPath, patched, 'utf8');
		console.log(`Patched dev connector to save raw HTML for webpage saves: ${pageSavingPath}`);
	}
}

async function patchLegalItemTypeIcons() {
	if (!existsSync(connectorSchemaPath)) {
		console.warn(`Connector schema not found, skipping legal item-type schema patch: ${connectorSchemaPath}`);
		return;
	}
	if (!existsSync(citateConnectorSchemaPath)) {
		console.warn(`Citate connector schema not found, skipping legal item-type schema patch: ${citateConnectorSchemaPath}`);
		return;
	}

	let source = await readFile(citateConnectorSchemaPath, 'utf8');
	let current = await readFile(connectorSchemaPath, 'utf8');
	if (source !== current) {
		await writeFile(connectorSchemaPath, source, 'utf8');
		console.log(`Patched dev connector with Citate item type schema: ${connectorSchemaPath}`);
	}

	let imagesDir = path.join(connectorDir, 'images');
	for (let [itemType, sourceType] of Object.entries(LEGAL_ITEM_TYPE_ICON_ALIASES)) {
		for (let suffix of ['', '@2x']) {
			let sourcePath = path.join(imagesDir, `treeitem-${sourceType}${suffix}.png`);
			let targetPath = path.join(imagesDir, `treeitem-${itemType}${suffix}.png`);
			if (!existsSync(sourcePath)) {
				if (suffix) {
					continue;
				}
				console.warn(`Connector source icon not found for ${itemType}: ${sourcePath}`);
				continue;
			}
			await copyFile(sourcePath, targetPath);
		}
	}
}

async function patchConnectorIcons() {
	for (let filename of CONNECTOR_ICON_FILES) {
		let source = path.join(connectorIconSourceDir, filename);
		if (!existsSync(source)) {
			console.warn(`Citate connector icon not found, skipping: ${source}`);
			continue;
		}
		await copyFile(source, path.join(connectorDir, filename));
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
