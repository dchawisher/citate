// Run production logging/bridge code with XPCOM file shims backed by real files.
// Does not launch Citate or Word or use the user's profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'chrome/content/zotero/xpcom/debug.js'), 'utf8');
const bridgeSource = fs.readFileSync(path.join(root,
  'app/modules/zotero-word-for-windows-integration/components/zoteroWinWordIntegration.mjs'), 'utf8');
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'citate-log-test-'));
let count = 0;
function scenario(name, test, initialEnabled = false) {
  const profile = path.join(temporary, String(++count));
  fs.mkdirSync(profile);
  const errors = [], shutdown = [], observers = new Map();
  const prefs = new Map([
    ['debug.logToFile', initialEnabled], ['debug.log', false], ['debug.store', false],
    ['debug.level', 5], ['debug.stackTrace', false]
  ]);
  const fault = { open: false, write: false, partial: false };
  class File {
    constructor(filePath) { this.path = filePath; }
    initWithPath(filePath) { this.path = filePath; }
    clone() { return new File(this.path); }
    append(name) { this.path = path.join(this.path, name); }
    exists() { return fs.existsSync(this.path); }
    create() { fs.mkdirSync(this.path); }
    get parent() { return new File(path.dirname(this.path)); }
    get fileSize() { return fs.statSync(this.path).size; }
    get leafName() { return path.basename(this.path); }
    set leafName(name) { this.path = path.join(path.dirname(this.path), name); }
    remove() { fs.unlinkSync(this.path); }
    moveTo(directory, name) {
      const destination = path.join(directory ? directory.path : path.dirname(this.path), name);
      fs.renameSync(this.path, destination);
      this.path = destination;
    }
  }
  const factories = {
    '@mozilla.org/file/local;1': () => new File(),
    '@mozilla.org/network/file-output-stream;1': () => ({
      init(file) {
        if (fault.open) throw new Error('open denied');
        this.fd = fs.openSync(file.path, 'a');
      },
      write(bytes, length) {
        if (fault.write) throw new Error('disk full');
        if (fault.partial) length = Math.min(length, 7);
        return fs.writeSync(this.fd, Buffer.from(bytes.slice(0, length), 'latin1'));
      },
      close() { if (this.fd !== undefined) fs.closeSync(this.fd); }
    }),
    '@mozilla.org/intl/scriptableunicodeconverter': () => ({
      ConvertFromUnicode: text => Buffer.from(text, 'utf8').toString('latin1'),
      Finish: () => ''
    })
  };
  const Zotero = {
    isFx: true, version: 'test', test: false,
    Utilities: { varDump: JSON.stringify },
    addShutdownListener: fn => shutdown.push(fn),
    logError: error => errors.push(error),
    Prefs: {
      get: key => prefs.get(key),
      set(key, value) {
        prefs.set(key, value);
        for (const [pref, fn] of observers.values()) if (pref === key) fn(value);
      },
      registerObserver(key, fn) { const id = Symbol(); observers.set(id, [key, fn]); return id; },
      unregisterObserver: id => observers.delete(id)
    }
  };
  const context = vm.createContext({
    Zotero, Services: { appinfo: { OS: 'test', XPCOMABI: 'test' },
      dirsvc: { get: () => new File(profile) } },
    Cc: Object.fromEntries(Object.entries(factories).map(([key, fn]) => [key, { createInstance: fn }])),
    Ci: { nsIFile: { DIRECTORY_TYPE: 1 } },
    Components: { utils: { reportError: error => errors.push(error) } },
    PathUtils: { join: path.join }, dump() {}, setTimeout
  });
  vm.runInContext(source, context);
  Zotero.debug = (...args) => Zotero.Debug.log(...args);
  Zotero.Debug.init();
  const logPath = path.join(profile, 'debug-logs', 'citate-debug.log');
  const read = () => fs.readFileSync(logPath, 'utf8');
  try {
    test({ Zotero, errors, fault, profile, logPath, read, context, shutdown });
    console.log(`PASS ${name}`);
  }
  finally { shutdown.forEach(fn => fn()); }
}
try {
  scenario('off by default creates no directory or log', ({ Zotero, profile }) => {
    Zotero.debug('should not be written');
    assert.equal(fs.existsSync(path.join(profile, 'debug-logs')), false);
    assert.equal(!!Zotero.Debug.enabled, false);
  });
  scenario('enabling writes Unicode synchronously; disabling stops immediately', ({ Zotero, read, fault }) => {
    Zotero.Prefs.set('debug.logToFile', true);
    fault.partial = true;
    Zotero.debug('Citation café — § 12 日本語', 4);
    assert.match(read(), /\d{4}-\d{2}-\d{2}T.*Citation café — § 12 日本語/);
    Zotero.Prefs.set('debug.logToFile', false);
    const before = read();
    Zotero.debug('disabled');
    assert.equal(read(), before);
    assert.equal(!!Zotero.Debug.enabled, false);
    Zotero.Prefs.set('debug.logToFile', true);
    Zotero.debug('second session');
    assert.match(read(), /Citation café/);
    assert.match(read(), /second session/);
  });
  scenario('enabled preference survives startup and existing logging controls', ({ Zotero, read }) => {
    assert.equal(Zotero.Prefs.get('debug.logToFile'), true);
    Zotero.Debug.setStore(true);
    const listener = () => {};
    Zotero.Debug.addListener(listener);
    Zotero.Debug.removeListener(listener);
    Zotero.Debug.setStore(false);
    Zotero.debug('still logging', 5);
    assert.match(read(), /still logging/);
  }, true);
  scenario('rotation keeps the previous file instead of truncating on startup', ({ Zotero, logPath, read }) => {
    fs.mkdirSync(path.dirname(logPath));
    fs.writeFileSync(logPath, 'earlier-session\n' + 'x'.repeat(10 * 1024 * 1024));
    Zotero.Prefs.set('debug.logToFile', true);
    Zotero.debug('new session');
    assert.match(fs.readFileSync(logPath + '.1', 'utf8'), /^earlier-session/);
    assert.match(read(), /new session/);
    assert(fs.statSync(logPath).size < 1000);
    Zotero.debug('z'.repeat(1024 * 1024));
    assert(fs.statSync(logPath).size < 300000);
    assert.match(read(), /log message truncated/);
  });
  scenario('open and write failures do not escape; toggling retries', ({ Zotero, fault, errors, read }) => {
    fault.open = true;
    assert.doesNotThrow(() => Zotero.Prefs.set('debug.logToFile', true));
    assert(errors.some(e => /open denied/.test(e.message)));
    fault.open = false;
    Zotero.Prefs.set('debug.logToFile', false);
    Zotero.Prefs.set('debug.logToFile', true);
    fault.write = true;
    assert.doesNotThrow(() => Zotero.debug('disk full'));
    assert(errors.some(e => /disk full/.test(e.message)));
    fault.write = false;
    Zotero.Prefs.set('debug.logToFile', false);
    Zotero.Prefs.set('debug.logToFile', true);
    Zotero.debug('recovered');
    assert.match(read(), /recovered/);
  });
  scenario('bridge preserves native arguments, results, and exceptions; toggles native sink', ({ Zotero, context, read, errors }) => {
    const start = bridgeSource.indexOf('var setDebugLogPath');
    const end = bridgeSource.indexOf('/**', start);
    vm.runInContext(bridgeSource.slice(start, end), context);
    const paths = [];
    context.setDebugLogPath = value => { paths.push(value); return 0; };
    context.libPath = { path: 'test.dll' };
    context.configureFileLogging();
    assert.equal(paths.at(-1), '');
    const obj = {};
    const wrapped = context.traceNativeFunction('getDocument', arg => { assert.equal(arg, obj); return 17; });
    assert.equal(wrapped(obj), 17);
    Zotero.Prefs.set('debug.logToFile', true);
    context.configureFileLogging();
    assert(paths.at(-1).endsWith('citate-word-native.log'));
    assert.equal(wrapped(obj), 17);
    assert.match(read(), /Word native getDocument BEGIN/);
    assert.match(read(), /Word native getDocument RETURN status=17/);
    const exception = new Error('COM failure');
    assert.throws(context.traceNativeFunction('setText', () => { throw exception; }), e => e === exception);
    assert.match(read(), /Word native setText THROW: Error: COM failure/);
    context.setDebugLogPath = () => 5;
    assert.doesNotThrow(() => context.configureFileLogging());
    assert(errors.some(e => /Windows error 5/.test(e.message)));
    context.setDebugLogPath = value => { paths.push(value); return 0; };
    Zotero.Prefs.set('debug.logToFile', false);
    context.configureFileLogging();
    assert.equal(paths.at(-1), '');
  });
  assert.match(fs.readFileSync(path.join(root, 'defaults/preferences/zotero.js'), 'utf8'),
    /pref\("extensions\.zotero\.debug\.logToFile", false\)/);
  console.log(`${count} file-logging scenarios passed; shipped default is off.`);
}
finally { fs.rmSync(temporary, { recursive: true, force: true }); }
