// Synthetic pages only. See docs/translators.md for the optional jsdom setup.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const source = fs.readFileSync(path.join(__dirname, '../translators/Westlaw.js'), 'utf8');

for (const kind of ['Statutes', 'Regulations']) {
	const { window } = new JSDOM(`
		<title>Example | ${kind} | Westlaw</title>
		<style>.old { display: none }</style>
		<div id="co_document_0">
			<div class="co_contentBlock co_briefItState co_body">
				<p class="co_paragraphText">Current <span class="old">obsolete <b>nested</b></span><em>wording</em>.</p>
				<section style="visibility:hidden"><p class="co_paragraphText">Superseded section</p></section>
				<p class="co_paragraphText" style="visibility:collapse">Collapsed</p>
				<p class="co_paragraphText">Visible footnote text.</p>
			</div>
		</div>`, { url: 'https://example.test/document' });
	const doc = window.document;
	let result;
	class Item {
		attachments = [];
		complete() { result = this; }
	}
	const context = vm.createContext({ Zotero: { Item }, Node: window.Node });
	vm.runInContext(source.slice(source.indexOf('\n}') + 2), context);
	context.doWeb(doc, doc.URL);
	const html = result.attachments[0].snapshotContent;
	assert.match(html, /Current .*wording/);
	assert.match(html, /Visible footnote text/);
	assert.doesNotMatch(html, /obsolete|nested|Superseded|Collapsed/);
	assert.match(doc.body.textContent, /obsolete/);
	const detached = doc.cloneNode(true);
	assert.equal(context.wlVisibleCodeDocument(detached), detached);
	doc.querySelector('.co_body').style.display = 'none';
	assert.throws(() => context.doWeb(doc, doc.URL), /code body is hidden/);
	window.close();
}
console.log('Passed Westlaw statute and regulation snapshot fixtures.');
