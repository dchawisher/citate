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

function render(data, citationItem = {}, { hereinafter, bibliography, bundled, format = 'text' } = {}) {
	const item = { id: 'fixture', ...data };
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
	// makeCitationCluster does not perform processCitationCluster's preload.
	engine.transform.loadAbbreviation('default', 'hereinafter', item.id);
	if (bibliography) return engine.makeBibliography()[1].join('').trim();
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
