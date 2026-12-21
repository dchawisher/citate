/* Citate MCP Bridge. All library mutations use Citate's object APIs. */
/* global Zotero, Services, Components, IOUtils, PathUtils, ChromeUtils, DOMParser, crypto */
"use strict";

const ENDPOINT = "/citate-mcp/v1";
const VERSION = "0.4.0";
const CSL_CITATION_SCHEMA = "https://github.com/citation-style-language/schema/raw/master/csl-citation.json";
const URL_WRAPPING_MODES = new Set(["minimal", "aggressive"]);
const VALID_CITATE_FORMS = new Set(["full", "avoid-id"]);
const WRITES = new Set(["add", "edit", "import_pdf", "snapshot", "annotate", "edit_annotation", "create_workspace", "create_workspace_node", "change_workspace_node", "create_collection", "edit_collection", "collection_membership", "merge_authorities"]);
let token = null;
let connectionPath = null;
let queue = Promise.resolve();
const requests = new Map();

function fail(message) { throw new Error(message); }
function requireKey(key) {
    if (typeof key !== "string" || !/^[A-Z0-9]{8}$/.test(key)) fail("Expected an eight-character Citate item key.");
}
function libraryID(p) {
    let id = p.libraryID ?? Zotero.Libraries.userLibraryID;
    if (!Number.isInteger(id) || !Zotero.Libraries.get(id)) fail("Library does not exist.");
    return id;
}
function writable(id, files = false) {
    let library = Zotero.Libraries.get(id);
    if (!library.editable || (files && !library.filesEditable)) fail("Library is read-only for this operation.");
}
async function itemFor(p, field = "key") {
    requireKey(p[field]);
    let item = await Zotero.Items.getByLibraryAndKeyAsync(libraryID(p), p[field]);
    if (!item || item.deleted) fail("Item not found or in trash.");
    await item.loadAllData();
    return item;
}
function requireAuthority(item) {
    if (!item.isRegularItem()) fail("Expected an authority, not an attachment, note, or annotation.");
}
function requireAttachment(item) {
    if (!item.isAttachment() || !["application/pdf", "text/html"].includes(item.attachmentContentType)) fail("Expected a PDF or HTML attachment.");
}
function revision(item) {
    return Zotero.Utilities.Internal.md5(JSON.stringify(item.toJSON()));
}
function requireRevision(item, expected) {
    if (!expected || revision(item) !== expected) fail("Item changed since it was read. Read it again and reapply the edit.");
}
function serialize(item) {
    return { key: item.key, libraryID: item.libraryID, revision: revision(item), data: item.toJSON() };
}
function page(items, p) {
    let offset = p.offset ?? 0, limit = p.limit ?? 50;
    if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 200) fail("Invalid pagination.");
    return { total: items.length, offset, nextOffset: offset + limit < items.length ? offset + limit : null, items: items.slice(offset, offset + limit) };
}
function stringList(value, name) {
    if (!Array.isArray(value) || value.some(v => typeof v !== "string")) fail(`${name} must be an array of strings.`);
    return value;
}
function validateMetadata(typeID, p, id) {
    if (!p.fields || typeof p.fields !== "object" || Array.isArray(p.fields)) fail("fields must be an object.");
    for (let [name, value] of Object.entries(p.fields)) {
        let field = Zotero.ItemFields.getID(name);
        if (!field || !Zotero.ItemFields.isValidForType(field, typeID) || typeof value !== "string") fail(`Invalid field/value for this authority type: ${name}`);
    }
    if (p.creators != null) {
        if (!Array.isArray(p.creators)) fail("creators must be an array.");
        let roles = new Set(Zotero.CreatorTypes.getTypesForItemType(typeID).map(t => Zotero.CreatorTypes.getName(t.id)));
        for (let creator of p.creators) {
            if (!creator || !roles.has(creator.creatorType) || !(typeof creator.name === "string" || typeof creator.lastName === "string")) fail("Invalid creator or creatorType for this authority type.");
        }
    }
    if (p.tags != null) stringList(p.tags, "tags");
    if (p.collections != null) {
        for (let key of stringList(p.collections, "collections")) {
            requireKey(key);
            let collection = Zotero.Collections.getByLibraryAndKey(id, key);
            if (!collection || collection.deleted) fail(`Collection not found in this library: ${key}`);
        }
    }
}
function metadataJSON(item, p) {
    let data = { ...item.toJSON(), ...p.fields };
    if (p.creators != null) data.creators = p.creators;
    if (p.tags != null) data.tags = p.tags.map(tag => ({ tag }));
    if (p.collections != null) data.collections = p.collections;
    return data;
}
function parseHTML(html) {
    return new DOMParser().parseFromString(html, "text/html");
}
function semanticModule() {
    return ChromeUtils.importESModule("chrome://zotero/content/citateSemanticSnapshot.mjs").CitateSemanticSnapshot;
}
async function hashBytes(bytes) {
    let hash = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
}
async function annotationJSON(item) {
    await item.loadAllData();
    return { ...Zotero.Annotations.toJSONSync(item), revision: revision(item) };
}

function requireName(name) {
    if (typeof name !== "string" || !name.trim() || name.length > 500) fail("Name must contain 1–500 characters.");
    return name.trim();
}
function workspaceModel() {
    if (!Zotero.Workspaces) fail("This Citate version does not support workspaces.");
    return Zotero.Workspaces;
}
function workspaceNode(id) {
    if (typeof id !== "string" || !id) fail("Workspace node ID is required.");
    let found = workspaceModel().getNode(id);
    if (!found) fail("Workspace node not found.");
    return found;
}
function workspaceTree() {
    let model = workspaceModel();
    let enrich = node => {
        let collection = node.collectionID ? Zotero.Collections.get(node.collectionID) : null;
        return { ...node, name: collection?.name ?? node.name, collectionKey: collection?.key ?? null,
            kind: node.type === "collection" ? (node.owned ? "owned_collection" : "reference") : node.type,
            ...(node.children ? { children: node.children.map(enrich) } : {}) };
    };
    let nodes = model.getNodes().map(enrich);
    return { libraryID: Zotero.Libraries.userLibraryID, revision: Zotero.Utilities.Internal.md5(JSON.stringify(nodes)), nodes };
}
function requireWorkspaceRevision(expected) {
    if (!expected || expected !== workspaceTree().revision) fail("Workspace tree changed. Read it again before editing.");
}
function walkNodes(node) { return [node, ...(node.children || []).flatMap(walkNodes)]; }
function rootForNode(id) {
    return workspaceModel().getNodes().find(root => walkNodes(root).some(n => n.id === id));
}
async function collectionFor(p, field = "key") {
    requireKey(p[field]);
    let c = await Zotero.Collections.getByLibraryAndKeyAsync(libraryID(p), p[field]);
    if (!c || c.deleted) fail("Collection not found or in trash.");
    await c.loadAllData();
    return c;
}
function collectionJSON(c) {
    let data = c.toJSON();
    return { key: c.key, libraryID: c.libraryID, data,
        revision: Zotero.Utilities.Internal.md5(JSON.stringify(data)),
        workspaceContainer: !!Zotero.Workspaces?.isContainerCollection(c.id),
        workspaceOwned: !!Zotero.Workspaces?.isOwnedCollection(c.id) };
}
function checkWorkspaceMove(nodeID, parentID) {
    let found = workspaceNode(nodeID);
    if (!parentID) return; // Native model validates root promotion/reordering.
    let parent = workspaceNode(parentID).node;
    if (parent.type === "collection") fail("A collection node cannot contain other workspace nodes.");
    if (walkNodes(found.node).some(n => n.id === parentID)) fail("Cannot move a node into its own descendant.");
    let sourceRoot = rootForNode(nodeID), targetRoot = rootForNode(parentID);
    if (sourceRoot?.id !== targetRoot?.id) {
        let moved = walkNodes(found.node).filter(n => n.type === "collection");
        let existing = new Set(walkNodes(targetRoot).filter(n => n.type === "collection").map(n => n.collectionID));
        if (moved.some(n => existing.has(n.collectionID))) fail("Target workspace already contains a collection in this subtree.");
    }
}
async function mergePlan(p) {
    let master = await itemFor(p, "masterKey");
    requireAuthority(master);
    let keys = stringList(p.otherKeys, "otherKeys");
    if (!keys.length || keys.length > 20 || new Set([master.key, ...keys]).size !== keys.length + 1) fail("Choose 1–20 distinct source authorities, excluding the survivor.");
    let items = [master];
    for (let key of keys) {
        let other = await itemFor({ ...p, key });
        requireAuthority(other);
        if (other.itemTypeID !== master.itemTypeID) fail("Merged authorities must have the same item type.");
        items.push(other);
    }
    validateMetadata(master.itemTypeID, { fields: p.fields || {} }, master.libraryID);
    let effective = { ...master.toJSON(), ...(p.fields || {}) };
    let draft = new Zotero.Item(master.itemType);
    draft.libraryID = master.libraryID;
    let validated = { ...effective };
    delete validated.key; delete validated.version;
    draft.fromJSON(validated, { strict: true });
    // Include descendants so an annotation or attachment change invalidates a
    // previously reviewed merge, even if its parent metadata is unchanged.
    let state = [], records = [], affectedIDs = [];
    async function capture(item) {
        await item.loadAllData();
        affectedIDs.push(item.id);
        let entry = { ...serialize(item) };
        if (item.isFileAttachment()) entry.fileHash = await item.attachmentHash;
        state.push(entry);
        if (item.isRegularItem()) {
            for (let id of [...item.getAttachments(true), ...item.getNotes(true)]) await capture(await Zotero.Items.getAsync(id));
        } else if (item.isFileAttachment()) {
            for (let a of item.getAnnotations(true)) await capture(a);
        }
    }
    for (let item of items) {
        await capture(item);
        records.push({ ...serialize(item), attachments: item.getAttachments().length, notes: item.getNotes().length });
    }
    state.sort((a, b) => a.key.localeCompare(b.key));
    let conflicts = {};
    let fields = Zotero.ItemFields.getItemTypeFields(master.itemTypeID).map(id => Zotero.ItemFields.getName(id));
    for (let name of [...fields, "creators"]) {
        let values = records.map(r => ({ key: r.key, value: r.data[name] ?? "" }));
        if (new Set(values.map(v => JSON.stringify(v.value))).size > 1) conflicts[name] = values;
    }
    let canonicalFields = Object.fromEntries(Object.entries(p.fields || {}).sort(([a], [b]) => a.localeCompare(b)));
    let previewToken = Zotero.Utilities.Internal.md5(JSON.stringify([master.key, keys, canonicalFields, state]));
    return { master, others: items.slice(1), effective, affectedIDs,
        public: { previewToken, survivor: master.key, records, conflicts, resultingMetadata: effective,
            behavior: "Survivor metadata (plus explicit field overrides) wins. Citate combines collections, tags, notes and relations; applies its native PDF/snapshot attachment merging and annotation archival rules; and moves source authorities to Trash. Restoring source records alone is not a complete undo." } };
}

async function organize(operation, p) {
    if (operation === "workspaces") return workspaceTree();
    if (operation === "workspace") {
        let found = workspaceNode(p.nodeID), model = workspaceModel();
        let tree = workspaceTree();
        let node = tree.nodes.flatMap(walkNodes).find(n => n.id === p.nodeID);
        let destination = Zotero.Collections.get(model.getDropTargetCollectionID(p.nodeID));
        return { revision: tree.revision, node, parentID: found.parentID,
            destinationCollectionKey: destination?.key || null,
            memberCollections: model.getMemberCollectionIDs(p.nodeID).map(id => collectionJSON(Zotero.Collections.get(id))) };
    }
    if (["create_workspace", "create_workspace_node", "change_workspace_node"].includes(operation)) {
        writable(Zotero.Libraries.userLibraryID);
        let model = workspaceModel(), id;
        if (operation === "create_workspace") {
            id = await model.createWorkspace(requireName(p.name));
        } else {
            requireWorkspaceRevision(p.expectedRevision);
            if (operation === "create_workspace_node") {
                let parent = workspaceNode(p.parentNodeID).node;
                if (parent.type === "collection") fail("Parent must be a workspace or folder.");
                if (p.kind === "folder") id = await model.createFolder(p.parentNodeID, requireName(p.name));
                else if (p.kind === "collection") id = await model.createCollection(p.parentNodeID, requireName(p.name));
                else if (p.kind === "reference") {
                    let c = await collectionFor({ key: p.collectionKey, libraryID: Zotero.Libraries.userLibraryID });
                    requireWorkspaceRevision(p.expectedRevision);
                    if (model.workspaceContainsCollection(rootForNode(p.parentNodeID).id, c.id)) fail("Workspace already contains this collection.");
                    id = await model.addCollectionRef(p.parentNodeID, c.id);
                } else fail("Unknown workspace node kind.");
            } else {
                let node = workspaceNode(p.nodeID).node;
                id = node.id;
                if (p.action === "rename") {
                    if (node.type === "collection" && !node.owned) fail("This is a reference. Rename the library collection explicitly with edit_collection.");
                    await model.rename(id, requireName(p.name));
                } else if (p.action === "move") {
                    if (p.index != null && (!Number.isInteger(p.index) || p.index < 0)) fail("index must be a nonnegative integer.");
                    checkWorkspaceMove(id, p.parentNodeID);
                    await model.moveNode(id, p.parentNodeID || null, p.index ?? null);
                } else if (p.action === "remove") {
                    if (!["keep", "trash"].includes(p.ownedDisposition)) fail("Choose whether to keep or trash owned collections.");
                    await model.removeNode(id, { ownedDisposition: p.ownedDisposition });
                } else fail("Unknown workspace action.");
            }
        }
        return { nodeID: id, ...workspaceTree() };
    }
    if (operation === "collection") {
        let c = await collectionFor(p);
        let result = page(c.getChildItems().filter(i => i.isRegularItem()).sort((a, b) => a.key.localeCompare(b.key)), p);
        result.items = await Promise.all(result.items.map(async i => { await i.loadAllData(); return serialize(i); }));
        return { ...collectionJSON(c), children: c.getChildCollections().map(collectionJSON), authorities: result };
    }
    if (operation === "create_collection") {
        let id = libraryID(p); writable(id);
        let parent = p.parentKey ? await collectionFor({ ...p, key: p.parentKey }) : null;
        if (parent && Zotero.Workspaces?.isOwnedCollection(parent.id)) fail("Use create_workspace_node for workspace-owned hierarchy.");
        let c = new Zotero.Collection();
        c.libraryID = id; c.name = requireName(p.name); c.parentID = parent?.id || null;
        await c.saveTx(); await c.loadAllData();
        return collectionJSON(c);
    }
    if (operation === "edit_collection") {
        let c = await collectionFor(p); writable(c.libraryID);
        if (Zotero.Workspaces?.isOwnedCollection(c.id)) fail("Use change_workspace_node to rename or move workspace-owned collections.");
        let name = p.name == null ? c.name : requireName(p.name);
        let parent = p.move ? (p.parentKey ? await collectionFor({ ...p, key: p.parentKey }) : null) : undefined;
        if (parent && (parent.id === c.id || c.hasDescendent("collection", parent.id))) fail("Cannot move a collection into itself or its descendant.");
        if (parent && Zotero.Workspaces?.isOwnedCollection(parent.id)) fail("Use a workspace reference; regular collections cannot be moved into workspace-owned hierarchy here.");
        await Zotero.DB.executeTransaction(async () => {
            if (collectionJSON(c).revision !== p.expectedRevision) fail("Collection changed. Read it again before editing.");
            c.name = name;
            if (p.move) c.parentID = parent?.id || null;
            await c.save();
        });
        return collectionJSON(c);
    }
    if (operation === "collection_membership") {
        let c = await collectionFor(p); writable(c.libraryID);
        if (!["add", "remove", "move"].includes(p.action)) fail("Unknown collection membership action.");
        let source = p.action === "move" ? await collectionFor({ ...p, key: p.sourceKey }) : null;
        if (source?.id === c.id) fail("Source and destination collections must differ.");
        let keys = stringList(p.itemKeys, "itemKeys");
        if (!keys.length || keys.length > 200 || new Set(keys).size !== keys.length) fail("Provide 1–200 distinct authority keys.");
        let items = [];
        for (let key of keys) { let item = await itemFor({ ...p, key }); requireAuthority(item); items.push(item); }
        await Zotero.DB.executeTransaction(async () => {
            if (source && items.some(i => !i.getCollections().includes(source.id))) fail("Every moved authority must belong to the specified source collection.");
            for (let item of items) {
                if (p.action === "remove") item.removeFromCollection(c.id);
                else item.addToCollection(c.id);
                if (source) item.removeFromCollection(source.id);
                await item.save();
            }
        });
        return { collectionKey: c.key, action: p.action, authorities: items.map(serialize) };
    }
    if (operation === "preview_merge" || operation === "merge_authorities") {
        let plan = await mergePlan(p);
        if (operation === "preview_merge") return plan.public;
        writable(plan.master.libraryID, true);
        if (!p.previewToken || plan.public.previewToken !== p.previewToken) fail("Merge preview is stale or does not match these choices. Preview again.");
        let { mergeItems } = ChromeUtils.importESModule("chrome://zotero/content/mergeItems.mjs");
        plan.master.fromJSON(plan.effective, { strict: true });
        try { await mergeItems(plan.master, plan.others); }
        catch (error) {
            // Native merge is transactional; also discard unsaved cached field
            // overrides and reload descendants after rollback.
            await Zotero.Items.reload(plan.affectedIDs, null, true);
            throw error;
        }
        await plan.master.loadAllData();
        return { survivor: serialize(plan.master), trashedSourceKeys: plan.others.map(i => i.key), behavior: plan.public.behavior };
    }
    fail("Unknown organization operation.");
}

function randomCitationID(len = 8) {
    if (Zotero.Utilities?.randomString) return Zotero.Utilities.randomString(len);
    const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let out = "";
    for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
}
function citationDefaults() {
    let pref = (name, fallback) => {
        try { let v = Zotero.Prefs?.get(name); return v === undefined ? fallback : v; }
        catch { return fallback; }
    };
    let urlWrapping = pref("integration.urlWrapping", "minimal");
    if (!URL_WRAPPING_MODES.has(urlWrapping)) urlWrapping = "minimal";
    return {
        styleID: pref("export.lastStyle", "http://www.zotero.org/styles/chicago-shortened-notes-bibliography"),
        locale: Zotero.locale || "en-US",
        automaticJournalAbbreviations: !!pref("cite.automaticJournalAbbreviations", false),
        useSmallCaps: !!pref("integration.useSmallCaps", false),
        smallCapsStyleName: pref("integration.smallCapsStyleName", "Caps") ?? "",
        urlWrapping,
        disableIdCitations: !!pref("integration.disableIdCitations", true),
        delayedCitationStyling: pref("integration.delayedCitationStyling", true) !== false,
        inlineMacroCapture: pref("integration.inlineMacroCapture", true) !== false,
        tableOfAuthoritiesEnabled: false,
        positionAcrossNoteBoundary: !!pref("cite.positionAcrossNoteBoundary", true),
    };
}
function locatorParserModule() {
    if (typeof ChromeUtils === "undefined") return null;
    try { return ChromeUtils.importESModule("chrome://zotero/content/integration/citationDialog/locatorParser.mjs"); }
    catch { return null; }
}
function normalizeDocPrefs(data, defaults, styleObj, requestedNoteType) {
    data.prefs ||= {};
    data.hereinafters = data.hereinafters && typeof data.hereinafters === "object" && !Array.isArray(data.hereinafters) ? data.hereinafters : {};
    data.authorities = data.authorities && typeof data.authorities === "object" && !Array.isArray(data.authorities) ? data.authorities : {};
    const boolPref = (k, fallback) => data.prefs[k] === undefined ? fallback : (typeof data.prefs[k] === "string" ? data.prefs[k] === "true" : !!data.prefs[k]);
    data.prefs.fieldType ||= "Field";
    data.prefs.automaticJournalAbbreviations = boolPref("automaticJournalAbbreviations", defaults.automaticJournalAbbreviations);
    data.prefs.tableOfAuthoritiesEnabled = boolPref("tableOfAuthoritiesEnabled", false);
    data.prefs.useSmallCaps = boolPref("useSmallCaps", defaults.useSmallCaps);
    if (data.prefs.smallCapsStyleName === undefined || (data.prefs.smallCapsStyleName === "" && !data.prefs.smallCapsStyleNameInitialized)) {
        data.prefs.smallCapsStyleName = defaults.smallCapsStyleName;
    }
    data.prefs.smallCapsStyleNameInitialized = true;
    if (!URL_WRAPPING_MODES.has(data.prefs.urlWrapping)) data.prefs.urlWrapping = defaults.urlWrapping;
    data.prefs.disableIdCitations = boolPref("disableIdCitations", defaults.disableIdCitations);
    data.prefs.delayedCitationStyling = boolPref("delayedCitationStyling", defaults.delayedCitationStyling);
    data.prefs.inlineMacroCapture = boolPref("inlineMacroCapture", defaults.inlineMacroCapture);
    data.prefs.inlineMacroCaptureVersion = Math.max(2, Number(data.prefs.inlineMacroCaptureVersion) || 0);
    if (styleObj.class === "note") {
        let nt = Number(data.prefs.noteType);
        if (nt !== 1 && nt !== 2) nt = requestedNoteType === 2 ? 2 : 1;
        data.prefs.noteType = nt;
    } else {
        data.prefs.noteType = 0;
    }
}
async function resolveDocumentContext(p) {
    if (!Zotero.Styles) fail("This Citate version does not expose citation styles.");
    if (Zotero.Styles.init) await Zotero.Styles.init();
    let defaults = citationDefaults();
    let hasExisting = typeof p.documentData === "string" && p.documentData.trim().length > 0;
    let data = null;
    if (hasExisting) {
        if (Zotero.Integration?.DocumentData) {
            try { data = new Zotero.Integration.DocumentData(p.documentData); } catch { data = null; }
        }
    }
    let initialized = !(data && data.style?.styleID && data.prefs?.fieldType);
    if (!initialized && p.styleID && p.styleID !== data.style.styleID) {
        fail(`Document is already configured with citation style '${data.style.styleID}'. Omit style_id to use the document's existing style.`);
    }
    let styleID = initialized ? (p.styleID || defaults.styleID) : data.style.styleID;
    let styleObj = Zotero.Styles.get(styleID);
    if (!styleObj) fail(`Citation style not found in Citate: ${styleID}. Call list_citation_styles to see installed styles.`);
    let locale = initialized ? (p.locale || defaults.locale) : (data.style.locale || p.locale || defaults.locale);
    if (initialized) {
        data = Zotero.Integration?.DocumentData ? new Zotero.Integration.DocumentData() : { style: {}, prefs: {}, hereinafters: {}, authorities: {}, serialize() { return JSON.stringify({ style: this.style, prefs: this.prefs, hereinafters: this.hereinafters, authorities: this.authorities, sessionID: this.sessionID, zoteroVersion: Zotero.version, dataVersion: 4 }); } };
        data.dataVersion = 3;
        data.sessionID = randomCitationID(8);
        data.style = { styleID, locale, hasBibliography: !!styleObj.hasBibliography, bibliographyStyleHasBeenSet: false };
    } else {
        data.style.hasBibliography = !!styleObj.hasBibliography;
        data.style.locale = locale;
    }
    normalizeDocPrefs(data, defaults, styleObj, p.noteType);
    return { data, initialized, styleObj, styleID, locale, defaults };
}
function formatRTFCitation(text, useSmallCaps, urlWrapping) {
    let out = String(text ?? "");
    if (!useSmallCaps) {
        out = Zotero.Integration?.removeSmallCapsRTF ? Zotero.Integration.removeSmallCapsRTF(out) : out.replace(/\\scaps\d* ?/g, "");
    }
    if (Zotero.Integration?.formatCitationURLs && URL_WRAPPING_MODES.has(urlWrapping)) {
        out = Zotero.Integration.formatCitationURLs(out, urlWrapping, { rtf: true });
    }
    return out;
}
function formatPlainURLs(text, urlWrapping) {
    if (Zotero.Integration?.formatCitationURLs && URL_WRAPPING_MODES.has(urlWrapping)) {
        return Zotero.Integration.formatCitationURLs(text, urlWrapping, { rtf: false });
    }
    return text;
}
function mergeCitationRuns(runs) {
    const keys = ["italic", "bold", "underline", "smallCaps", "superscript", "subscript"];
    let out = [];
    for (let run of runs) {
        if (!run.text) continue;
        let clean = { text: run.text };
        for (let k of keys) if (run[k]) clean[k] = true;
        let prev = out[out.length - 1];
        if (prev && keys.every(k => !!prev[k] === !!clean[k])) prev.text += clean.text;
        else out.push(clean);
    }
    return out;
}
function parseHTMLToRuns(html, useSmallCaps, urlWrapping) {
    let source = String(html ?? "");
    if (typeof DOMParser === "undefined") {
        let plain = formatPlainURLs(source.replace(/<[^>]+>/g, ""), urlWrapping);
        return { runs: plain ? [{ text: plain }] : [], plainText: plain };
    }
    let doc = parseHTML(`<!doctype html><html><body>${source}</body></html>`);
    let rawRuns = [];
    function walk(node, fmt) {
        if (node.nodeType === 3) {
            if (node.nodeValue) rawRuns.push({ ...fmt, text: formatPlainURLs(node.nodeValue, urlWrapping) });
            return;
        }
        if (node.nodeType !== 1) return;
        let tag = node.tagName.toLowerCase();
        if (tag === "br") { rawRuns.push({ ...fmt, text: "\n" }); return; }
        let next = { ...fmt };
        if (tag === "i" || tag === "em") next.italic = true;
        else if (tag === "b" || tag === "strong") next.bold = true;
        else if (tag === "u") next.underline = true;
        else if (tag === "sup") { next.superscript = true; next.subscript = false; }
        else if (tag === "sub") { next.subscript = true; next.superscript = false; }
        let style = node.getAttribute("style") || "";
        if (style) {
            if (/font-style\s*:\s*italic/i.test(style)) next.italic = true;
            else if (/font-style\s*:\s*normal/i.test(style)) next.italic = false;
            if (/font-weight\s*:\s*(bold|[6-9]00)/i.test(style)) next.bold = true;
            else if (/font-weight\s*:\s*(normal|[1-4]00)/i.test(style)) next.bold = false;
            if (/font-variant(?:-caps)?\s*:\s*small-caps/i.test(style)) next.smallCaps = true;
            else if (/font-variant(?:-caps)?\s*:\s*normal/i.test(style)) next.smallCaps = false;
            if (/text-decoration[^:]*:\s*[^;]*underline/i.test(style)) next.underline = true;
            else if (/text-decoration[^:]*:\s*none/i.test(style)) next.underline = false;
            if (/vertical-align\s*:\s*super/i.test(style)) { next.superscript = true; next.subscript = false; }
            else if (/vertical-align\s*:\s*sub/i.test(style)) { next.subscript = true; next.superscript = false; }
        }
        if (!useSmallCaps) next.smallCaps = false;
        for (let child of node.childNodes) walk(child, next);
    }
    walk(doc.body, {});
    let runs = mergeCitationRuns(rawRuns);
    return { runs, plainText: runs.map(r => r.text).join("") };
}
async function resolveExistingCitationItem(rawItem, embeddedMap) {
    let uris = Array.isArray(rawItem.uris) ? rawItem.uris.filter(u => typeof u === "string" && u) : (typeof rawItem.uri === "string" && rawItem.uri ? [rawItem.uri] : []);
    let zoteroItem = null;
    for (let uri of uris) {
        if (Zotero.URI?.getURIItem) {
            try {
                let candidate = await Zotero.URI.getURIItem(uri);
                if (candidate && !candidate.deleted) { zoteroItem = candidate; break; }
            } catch {}
        }
        if (Zotero.Relations?.getByPredicateAndObject && Zotero.Relations.replacedItemPredicate) {
            try {
                let replaced = await Zotero.Relations.getByPredicateAndObject("item", Zotero.Relations.replacedItemPredicate, uri);
                if (replaced?.length && !replaced[0].deleted) { zoteroItem = replaced[0]; break; }
            } catch {}
        }
    }
    if (!zoteroItem && typeof rawItem.id === "number" && Zotero.Items?.get) {
        let candidate = Zotero.Items.get(rawItem.id);
        if (candidate && !candidate.deleted) zoteroItem = candidate;
    }
    if (zoteroItem) {
        await zoteroItem.loadAllData();
        let currentURI = Zotero.URI?.getItemURI ? Zotero.URI.getItemURI(zoteroItem) : null;
        let outURIs = [...uris];
        if (currentURI && !outURIs.includes(currentURI)) outURIs.push(currentURI);
        return { id: zoteroItem.id, uris: outURIs, item: zoteroItem, embedded: false };
    }
    if (rawItem.itemData && typeof rawItem.itemData === "object") {
        let syntheticID = `mcp-embedded/${embeddedMap.size + 1}`;
        let itemData = JSON.parse(JSON.stringify(rawItem.itemData));
        if (itemData.shortTitle && !itemData["title-short"]) { itemData["title-short"] = itemData.shortTitle; delete itemData.shortTitle; }
        itemData.id = syntheticID;
        embeddedMap.set(syntheticID, itemData);
        return { id: syntheticID, uris, itemData, embedded: true };
    }
    fail("A cited authority in this document is missing from your Citate library and has no embedded itemData.");
}
function copyCitationItemFields(source, target) {
    const allowed = ["locator", "label", "citate-locators", "suppress-author", "suppress-title", "author-only", "prefix", "citate-form", "suffix", "ignoreRetraction"];
    for (let k of allowed) if (source[k] !== undefined) target[k] = source[k];
}
function createCiteprocEngine(ctx, embeddedMap, resolvedItemURIs) {
    let engine = ctx.styleObj.getCiteProc(ctx.locale, "rtf", {
        automaticJournalAbbreviations: !!ctx.data.prefs.automaticJournalAbbreviations,
        disableIdPositions: !!ctx.data.prefs.disableIdCitations,
        cacheItems: true,
    });
    if (engine.opt?.development_extensions) {
        engine.opt.development_extensions.wrap_url_and_doi = false;
        engine.opt.development_extensions.carry_intext_positions_to_notes = !!ctx.defaults.positionAcrossNoteBoundary;
    }
    if (engine.sys?.retrieveItem) {
        let origRetrieve = engine.sys.retrieveItem.bind(engine.sys);
        engine.sys.retrieveItem = id => embeddedMap.has(id) ? embeddedMap.get(id) : origRetrieve(id);
    }
    if (engine.sys?.setDocumentHereinaftersByItemID && ctx.data.hereinafters) {
        let byID = {};
        for (let [k, val] of Object.entries(ctx.data.hereinafters)) {
            if (!val) continue;
            if (k.startsWith("item:")) byID[k.slice(5)] = val;
            else if (k.startsWith("uri:")) {
                let uri = k.slice(4);
                let matchedID = resolvedItemURIs.get(uri);
                if (matchedID !== undefined) byID[matchedID] = val;
            }
        }
        engine.sys.setDocumentHereinaftersByItemID(byID);
    }
    return engine;
}
function runCiteprocClusters(engine, clusters, useSmallCaps, urlWrapping) {
    for (let c of clusters) Zotero.Cite?.getAbbreviation?.preloadAbbreviations?.(engine, c);
    if (engine.setOutputFormat) engine.setOutputFormat("rtf");
    if (engine.updateItems) engine.updateItems([]);
    let rtfOut = engine.rebuildProcessorState(clusters, "rtf", []);
    if (engine.setOutputFormat) engine.setOutputFormat("html");
    if (engine.updateItems) engine.updateItems([]);
    let htmlOut = engine.rebuildProcessorState(clusters, "html", []);
    return clusters.map((cluster, idx) => {
        let rawRTF = Array.isArray(rtfOut) ? (rtfOut[idx]?.[2] ?? "") : "";
        let rawHTML = Array.isArray(htmlOut) ? (htmlOut[idx]?.[2] ?? "") : "";
        let formattedCitation = formatRTFCitation(rawRTF, useSmallCaps, urlWrapping);
        let { runs, plainText } = parseHTMLToRuns(rawHTML, useSmallCaps, urlWrapping);
        return { formattedCitation, runs, plainText };
    });
}
async function buildCitationItemFromSpec(spec, engine, locatorMod, resolvedItemURIs) {
    if (!spec || typeof spec !== "object" || Array.isArray(spec)) fail("Each citation item must be an object.");
    if ("prefix" in spec || "suffix" in spec) fail("Place surrounding text outside the citation field.");
    let item = await itemFor({ key: spec.key, libraryID: spec.libraryID });
    requireAuthority(item);
    let cslItem = engine.sys.retrieveItem(item.id);
    let uri = Zotero.URI?.getItemURI ? Zotero.URI.getItemURI(item) : `http://zotero.org/users/local/citate/items/${item.key}`;
    resolvedItemURIs.set(uri, item.id);
    let citationItem = { id: item.id, uris: [uri], itemData: cslItem };
    if (spec.locator !== undefined && spec.locator !== null && String(spec.locator).trim() !== "") {
        let locStr = String(spec.locator);
        let explicitLabel = spec.label ? String(spec.label) : "";
        let parser = locatorMod?.CitationLocatorParser;
        let locKey = locatorMod?.CITATE_LOCATORS_KEY || "citate-locators";
        if (parser) {
            let defaultLabel = explicitLabel || "page";
            let defaultMode = "";
            if (!explicitLabel && cslItem?.section) {
                defaultLabel = parser.getStoredSectionLocatorLabel(cslItem.section);
                defaultMode = "section-suffix";
            }
            let structured = parser.parse(locStr, { defaultLabel, defaultMode }) || parser.fromLegacy(defaultLabel, locStr);
            let legacy = structured ? parser.projectToLegacy(structured) : null;
            if (legacy?.locator) {
                citationItem.locator = legacy.locator;
                citationItem.label = legacy.label;
            } else {
                citationItem.locator = locStr;
                citationItem.label = defaultLabel;
            }
            if (structured) citationItem[locKey] = structured;
        } else {
            citationItem.locator = locStr;
            citationItem.label = explicitLabel || "page";
        }
    }
    if (spec.citateForm !== undefined && spec.citateForm !== null && spec.citateForm !== "") {
        if (!VALID_CITATE_FORMS.has(spec.citateForm)) fail("citateForm must be 'full' or 'avoid-id'.");
        citationItem["citate-form"] = spec.citateForm;
    }
    if (spec.suppressAuthor) citationItem["suppress-author"] = true;
    if (spec.authorOnly) citationItem["author-only"] = true;
    return {
        citationItem,
        summary: {
            key: item.key,
            libraryID: item.libraryID,
            itemID: item.id,
            itemType: item.itemType,
            title: item.getDisplayTitle ? item.getDisplayTitle() : (cslItem?.title || ""),
            uri,
        },
    };
}
async function citations(operation, p) {
    if (operation === "citation_styles") {
        if (!Zotero.Styles) fail("This Citate version does not expose citation styles.");
        if (Zotero.Styles.init) await Zotero.Styles.init();
        let defaults = citationDefaults();
        let styles = Object.values(Zotero.Styles.getAll()).map(s => ({
            styleID: s.styleID,
            title: s.title || s.styleID,
            class: s.class || "in-text",
            hasBibliography: !!s.hasBibliography,
        })).sort((a, b) => a.title.localeCompare(b.title));
        return { defaultStyleID: defaults.styleID, defaultLocale: defaults.locale, defaults, styles };
    }
    if (operation === "prepare_citation" || operation === "prepare_citations") {
        if (!Array.isArray(p.items) || !p.items.length || p.items.length > 50) fail("items must contain 1–50 citation authorities.");
        const single = operation === "prepare_citation";
        if (single && p.items.length !== 1) fail("Use prepare_citations for multiple separate fields.");
        if (p.unsorted) fail("Each field contains one authority. Fields follow input order.");
        let noteIndex = p.noteIndex ?? 0;
        if (!Number.isInteger(noteIndex) || noteIndex < 0) fail("noteIndex must be a nonnegative integer.");
        let ctx = await resolveDocumentContext(p);
        let embeddedMap = new Map();
        let resolvedItemURIs = new Map();
        let preceding = [];
        for (let rawPre of (Array.isArray(p.precedingCitations) ? p.precedingCitations : [])) {
            let src = rawPre?.cslCitation || rawPre;
            if (!src || !Array.isArray(src.citationItems) || !src.citationItems.length) continue;
            let preItems = [];
            for (let rawItem of src.citationItems) {
                let res = await resolveExistingCitationItem(rawItem, embeddedMap);
                for (let u of res.uris) resolvedItemURIs.set(u, res.id);
                let ci = { id: res.id };
                copyCitationItemFields(rawItem, ci);
                preItems.push(ci);
            }
            preceding.push({
                citationID: src.citationID || randomCitationID(8),
                properties: { noteIndex: Number.isInteger(rawPre?.noteIndex) ? rawPre.noteIndex : (Number(src.properties?.noteIndex) || 0), ...(src.properties?.unsorted ? { unsorted: true } : {}) },
                citationItems: preItems,
            });
        }
        let engine = createCiteprocEngine(ctx, embeddedMap, resolvedItemURIs);
        try {
            let locatorMod = locatorParserModule();
            let builtItems = [];
            let summaries = [];
            for (let spec of p.items) {
                let built = await buildCitationItemFromSpec(spec, engine, locatorMod, resolvedItemURIs);
                builtItems.push(built.citationItem);
                summaries.push(built.summary);
            }
            // Refresh hereinafter mapping in case newly loaded items match document URI hereinafters.
            if (engine.sys?.setDocumentHereinaftersByItemID && ctx.data.hereinafters) {
                let byID = {};
                for (let [k, val] of Object.entries(ctx.data.hereinafters)) {
                    if (!val) continue;
                    if (k.startsWith("item:")) byID[k.slice(5)] = val;
                    else if (k.startsWith("uri:") && resolvedItemURIs.has(k.slice(4))) byID[resolvedItemURIs.get(k.slice(4))] = val;
                }
                engine.sys.setDocumentHereinaftersByItemID(byID);
            }
            // A new cluster per occurrence lets citeproc compute short forms across the batch.
            const clusters = builtItems.map(item => ({
                citationID: single && typeof p.citationID === "string" && p.citationID.trim() ? p.citationID.trim() : randomCitationID(8),
                properties: { noteIndex },
                citationItems: [item],
                schema: CSL_CITATION_SCHEMA,
            }));
            const formatted = runCiteprocClusters(engine, [...preceding, ...clusters], !!ctx.data.prefs.useSmallCaps, ctx.data.prefs.urlWrapping);
            const results = clusters.map((cslCitation, i) => {
                const result = formatted[preceding.length + i];
                cslCitation.properties = { formattedCitation: result.formattedCitation, plainCitation: result.plainText, noteIndex };
                return {
                    citationID: cslCitation.citationID,
                    fieldCode: `ADDIN ZOTERO_ITEM CSL_CITATION ${JSON.stringify(cslCitation)}`,
                    cslCitation,
                    ...result,
                };
            });
            return {
                ...(single ? { ...results[0], items: summaries } : { results }),
                style: { styleID: ctx.styleID, title: ctx.styleObj.title || ctx.styleID, class: ctx.styleObj.class || "in-text", locale: ctx.locale, noteType: ctx.data.prefs.noteType },
                useSmallCaps: !!ctx.data.prefs.useSmallCaps,
                smallCapsStyleName: ctx.data.prefs.useSmallCaps ? (ctx.data.prefs.smallCapsStyleName || "") : "",
                documentData: ctx.data.serialize(),
                documentDataInitialized: ctx.initialized,
            };
        } finally {
            if (engine.free) engine.free();
        }
    }
    if (operation === "format_document_citations") {
        if (!Array.isArray(p.citations) || p.citations.length > 1000) fail("citations must be an array of up to 1000 entries.");
        let ctx = await resolveDocumentContext(p);
        if (!p.citations.length) {
            return {
                documentData: ctx.data.serialize(),
                documentDataInitialized: ctx.initialized,
                style: { styleID: ctx.styleID, title: ctx.styleObj.title || ctx.styleID, class: ctx.styleObj.class || "in-text", locale: ctx.locale, noteType: ctx.data.prefs.noteType },
                useSmallCaps: !!ctx.data.prefs.useSmallCaps,
                smallCapsStyleName: ctx.data.prefs.useSmallCaps ? (ctx.data.prefs.smallCapsStyleName || "") : "",
                results: [],
            };
        }
        let embeddedMap = new Map();
        let resolvedItemURIs = new Map();
        let entries = [];
        for (let idx = 0; idx < p.citations.length; idx++) {
            let entry = p.citations[idx];
            let src = entry?.cslCitation;
            if (!src || !Array.isArray(src.citationItems) || !src.citationItems.length) fail(`Invalid citation entry at index ${idx}.`);
            let resolvedItems = [];
            for (let rawItem of src.citationItems) {
                let res = await resolveExistingCitationItem(rawItem, embeddedMap);
                for (let u of res.uris) resolvedItemURIs.set(u, res.id);
                resolvedItems.push({ rawItem, res });
            }
            entries.push({ entry, src, resolvedItems, originalSerialized: JSON.stringify(src) });
        }
        let engine = createCiteprocEngine(ctx, embeddedMap, resolvedItemURIs);
        try {
            let clusters = entries.map(({ entry, src, resolvedItems }) => {
                let properties = {};
                for (let k of ["custom", "unsorted", "formattedCitation", "plainCitation", "dontUpdate", "noteIndex"]) {
                    if (src.properties && k in src.properties) properties[k] = src.properties[k];
                }
                properties.noteIndex = Number.isInteger(entry.noteIndex) ? entry.noteIndex : (Number(properties.noteIndex) || 0);
                let citationItems = resolvedItems.map(({ rawItem, res }) => {
                    let ci = { id: res.id, uris: res.uris, itemData: res.embedded ? res.itemData : engine.sys.retrieveItem(res.id) };
                    copyCitationItemFields(rawItem, ci);
                    return ci;
                });
                return { citationID: src.citationID || randomCitationID(8), properties, citationItems, schema: CSL_CITATION_SCHEMA };
            });
            let formatted = runCiteprocClusters(engine, clusters, !!ctx.data.prefs.useSmallCaps, ctx.data.prefs.urlWrapping);
            let results = entries.map(({ entry, src, originalSerialized }, idx) => {
                let cluster = clusters[idx];
                let out = formatted[idx];
                if (cluster.properties.dontUpdate || cluster.properties.custom) {
                    return { index: entry.index ?? idx, citationID: cluster.citationID, changed: false, skippedReason: cluster.properties.custom ? "custom" : "dont_update" };
                }
                if (typeof entry.currentPlainText === "string" && src.properties?.plainCitation && entry.currentPlainText !== src.properties.plainCitation) {
                    return { index: entry.index ?? idx, citationID: cluster.citationID, changed: false, skippedReason: "manually_modified" };
                }
                let prevFormatted = src.properties?.formattedCitation;
                let prevPlain = src.properties?.plainCitation;
                cluster.properties = {
                    ...(cluster.properties.unsorted ? { unsorted: true } : {}),
                    formattedCitation: out.formattedCitation,
                    plainCitation: out.plainText,
                    noteIndex: cluster.properties.noteIndex,
                };
                let newSerialized = JSON.stringify(cluster);
                let changed = prevFormatted !== out.formattedCitation || prevPlain !== out.plainText || JSON.stringify(cluster.citationItems) !== JSON.stringify(src.citationItems);
                return {
                    index: entry.index ?? idx,
                    citationID: cluster.citationID,
                    changed,
                    fieldCode: `ADDIN ZOTERO_ITEM CSL_CITATION ${newSerialized}`,
                    cslCitation: cluster,
                    plainText: out.plainText,
                    runs: out.runs,
                    formattedCitation: out.formattedCitation,
                };
            });
            return {
                documentData: ctx.data.serialize(),
                documentDataInitialized: ctx.initialized,
                style: { styleID: ctx.styleID, title: ctx.styleObj.title || ctx.styleID, class: ctx.styleObj.class || "in-text", locale: ctx.locale, noteType: ctx.data.prefs.noteType },
                useSmallCaps: !!ctx.data.prefs.useSmallCaps,
                smallCapsStyleName: ctx.data.prefs.useSmallCaps ? (ctx.data.prefs.smallCapsStyleName || "") : "",
                results,
            };
        } finally {
            if (engine.free) engine.free();
        }
    }
    fail("Unknown citation operation.");
}

async function dispatch(operation, p) {
    if (["citation_styles", "prepare_citation", "prepare_citations", "format_document_citations"].includes(operation)) return citations(operation, p);
    if (["workspaces", "workspace", "create_workspace", "create_workspace_node", "change_workspace_node", "collection", "create_collection", "edit_collection", "collection_membership", "preview_merge", "merge_authorities"].includes(operation)) return organize(operation, p);
    if (operation === "status") {
        return { bridgeVersion: VERSION, citateVersion: Zotero.version, libraries: Zotero.Libraries.getAll().map(l => ({ id: l.libraryID, name: l.name, editable: l.editable, filesEditable: l.filesEditable })), defaultLibraryID: Zotero.Libraries.userLibraryID };
    }
    if (operation === "schema") {
        let typeID = Zotero.ItemTypes.getID(p.itemType || "case");
        if (!typeID) fail("Unknown authority type.");
        return { itemType: p.itemType || "case", types: Zotero.ItemTypes.getTypes().filter(t => !["attachment", "note", "annotation"].includes(t.name)), fields: Zotero.ItemFields.getItemTypeFields(typeID).map(id => Zotero.ItemFields.getName(id)), creatorTypes: Zotero.CreatorTypes.getTypesForItemType(typeID).map(t => ({ ...t, name: Zotero.CreatorTypes.getName(t.id) })) };
    }
    if (operation === "collections") {
        return { libraryID: libraryID(p), collections: Zotero.Collections.getByLibrary(libraryID(p), true).map(c => ({ key: c.key, name: c.name, parentKey: c.parentKey || null })) };
    }
    if (operation === "search") {
        let search = new Zotero.Search();
        search.libraryID = libraryID(p);
        search.addCondition("deleted", "false");
        if (p.itemType) {
            if (!Zotero.ItemTypes.getID(p.itemType)) fail("Unknown authority type.");
            search.addCondition("itemType", "is", p.itemType);
        }
        if (p.collectionKey) {
            requireKey(p.collectionKey);
            if (!Zotero.Collections.getByLibraryAndKey(libraryID(p), p.collectionKey)) fail("Collection not found.");
            search.addCondition("collection", "is", p.collectionKey);
        }
        if (p.tag) search.addCondition("tag", "is", p.tag);
        let allowedIDs = new Set(await search.search());
        if (p.workspaceNodeID) {
            if (libraryID(p) !== Zotero.Libraries.userLibraryID) fail("Workspaces belong to the personal library.");
            workspaceNode(p.workspaceNodeID);
            let memberIDs = new Set(workspaceModel().getMemberCollectionIDs(p.workspaceNodeID));
            let candidates = await Zotero.Items.getAsync([...allowedIDs]);
            await Promise.all(candidates.filter(i => i.isRegularItem()).map(i => i.loadDataType("collections")));
            allowedIDs = new Set(candidates.filter(i => i.isRegularItem() && i.getCollections().some(id => memberIDs.has(id))).map(i => i.id));
        }
        let ids = [...allowedIDs];
        if (p.query) {
            let querySearch = new Zotero.Search();
            querySearch.libraryID = libraryID(p);
            querySearch.setScope(search, true);
            querySearch.addCondition("deleted", "false");
            querySearch.addCondition(p.fullText ? "quicksearch-everything" : "quicksearch-fields", "contains", p.query);
            ids = await querySearch.search();
        }
        let items = await Zotero.Items.getAsync(ids);
        // Indexed full-text matches can be child attachments; return their authority.
        let authorities = new Map();
        for (let item of items) {
            while (item && !item.isRegularItem() && item.parentID) item = await Zotero.Items.getAsync(item.parentID);
            if (item?.isRegularItem() && !item.deleted && allowedIDs.has(item.id)) authorities.set(item.key, item);
        }
        let ordered = [...authorities.values()].sort((a, b) => a.key.localeCompare(b.key));
        let result = page(ordered, p);
        result.items = await Promise.all(result.items.map(async item => {
            await item.loadAllData();
            return serialize(item);
        }));
        return result;
    }
    if (operation === "get") {
        let item = await itemFor(p);
        requireAuthority(item);
        let attachments = [];
        for (let id of item.getAttachments()) {
            let child = await Zotero.Items.getAsync(id);
            await child.loadAllData();
            attachments.push({ key: child.key, title: child.getField("title"), contentType: child.attachmentContentType, url: child.getField("url") });
        }
        let notes = [];
        for (let id of item.getNotes()) {
            let child = await Zotero.Items.getAsync(id);
            await child.loadAllData();
            notes.push({ key: child.key, html: child.getNote() });
        }
        return { ...serialize(item), attachments, notes };
    }
    if (operation === "add") {
        let id = libraryID(p);
        writable(id);
        let typeID = Zotero.ItemTypes.getID(p.itemType);
        if (!typeID || ["attachment", "note", "annotation"].includes(p.itemType)) fail("Invalid authority type.");
        validateMetadata(typeID, p, id);
        let item = new Zotero.Item(p.itemType);
        item.libraryID = id;
        item.fromJSON({ itemType: p.itemType, ...p.fields, creators: p.creators || [], tags: (p.tags || []).map(tag => ({ tag })), collections: p.collections || [] }, { strict: true });
        await item.saveTx();
        await item.loadAllData();
        return serialize(item);
    }
    if (operation === "edit") {
        let item = await itemFor(p);
        requireAuthority(item);
        writable(item.libraryID);
        validateMetadata(item.itemTypeID, p, item.libraryID);
        // Validate on an unsaved object first so a rejected edit cannot poison
        // the live cache with partially mutated fields.
        let draft = new Zotero.Item(item.itemType);
        draft.libraryID = item.libraryID;
        let data = metadataJSON(item, p);
        delete data.key; delete data.version;
        draft.fromJSON(data, { strict: true });
        await Zotero.DB.executeTransaction(async () => {
            requireRevision(item, p.expectedRevision);
            item.fromJSON(data, { strict: true });
            await item.save();
        });
        return serialize(item);
    }
    if (operation === "attachment") {
        let item = await itemFor(p);
        requireAttachment(item);
        let path = await item.getFilePathAsync();
        if (!path || !await IOUtils.exists(path)) fail("Attachment file is not available locally.");
        return { key: item.key, path, contentType: item.attachmentContentType, title: item.getField("title") };
    }
    if (operation === "import_pdf" || operation === "snapshot") {
        let parent = await itemFor(p, "parentKey");
        requireAuthority(parent);
        writable(parent.libraryID, true);
        let item;
        if (operation === "import_pdf") {
            if (typeof p.path !== "string" || !p.path.toLowerCase().endsWith(".pdf") || !await IOUtils.exists(p.path)) fail("PDF file not found.");
            let magic = await IOUtils.read(p.path, { maxBytes: 1024 });
            if (!String.fromCharCode(...magic).includes("%PDF-")) fail("File is not a PDF.");
            item = await Zotero.Attachments.importFromFile({ file: p.path, parentItemID: parent.id, title: p.title || undefined, contentType: "application/pdf" });
        } else {
            if (typeof p.html !== "string" || p.html.length > 20 * 1024 * 1024) fail("Invalid snapshot content.");
            let doc = parseHTML(p.html);
            if (!semanticModule().isSemanticSnapshotBody(doc.body) || !doc.querySelector("body > main.document")) fail("Snapshot does not follow Citate's semantic schema.");
            if (doc.querySelector("script, iframe, object, embed, form, base, link, style")) fail("Snapshot contains active or unapproved content.");
            for (let node of doc.querySelectorAll("*")) {
                for (let attr of node.attributes) {
                    if (/^on/i.test(attr.name) || ["src", "srcdoc", "style"].includes(attr.name.toLowerCase())) fail("Unsafe snapshot attribute.");
                }
            }
            if (!/^https?:\/\//i.test(p.url || "")) fail("Snapshot requires its original HTTP(S) source URL.");
            item = await Zotero.Attachments.importFromSnapshotContent({ parentItemID: parent.id, snapshotContent: p.html, url: p.url, title: p.title });
        }
        await item.loadAllData();
        return serialize(item);
    }
    if (operation === "annotations") {
        let attachment = await itemFor(p);
        requireAttachment(attachment);
        let result = page(attachment.getAnnotations(), p);
        result.items = await Promise.all(result.items.map(annotationJSON));
        return result;
    }
    if (operation === "annotate") {
        let attachment = await itemFor(p);
        requireAttachment(attachment);
        writable(attachment.libraryID);
        let path = await attachment.getFilePathAsync();
        if (!path) fail("Attachment is not available locally.");
        let bytes = await IOUtils.read(path);
        if (!p.expectedSHA256 || await hashBytes(bytes) !== p.expectedSHA256) fail("Attachment changed; find the target again.");
        let a = p.annotation;
        if (!a || !["highlight", "underline", "note"].includes(a.type) || !/^#[0-9a-f]{6}$/i.test(a.color) || typeof a.comment !== "string" || typeof a.text !== "string") fail("Invalid annotation.");
        if (attachment.attachmentContentType === "text/html") {
            let doc = parseHTML(await Zotero.File.getContentsAsync(path));
            let pos = a.position;
            if (pos?.type !== "CssSelector" || pos.refinedBy?.type !== "TextPositionSelector") fail("Expected CSS and text-position selectors.");
            let roots = doc.querySelectorAll(pos.value);
            let { start, end } = pos.refinedBy;
            if (roots.length !== 1 || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || roots[0].textContent.slice(start, end) !== a.text) fail("Snapshot quote no longer matches its anchor.");
            let iter = doc.createNodeIterator(doc.body, 4);
            let count = 0, offset = 0, node, matched = false;
            while ((node = iter.nextNode())) {
                if (roots[0].contains(node)) {
                    if (offset + node.nodeValue.length > start) {
                        count += node.nodeValue.slice(0, start - offset).trim().length;
                        matched = true;
                        break;
                    }
                    offset += node.nodeValue.length;
                }
                count += node.nodeValue.trim().length;
            }
            if (!matched) fail("Cannot resolve snapshot anchor.");
            a.sortIndex = String(count).padStart(7, "0").slice(0, 7);
            a.pageLabel = semanticModule().getAnnotationPageLabel(doc, pos);
        } else {
            let pos = a.position;
            if (!Number.isInteger(pos?.pageIndex) || pos.pageIndex < 0 || !Array.isArray(pos.rects) || !pos.rects.length || pos.rects.length > 500) fail("Invalid PDF annotation position.");
            for (let rect of pos.rects) {
                if (!Array.isArray(rect) || rect.length !== 4 || !rect.every(Number.isFinite) || rect[0] >= rect[2] || rect[1] >= rect[3]) fail("Invalid PDF highlight rectangle.");
            }
            if (!/^\d{5}\|\d{6}\|\d{5}$/.test(a.sortIndex)) fail("Invalid PDF annotation sort index.");
        }
        a.key = Zotero.DataObjectUtilities.generateKey();
        a.isExternal = false;
        let item = await Zotero.Annotations.saveFromJSON(attachment, a);
        return annotationJSON(item);
    }
    if (operation === "edit_annotation") {
        let item = await itemFor(p);
        if (!item.isAnnotation()) fail("Expected an annotation.");
        writable(item.libraryID);
        let a = Zotero.Annotations.toJSONSync(item);
        if (a.readOnly) fail("This annotation is read-only.");
        if (p.comment != null) {
            if (typeof p.comment !== "string") fail("Invalid comment.");
            a.comment = p.comment;
        }
        if (p.color != null) {
            if (!/^#[0-9a-f]{6}$/i.test(p.color)) fail("Invalid color.");
            a.color = p.color;
        }
        if (p.tags != null) a.tags = stringList(p.tags, "tags").map(name => ({ name }));
        requireRevision(item, p.expectedRevision);
        await Zotero.Annotations.saveFromJSON(item.parentItem, a);
        return annotationJSON(item);
    }
    fail("Unknown Citate MCP operation.");
}

function response(status, body) {
    return [status, "application/json", JSON.stringify(body)];
}
function secureEqual(a, b) {
    if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
    let difference = 0;
    for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return difference === 0;
}
function Endpoint() {}
Endpoint.prototype = {
    supportedMethods: ["POST"],
    supportedDataTypes: ["application/json"],
    allowRequestsFromUnsafeWebContent: false,
    async init({ headers, data }) {
        if (headers.origin || headers["sec-fetch-site"] || !token || !secureEqual(headers.authorization, `Bearer ${token}`)) return response(403, { error: "Unauthorized bridge request." });
        if (!data || typeof data.operation !== "string" || !data.params || typeof data.params !== "object" || Array.isArray(data.params)) return response(400, { error: "Invalid request." });
        if (JSON.stringify(data).length > 22 * 1024 * 1024) return response(400, { error: "Request too large." });
        let run = async () => {
            try { return response(200, await dispatch(data.operation, data.params)); }
            catch (e) { return response(400, { error: e.message || String(e) }); }
        };
        if (!WRITES.has(data.operation)) return run();
        if (typeof data.requestID !== "string" || !data.requestID || data.requestID.length > 200) return response(400, { error: "Writes require a requestID of 1-200 characters." });
        let fingerprint = Zotero.Utilities.Internal.md5(JSON.stringify([data.operation, data.params]));
        if (requests.has(data.requestID)) {
            let previous = requests.get(data.requestID);
            if (previous.fingerprint !== fingerprint) return response(409, { error: "requestID was already used for different arguments." });
            return previous.result;
        }
        if (requests.size >= 10000) return response(503, { error: "Bridge session write limit reached. Restart Citate before issuing new writes." });
        // Serializing writes also prevents two MCP clients from racing an edit.
        let result = queue.then(run, run);
        requests.set(data.requestID, { fingerprint, result });
        queue = result.then(() => undefined, () => undefined);
        // Do not silently evict idempotency records: old write IDs must never
        // become repeatable during this Citate session.
        return result;
    }
};

async function startup() {
    await Zotero.initializationPromise;
    if (Zotero.Server.Endpoints[ENDPOINT]) return;
    Zotero.Server.init();
    let port = Zotero.Server.port;
    let profile = Services.dirsvc.get("ProfD", Components.interfaces.nsIFile).path;
    connectionPath = PathUtils.join(profile, "citate-mcp-connection.json");
    token = Services.uuid.generateUUID().toString() + Services.uuid.generateUUID().toString();
    Zotero.Server.Endpoints[ENDPOINT] = Endpoint;
    // IOUtils's 'mode' is a write strategy, not Unix permissions. Set file
    // permissions before writing the token. Windows inherits the profile ACL.
    try {
        await IOUtils.writeUTF8(connectionPath, "");
        await IOUtils.setPermissions(connectionPath, 0o600);
        await IOUtils.writeJSON(connectionPath, { version: VERSION, port, token });
    } catch (error) {
        await shutdown();
        throw error;
    }
}
async function shutdown() {
    if (Zotero.Server.Endpoints[ENDPOINT] !== Endpoint) return;
    delete Zotero.Server.Endpoints[ENDPOINT];
    token = null;
    await queue;
    if (connectionPath) await IOUtils.remove(connectionPath, { ignoreAbsent: true });
    requests.clear();
}
function install() {}
function uninstall() {}
