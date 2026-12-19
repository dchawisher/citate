// Exercise the production dialog initialization and CollectionTree selection
// fallback with fake UI/data interfaces. Does not launch Citate or Word.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const dialogSource = fs.readFileSync(process.argv[2]
  || path.join(root, 'chrome/content/zotero/integration/citationDialog.js'), 'utf8');
const treeSource = fs.readFileSync(path.join(root, 'chrome/content/zotero/collectionTree.jsx'), 'utf8');

function method(source, start, end) {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a);
  assert(a >= 0 && b > a, `Missing method ${start}`);
  return source.slice(a, b).trim();
}

async function check({ name, pane, saved = 'C2', lastViewed = 'C3',
  allowed = ['C1', 'C2', 'C3', 'L1'], filterLibraryIDs, expected }) {
  const prefs = {
    'integration.citationDialogCollectionLastSelected': saved,
    lastViewedFolder: lastViewed
  };
  let selected;
  let treeOptions;
  const node = { setAttribute() {} };
  const context = {
    Zotero: {
      getActiveZoteroPane: () => pane,
      Prefs: { get: key => prefs[key] },
      Libraries: { userLibraryID: 1 },
      debug() {}
    },
    _id: () => node,
    doc: { l10n: { setAttributes() {} }, querySelector: () => node },
    io: { filterLibraryIDs },
    require: id => {
      assert.equal(id, 'zotero/collectionTree');
      return {
        async init(container, props) {
          treeOptions = props;
          const tree = {
            props, selection: { selectEventsSuppressed: false },
            async refresh() {}, async runListeners() {},
            async selectByID(id) {
              if (!allowed.includes(id)) return false;
              selected = id;
              return true;
            }
          };
          await context.makeVisible.call(tree);
          return tree;
        }
      };
    }
  };
  vm.createContext(context);
  vm.runInContext(`this.makeVisible = ({${method(treeSource,
    'async makeVisible() {', '\n\tcomponentDidMount() {')}}).makeVisible;
    this.initTree = ({${method(dialogSource,
    'async _initCollectionTree() {', '\n\t_initSidepane() {')}})._initCollectionTree;`, context);
  await context.initTree.call({ _onCollectionSelection() {} });
  assert.equal(selected, expected, name);
  assert.equal(treeOptions.filterLibraryIDs, filterLibraryIDs);
  assert.equal(prefs['integration.citationDialogCollectionLastSelected'], saved);
  console.log(`PASS ${name}`);
}

const paneFor = id => ({ collectionsView: { selectedTreeRow: { id } } });
(async () => {
  for (const test of [
    { name: 'main selection overrides stale popup selection', pane: paneFor('C1'), expected: 'C1' },
    { name: 'next popup follows a changed main selection', pane: paneFor('C3'), expected: 'C3' },
    { name: 'main library root overrides saved collection', pane: paneFor('L1'), expected: 'L1' },
    { name: 'main saved-search selection is preserved', pane: paneFor('S4'), allowed: ['S4', 'C2', 'L1'], expected: 'S4' },
    { name: 'closed main window uses popup fallback', pane: null, expected: 'C2' },
    { name: 'uninitialized main tree uses popup fallback', pane: {}, expected: 'C2' },
    { name: 'empty main selection uses popup fallback', pane: { collectionsView: { selectedTreeRow: false } }, expected: 'C2' },
    { name: 'no popup history uses ordinary tree fallback', pane: null, saved: '', expected: 'C3' },
    { name: 'excluded main library respects allowed-library fallback', pane: paneFor('C1'), filterLibraryIDs: [5], allowed: ['L5'], expected: 'L5' }
  ]) {
    await check(test);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
