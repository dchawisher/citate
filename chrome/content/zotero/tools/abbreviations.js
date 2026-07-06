/*
    ***** BEGIN LICENSE BLOCK *****

    Copyright 2026 Citate contributors

    This file is part of Citate.

    Citate is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    Citate is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with Citate.  If not, see <http://www.gnu.org/licenses/>.

    ***** END LICENSE BLOCK *****
*/

var { FilePicker } = ChromeUtils.importESModule('chrome://zotero/content/modules/filePicker.mjs');

var Zotero_Abbreviations_Dialog = new function () {
	const XHTML_NS = "http://www.w3.org/1999/xhtml";
	const ROW_CAP = 500;

	// User-facing lists. Each maps to one or more internal citeproc
	// categories; the internal taxonomy never surfaces in the UI.
	const LISTS = [
		{
			id: "reporters",
			label: "Reporters & Journals",
			categories: ["container-title"],
			caption: 'How reporter and journal names print — e.g. "North Eastern Reporter 2d" → "N.E.2d"; "Harvard Law Review" → "Harv. L. Rev."',
			sourceVars: ["container-title"],
			flags: "parenthetical"
		},
		{
			id: "courts",
			label: "Courts & Organizations",
			categories: ["institution-part", "institution-entire"],
			caption: 'How courts and institutional names print — e.g. "Court of Appeals" → "9th Cir." Courts are looked up by the case\'s jurisdiction, so a us:nc entry beats a us entry. "Whole name" entries replace the entire name; others replace each part.',
			sourceVars: ["authority"],
			flags: "whole-name"
		},
		{
			id: "places",
			label: "States & Countries",
			categories: ["place"],
			caption: 'How state and country names print — e.g. "US:NC" → "N.C." Long forms are jurisdiction codes.',
			sourceVars: ["jurisdiction", "country"]
		},
		{
			id: "titles",
			label: "Document Titles",
			categories: ["title"],
			caption: "Short forms for document titles.",
			sourceVars: ["title"]
		},
		{ separator: true },
		{
			id: "series",
			label: "Series Titles (advanced)",
			categories: ["collection-title"],
			caption: "Short forms for book and report series titles.",
			sourceVars: ["collection-title"]
		},
		{
			id: "numbers",
			label: "Numbers (advanced)",
			categories: ["number"],
			caption: "Short forms for values of the Number field.",
			sourceVars: ["number"]
		},
		{
			id: "nicknames",
			label: "Author Nicknames (advanced)",
			categories: ["nickname"],
			caption: "Short forms for personal author names. These apply everywhere, so entries always use the “All” scope.",
			defaultScopeOnly: true
		},
		{
			id: "classics",
			label: "Classic Works (advanced)",
			categories: ["classic"],
			caption: 'Fixed renderings for canonical works, keyed by "author, title" (lowercase, punctuation stripped) — e.g. "william blackstone commentaries". Applies only to items of type Classic.',
			defaultScopeOnly: true
		}
	];

	let io;
	let localMeta;
	let model;              // Map modelKey -> { jurisdiction, category, longForm, value }
	let draftRows;          // uncommitted "Add Entry" rows in the browse view
	let probeBlocks;        // per-item probe groups for the document view
	let styleInfo;          // { title, xml, preference } | null
	let usageByBlockIndex;
	let migrateLegacyOnSave = false;
	let currentListId = "reporters";

	this.init = function () {
		io = window.arguments?.[0] || {};

		styleInfo = loadStyleInfo();
		document.getElementById("abbreviations-style-title").value = styleInfo && styleInfo.xml
			? "Usage notes reflect: " + (styleInfo.title || "current style")
			: (io.styleTitle || "");

		let localData = Zotero.Cite.getAbbreviation.getLocalJurisMData();
		localMeta = {
			filename: localData.filename,
			name: localData.name,
			version: localData.version
		};
		model = new Map();
		draftRows = [];
		usageByBlockIndex = new Map();
		loadModelFromXdata(localData.xdata || {});

		let legacyLayers = Zotero.Cite.getAbbreviation.getLayerInfo().filter(l => l.layer === "legacy");
		if (legacyLayers.length) {
			document.getElementById("abbreviation-legacy-banner").hidden = false;
			document.getElementById("abbreviation-legacy-label").value
				= "Some abbreviations still load from a legacy Juris-M file (" + legacyLayers[0].label + ").";
		}

		probeBlocks = collectProbes(io.items || io.abbreviationItems || []);

		let categoryList = document.getElementById("abbreviation-category");
		for (let list of LISTS) {
			if (list.separator) {
				categoryList.menupopup.appendChild(document.createXULElement("menuseparator"));
				continue;
			}
			categoryList.appendItem(list.label, list.id);
		}
		categoryList.value = currentListId;

		let resourceList = document.getElementById("abbreviation-import-resource");
		for (let resource of Zotero.Cite.getAbbreviation.getBundledJurisMAbbreviationResources()) {
			resourceList.appendItem(resource.label, resource.url);
		}
		resourceList.selectedIndex = 0;

		document.getElementById("abbreviation-search").addEventListener("input", () => this.renderBrowse());

		document.getElementById("abbreviation-unpub-parenthetical").checked
			= Zotero.Prefs.get("cite.unpublishedParenthetical") !== false;

		document.addEventListener("dialogaccept", (event) => {
			event.preventDefault();
			this.accept().catch((e) => {
				Zotero.logError(e);
				alert(e);
			});
		});

		let haveDocView = !!probeBlocks.length;
		document.getElementById("abbreviation-tab-document").hidden = !haveDocView;
		this.selectTab(haveDocView ? 0 : 1);
	};

	this.selectTab = function (index) {
		document.getElementById("abbreviation-deck").selectedIndex = index;
		document.getElementById("abbreviation-tab-document").toggleAttribute("selected", index === 0);
		document.getElementById("abbreviation-tab-browse").toggleAttribute("selected", index === 1);
		if (index === 0) {
			this.renderDocument();
		}
		else {
			this.renderBrowse();
		}
	};

	this.onCategoryChanged = function () {
		commitDrafts();
		currentListId = document.getElementById("abbreviation-category").value;
		draftRows = [];
		this.renderBrowse();
	};

	this.accept = async function () {
		commitDrafts();
		Zotero.Prefs.set("cite.unpublishedParenthetical",
			document.getElementById("abbreviation-unpub-parenthetical").checked);
		let xdata = { default: {} };
		for (let entry of model.values()) {
			if (!entry.longForm || !entry.value) {
				continue;
			}
			if (!xdata[entry.jurisdiction]) {
				xdata[entry.jurisdiction] = {};
			}
			if (!xdata[entry.jurisdiction][entry.category]) {
				xdata[entry.jurisdiction][entry.category] = {};
			}
			xdata[entry.jurisdiction][entry.category][entry.longForm] = entry.value;
		}
		await Zotero.Cite.getAbbreviation.saveLocalJurisMData(
			Object.assign({}, localMeta, { xdata }),
			{ retireLegacyFiles: migrateLegacyOnSave }
		);
		io.saved = true;
		window.close();
	};

	this.migrateLegacy = function () {
		for (let store of Zotero.Cite.getAbbreviation.getLayerData("legacy")) {
			importXdataIntoModel(store.xdata, "fill-gaps");
		}
		migrateLegacyOnSave = true;
		document.getElementById("abbreviation-legacy-banner").hidden = true;
		setStatus("Legacy abbreviations merged into your list. The old file is retired when you save.");
		this.refresh();
	};

	this.refresh = function () {
		if (document.getElementById("abbreviation-deck").selectedIndex === 0) {
			this.renderDocument();
		}
		else {
			this.renderBrowse();
		}
	};


	// ------------------------------------------------------------------
	// Local-list model. The model is the single source of truth for the
	// user's own entries; both views project it and commit edits back to it
	// immediately, so no view transition can lose data.
	// ------------------------------------------------------------------

	function normalizeScope(jurisdiction) {
		jurisdiction = (jurisdiction || "").toString().trim().toLowerCase();
		return jurisdiction || "default";
	}

	function modelKey(jurisdiction, category, longForm) {
		return normalizeScope(jurisdiction) + "\u0001" + category + "\u0001" + longForm;
	}

	function loadModelFromXdata(xdata) {
		// Every category round-trips, including ones this dialog doesn't
		// display — never silently drop data
		for (let jurisdiction in xdata) {
			let jur = xdata[jurisdiction];
			if (!jur || typeof jur !== "object") {
				continue;
			}
			for (let category in jur) {
				let cat = jur[category];
				if (!cat || typeof cat !== "object") {
					continue;
				}
				for (let longForm in cat) {
					if (typeof cat[longForm] !== "string") {
						continue;
					}
					setModelEntry(jurisdiction, category, longForm, cat[longForm]);
				}
			}
		}
	}

	function setModelEntry(jurisdiction, category, longForm, value) {
		jurisdiction = normalizeScope(jurisdiction);
		model.set(modelKey(jurisdiction, category, longForm), { jurisdiction, category, longForm, value });
	}

	function importXdataIntoModel(xdata, mode) {
		xdata = xdata.xdata || xdata;
		for (let jurisdiction in xdata) {
			let jur = xdata[jurisdiction];
			if (!jur || typeof jur !== "object") {
				continue;
			}
			for (let category in jur) {
				let cat = jur[category];
				if (!cat || typeof cat !== "object") {
					continue;
				}
				for (let longForm in cat) {
					if (typeof cat[longForm] !== "string") {
						continue;
					}
					if (mode === "fill-gaps" && model.has(modelKey(jurisdiction, category, longForm))) {
						continue;
					}
					setModelEntry(jurisdiction, category, longForm, cat[longForm]);
				}
			}
		}
	}

	function jurisdictionChain(jurisdiction) {
		let chain = [];
		jurisdiction = (jurisdiction || "").toString().trim().toLowerCase();
		if (jurisdiction && jurisdiction !== "default") {
			let parts = jurisdiction.split(":");
			for (let i = parts.length; i > 0; i--) {
				chain.push(parts.slice(0, i).join(":"));
			}
		}
		chain.push("default");
		return chain;
	}

	function normalizedIdentity(longForm) {
		return Zotero.Cite.getAbbreviation.normalizeLookupKey(longForm)
			|| (longForm || "").toString().toLowerCase();
	}

	function findModelEntry(chain, category, longForm) {
		let identity = normalizedIdentity(longForm);
		for (let seg of chain) {
			for (let entry of model.values()) {
				if (entry.category !== category || entry.jurisdiction !== seg) {
					continue;
				}
				if (entry.longForm === longForm || normalizedIdentity(entry.longForm) === identity) {
					return entry;
				}
			}
		}
		return null;
	}

	/**
	 * Effective value for a long form: unsaved local edits first, then the
	 * legacy/bundled layers via the back-end resolver.
	 */
	function resolveEffective(scope, category, longForm, humanKey) {
		let chain = jurisdictionChain(scope);
		let entry = findModelEntry(chain, category, longForm)
			|| (humanKey ? findModelEntry(chain, category, humanKey) : null);
		if (entry) {
			return {
				value: entry.value,
				layer: "local",
				jurisdiction: entry.jurisdiction,
				modelEntry: entry
			};
		}
		return Zotero.Cite.getAbbreviation.resolve(scope, category, longForm, humanKey, { skipLayers: ["local"] });
	}


	// ------------------------------------------------------------------
	// Style usage analysis ("is this field even printed?")
	// ------------------------------------------------------------------

	function loadStyleInfo() {
		try {
			let xml = io.styleXML || null;
			let title = io.styleTitle || "";
			if (!xml && io.styleID && Zotero.Styles) {
				let style = Zotero.Styles.get(io.styleID);
				if (style) {
					title = title || style.title;
					if (style.source) {
						let parent = Zotero.Styles.get(style.source);
						xml = parent ? parent.getXML() : null;
					}
					else {
						xml = style.getXML();
					}
				}
			}
			if (!xml) {
				return title ? { title, xml: null, preference: "" } : null;
			}
			let preference = "";
			let m = xml.match(/jurisdiction-preference\s*=\s*"([^"]*)"/);
			if (m) {
				preference = m[1];
			}
			return { title, xml, preference };
		}
		catch (e) {
			Zotero.debug("Abbreviations: unable to load style info: " + e, 2);
			return null;
		}
	}

	function getUsage(block) {
		if (!styleInfo || !styleInfo.xml) {
			return null;
		}
		if (usageByBlockIndex.has(block.index)) {
			return usageByBlockIndex.get(block.index);
		}
		let usage = null;
		try {
			let country = (block.jurisdiction || "").split(":")[0];
			let moduleXML = country
				? Zotero.Cite.StyleModules.retrieve(country, styleInfo.preference)
				: false;
			usage = Zotero.Cite.StyleModules.analyzeCiteVariables(styleInfo.xml, moduleXML, block.cslItem);
		}
		catch (e) {
			Zotero.debug("Abbreviations: style analysis failed: " + e, 2);
		}
		usageByBlockIndex.set(block.index, usage);
		return usage;
	}

	// "not-printed": the style cannot render any of these variables for this
	// item; "long-only": rendered, but never in short form, so abbreviation
	// lists don't apply; "abbreviated": abbreviations are in play
	function fieldStatus(usage, sourceVars) {
		if (!usage || !sourceVars || !sourceVars.length) {
			return null;
		}
		let best = null;
		for (let v of sourceVars) {
			let entry = usage.get(v);
			if (entry) {
				best = entry;
				if (entry.short) {
					break;
				}
			}
		}
		if (!best) {
			return "not-printed";
		}
		return best.short ? "abbreviated" : "long-only";
	}


	// ------------------------------------------------------------------
	// Document view: cited items with their abbreviatable pieces labeled
	// ------------------------------------------------------------------

	function collectProbes(items) {
		let blocks = [];
		for (let item of items || []) {
			let cslItem = getCSLItem(item);
			if (!cslItem) {
				continue;
			}
			let jurisdiction = (cslItem.jurisdiction || "").toString().trim().toLowerCase();
			let probes = [];
			let seen = new Set();
			let add = (probe) => {
				probe.longForm = (probe.longForm ?? "").toString().trim();
				if (!probe.longForm) {
					return;
				}
				let key = probe.category + "\u0001" + probe.longForm;
				if (seen.has(key)) {
					return;
				}
				seen.add(key);
				probes.push(probe);
			};

			if (cslItem["container-title"]) {
				add({
					label: cslItem.type === "legal_case" ? "Reporter" : "Journal",
					kind: "reporter",
					category: "container-title",
					longForm: cslItem["container-title"],
					display: cslItem["container-title"],
					scope: jurisdiction,
					sourceVars: ["container-title"]
				});
			}

			let authorities = [];
			if (typeof cslItem.authority === "string") {
				authorities = [cslItem.authority];
			}
			else if (Array.isArray(cslItem.authority)) {
				authorities = cslItem.authority.map(n => n && n.literal).filter(Boolean);
			}
			for (let raw of authorities) {
				let parts = raw.split(/\s*\|\s*/).filter(Boolean);
				if (parts.length > 1) {
					add({
						label: "Court (whole name)",
						kind: "court",
						category: "institution-entire",
						longForm: raw,
						display: humanCourt(jurisdiction, raw),
						tooltip: raw,
						scope: jurisdiction,
						sourceVars: ["authority"]
					});
				}
				for (let part of parts) {
					add({
						label: "Court",
						kind: "court",
						category: "institution-part",
						longForm: part,
						display: humanCourt(jurisdiction, part),
						tooltip: part,
						scope: jurisdiction,
						sourceVars: ["authority"]
					});
				}
			}

			if (cslItem.publisher) {
				add({
					label: "Publisher",
					kind: "org",
					category: "institution-part",
					longForm: cslItem.publisher,
					display: cslItem.publisher,
					scope: jurisdiction,
					sourceVars: ["publisher"]
				});
			}
			for (let varname of Zotero.CiteProc.CSL.CREATORS || []) {
				let names = Array.isArray(cslItem[varname]) ? cslItem[varname] : [];
				for (let name of names) {
					if (name && name.literal) {
						add({
							label: "Organization",
							kind: "org",
							category: "institution-part",
							longForm: name.literal,
							display: name.literal,
							scope: jurisdiction,
							sourceVars: [varname]
						});
					}
				}
			}

			if (jurisdiction) {
				add({
					label: "State / Country",
					kind: "state",
					category: "place",
					longForm: jurisdiction.toUpperCase(),
					display: humanJurisdiction(jurisdiction),
					tooltip: jurisdiction.toUpperCase(),
					scope: jurisdiction,
					sourceVars: ["jurisdiction", "country"]
				});
			}

			if (cslItem.title) {
				add({
					label: "Title",
					kind: "title",
					category: "title",
					longForm: cslItem.title,
					display: cslItem.title,
					scope: jurisdiction,
					sourceVars: ["title"]
				});
			}

			if (cslItem.type === "classic") {
				let key = classicKey(cslItem);
				if (key) {
					add({
						label: "Classic form",
						kind: "classic",
						category: "classic",
						longForm: key,
						display: key,
						scope: "",
						sourceVars: ["title"]
					});
				}
			}

			if (!probes.length) {
				continue;
			}
			blocks.push({
				cslItem,
				jurisdiction,
				probes,
				label: itemLabel(cslItem),
				index: blocks.length
			});
		}
		return blocks;
	}

	this.renderDocument = function () {
		let container = document.getElementById("abbreviation-items");
		container.replaceChildren();
		if (!probeBlocks.length) {
			let empty = el("div", "abbrev-item abbrev-muted");
			empty.textContent = "No cited items to check. Use Browse all lists.";
			container.appendChild(empty);
			return;
		}
		for (let block of probeBlocks) {
			let usage = getUsage(block);
			let div = el("div", "abbrev-item");
			let title = el("div", "abbrev-item-title");
			title.textContent = block.label;
			if (block.jurisdiction) {
				let sub = el("span", "abbrev-item-subtitle");
				sub.textContent = "  —  " + humanJurisdiction(block.jurisdiction);
				title.appendChild(sub);
			}
			div.appendChild(title);
			let table = el("table");
			for (let probe of block.probes) {
				table.appendChild(renderProbeRow(block, probe, usage));
			}
			div.appendChild(table);
			container.appendChild(div);
		}
	};

	function renderProbeRow(block, probe, usage) {
		let tr = el("tr");
		let status = fieldStatus(usage, probe.sourceVars);
		if (status === "not-printed") {
			tr.className = "abbrev-row-muted";
		}

		let tdLabel = el("td", "part-label");
		tdLabel.textContent = probe.label;
		tr.appendChild(tdLabel);

		let tdLong = el("td", "long-form");
		tdLong.textContent = probe.display || probe.longForm;
		if (probe.tooltip && probe.tooltip !== (probe.display || probe.longForm)) {
			let code = el("span", "abbrev-code");
			code.textContent = " (" + probe.tooltip + ")";
			tdLong.appendChild(code);
		}
		tr.appendChild(tdLong);

		let effective = resolveEffective(probe.scope, probe.category, probe.longForm, probe.humanKey);
		let parsed = Zotero.Cite.getAbbreviation.parseEntryValue(effective ? effective.value : "");

		let tdInput = el("td", "abbrev-input-cell");
		let input = el("input");
		input.type = "text";
		input.value = parsed.abbreviation;
		input.addEventListener("change", () => onProbeEdited(block, probe, input.value));
		tdInput.appendChild(input);
		tr.appendChild(tdInput);

		let tdNote = el("td");
		if (effective) {
			let badge = el("span", "abbrev-source-badge");
			badge.textContent = sourceLabel(effective);
			tdNote.appendChild(badge);
			if (effective.layer === "local" && effective.modelEntry) {
				let revert = el("span", "abbrev-revert");
				revert.textContent = "Revert";
				revert.addEventListener("click", () => {
					model.delete(modelKey(
						effective.modelEntry.jurisdiction,
						effective.modelEntry.category,
						effective.modelEntry.longForm
					));
					Zotero_Abbreviations_Dialog.renderDocument();
				});
				tdNote.appendChild(revert);
			}
		}
		if (status === "not-printed") {
			let note = el("div", "abbrev-note not-printed");
			note.textContent = probe.kind === "state" && block.cslItem.type === "legal_case"
				? "Not printed separately by this style — the state appears through the court abbreviation."
				: "Not printed by the current style for this item.";
			tdNote.appendChild(note);
		}
		else if (status === "long-only") {
			let note = el("div", "abbrev-note");
			note.textContent = "The current style prints the full form here; the abbreviation is not applied.";
			tdNote.appendChild(note);
		}
		if (probe.kind === "reporter") {
			let quashNote = describeQuashes(parsed);
			if (quashNote) {
				let note = el("div", "abbrev-quash-note");
				note.textContent = quashNote;
				tdNote.appendChild(note);
			}
		}
		tr.appendChild(tdNote);

		return tr;
	}

	function onProbeEdited(block, probe, newValue) {
		newValue = newValue.trim();
		let chain = jurisdictionChain(probe.scope);
		let existing = findModelEntry(chain, probe.category, probe.longForm);

		if (!newValue) {
			if (existing) {
				model.delete(modelKey(existing.jurisdiction, existing.category, existing.longForm));
			}
			Zotero_Abbreviations_Dialog.renderDocument();
			return;
		}

		let effective = resolveEffective(probe.scope, probe.category, probe.longForm, probe.humanKey);
		let parsed = Zotero.Cite.getAbbreviation.parseEntryValue(
			effective && !existing ? effective.value : (existing ? existing.value : "")
		);
		let value = Zotero.Cite.getAbbreviation.serializeEntryValue(
			Object.assign({}, parsed, { abbreviation: newValue })
		);

		let writeScope;
		let writeLongForm;
		if (existing) {
			writeScope = existing.jurisdiction;
			writeLongForm = existing.longForm;
		}
		else if (effective) {
			// Override where the current value lives, so the edit has the
			// same reach (a "us" reporter entry stays national)
			writeScope = effective.jurisdiction;
			writeLongForm = probe.longForm;
		}
		else {
			writeScope = defaultWriteScope(probe);
			writeLongForm = probe.longForm;
		}
		setModelEntry(writeScope, probe.category, writeLongForm, value);
		Zotero_Abbreviations_Dialog.renderDocument();
	}

	function defaultWriteScope(probe) {
		if (probe.kind === "classic" || probe.category === "nickname") {
			return "default";
		}
		if (probe.category === "container-title") {
			// Reporters and journals aren't state-specific; scope new entries
			// to the country (or globally when there is no jurisdiction)
			return probe.scope ? probe.scope.split(":")[0] : "default";
		}
		return probe.scope || "default";
	}

	function describeQuashes(parsed) {
		let notes = [];
		for (let quash of parsed.quashes || []) {
			if (quash.field === "authority") {
				notes.push(quash.trim
					? 'Trims "' + quash.trim + '" from the court abbreviation.'
					: "Omits the court from the parenthetical (this reporter identifies it).");
			}
			else {
				notes.push('Suppresses "' + quash.field + '" when used.');
			}
		}
		if (parsed.unrecognizedPrefix) {
			notes.push("Carries an advanced Juris-M marker (preserved as-is).");
		}
		return notes.join(" ");
	}


	// ------------------------------------------------------------------
	// Browse view: effective entries across all layers, filter + search
	// ------------------------------------------------------------------

	function listById(id) {
		return LISTS.find(l => l.id === id && !l.separator);
	}

	function effectiveEntriesOverlaid(category) {
		let map = new Map();
		for (let e of Zotero.Cite.getAbbreviation.getEffectiveEntries(category)) {
			// The disk local layer is replaced by the in-memory model;
			// resurface whatever it shadowed
			let entry = e;
			while (entry && entry.layer === "local") {
				entry = entry.shadows;
			}
			if (!entry) {
				continue;
			}
			let identity = entry.jurisdiction.toLowerCase() + "\t" + normalizedIdentity(entry.longForm);
			map.set(identity, Object.assign({}, entry));
		}
		for (let m of model.values()) {
			if (m.category !== category) {
				continue;
			}
			let identity = m.jurisdiction + "\t" + normalizedIdentity(m.longForm);
			let prev = map.get(identity) || null;
			map.set(identity, {
				jurisdiction: m.jurisdiction,
				category,
				longForm: m.longForm,
				value: m.value,
				layer: "local",
				shadows: prev,
				modelEntry: m
			});
		}
		return [...map.values()];
	}

	this.renderBrowse = function () {
		let list = listById(currentListId) || LISTS[0];
		document.getElementById("abbreviation-category-caption").value = list.caption;
		updateStyleNote(list);

		let search = document.getElementById("abbreviation-search").value.trim().toLowerCase();
		let entries = [];
		for (let category of list.categories) {
			entries.push(...effectiveEntriesOverlaid(category));
		}
		if (search) {
			entries = entries.filter((entry) => {
				let parsed = Zotero.Cite.getAbbreviation.parseEntryValue(entry.value);
				return entry.longForm.toLowerCase().includes(search)
					|| parsed.abbreviation.toLowerCase().includes(search)
					|| entry.jurisdiction.toLowerCase().includes(search);
			});
		}
		entries.sort((a, b) => compareScope(a.jurisdiction, b.jurisdiction)
			|| a.longForm.localeCompare(b.longForm));

		let total = entries.length;
		let capped = entries.length > ROW_CAP;
		if (capped) {
			entries = entries.slice(0, ROW_CAP);
		}
		document.getElementById("abbreviation-count").value = capped
			? "Showing " + ROW_CAP + " of " + total + " entries — refine the search to see the rest"
			: total + (total === 1 ? " entry" : " entries");

		let tbody = document.getElementById("abbreviation-rows");
		tbody.replaceChildren();
		for (let draft of draftRows) {
			tbody.appendChild(renderDraftRow(draft, list));
		}
		for (let entry of entries) {
			tbody.appendChild(renderBrowseRow(entry, list));
		}
	};

	function updateStyleNote(list) {
		let note = document.getElementById("abbreviation-category-stylenote");
		note.hidden = true;
		if (!styleInfo || !styleInfo.xml || !probeBlocks.length) {
			return;
		}
		let caseBlocks = probeBlocks.filter(b => b.cslItem.type === "legal_case");
		if (!caseBlocks.length) {
			return;
		}
		if (list.id === "places") {
			let allHidden = caseBlocks.every(
				b => fieldStatus(getUsage(b), ["jurisdiction", "country"]) === "not-printed"
			);
			if (allHidden) {
				note.value = "With the current style, cases don't print the state on its own — it reaches the citation through jurisdiction-specific court abbreviations (see Courts & Organizations).";
				note.hidden = false;
			}
		}
		else if (list.id === "courts") {
			let anyPrinted = caseBlocks.some(
				b => fieldStatus(getUsage(b), ["authority"]) !== "not-printed"
			);
			if (anyPrinted) {
				note.value = "The current style prints the court in the case parenthetical. Reporters can suppress or trim it — see the Options column in Reporters & Journals.";
				note.hidden = false;
			}
		}
	}

	function compareScope(a, b) {
		if (a === b) {
			return 0;
		}
		if (a === "default") {
			return -1;
		}
		if (b === "default") {
			return 1;
		}
		return a.localeCompare(b);
	}

	function renderBrowseRow(entry, list) {
		let tr = el("tr");
		let parsed = Zotero.Cite.getAbbreviation.parseEntryValue(entry.value);
		let isLocal = entry.layer === "local";

		// select
		let tdSel = el("td");
		if (isLocal) {
			let checkbox = el("input");
			checkbox.type = "checkbox";
			checkbox._abbrevTarget = { modelEntry: entry.modelEntry };
			tdSel.appendChild(checkbox);
		}
		tr.appendChild(tdSel);

		// scope
		let tdScope = el("td");
		tdScope.textContent = entry.jurisdiction === "default" ? "All" : entry.jurisdiction;
		if (entry.jurisdiction !== "default") {
			let human = humanJurisdiction(entry.jurisdiction);
			if (human && human !== entry.jurisdiction) {
				tdScope.title = human;
			}
		}
		tr.appendChild(tdScope);

		// long form
		let tdLong = el("td");
		if (isLocal) {
			let input = el("input");
			input.type = "text";
			input.value = entry.longForm;
			input.addEventListener("change", () => {
				let newLongForm = input.value.trim();
				model.delete(modelKey(entry.jurisdiction, entry.category, entry.longForm));
				if (newLongForm) {
					setModelEntry(entry.jurisdiction, entry.category, newLongForm, entry.value);
				}
				Zotero_Abbreviations_Dialog.renderBrowse();
			});
			tdLong.appendChild(input);
		}
		else {
			tdLong.textContent = displayLongForm(entry, list);
			if (tdLong.textContent !== entry.longForm) {
				tdLong.title = entry.longForm;
			}
		}
		tr.appendChild(tdLong);

		// abbreviation
		let tdAbbrev = el("td");
		let abbrevInput = el("input");
		abbrevInput.type = "text";
		abbrevInput.value = parsed.abbreviation;
		abbrevInput.addEventListener("change", () => {
			onBrowseAbbrevEdited(entry, abbrevInput.value);
		});
		tdAbbrev.appendChild(abbrevInput);
		tr.appendChild(tdAbbrev);

		// options
		let tdExtra = el("td");
		if (list.flags === "parenthetical") {
			tdExtra.appendChild(renderParentheticalControl(entry, parsed));
		}
		else if (list.flags === "whole-name") {
			let wholeName = el("span", "abbrev-note");
			wholeName.textContent = entry.category === "institution-entire" ? "Whole name" : "";
			tdExtra.appendChild(wholeName);
			if (rawMarker(parsed)) {
				tdExtra.appendChild(rawMarkerSpan(entry.value));
			}
		}
		else if (rawMarker(parsed)) {
			tdExtra.appendChild(rawMarkerSpan(entry.value));
		}
		tr.appendChild(tdExtra);

		// source
		let tdSource = el("td");
		let badge = el("span", "abbrev-source-badge");
		badge.textContent = sourceLabel(entry);
		tdSource.appendChild(badge);
		if (isLocal && entry.shadows) {
			let revert = el("span", "abbrev-revert");
			revert.textContent = "Revert";
			revert.title = "Remove your entry and go back to the " + entry.shadows.layer + " value";
			revert.addEventListener("click", () => {
				model.delete(modelKey(entry.jurisdiction, entry.category, entry.longForm));
				Zotero_Abbreviations_Dialog.renderBrowse();
			});
			tdSource.appendChild(revert);
		}
		tr.appendChild(tdSource);

		return tr;
	}

	function displayLongForm(entry, list) {
		if (list.id === "courts") {
			let human = Zotero.Utilities.Item.courtNameFromID(entry.jurisdiction, entry.longForm);
			if (human) {
				return human;
			}
		}
		else if (list.id === "places") {
			let human = humanJurisdiction(entry.longForm);
			if (human && human.toLowerCase() !== entry.longForm.toLowerCase()) {
				return human + " (" + entry.longForm + ")";
			}
		}
		return entry.longForm;
	}

	function onBrowseAbbrevEdited(entry, newValue) {
		newValue = newValue.trim();
		let parsed = Zotero.Cite.getAbbreviation.parseEntryValue(entry.value);
		if (entry.layer === "local") {
			if (!newValue && !parsed.quashes.length && !parsed.unrecognizedPrefix && !parsed.citeForms.length) {
				model.delete(modelKey(entry.jurisdiction, entry.category, entry.longForm));
			}
			else {
				setModelEntry(
					entry.jurisdiction,
					entry.category,
					entry.longForm,
					Zotero.Cite.getAbbreviation.serializeEntryValue(
						Object.assign({}, parsed, { abbreviation: newValue })
					)
				);
			}
		}
		else {
			if (!newValue) {
				// Bundled entries can't be deleted; put the value back
				Zotero_Abbreviations_Dialog.renderBrowse();
				return;
			}
			// Editing a bundled/legacy entry creates a local override at the
			// same scope, keeping its parenthetical markers
			setModelEntry(
				entry.jurisdiction,
				entry.category,
				entry.longForm,
				Zotero.Cite.getAbbreviation.serializeEntryValue(
					Object.assign({}, parsed, { abbreviation: newValue })
				)
			);
		}
		Zotero_Abbreviations_Dialog.renderBrowse();
	}

	function rawMarker(parsed) {
		return parsed.unrecognizedPrefix
			|| parsed.citeForms.length
			|| parsed.quashes.some(q => q.field !== "authority");
	}

	function rawMarkerSpan(value) {
		let pos = value.indexOf(">>>");
		let span = el("span", "abbrev-raw-marker");
		span.textContent = pos > -1 ? value.slice(0, pos + 3) : "";
		span.title = "Advanced Juris-M marker — preserved as-is";
		return span;
	}

	function renderParentheticalControl(entry, parsed) {
		// Anything beyond a plain authority quash/trim is an advanced marker;
		// show it verbatim and leave it alone
		if (rawMarker(parsed)) {
			return rawMarkerSpan(entry.value);
		}
		let wrap = el("span", "abbrev-flags");
		let select = el("select");
		for (let [value, label] of [
			["court-shown", "Court shown"],
			["court-omitted", "Court omitted"],
			["court-trimmed", "Trim from court…"]
		]) {
			let option = el("option");
			option.value = value;
			option.textContent = label;
			select.appendChild(option);
		}
		let authorityQuash = parsed.quashes.find(q => q.field === "authority");
		select.value = !authorityQuash
			? "court-shown"
			: (authorityQuash.trim ? "court-trimmed" : "court-omitted");
		select.title = "Whether the court still prints in the parenthetical when this reporter is used (e.g. U.S. implies the Supreme Court)";

		let trim = el("input");
		trim.type = "text";
		trim.className = "trim-input";
		trim.placeholder = "e.g. Cal.";
		trim.value = authorityQuash ? authorityQuash.trim : "";
		trim.hidden = select.value !== "court-trimmed";
		trim.title = "Text to strip from the court abbreviation (the reporter already conveys it)";

		let apply = () => {
			trim.hidden = select.value !== "court-trimmed";
			let quashes = parsed.quashes.filter(q => q.field !== "authority");
			if (select.value === "court-omitted") {
				quashes.unshift({ field: "authority", trim: "" });
			}
			else if (select.value === "court-trimmed") {
				if (!trim.value.trim()) {
					return; // wait for trim text
				}
				quashes.unshift({ field: "authority", trim: trim.value.trim() });
			}
			let value = Zotero.Cite.getAbbreviation.serializeEntryValue(
				Object.assign({}, parsed, { quashes })
			);
			setModelEntry(entry.jurisdiction, entry.category, entry.longForm, value);
			Zotero_Abbreviations_Dialog.renderBrowse();
		};
		select.addEventListener("change", apply);
		trim.addEventListener("change", apply);

		wrap.appendChild(select);
		wrap.appendChild(trim);
		return wrap;
	}

	function sourceLabel(entry) {
		if (entry.layer === "local") {
			return entry.shadows ? "Yours (overrides " + entry.shadows.layer + ")" : "Yours";
		}
		if (entry.layer === "legacy") {
			return "Legacy import";
		}
		return "Bundled";
	}


	// ------------------------------------------------------------------
	// Draft rows (Add Entry) and deletion
	// ------------------------------------------------------------------

	this.addEntry = function () {
		let list = listById(currentListId) || LISTS[0];
		draftRows.push({
			jurisdiction: list.defaultScopeOnly ? "default" : "",
			category: list.categories[0],
			longForm: "",
			abbreviation: ""
		});
		this.renderBrowse();
	};

	function renderDraftRow(draft, list) {
		let tr = el("tr");

		let tdSel = el("td");
		let checkbox = el("input");
		checkbox.type = "checkbox";
		checkbox._abbrevTarget = { draft };
		tdSel.appendChild(checkbox);
		tr.appendChild(tdSel);

		let tdScope = el("td");
		let scopeInput = el("input");
		scopeInput.type = "text";
		scopeInput.value = draft.jurisdiction;
		scopeInput.placeholder = "us:nc or blank";
		scopeInput.title = "Jurisdiction code this entry applies to (e.g. us, us:nc). Leave blank for everywhere.";
		if (list.defaultScopeOnly) {
			scopeInput.disabled = true;
			scopeInput.value = "";
			scopeInput.placeholder = "All";
		}
		scopeInput.addEventListener("change", () => {
			draft.jurisdiction = scopeInput.value;
			commitDraftIfComplete(draft);
		});
		tdScope.appendChild(scopeInput);
		tr.appendChild(tdScope);

		let tdLong = el("td");
		let longInput = el("input");
		longInput.type = "text";
		longInput.value = draft.longForm;
		longInput.addEventListener("change", () => {
			draft.longForm = longInput.value.trim();
			commitDraftIfComplete(draft);
		});
		tdLong.appendChild(longInput);
		tr.appendChild(tdLong);

		let tdAbbrev = el("td");
		let abbrevInput = el("input");
		abbrevInput.type = "text";
		abbrevInput.value = draft.abbreviation;
		abbrevInput.addEventListener("change", () => {
			draft.abbreviation = abbrevInput.value.trim();
			commitDraftIfComplete(draft);
		});
		tdAbbrev.appendChild(abbrevInput);
		tr.appendChild(tdAbbrev);

		let tdExtra = el("td");
		if (list.flags === "whole-name") {
			let label = el("label");
			let wholeName = el("input");
			wholeName.type = "checkbox";
			wholeName.checked = draft.category === "institution-entire";
			wholeName.addEventListener("change", () => {
				draft.category = wholeName.checked ? "institution-entire" : "institution-part";
				commitDraftIfComplete(draft);
			});
			label.appendChild(wholeName);
			label.appendChild(document.createTextNode(" Whole name"));
			tdExtra.appendChild(label);
		}
		tr.appendChild(tdExtra);

		let tdSource = el("td");
		let badge = el("span", "abbrev-source-badge");
		badge.textContent = "New";
		tdSource.appendChild(badge);
		tr.appendChild(tdSource);

		return tr;
	}

	function commitDraftIfComplete(draft) {
		if (!draft.longForm || !draft.abbreviation) {
			return;
		}
		setModelEntry(draft.jurisdiction, draft.category, draft.longForm, draft.abbreviation);
		draftRows = draftRows.filter(d => d !== draft);
		Zotero_Abbreviations_Dialog.renderBrowse();
	}

	function commitDrafts() {
		for (let draft of draftRows.slice()) {
			commitDraftIfComplete(draft);
		}
	}

	this.deleteSelected = function () {
		for (let checkbox of document.querySelectorAll("#abbreviation-rows input[type='checkbox']:checked")) {
			let target = checkbox._abbrevTarget;
			if (!target) {
				continue;
			}
			if (target.modelEntry) {
				model.delete(modelKey(
					target.modelEntry.jurisdiction,
					target.modelEntry.category,
					target.modelEntry.longForm
				));
			}
			else if (target.draft) {
				draftRows = draftRows.filter(d => d !== target.draft);
			}
		}
		this.renderBrowse();
	};


	// ------------------------------------------------------------------
	// Import
	// ------------------------------------------------------------------

	this.importSelectedResource = function () {
		let menu = document.getElementById("abbreviation-import-resource");
		if (!menu.value) {
			return;
		}
		try {
			let data = JSON.parse(Zotero.File.getContentsFromURL(menu.value));
			this.importData(data);
			setStatus("Bundled list copied into your local list.");
		}
		catch (e) {
			Zotero.logError(e);
			setStatus("Unable to import abbreviation data: " + e);
		}
	};

	this.importFromFile = async function () {
		let fp = new FilePicker();
		fp.init(window, "Import Abbreviations", fp.modeOpen);
		fp.appendFilter("JSON", "*.json");
		fp.appendFilters(fp.filterAll);
		let rv = await fp.show();
		if (rv != fp.returnOK && rv != fp.returnReplace) {
			return;
		}
		try {
			let file = Zotero.File.pathToFile(fp.file);
			let data = JSON.parse(Zotero.File.getContents(file));
			this.importData(data);
			setStatus("Imported abbreviations from " + fp.file);
		}
		catch (e) {
			Zotero.logError(e);
			setStatus("Unable to import abbreviation data: " + e);
		}
	};

	this.importFromSQLite = async function () {
		let fp = new FilePicker();
		fp.init(window, "Import Juris-M Abbreviations", fp.modeOpen);
		fp.appendFilter("SQLite", "*.sqlite");
		fp.appendFilters(fp.filterAll);
		let rv = await fp.show();
		if (rv != fp.returnOK && rv != fp.returnReplace) {
			return;
		}
		try {
			let result = await Zotero.Cite.getAbbreviation.importJurisMAbbreviationSQLite(fp.file);
			this.importData(result.data);
			let message = "Imported " + result.rowsImported + " abbreviation rows from " + fp.file;
			if (result.lists && result.lists.length > 1) {
				message += " — note: " + result.lists.length + " Juris-M style lists ("
					+ result.lists.join(", ") + ") were merged into one.";
			}
			setStatus(message);
		}
		catch (e) {
			Zotero.logError(e);
			setStatus("Unable to import Juris-M SQLite data: " + e);
			alert("Unable to import Juris-M SQLite data: " + e);
		}
	};

	this.importData = function (data) {
		let mode = document.getElementById("abbreviation-import-mode").value || "fill-gaps";
		if (mode === "replace") {
			model.clear();
			mode = "override";
		}
		importXdataIntoModel(data, mode);
		this.refresh();
	};

	function setStatus(message) {
		document.getElementById("abbreviation-import-status").value = message || "";
	}


	// ------------------------------------------------------------------
	// Helpers
	// ------------------------------------------------------------------

	function el(tag, className) {
		let node = document.createElementNS(XHTML_NS, tag);
		if (className) {
			node.className = className;
		}
		return node;
	}

	function humanCourt(jurisdiction, code) {
		try {
			let name = Zotero.Utilities.Item.courtNameFromID(jurisdiction, code);
			if (name) {
				return name;
			}
		}
		catch (e) {}
		return code;
	}

	function humanJurisdiction(code) {
		try {
			let name = Zotero.Utilities.Item.jurisdictionNameFromID(code);
			if (name) {
				return name;
			}
		}
		catch (e) {}
		return code;
	}

	function itemLabel(cslItem) {
		let label = cslItem.title || cslItem["container-title"] || "(untitled)";
		let year = cslItem.issued && cslItem.issued["date-parts"]
			&& cslItem.issued["date-parts"][0] && cslItem.issued["date-parts"][0][0];
		let parenthetical = [cslItem.type, year].filter(Boolean).join(", ");
		return parenthetical ? label + " (" + parenthetical + ")" : label;
	}

	// Approximates the "author, title" key citeproc builds for classic items
	function classicKey(cslItem) {
		let authorName = "";
		for (let name of cslItem.author || []) {
			authorName = name.literal || [name.given, name.family].filter(Boolean).join(" ");
			if (authorName) {
				break;
			}
		}
		let parts = [];
		if (authorName) {
			parts.push(authorName);
		}
		if (cslItem.title) {
			parts.push(cslItem.title);
		}
		if (!parts.length) {
			return "";
		}
		return Zotero.Cite.getAbbreviation.normalizeLookupKey(parts.join(", "));
	}

	function getCSLItem(item) {
		if (!item) {
			return null;
		}
		if (item.cslItemData) {
			return item.cslItemData;
		}
		if (item.type && !item.itemTypeID && !item.getField) {
			return item;
		}
		if (!item.isRegularItem || !item.isRegularItem()) {
			return null;
		}
		try {
			return Zotero.Utilities.Item.itemToCSLJSON(item);
		}
		catch (e) {
			Zotero.debug(`Unable to collect abbreviation candidates for item ${item.id}: ${e}`, 2);
			return null;
		}
	}
}();
