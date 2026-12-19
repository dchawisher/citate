// Executes the current checkout dialog/command functions with fake windows and a fake
// document. No Word, Citate process, browser, network, or live document access.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const sourcePath = process.argv[2]
  || path.join(__dirname, '../chrome/content/zotero/xpcom/integration.js');
const source = fs.readFileSync(sourcePath, 'utf8').replace(/\t/g, '  ');
function extract(text, start, end) {
  const a = text.indexOf(start), b = text.indexOf(end, a);
  assert(a >= 0 && b > a);
  return text.slice(a, b);
}
const displayStart = 'this.displayDialog = async function displayDialog(';
const displayEnd = '\n  /**\n   * Gets a session for a given doc.';
const commandStart = 'this.execCommand = async function (';
const commandEnd = '\n  this.shouldAbortCommand =';
async function scenario({ nested = true, cancel = false, closeParent = false, reviews = 1 } = {}) {
  const windows = [];
  const errors = [];
  const progress = { async hide() {}, show() {} };
  const state = { writes: 0, complete: false };
  const document = {
    cleanup() {}, async activate() {},
    async setDocumentData() { state.writes++; },
    async complete() { state.complete = true; }
  };
  const session = {data: {serialize: () => '<data/>'}, progressBar: progress, processIndices: {}};
  const Integration = {
    warnOutdatedTemplate: () => false,
    shouldAbortCommand: async () => false,
    getApplication: () => ({getDocument: async () => document}),
    getSession: async () => [session, false],
    currentWindow: false,
    _handleCommandError: async (doc, s, err) => { errors.push(String(err)); }
  };
  const context = {
    Zotero: {
      Integration, debug() {}, logError(e) {errors.push(String(e));},
      Exception: { UserCancelled: class UserCancelled extends Error {} },
      Utilities: {Internal: {activate() {}}},
      Promise: {
        delay: () => Promise.resolve(),
        defer: () => {
          let resolve, reject;
          const promise = new Promise((a,b) => {resolve=a; reject=b;});
          return {promise, resolve, reject};
        }
      }
    },
    Components: {
      interfaces: {nsIWindowWatcher: {}},
      classes: {'@mozilla.org/embedcomp/window-watcher;1': {getService: () => ({
        openWindow(parent, url) {
          const listeners = [];
          const win = {
            url, closed: false, location: {toString: () => url},
            addEventListener(event, fn) { if (event === 'unload') listeners.push(fn); },
            close() {
              if (this.closed) return;
              this.closed = true;
              for (const fn of listeners) fn();
            }
          };
          windows.push(win);
          // Simulate approving the metadata review after listeners attach.
          if (url === 'metadata-review') queueMicrotask(() => {
            if (closeParent) {
              windows[0].close();
              assert.equal(Integration.currentWindow, win,
                'Older parent unload must not clear the newer child reference');
              assert.equal(Integration.currentWindowType, 'review');
            }
            win.close();
          });
          return win;
        }
      })}}
    }
  };
  vm.createContext(context);
  vm.runInContext('(function(){' + extract(source, displayStart, displayEnd)
    + extract(source, commandStart, commandEnd) + '}).call(Zotero.Integration)', context);
  Integration.Interface = function () {
    this.addEditCitation = async () => {
      // Real cite() leaves displayDialog pending after accepting the citation.
      Integration.displayDialog('citation', '', {}, 'citation').catch(e => errors.push(String(e)));
      // A user can accept only after the original dialog has opened.
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(Integration.currentWindow?.url, 'citation');
      if (nested) {
        for (let i = 0; i < reviews; i++) {
          await Integration.displayDialog('metadata-review', 'resizable', {}, 'review');
          assert.equal(Integration.currentWindow, closeParent ? false : windows[0]);
          assert.equal(Integration.currentWindowType, closeParent ? undefined : 'citation');
        }
      }
      if (cancel) throw new context.Zotero.Exception.UserCancelled('metadata review');
      state.writes++;
    };
  };
  await Integration.execCommand('WinWord', 'addEditCitation', 'fake-document');
  await Promise.resolve();
  assert.deepEqual(errors, []);
  assert.equal(state.complete, true, 'Command must complete');
  assert.deepEqual(windows.filter(w => !w.closed), [], 'No stranded citation window');
  assert.equal(Integration.currentWindow, false);
  assert.equal(Integration.currentWindowType, undefined);
  assert.equal(state.writes, cancel ? 1 : 2);
}
(async () => {
  const cases = [
    ['accepted metadata review', {}],
    ['ordinary citation completion', { nested: false }],
    ['cancelled metadata review', { cancel: true }],
    ['parent closes while review is open', { closeParent: true }],
    ['three sequential metadata reviews', { reviews: 3 }]
  ];
  for (const [name, options] of cases) {
    await scenario(options);
    console.log(`PASS ${name}`);
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
