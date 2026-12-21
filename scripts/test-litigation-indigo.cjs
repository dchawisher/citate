// Standalone citation-output fixtures; no application or Word process required.
// Run: node scripts/test-litigation-indigo.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const context = vm.createContext({ console });
vm.runInContext(read('chrome/content/zotero/xpcom/citeproc.js'), context);
const { CSL } = context;
const style = read('styles/litigation-indigo.csl');
const locale = read('chrome/content/zotero/locale/csl/locales-en-US.xml');
let checked = 0;

// Exercise the app's lookup and normalization against bundled files only.
const cite = read('chrome/content/zotero/xpcom/cite.js');
context.Zotero = {
	Cite: {}, CiteProc: { CSL }, DataDirectory: { dir: '' }, debug() {},
	File: {
		pathToFile: () => ({ append() {}, exists: () => false }),
		getContentsFromURL: url => read(url.replace('resource://zotero/', 'resource/'))
	}
};
vm.runInContext(cite.slice(cite.indexOf('Zotero.Cite.getAbbreviation = new function'),
	cite.indexOf('Zotero.Cite.StyleModules = new function')), context);

function createEngine(item, { hereinafter, bundled, format = 'text' }) {
	const engine = new CSL.Engine({
		retrieveItem: () => JSON.parse(JSON.stringify(item)),
		retrieveLocale: () => locale,
		retrieveStyleModule: () => null,
		getAbbreviation(list, abbreviations, jurisdiction, category, key) {
			if (bundled) {
				return context.Zotero.Cite.getAbbreviation(list, abbreviations, jurisdiction, category, key);
			}
			abbreviations.default ||= new CSL.AbbreviationSegments();
			const value = category === 'hereinafter' ? hereinafter
				: category === 'institution-part' && key === 'court.appeals' ? '4th Cir.'
					: category === 'container-title' && key === 'United States Constitution' ? 'U.S. Const.'
						: undefined;
			if (value) abbreviations.default[category][key] = value;
			return 'default';
		}
	}, style, 'en-US');
	engine.setOutputFormat(format);
	engine.updateItems([item.id]);
	return engine;
}

function render(data, citationItem = {}, options = {}) {
	const item = { id: 'fixture', ...data };
	const engine = createEngine(item, options);
	// makeCitationCluster does not perform processCitationCluster's preload.
	engine.transform.loadAbbreviation('default', 'hereinafter', item.id);
	if (options.bibliography) return engine.makeBibliography()[1].join('').trim();
	return engine.makeCitationCluster([{ id: item.id, ...citationItem }]);
}

function check(name, actual, expected) {
	assert.equal(actual, expected, name);
	checked++;
}

const reported = {
	type: 'legal_case', title: 'Smith v. Jones', 'title-short': 'Smith',
	volume: '123', 'container-title': 'F.3d', page: '456',
	authority: 'court.appeals', jurisdiction: 'us:c4',
	issued: { 'date-parts': [[2024, 1, 5]] }
};
const document = {
	...reported, 'document-name': 'Complaint', 'publication-number': '12',
	submitted: { 'date-parts': [[2023, 3, 2]] }
};
const page = { locator: '5', label: 'page' };
const short = { ...page, position: CSL.POSITION_SUBSEQUENT };
check('reported document full', render(document, page),
	'Complaint [12] at 5, Smith v. Jones, 123 F.3d 456 (4th Cir. 2024)');
check('reported document short retains first page', render(document, short),
	'12 at 5, Smith, 123 F.3d 456');
check('document name without number', render({ ...document, 'publication-number': undefined }, short),
	'Complaint at 5, Smith, 123 F.3d 456');
check('document number without name', render({ ...document, 'document-name': undefined }, short),
	'12 at 5, Smith, 123 F.3d 456');
check('ordinary reported case full', render(reported, page),
	'Smith v. Jones, 123 F.3d 456, 5 (4th Cir. 2024)');
check('ordinary reported case short', render(reported, short), 'Smith, 123 F.3d at 5');
const omit = { 'suppress-title': true };
const alias = { hereinafter: 'Jones III', format: 'html' };
check('first case defines the italic name inside roman brackets', render(reported, {}, alias),
	'<i>Smith v. Jones</i> [<i>Jones III</i>], 123 F.3d 456 (4th Cir. 2024)');
check('case alias already italicized in the editor', render(reported, {}, {
	hereinafter: '<i>Jones III</i>', format: 'rtf'
}), String.raw`{\i{}Smith v. Jones} [{\i{}Jones III}], 123 F.3d 456 (4th Cir. 2024)`);
check('omit full case title and keep pinpoint', render(reported, { ...page, ...omit }),
	'123 F.3d 456, 5 (4th Cir. 2024)');
check('omit short case title', render(reported, { ...short, ...omit }), '123 F.3d at 5');
check('omit fallback title', render({ ...reported, 'title-short': undefined }, { ...short, ...omit }),
	'123 F.3d at 5');
check('legacy case suppression', render(reported, { 'suppress-author': true }, alias),
	'123 F.3d 456 (4th Cir. 2024)');
check('omit title keeps document prefix', render(document, { ...short, ...omit }, alias),
	'12 at 5, 123 F.3d 456');
check('case bibliography has no definition', render(reported, {}, { hereinafter: 'Jones III', bibliography: true }),
	'Smith v. Jones,\n123 F.3d 456 (4th Cir. 2024)');
check('omit author on books keeps the title', render({
	type: 'book', title: 'Treatise', author: [{ family: 'Smith', given: 'John' }]
}, { 'suppress-author': true }, { hereinafter: 'Chosen Name' }), 'Treatise [Chosen Name]');

// Exercise actual document positions and prove that suppression stays local to one cite.
{
	const item = { ...reported, id: 'case' };
	const engine = createEngine(item, alias);
	const previous = [];
	function cite(fields) {
		const noteIndex = previous.length + 1;
		const citationID = 'cite-' + noteIndex;
		const [, updates] = engine.processCitationCluster({
			citationID, properties: { noteIndex }, citationItems: [{ id: item.id, ...fields }]
		}, previous, []);
		previous.push([citationID, noteIndex]);
		return updates.find(update => update[2] === citationID)[1];
	}
	check('omit first case title and definition', cite(omit), '123 F.3d 456 (4th Cir. 2024)');
	check('short case still uses alias', cite({ ...page, 'citate-form': 'avoid-id' }),
		'<i>Jones III</i>, 123 F.3d at 5');
	check('later full case does not redefine alias', cite({ 'citate-form': 'full' }),
		'<i>Smith v. Jones</i>, 123 F.3d 456 (4th Cir. 2024)');
	check('omit short alias', cite({ ...page, ...omit, 'citate-form': 'avoid-id' }), '123 F.3d at 5');
	check('omit forced full case title', cite({ ...omit, 'citate-form': 'full' }),
		'123 F.3d 456 (4th Cir. 2024)');
}

// A forced full citation keeps the same rendered position when another cite moves ahead of it.
{
	const engine = createEngine({ ...reported, id: 'case' }, { hereinafter: 'Jones III' });
	const full = {
		citationID: 'full', properties: { noteIndex: 0 },
		citationItems: [{ id: 'case', 'citate-form': 'full' }]
	};
	const first = 'Smith v. Jones [Jones III], 123 F.3d 456 (4th Cir. 2024)';
	check('initial forced full defines alias', engine.processCitationCluster(full, [], [])[1][0][1], first);
	const [, updates] = engine.processCitationCluster({
		citationID: 'earlier', properties: { noteIndex: 0 }, citationItems: [{ id: 'case' }]
	}, [], [['full', 0]]);
	check('earlier insertion defines alias', updates[0][1], first);
	check('previous first loses definition', updates[1][1], 'Smith v. Jones, 123 F.3d 456 (4th Cir. 2024)');
}

const docket = { ...document, volume: undefined, 'container-title': undefined, page: undefined, number: '24-10' };
check('docket document filing date', render(docket, page),
	'Complaint [12] at 5, Smith v. Jones, No. 24-10 (4th Cir. Mar. 2, 2023)');
check('docket document short', render(docket, short), '12 at 5, Smith, No. 24-10');
check('filing date without decision date', render({ ...docket, issued: undefined }, page),
	'Complaint [12] at 5, Smith v. Jones, No. 24-10 (4th Cir. Mar. 2, 2023)');
check('filing date without court', render({ ...docket, authority: undefined, issued: undefined }, page),
	'Complaint [12] at 5, Smith v. Jones, No. 24-10 (Mar. 2, 2023)');
check('court without either date', render({ ...docket, issued: undefined, submitted: undefined }, page),
	'Complaint [12] at 5, Smith v. Jones, No. 24-10 (4th Cir.)');
check('decision date without filing date', render({ ...docket, submitted: undefined }, page),
	'Complaint [12] at 5, Smith v. Jones, No. 24-10 (4th Cir. Jan. 5, 2024)');
const archive = { ...docket, number: undefined, 'collection-number': '2024', archive: 'WL', archive_location: '12345' };
check('archive document short', render(archive, short), '12 at 5, Smith, 2024 WL 12345');
check('vendor-neutral document short', render({ ...docket, 'call-number': '2024 NC 10' }, short),
	'12 at 5, Smith, 2024 NC 10');
check('ordinary court and year', render({ ...reported, authority: undefined }),
	'Smith v. Jones, 123 F.3d 456 (2024)');

for (const type of ['book', 'chapter', 'article-journal', 'webpage']) {
	const item = { type, title: 'A Full Title', 'title-short': 'Short Title', 'container-title': 'Collected Works' };
	check(`${type} hereinafter supra`, render(item, short, { hereinafter: 'Chosen Name', format: 'html' }),
		'Chosen Name, <i>supra</i>, at 5');
	check(`${type} hereinafter without locator`, render(item, { position: CSL.POSITION_SUBSEQUENT }, { hereinafter: 'Chosen Name', format: 'html' }),
		'Chosen Name, <i>supra</i>');
	check(`${type} short title without hereinafter`, render(item, short), 'Short Title, 5');
}
check('chapter symbol singular', render({ type: 'book', title: 'Treatise' },
	{ position: CSL.POSITION_SUBSEQUENT, locator: '2', label: 'chapter' }), 'Treatise, ch.\u00a02');
check('chapter symbol plural', render({ type: 'book', title: 'Treatise' },
	{ position: CSL.POSITION_SUBSEQUENT, locator: '2-3', label: 'chapter' }), 'Treatise, chs.\u00a02–3');
const constitution = { type: 'constitution', 'container-title': 'United States Constitution', section: 'art. I' };
check('constitution citation abbreviation', render(constitution), 'U.S. Const. art. I');
check('constitution bibliography full title', render(constitution, {}, { bibliography: true }),
	'United States Constitution art. I');
const nc = { ...constitution, 'container-title': 'N.C. Constitution', jurisdiction: 'us:nc' };
check('NC constitution citation', render(nc, {}, { bundled: true }), 'N.C. Const. art. I');
check('NC constitution bibliography', render(nc, {}, { bundled: true, bibliography: true }),
	'N.C. Constitution art. I');
for (const reporter of ['Mich.App.', 'Mich. App.']) {
	check(reporter, render({ ...reported, 'container-title': reporter, jurisdiction: 'us:mi' },
		{}, { bundled: true }), 'Smith v. Jones, 123 Mich. App. 456 (2024)');
}
console.log(`Passed ${checked} Litigation Indigo output fixtures.`);
