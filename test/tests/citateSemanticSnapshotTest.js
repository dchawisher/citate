describe("CitateSemanticSnapshot", function () {
	let CitateSemanticSnapshot;

	before(function () {
		({ CitateSemanticSnapshot } = ChromeUtils.importESModule(
			"chrome://zotero/content/citateSemanticSnapshot.mjs"
		));
	});

	it("should leave current canonical CSS in place", function () {
		let doc = new DOMParser().parseFromString(
			'<body class="citate-semantic-snapshot"><main class="document"><p>Text</p></main></body>',
			'text/html'
		);
		assert.isTrue(CitateSemanticSnapshot.applyCSS(doc));
		let style = doc.getElementById(CitateSemanticSnapshot.CSS_ID);
		assert.equal(style.getAttribute('data-citate-css-version'), CitateSemanticSnapshot.CSS_VERSION);
		assert.isFalse(CitateSemanticSnapshot.applyCSS(doc));
		assert.strictEqual(doc.getElementById(CitateSemanticSnapshot.CSS_ID), style);
	});

	it("should persist ordered block and indentation metadata", function () {
		let html = `<!DOCTYPE html>
<html><head><title>Snapshot</title></head>
<body class="citate-semantic-snapshot"><main class="document">
	<header class="documentHeader"><p id="header">Header</p></header>
	<p id="nested" class="nestingLevel-2" data-citate-nesting-level="2">Nested</p>
	<ol><li id="listed">Listed</li></ol>
</main></body></html>`;
		let embedded = CitateSemanticSnapshot.embedCSSInSnapshotContent(html);
		let doc = new DOMParser().parseFromString(embedded, 'text/html');

		assert.isFalse(doc.getElementById('header').hasAttribute('data-citate-block-index'));
		assert.equal(doc.getElementById('nested').getAttribute('data-citate-block-index'), '0');
		assert.equal(doc.getElementById('nested').getAttribute('data-citate-block-indent'), '40');
		assert.equal(doc.getElementById('listed').getAttribute('data-citate-block-index'), '1');
		assert.equal(doc.getElementById('listed').getAttribute('data-citate-block-indent'), '24');
		assert.isFalse(CitateSemanticSnapshot.applyBlockMetadata(doc));
	});

	it("should retain indexed containers around a kept footnote paragraph", function () {
		let doc = new DOMParser().parseFromString(`<!DOCTYPE html>
<html><body class="citate-semantic-snapshot"><main class="document">
	<p id="ordinary">Ordinary text</p>
	<div id="footnote" class="footnote"><p id="footnote-paragraph">
		<span id="highlight">Highlighted footnote text</span>
	</p></div>
</main></body></html>`, 'text/html');
		CitateSemanticSnapshot.applyBlockMetadata(doc);
		let blocks = Array.from(doc.querySelectorAll('[data-citate-block-index]'));
		let keptBlocks = new Set([doc.getElementById('highlight').closest('p')]);

		CitateSemanticSnapshot.addContainingBlockAncestors(keptBlocks, blocks);
		for (let block of blocks) {
			block.classList.toggle('citate-condensed-hidden', !keptBlocks.has(block));
		}

		assert.isFalse(doc.getElementById('footnote').classList.contains('citate-condensed-hidden'));
		assert.isFalse(doc.getElementById('footnote-paragraph').classList.contains('citate-condensed-hidden'));
		assert.isTrue(doc.getElementById('ordinary').classList.contains('citate-condensed-hidden'));
	});

	it("should derive a page range for an annotation crossing page markers", function () {
		let doc = new DOMParser().parseFromString(`<!DOCTYPE html>
<html><body class="citate-semantic-snapshot"><main class="document"><p>
	<span class="pageNumber prefixPageNumber">[*295] </span>
	<span id="wl-annotation-1">First page
		<span class="pageNumber">[*296] </span>second page
		<span class="pageNumber">[*297] </span>third page
	</span>
</p></main></body></html>`, 'text/html');

		assert.equal(CitateSemanticSnapshot.getAnnotationPageLabel(doc, {
			type: "CssSelector",
			value: "#wl-annotation-1"
		}), "295–297");
	});

	it("should not mix parallel pagination series in a page range", function () {
		let doc = new DOMParser().parseFromString(`<!DOCTYPE html>
<html><body class="citate-semantic-snapshot"><main class="document"><p>
	<span class="pageNumber prefixPageNumber">[*297] </span>
	<span id="wl-annotation-1">First reporter
		<span class="pageNumber">[**684] </span>parallel reporter
	</span>
</p></main></body></html>`, 'text/html');

		assert.equal(CitateSemanticSnapshot.getAnnotationPageLabel(doc, {
			type: "CssSelector",
			value: "#wl-annotation-1"
		}), "297");
	});
});
