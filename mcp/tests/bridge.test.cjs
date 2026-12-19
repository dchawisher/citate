const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const serverDir = path.join(__dirname, '../../chrome/content/zotero/xpcom/server');
const bridgeSource = fs.readFileSync(path.join(serverDir, 'server_citateMCP.js'), 'utf8');

function harness() {
    let saves = 0;
    let store = new Map();
    class Item {
        constructor(type) { this.itemType = type; this.itemTypeID = 1; this.data = { itemType: type, caseName: 'Original', court: 'Court', tags: [{tag:'existing'}], creators: [], collections: [] }; }
        fromJSON(data) { this.data = {...data}; }
        toJSON() { return {...this.data, key: this.key}; }
        async saveTx() { await this.save(); }
        async save() { saves++; this.key ||= 'ABCDEFGH'; store.set(this.key, this); }
        async loadAllData() {}
        isRegularItem() { return this.itemType === 'case'; }
    }
    const Zotero = {
        initializationPromise: Promise.resolve(), version: '9.1.2',
        Server: { Endpoints: {}, init() {}, port: 23119 },
        Libraries: { userLibraryID: 1, get: id => id === 1 ? {libraryID:1,editable:true,filesEditable:true} : null, getAll: () => [] },
        Utilities: { Internal: { md5: s => crypto.createHash('md5').update(s).digest('hex') } },
        ItemTypes: { getID: type => type === 'case' ? 1 : false },
        ItemFields: { getID: n => ({caseName:1,court:2})[n], isValidForType: id => [1,2].includes(id) },
        CreatorTypes: { getTypesForItemType: () => [] },
        Collections: { getByLibraryAndKey: () => null },
        Items: { getByLibraryAndKeyAsync: async (id,key) => store.get(key) },
        DB: { executeTransaction: async f => f() }, Item
    };
    let connection;
    const context = vm.createContext({Zotero,
        Services: { uuid: {generateUUID: () => crypto.randomUUID()}, dirsvc: {get: () => ({path:'/profile'})} },
        Components: {interfaces:{nsIFile:{}}}, PathUtils: {join: (...p) => p.join('/')},
        IOUtils: {writeUTF8: async () => {}, setPermissions: async () => {}, writeJSON: async (p, v, opts = {}) => {
            if (opts.mode && !['overwrite','create','append','appendOrCreate'].includes(opts.mode)) throw new TypeError('Invalid WriteMode');
            connection = v;
        }, remove: async () => {}}
    });
    vm.runInContext(bridgeSource, context);
    return {context, store, Zotero, get saves() {return saves;}, async start() {await context.startup();}, async request(data, headers = {}) {
        return JSON.parse((await new Zotero.Server.Endpoints['/citate-mcp/v1']().init({headers:{authorization:`Bearer ${connection.token}`, ...headers}, data}))[2]);
    }};
}

test('built-in bridge requires the server and opt-in, respects the plugin, and keeps HTTP logs private', async () => {
    const {context, Zotero} = harness();
    const endpoint = '/citate-mcp/v1';
    const logs = [], shutdown = [];
    let enabled = true, connection, output;
    class HttpServer {
        registerPrefixHandler() {}
        start(port) { this.identity = { primaryPort: port }; }
        stop() {}
    }
    Object.assign(Zotero, {
        Prefs: { get: key => key === 'httpServer.citateMCP.enabled' && enabled },
        Debug: {enabled: true}, debug: message => logs.push(message),
        addShutdownListener: fn => shutdown.push(fn),
        logError: error => { throw error; }
    });
    Object.assign(context, {
        ChromeUtils: {importESModule: () => ({HttpServer})},
        CONNECTOR_API_VERSION: 3, ZOTERO_CONFIG: {BOOKMARKLET_ORIGIN: 'https://example.org'},
        URLSearchParams
    });
    context.Components.utils = {Sandbox: function () {
        return vm.createContext({Components: context.Components});
    }};
    context.Components.classes = {'@mozilla.org/intl/converter-output-stream;1': {
        createInstance: () => ({init() {}, writeString(value) { output = value; }})
    }};
    context.Services.scriptSecurityManager = {getSystemPrincipal: () => ({})};
    context.Services.scriptloader = {loadSubScript(url, scope) {
        assert.equal(url, 'chrome://zotero/content/xpcom/server/server_citateMCP.js');
        vm.runInContext(bridgeSource, scope);
    }};
    context.IOUtils.writeJSON = async (file, data) => { connection = data; };
    context.IOUtils.remove = async () => { connection = null; };
    vm.runInContext(fs.readFileSync(path.join(serverDir, 'server.js'), 'utf8'), context);
    const server = Zotero.Server;
    await server.initCitateMCP();
    assert.equal(server.Endpoints[endpoint], undefined);
    enabled = false;
    server.init(23120);
    await server.initCitateMCP();
    assert.equal(server.Endpoints[endpoint], undefined);
    enabled = true;
    const plugin = server.Endpoints[endpoint] = function () {};
    await server.initCitateMCP();
    assert.equal(server.Endpoints[endpoint], plugin);
    assert.equal(connection, undefined);
    delete server.Endpoints[endpoint];
    await server.initCitateMCP();
    assert.equal(connection.port, 23120);

    const body = JSON.stringify({operation: 'status', params: {marker: 'private-request'}});
    const headers = {Host: '127.0.0.1:23120', Authorization: 'Bearer ' + connection.token,
        'Content-Length': String(body.length), 'Content-Type': 'application/json'};
    server.networkStreamToString = () => body;
    const request = {method: 'POST', path: endpoint, httpVersion: '1.1',
        headers: Object.keys(headers).map(data => ({data})), getHeader: name => headers[name]};
    await new Promise((resolve, reject) => {
        server.handleRequest(request, {seizePower() {}, finish: resolve}).catch(reject);
    });
    assert.match(output, /200 OK/);
    assert.match(output, /bridgeVersion/);
    assert.match(logs.join(' '), /Authorization: \[redacted\]/);
    assert.ok(!logs.join(' ').includes(connection.token));
    assert.doesNotMatch(logs.join(' '), /private-request|bridgeVersion/);
    await Promise.all(shutdown.map(fn => fn()));
    assert.equal(server.Endpoints[endpoint], undefined);
    assert.equal(connection, null);
});

test('failed token publication rolls back the endpoint', async () => {
    const h = harness();
    h.context.IOUtils.writeJSON = async () => { throw new Error('write failed'); };
    await assert.rejects(h.start(), /write failed/);
    assert.equal(h.Zotero.Server.Endpoints['/citate-mcp/v1'], undefined);
});

test('bridge rejects missing auth and browser origins before any write', async () => {
    const h = harness(); await h.start();
    const data = {operation:'add',params:{itemType:'case',fields:{caseName:'Test'}},requestID:'one'};
    assert.match((await h.request(data,{authorization:''})).error,/Unauthorized/);
    assert.match((await h.request(data,{origin:'https://example.org'})).error,/Unauthorized/);
    assert.equal(h.saves,0);
});

test('workspace revisions and reference rename guard reject changes before mutation', async () => {
    const h = harness(); await h.start();
    const ref = {id:'ref',type:'collection',collectionID:9,owned:false};
    const root = {id:'root',type:'workspace',name:'Matter',children:[ref]};
    let renames=0;
    h.Zotero.Collections.get = () => ({key:'COLLECT1',name:'Shared'});
    h.Zotero.Workspaces = {getNodes:()=>[root],getNode:id=>id==='ref'?{node:ref,parentID:'root'}:{node:root,parentID:null},rename:async()=>{renames++;}};
    const tree = await h.request({operation:'workspaces',params:{}});
    const bad = await h.request({operation:'change_workspace_node',params:{nodeID:'ref',action:'rename',name:'Oops',expectedRevision:tree.revision},requestID:'ref-rename'});
    assert.match(bad.error,/reference/);assert.equal(renames,0);
    root.name='Changed elsewhere';
    const stale = await h.request({operation:'change_workspace_node',params:{nodeID:'root',action:'rename',name:'Oops',expectedRevision:tree.revision},requestID:'stale-tree'});
    assert.match(stale.error,/tree changed/);assert.equal(renames,0);
});

test('moving a folder across workspaces cannot introduce duplicate references', async () => {
    const h=harness(); await h.start();
    const folder={id:'folder',type:'folder',name:'Issues',children:[{id:'ref1',type:'collection',collectionID:9,owned:false}]};
    const roots=[{id:'a',type:'workspace',name:'A',children:[folder]}, {id:'b',type:'workspace',name:'B',children:[{id:'ref2',type:'collection',collectionID:9,owned:false}]}];
    let moves=0;
    h.Zotero.Collections.get=()=>({key:'COLLECT1',name:'Shared'});
    h.Zotero.Workspaces={getNodes:()=>roots,getNode:id=>({node:[folder,...roots].find(n=>n.id===id)}),moveNode:async()=>{moves++;}};
    const tree=await h.request({operation:'workspaces',params:{}});
    const result=await h.request({operation:'change_workspace_node',params:{nodeID:'folder',action:'move',parentNodeID:'b',expectedRevision:tree.revision},requestID:'duplicate-folder'});
    assert.match(result.error,/already contains/);assert.equal(moves,0);
});

test('merge refuses duplicate source keys before touching records', async () => {
    const h=harness();await h.start();
    const added=await h.request({operation:'add',params:{itemType:'case',fields:{caseName:'Fixture'}},requestID:'add'});
    const result=await h.request({operation:'preview_merge',params:{masterKey:added.key,otherKeys:[added.key]}});
    assert.match(result.error,/distinct source/);assert.equal(h.saves,1);
});
test('concurrent retries save once and reused IDs reject changed payloads', async () => {
    const h = harness(); await h.start();
    const data = {operation:'add',params:{itemType:'case',fields:{caseName:'Test'}},requestID:'one'};
    const [a,b] = await Promise.all([h.request(data),h.request(data)]);
    assert.equal(a.key,'ABCDEFGH'); assert.deepEqual(a,b); assert.equal(h.saves,1);
    assert.match((await h.request({...data,params:{...data.params,fields:{caseName:'Different'}}})).error,/different arguments/);
    assert.equal(h.saves,1);
});
test('metadata patches preserve omitted values and reject stale or invalid writes', async () => {
    const h = harness(); await h.start();
    const added = await h.request({operation:'add',params:{itemType:'case',fields:{caseName:'Original',court:'Court'},tags:['existing']},requestID:'add'});
    const updated = await h.request({operation:'edit',params:{key:added.key,fields:{caseName:'Revised'},expectedRevision:added.revision},requestID:'edit'});
    assert.equal(updated.data.court,'Court'); assert.deepEqual(updated.data.tags,[{tag:'existing'}]);
    assert.match((await h.request({operation:'edit',params:{key:added.key,fields:{court:'New'},expectedRevision:added.revision},requestID:'stale'})).error,/changed/);
    assert.match((await h.request({operation:'edit',params:{key:added.key,fields:{invented:'Oops'},expectedRevision:updated.revision},requestID:'invalid'})).error,/Invalid field/);
    assert.equal(h.saves,2); assert.equal(h.store.get(added.key).data.court,'Court');
});

function installCitationMocks(h) {
    let nextID = 100;
    for (let item of h.store.values()) item.id ||= nextID++;
    h.Zotero.locale = 'en-US';
    h.Zotero.Prefs = {
        values: {
            'export.lastStyle': 'http://juris-m.github.io/styles/litigation-indigo',
            'cite.automaticJournalAbbreviations': false,
            'cite.positionAcrossNoteBoundary': true,
            'integration.useSmallCaps': false,
            'integration.smallCapsStyleName': 'Caps',
            'integration.urlWrapping': 'minimal',
            'integration.disableIdCitations': true,
            'integration.delayedCitationStyling': true,
            'integration.inlineMacroCapture': true,
        },
        get(k) { return this.values[k]; },
    };
    h.Zotero.URI = {
        getItemURI: item => `http://zotero.org/users/local/test/items/${item.key}`,
        getURIItem: async uri => [...h.store.values()].find(i => `http://zotero.org/users/local/test/items/${i.key}` === uri) || null,
    };
    h.Zotero.Items.get = id => [...h.store.values()].find(i => i.id === id) || null;
    class DocumentData {
        constructor(str) {
            this.style = {}; this.prefs = {}; this.hereinafters = {}; this.authorities = {}; this.sessionID = null; this.dataVersion = 3;
            if (str) Object.assign(this, JSON.parse(str));
        }
        serialize() {
            return JSON.stringify({ style: this.style, prefs: this.prefs, hereinafters: this.hereinafters, authorities: this.authorities, sessionID: this.sessionID, dataVersion: 4 });
        }
    }
    h.Zotero.Integration = {
        DocumentData,
        removeSmallCapsRTF: t => t.replace(/\\scaps\d* ?/g, ''),
        formatCitationURLs: t => t,
    };
    h.Zotero.Cite = { getAbbreviation: { preloadAbbreviations() {} } };
    const styleObj = {
        styleID: 'http://juris-m.github.io/styles/litigation-indigo',
        title: 'Litigation Indigo',
        class: 'in-text',
        hasBibliography: false,
        getCiteProc(locale, fmt) {
            let mode = fmt;
            return {
                opt: { development_extensions: {} },
                sys: {
                    retrieveItem: id => {
                        const it = [...h.store.values()].find(i => i.id === id);
                        if (!it) throw new Error('missing ' + id);
                        return { id: it.id, type: 'legal_case', title: it.data.caseName, authority: it.data.court };
                    },
                    setDocumentHereinaftersByItemID() {},
                },
                setOutputFormat(f) { mode = f; },
                updateItems() {},
                rebuildProcessorState(clusters, f) {
                    mode = f || mode;
                    const seen = new Set();
                    return clusters.map(c => {
                        const parts = c.citationItems.map(ci => {
                            const item = this.sys.retrieveItem(ci.id);
                            const isShort = seen.has(ci.id) && ci['citate-form'] !== 'full';
                            seen.add(ci.id);
                            const title = isShort ? item.title.split(' ')[0] : item.title;
                            const loc = ci.locator ? (isShort ? `, at ${ci.locator}` : `, ${ci.locator}`) : '';
                            const pre = ci.prefix || '';
                            const suf = ci.suffix || '';
                            if (mode === 'rtf') return `${pre}{\\i ${title}}${loc}${suf}`;
                            return `${pre}<i>${title}</i>${loc}${suf}`;
                        });
                        return [c.citationID, c.properties?.noteIndex || 0, parts.join('; ')];
                    });
                },
            };
        },
    };
    h.Zotero.Styles = {
        async init() {},
        get: id => id === styleObj.styleID ? styleObj : null,
        getAll: () => ({ [styleObj.styleID]: styleObj }),
    };
    h.context.DOMParser = class {
        parseFromString(html) {
            // Minimal test DOMParser for <i>text</i> fragments.
            const inner = html.match(/<body>([\s\S]*)<\/body>/i)?.[1] || html;
            const children = [];
            let rest = inner;
            while (rest.length) {
                const m = rest.match(/<(i|b|u|sup|sub)>([\s\S]*?)<\/\1>/i);
                if (!m) { children.push({ nodeType: 3, nodeValue: rest }); break; }
                if (m.index > 0) children.push({ nodeType: 3, nodeValue: rest.slice(0, m.index) });
                children.push({ nodeType: 1, tagName: m[1].toUpperCase(), getAttribute: () => '', childNodes: [{ nodeType: 3, nodeValue: m[2] }] });
                rest = rest.slice(m.index + m[0].length);
            }
            return { body: { nodeType: 1, tagName: 'BODY', getAttribute: () => '', childNodes: children } };
        }
    };
}

test('citation_styles, prepare_citation, and format_document_citations build native payloads and protect manual edits', async () => {
    const h = harness(); await h.start();
    const added = await h.request({operation:'add',params:{itemType:'case',fields:{caseName:'Smith v. Jones',court:'N.C.'}},requestID:'add-case'});
    installCitationMocks(h);

    const styles = await h.request({operation:'citation_styles',params:{}});
    assert.equal(styles.defaultStyleID, 'http://juris-m.github.io/styles/litigation-indigo');
    assert.equal(styles.styles.length, 1);

    const first = await h.request({operation:'prepare_citation',params:{items:[{key:added.key,locator:'123'}]}});
    assert.equal(first.documentDataInitialized, true);
    assert.match(first.fieldCode, /^ADDIN ZOTERO_ITEM CSL_CITATION \{/);
    assert.equal(first.plainText, 'Smith v. Jones, 123');
    assert.deepEqual(first.runs, [{text:'Smith v. Jones',italic:true},{text:', 123'}]);
    assert.equal(first.cslCitation.properties.plainCitation, first.plainText);

    // Second citation referencing the same case with precedingCitations gets short form.
    const second = await h.request({operation:'prepare_citation',params:{
        documentData: first.documentData,
        precedingCitations: [first.cslCitation],
        items: [{key:added.key, locator:'125'}]
    }});
    assert.equal(second.documentDataInitialized, false);
    assert.equal(second.plainText, 'Smith, at 125');

    // Reject conflicting styleID when documentData already specifies a style.
    const badStyle = await h.request({operation:'prepare_citation',params:{documentData:first.documentData,styleID:'other-style',items:[{key:added.key}]}});
    assert.match(badStyle.error, /already configured/);

    // format_document_citations updates stale full->short and skips manually modified citations.
    const staleSecond = JSON.parse(JSON.stringify(first.cslCitation));
    staleSecond.citationID = 'second99';
    // Existing documents may still contain affixes and multiple authorities.
    Object.assign(staleSecond.citationItems[0], { prefix: 'See ', suffix: ' (holding)' });
    staleSecond.citationItems.push({...first.cslCitation.citationItems[0], locator:'126'});
    const refreshed = await h.request({operation:'format_document_citations',params:{
        documentData: first.documentData,
        citations: [
            { index: 0, noteIndex: 0, cslCitation: first.cslCitation, currentPlainText: first.plainText },
            { index: 1, noteIndex: 0, cslCitation: staleSecond, currentPlainText: staleSecond.properties.plainCitation },
            { index: 2, noteIndex: 0, cslCitation: second.cslCitation, currentPlainText: 'Manually edited text' },
        ],
    }});
    assert.equal(refreshed.results[0].changed, false);
    assert.equal(refreshed.results[1].changed, true);
    assert.equal(refreshed.results[1].plainText, 'See Smith, at 123 (holding); Smith, at 126');
    assert.equal(refreshed.results[2].changed, false);
    assert.equal(refreshed.results[2].skippedReason, 'manually_modified');
});

test('one citeproc batch gives each occurrence its own field in context', async () => {
    const h = harness(); await h.start();
    for (const [key, caseName] of [['CASE0001','Smith v. Jones'],['CASE0002','Doe v. Roe']]) {
        const item = new h.Zotero.Item('case');
        item.key = key;
        item.data.caseName = caseName;
        await item.save();
    }
    installCitationMocks(h);
    const a = {key:'CASE0001', locator:'22'}, b = {key:'CASE0002'};
    const prepare = params => h.request({operation:'prepare_citations', params});
    const prior = await prepare({items:[b]});
    const batch = await prepare({items:[a, b, {...a,locator:'25'}, {...b,citateForm:'full'}],
        precedingCitations:[prior.results[0].cslCitation], noteIndex:3, documentData: prior.documentData});
    assert.equal(batch.documentDataInitialized, false);
    assert.deepEqual(batch.results.map(r => r.plainText), ['Smith v. Jones, 22','Doe','Smith, at 25','Doe v. Roe']);
    assert.equal(new Set(batch.results.map(r => r.citationID)).size, 4);
    for (const r of batch.results) {
        assert.equal(r.cslCitation.citationItems.length, 1);
        assert.equal(r.cslCitation.properties.noteIndex, 3);
        assert.deepEqual(JSON.parse(r.fieldCode.slice(r.fieldCode.indexOf('{'))), r.cslCitation);
    }
    for (const k of ['prefix','suffix']) assert.match((await prepare({items:[{...a,[k]:'text'}]})).error,/outside/);
    assert.match((await h.request({operation:'prepare_citation',params:{items:[a,b]}})).error,/separate fields/);
});
