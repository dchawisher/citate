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
const itemSaverPath = path.join(connectorDir, 'itemSaver.js');
const itemSaverBackgroundPath = path.join(connectorDir, 'itemSaver_background.js');
const messagesPath = path.join(connectorDir, 'messages.js');
const singleFilePath = path.join(connectorDir, 'singlefile.js');
const connectorSchemaPath = path.join(connectorDir, 'utilities', 'resource', 'zoteroTypeSchemaData.js');
const jurisLitConnectorSchemaPath = path.join(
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
const oldContentScriptName = 'juris-lit-westlaw-snapshot.js';
const oldContentScriptPath = path.join(connectorDir, oldContentScriptName);
const LEGAL_ITEM_TYPE_ICON_ALIASES = {
	classic: 'book',
	gazette: 'newspaperArticle',
	legalCommentary: 'bookSection',
	regulation: 'statute',
	treaty: 'standard'
};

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

manifest.content_scripts = manifest.content_scripts
	.map(script => ({
		...script,
		js: Array.isArray(script.js)
			? script.js.filter(js => js !== oldContentScriptName)
			: script.js
	}))
	.filter(script => !Array.isArray(script.js) || script.js.length);

await mkdir(connectorDir, { recursive: true });
await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
await rm(oldContentScriptPath, { force: true });
await patchConnector();
await patchMessages();
await patchItemSaver();
await patchItemSaverBackground();
await cleanSingleFileDiagnostics();
await patchLegalItemTypeIcons();

console.log('Patched dev connector with Juris-Lit semantic snapshot support');

async function patchConnector() {
	if (!existsSync(connectorPath)) {
		console.warn(`Connector core not found, skipping Juris-Lit capability patch: ${connectorPath}`);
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
		console.log(`Patched dev connector to read Juris-Lit raw HTML capability: ${connectorPath}`);
	}
}

async function patchMessages() {
	if (!existsSync(messagesPath)) {
		console.warn(`Connector messages config not found, skipping semantic payload patch: ${messagesPath}`);
		return;
	}

	let source = await readFile(messagesPath, 'utf8');
	let patched = replaceOnce(
		source,
		`		saveSingleFile: {
			inject: {
				preSend: async function(args) {
					if (Zotero.isChromium) {
						args[1].snapshotContent = await Zotero.Messaging.sendAsChunks(args[1].snapshotContent);
					}
					return args;
				},
			},
			background: {
				postReceive: async function(args) {
					if (Zotero.isChromium) {
						args[1].snapshotContent = Zotero.Messaging.getChunkedPayload(args[1].snapshotContent);
					}
					return args;
				}
			}
		},`,
		`		saveSingleFile: {
			inject: {
				preSend: async function(args) {
					if (Zotero.isChromium) {
						for (let field of ['snapshotContent', 'semanticSnapshotContent']) {
							if (args[1] && args[1][field]) {
								args[1][field] = await Zotero.Messaging.sendAsChunks(args[1][field]);
							}
						}
					}
					return args;
				},
			},
			background: {
				postReceive: async function(args) {
					if (Zotero.isChromium) {
						for (let field of ['snapshotContent', 'semanticSnapshotContent']) {
							if (args[1] && args[1][field]) {
								args[1][field] = Zotero.Messaging.getChunkedPayload(args[1][field]);
							}
						}
					}
					return args;
				}
			}
		},`
	);

	if (patched !== source) {
		await writeFile(messagesPath, patched, 'utf8');
		console.log(`Patched dev connector to chunk semantic saveSingleFile payloads: ${messagesPath}`);
	}
}

async function patchItemSaver() {
	if (!existsSync(itemSaverPath)) {
		console.warn(`Connector item saver not found, skipping semantic snapshot patch: ${itemSaverPath}`);
		return;
	}

	let source = await readFile(itemSaverPath, 'utf8');
	let patched = removeOldRawHTMLSidecarPatch(source);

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
	patched = patched.replace(
		`let hasTranslatorSnapshotContent = !!attachment.snapshotContent;`,
		`let hasTranslatorSnapshotContent = !!(attachment.snapshotContent
						|| attachment.semanticSnapshotContent
						|| attachment.semanticSnapshot);`
	);
	patched = replaceFirstMatch(
		patched,
		/			let data = \{ items: this\._items, sessionID: this\._sessionID \};\n[\s\S]*?			let uploadStarted = Date\.now\(\);/,
		`			let data = { items: this._items, sessionID: this._sessionID };
			data.url = this._snapshotAttachment.url || this._items[0].url || document.location.href;
			data.title = this._items[0].title || this._snapshotAttachment.title;
			let semanticSnapshotContent = this._snapshotAttachment.semanticSnapshotContent
				|| this._snapshotAttachment.snapshotContent;
			if (semanticSnapshotContent) {
				data.semanticSnapshotContent = semanticSnapshotContent;
				data.semanticSnapshotTitle = this._snapshotAttachment.title || 'Semantic Snapshot';
			}
			if (this._snapshotAttachment.semanticSnapshot) {
				data.semanticSnapshot = this._snapshotAttachment.semanticSnapshot;
				data.semanticSnapshotTitle = this._snapshotAttachment.title || 'Semantic Snapshot';
			}
			let skipFullSnapshot = !!this._snapshotAttachment.jurisLitSkipFullSnapshot;
			let rawHTMLContent = "";
			if (skipFullSnapshot) {
				data.jurisLitSkipFullSnapshot = true;
				if (await Zotero.Connector.getPref('jurisLitRawHTMLAttachments')) {
					rawHTMLContent = ItemSaver.buildJurisLitRawHTMLContent();
				}
				Zotero.debug(\`[Juris-Lit semantic snapshots] Connector skipping full snapshot; semanticBytes=\${data.semanticSnapshotContent ? data.semanticSnapshotContent.length : 0}; rawDebugBytes=\${rawHTMLContent ? rawHTMLContent.length : 0}; url=\${data.url}\`, 1);
			}
			else {
				let snapshotStarted = Date.now();
				Zotero.debug(\`[Juris-Lit semantic snapshots] Connector SingleFile starting; hasSemanticHTML=\${!!semanticSnapshotContent}; hasSemanticModel=\${!!this._snapshotAttachment.semanticSnapshot}; url=\${data.url}\`, 1);
				data.snapshotContent = await Zotero.SingleFile.retrievePageData();
				Zotero.debug(\`[Juris-Lit semantic snapshots] Connector SingleFile finished in \${Date.now() - snapshotStarted}ms; fullBytes=\${data.snapshotContent ? data.snapshotContent.length : 0}\`, 1);
			}
			let uploadStarted = Date.now();`
	);
	patched = replaceOnce(
		patched,
		`			Zotero.debug(\`[Juris-Lit semantic snapshots] Connector saveSingleFile upload finished in \${Date.now() - uploadStarted}ms\`, 1);
			attachmentCallback(this._snapshotAttachment, 100);`,
		`			Zotero.debug(\`[Juris-Lit semantic snapshots] Connector saveSingleFile upload finished in \${Date.now() - uploadStarted}ms\`, 1);
			if (rawHTMLContent) {
				for (let item of this._items) {
					await ItemSaver.saveJurisLitRawHTMLAttachmentToZotero(
						item.id,
						this._sessionID,
						rawHTMLContent,
						attachmentCallback
					);
				}
			}
			attachmentCallback(this._snapshotAttachment, 100);`
	);
	patched = insertBeforeSafariAttachmentHelper(patched, rawHTMLStaticMethods());

	if (patched !== source) {
		await writeFile(itemSaverPath, patched, 'utf8');
		console.log(`Patched dev connector to save Westlaw semantic snapshots without full snapshots: ${itemSaverPath}`);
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

async function cleanSingleFileDiagnostics() {
	if (!existsSync(singleFilePath)) {
		return;
	}
	let source = await readFile(singleFilePath, 'utf8');
	let patched = source
		.replace(
			/\n\t_fetchDiagnostics: null,\n[\s\S]*?\n(?=\tsingleFileFetch: async function\(url, options = \{\}\) \{)/,
			'\n'
		)
		.replace(
			/let hostStarted = Date\.now\(\);\n\t\ttry \{\n\t\t\toptions\.referrerPolicy = 'strict-origin-when-cross-origin';\n\t\t\tlet response = await this\.hostFetch\(url, options\);\n\t\t\treturn this\._wrapSingleFileFetchResponse\(response, \{\n\t\t\t\turl,\n\t\t\t\tsource: "host",\n\t\t\t\tstarted: hostStarted\n\t\t\t\}\);\n\t\t\} catch \(e\) \{\n\t\t\tthis\._recordSingleFileFetchDiagnostic\(\{\n\t\t\t\turl,\n\t\t\t\tsource: "host",\n\t\t\t\telapsed: Date\.now\(\) - hostStarted,\n\t\t\t\terror: e && \(e\.message \|\| e\.toString\(\)\) \|\| "host fetch failed"\n\t\t\t\}\);\n\t\t\}/,
			`try {
			options.referrerPolicy = 'strict-origin-when-cross-origin';
			return await this.hostFetch(url, options);
		} catch (e) { }`
		)
		.replace(
			/\n\t\tlet backgroundStarted = Date\.now\(\);\n\t\ttry \{\n\t\t\tlet xhr = await this\._throttledRequest\("GET", url, options\);\n\t\t\treturn this\._wrapSingleFileFetchResponse\(\{\n\t\t\t\tstatus: xhr\.status,\n\t\t\t\tarrayBuffer: async \(\) => xhr\.response,\n\t\t\t\theaders: \{ get: header => xhr\.getResponseHeader\(header\) \},\n\t\t\t\}, \{\n\t\t\t\turl,\n\t\t\t\tsource: "background",\n\t\t\t\tstarted: backgroundStarted\n\t\t\t\}\);\n\t\t\}\n\t\tcatch \(e\) \{\n\t\t\tthis\._recordSingleFileFetchDiagnostic\(\{\n\t\t\t\turl,\n\t\t\t\tsource: "background",\n\t\t\t\telapsed: Date\.now\(\) - backgroundStarted,\n\t\t\t\terror: e && \(e\.message \|\| e\.toString\(\)\) \|\| "background fetch failed"\n\t\t\t\}\);\n\t\t\tthrow e;\n\t\t\}/,
			`
		let xhr = await this._throttledRequest("GET", url, options);
		return {
			status: xhr.status,
			arrayBuffer: async () => xhr.response,
			headers: { get: header => xhr.getResponseHeader(header) },
		}`
		)
		.replace(`			this._startSingleFileFetchDiagnostics();
`, '')
		.replace(`			this._finishSingleFileFetchDiagnostics();
`, '')
		.replace(`			this._finishSingleFileFetchDiagnostics();
`, '');

	if (patched !== source) {
		await writeFile(singleFilePath, patched, 'utf8');
		console.log(`Removed temporary SingleFile diagnostics from dev connector: ${singleFilePath}`);
	}
}

async function patchLegalItemTypeIcons() {
	if (!existsSync(connectorSchemaPath)) {
		console.warn(`Connector schema not found, skipping legal item-type schema patch: ${connectorSchemaPath}`);
		return;
	}
	if (!existsSync(jurisLitConnectorSchemaPath)) {
		console.warn(`Juris-Lit connector schema not found, skipping legal item-type schema patch: ${jurisLitConnectorSchemaPath}`);
		return;
	}

	let source = await readFile(jurisLitConnectorSchemaPath, 'utf8');
	let current = await readFile(connectorSchemaPath, 'utf8');
	if (source !== current) {
		await writeFile(connectorSchemaPath, source, 'utf8');
		console.log(`Patched dev connector with Juris-Lit item type schema: ${connectorSchemaPath}`);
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

function rawHTMLStaticMethods() {
	return `ItemSaver.buildJurisLitRawHTMLContent = function(doc = document) {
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
}

function insertBeforeSafariAttachmentHelper(source, methods) {
	if (source.includes('ItemSaver.buildJurisLitRawHTMLContent = function')) {
		return source;
	}
	return source.replace(
		/\/\*\*\n \* Fetches an attachment in Safari content script\./,
		`${methods}

/**
 * Fetches an attachment in Safari content script.`
	);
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

function replaceFirstMatch(source, pattern, replacement) {
	if (source.includes(replacement)) {
		return source;
	}
	if (!pattern.test(source)) {
		throw new Error(`Unable to patch connector file; expected pattern not found: ${pattern}`);
	}
	return source.replace(pattern, replacement);
}

function removeOldRawHTMLSidecarPatch(source) {
	return source
		.replace(
			`const JURIS_LIT_RAW_HTML_ATTACHMENT_TITLE = '[Juris-Lit Debug] Raw Page HTML';
const JURIS_LIT_RAW_HTML_ATTACHMENT_FILENAME_PREFIX = 'juris-lit-raw-page-html-';

`,
			''
		)
		.replace(`		this._jurisLitRawHTMLContent = ItemSaver.buildJurisLitRawHTMLContent();
`, '')
		.replace(`		await this._saveJurisLitRawHTMLAttachments(attachmentCallback);
`, '')
		.replace(
			/\n	async _saveJurisLitRawHTMLAttachments\(attachmentCallback\) \{[\s\S]*?\n	\},\n(?=\n	async _saveAttachmentsToZotero)/,
			'\n'
		)
		.replace(
			/\nItemSaver\.buildJurisLitRawHTMLContent = function\(doc = document\) \{[\s\S]*?\n\};\n\n(?=\/\*\*\n \* Fetches an attachment in Safari content script\.)/,
			'\n'
		);
}
