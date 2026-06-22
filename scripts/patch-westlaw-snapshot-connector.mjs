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
const itemSaverPath = path.join(connectorDir, 'itemSaver.js');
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
await patchItemSaver();

console.log(`Patched dev connector with Westlaw HTML snapshot helper: ${contentScriptPath}`);

async function patchItemSaver() {
	if (!existsSync(itemSaverPath)) {
		console.warn(`Connector item saver not found, skipping snapshotContent patch: ${itemSaverPath}`);
		return;
	}

	let source = await readFile(itemSaverPath, 'utf8');
	let patched = source;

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

function replaceOnce(source, needle, replacement) {
	if (source.includes(replacement)) {
		return source;
	}
	if (!source.includes(needle)) {
		throw new Error(`Unable to patch connector itemSaver.js; expected text not found near: ${needle.slice(0, 80)}`);
	}
	return source.replace(needle, replacement);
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
