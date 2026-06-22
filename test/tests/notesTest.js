"use strict";

describe("Zotero.Notes", function () {
	describe("#convertLegacyHighlightClassesInHTML()", function () {
		it("should convert legacy highlight color classes to stock background colors", function () {
			let annotation = encodeURIComponent(JSON.stringify({ attachmentURI: 'x', position: {} }));
			let input = `<p><span class="highlight yellow">Yellow</span> `
				+ `<span class="foo highlight blue bar" style="color: red; background-color: #fff">Blue</span> `
				+ `<span style="background-color: rgba(95, 178, 54, 0.5)">Green</span> `
				+ `<span style="background-color: rgb(255, 212, 0);">Yellow RGB</span> `
				+ `<span class="highlight green" data-annotation="${annotation}">Annotation</span></p>`;

			let result = Zotero.Notes.convertLegacyHighlightClassesInHTML(input);

			assert.equal(result.converted, 5);
			assert.include(result.html, '<span style="background-color: #ffd400">Yellow</span>');
			assert.include(
				result.html,
				'<span class="foo bar" style="color: red; background-color: #2ea8e5">Blue</span>'
			);
			assert.include(result.html, '<span style="background-color: #5fb236">Green</span>');
			assert.match(
				result.html,
				/<span style="background-color: #ffd400;?">Yellow RGB<\/span>/
			);
			assert.include(
				result.html,
				`<span class="highlight" data-annotation="${annotation}">Annotation</span>`
			);
			assert.notInclude(result.html, 'highlight yellow');
			assert.notInclude(result.html, 'highlight blue');
			assert.notInclude(result.html, 'highlight green');
		});
	});

	describe("#convertLegacyHighlightClasses()", function () {
		it("should convert matching saved notes once", async function () {
			let note = await createDataObject('item', {
				itemType: 'note',
				note: '<p><span class="highlight pink">Pink</span></p>'
			});
			let rgbaNote = await createDataObject('item', {
				itemType: 'note',
				note: '<p><span style="background-color: rgba(255, 212, 0, 0.5)">Yellow</span></p>'
			});
			let rgbNote = await createDataObject('item', {
				itemType: 'note',
				note: '<p><span style="background-color: rgb(255, 212, 0);">Yellow</span></p>'
			});
			let unchangedNote = await createDataObject('item', {
				itemType: 'note',
				note: '<p><span style="background-color: #ffd400">Yellow</span></p>'
			});

			let result = await Zotero.Notes.convertLegacyHighlightClasses();
			await note.reload(['note'], true);
			await rgbaNote.reload(['note'], true);
			await rgbNote.reload(['note'], true);
			await unchangedNote.reload(['note'], true);

			assert.equal(result.noteCount, 3);
			assert.equal(result.spanCount, 3);
			assert.equal(
				note.getNote(),
				'<p><span style="background-color: #e56eee">Pink</span></p>'
			);
			assert.equal(
				rgbaNote.getNote(),
				'<p><span style="background-color: #ffd400">Yellow</span></p>'
			);
			assert.match(
				rgbNote.getNote(),
				/^<p><span style="background-color: #ffd400;?">Yellow<\/span><\/p>$/
			);
			assert.equal(
				unchangedNote.getNote(),
				'<p><span style="background-color: #ffd400">Yellow</span></p>'
			);
		});
	});
});
