/*
    ***** BEGIN LICENSE BLOCK *****
    
    Copyright 2026 Juris-Lit contributors
    
    This file is part of Juris-Lit.
    
    Juris-Lit is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.
    
    Juris-Lit is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.
    
    You should have received a copy of the GNU Affero General Public License
    along with Juris-Lit.  If not, see <http://www.gnu.org/licenses/>.
    
    ***** END LICENSE BLOCK *****
*/

var { FilePicker } = ChromeUtils.importESModule('chrome://zotero/content/modules/filePicker.mjs');

var Zotero_Abbreviations_Dialog = new function () {
	const XHTML_NS = "http://www.w3.org/1999/xhtml";
	
	const CATEGORIES = [
		["container-title", "Journal, Reporter"],
		["institution-part", "Institution Part"],
		["institution-entire", "Institution Entire"],
		["title", "Title"],
		["title-phrase", "Title Phrase"],
		["container-phrase", "Container Phrase"],
		["collection-title", "Collection Title"],
		["place", "Place"],
		["number", "Number"],
		["nickname", "Nickname"],
		["hereinafter", "Hereinafter"],
		["classic", "Classic"]
	];
	
	let io;
	let localData;
	let currentCategory;
	let candidateRows = [];
	let renderedRowKeys = new Set();
	
	this.init = function () {
		io = window.arguments?.[0] || {};
		document.getElementById("abbreviations-style-title").value = io.styleTitle || "";
		
		localData = JSON.parse(JSON.stringify(Zotero.Cite.getAbbreviation.getLocalJurisMData()));
		if (!localData.xdata) {
			localData.xdata = { default: {} };
		}
		if (!localData.xdata.default) {
			localData.xdata.default = {};
		}
		candidateRows = collectCandidates(io.items || io.abbreviationItems || []);
		
		let categoryList = document.getElementById("abbreviation-category");
		for (let [value, label] of CATEGORIES) {
			categoryList.appendItem(label, value);
		}
		categoryList.value = "container-title";
		currentCategory = categoryList.value;

		let showAll = document.getElementById("abbreviation-show-all");
		showAll.checked = !candidateRows.length;
		showAll.hidden = !candidateRows.length;
		
		let resourceList = document.getElementById("abbreviation-import-resource");
		for (let resource of Zotero.Cite.getAbbreviation.getBundledJurisMAbbreviationResources()) {
			resourceList.appendItem(resource.label, resource.url);
		}
		resourceList.selectedIndex = 0;
		
		document.addEventListener("dialogaccept", event => {
			event.preventDefault();
			this.accept().catch(e => {
				Zotero.logError(e);
				alert(e);
			});
		});
		
		this.renderRows();
	};
	
	this.onCategoryChanged = function () {
		this.readRows();
		currentCategory = document.getElementById("abbreviation-category").value;
		this.renderRows();
	};

	this.onShowAllChanged = function () {
		this.readRows();
		this.renderRows();
	};
	
	this.addRow = function (row = {}) {
		this._appendRow({
			jurisdiction: row.jurisdiction || "default",
			longForm: row.longForm || "",
			abbreviation: row.abbreviation || "",
			marker: row.marker || ""
		});
	};
	
	this.deleteSelectedRows = function () {
		for (let checkbox of document.querySelectorAll("#abbreviation-rows input[type='checkbox']:checked")) {
			checkbox.closest("tr").remove();
		}
	};
	
	this.importSelectedResource = function () {
		let menu = document.getElementById("abbreviation-import-resource");
		if (!menu.value) {
			return;
		}
		try {
			let data = JSON.parse(Zotero.File.getContentsFromURL(menu.value));
			this.importData(data);
		}
		catch (e) {
			Zotero.logError(e);
			alert("Unable to import abbreviation data: " + e);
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
		}
		catch (e) {
			Zotero.logError(e);
			alert("Unable to import abbreviation data: " + e);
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
			this.setStatus("Imported " + result.rowsImported + " abbreviation rows from " + fp.file);
		}
		catch (e) {
			Zotero.logError(e);
			this.setStatus("Unable to import Juris-M SQLite data: " + e);
			alert("Unable to import Juris-M SQLite data: " + e);
		}
	};
	
	this.importData = function (data) {
		this.readRows();
		let mode = document.getElementById("abbreviation-import-mode").value || "fill-gaps";
		if (mode === "replace") {
			localData.xdata = {};
		}
		Zotero.Cite.getAbbreviation.mergeJurisMData(localData, data, mode);
		this.renderRows();
	};
	
	this.setStatus = function (message) {
		document.getElementById("abbreviation-import-status").value = message || "";
	};
	
	this.accept = async function () {
		this.readRows();
		pruneEmpty(localData.xdata);
		await Zotero.Cite.getAbbreviation.saveLocalJurisMData(localData);
		io.saved = true;
		window.close();
	};
	
	this.renderRows = function () {
		let tbody = document.getElementById("abbreviation-rows");
		tbody.replaceChildren();
		renderedRowKeys = new Set();
		
		let rows = [];
		let showAll = document.getElementById("abbreviation-show-all")?.checked || !candidateRows.length;
		if (!showAll) {
			rows = candidateRows
				.filter(row => row.category == currentCategory)
				.map(row => {
					let parsed = parseValue(localData.xdata?.[row.jurisdiction]?.[currentCategory]?.[row.longForm] || "");
					return {
						...row,
						abbreviation: parsed.abbreviation,
						marker: parsed.marker
					};
				});
		}
		else {
			for (let jurisdiction of Object.keys(localData.xdata).sort(compareJuris)) {
				let categoryData = localData.xdata[jurisdiction][currentCategory];
				if (!categoryData) {
					continue;
				}
				for (let longForm of Object.keys(categoryData).sort()) {
					let parsed = parseValue(categoryData[longForm]);
					rows.push({
						jurisdiction,
						longForm,
						abbreviation: parsed.abbreviation,
						marker: parsed.marker
					});
				}
			}
		}
		
		if (!rows.length) {
			this.addRow();
			return;
		}
		for (let row of rows) {
			this.addRow(row);
		}
	};
	
	this.readRows = function () {
		let showAll = document.getElementById("abbreviation-show-all")?.checked || !candidateRows.length;
		if (showAll) {
			for (let jurisdiction of Object.keys(localData.xdata)) {
				if (localData.xdata[jurisdiction]) {
					delete localData.xdata[jurisdiction][currentCategory];
				}
			}
		}
		else {
			for (let key of renderedRowKeys) {
				let [jurisdiction, category, longForm] = key.split("\t");
				if (category == currentCategory && localData.xdata[jurisdiction]?.[category]) {
					delete localData.xdata[jurisdiction][category][longForm];
				}
			}
		}
		
		for (let tr of document.querySelectorAll("#abbreviation-rows tr")) {
			let jurisdiction = tr.querySelector("[data-field='jurisdiction']").value.trim() || "default";
			let longForm = tr.querySelector("[data-field='longForm']").value.trim();
			let abbreviation = tr.querySelector("[data-field='abbreviation']").value.trim();
			let marker = tr.querySelector("[data-field='marker']").value.trim();
			if (!longForm || (!abbreviation && !marker)) {
				continue;
			}
			if (!localData.xdata[jurisdiction]) {
				localData.xdata[jurisdiction] = {};
			}
			if (!localData.xdata[jurisdiction][currentCategory]) {
				localData.xdata[jurisdiction][currentCategory] = {};
			}
			localData.xdata[jurisdiction][currentCategory][longForm] = serializeValue(marker, abbreviation);
		}
		pruneEmpty(localData.xdata);
	};
	
	this._appendRow = function ({ jurisdiction, longForm, abbreviation, marker }) {
		let tbody = document.getElementById("abbreviation-rows");
		renderedRowKeys.add(getRowKey(jurisdiction, currentCategory, longForm));
		let tr = document.createElementNS(XHTML_NS, "tr");
		tr.appendChild(makeCell(makeCheckbox()));
		tr.appendChild(makeCell(makeInput("jurisdiction", jurisdiction)));
		tr.appendChild(makeCell(makeInput("longForm", longForm)));
		tr.appendChild(makeCell(makeInput("abbreviation", abbreviation)));
		tr.appendChild(makeCell(makeInput("marker", marker)));
		tbody.appendChild(tr);
	};
	
	function makeCell(child) {
		let td = document.createElementNS(XHTML_NS, "td");
		td.appendChild(child);
		return td;
	}
	
	function makeInput(field, value) {
		let input = document.createElementNS(XHTML_NS, "input");
		input.type = "text";
		input.dataset.field = field;
		input.value = value;
		return input;
	}
	
	function makeCheckbox() {
		let input = document.createElementNS(XHTML_NS, "input");
		input.type = "checkbox";
		return input;
	}

	function collectCandidates(items) {
		let candidates = new Map();
		for (let item of items || []) {
			let cslItem = getCSLItem(item);
			if (!cslItem) {
				continue;
			}
			let jurisdictions = cslItem.jurisdiction ? cslItem.jurisdiction.split(":").filter(Boolean) : [];
			let jurisdiction = jurisdictions.length ? jurisdictions.join(":") : "default";
			let register = (category, longForm) => {
				longForm = longForm ? ("" + longForm).trim() : "";
				if (!category || !longForm) {
					return;
				}
				let key = getRowKey(jurisdiction, category, longForm);
				if (!candidates.has(key)) {
					candidates.set(key, {
						jurisdiction,
						category,
						longForm,
						abbreviation: "",
						marker: ""
					});
				}
			};

			for (let [field, value] of Object.entries(cslItem)) {
				if (field === "authority") {
					let names = typeof value === "string" ? [{ literal: value }] : value;
					for (let raw of getLiteralNames(names)) {
						register("institution-entire", raw);
						for (let part of raw.split(/\s*\|\s*/)) {
							register("institution-part", part);
						}
					}
					continue;
				}
				let category = Zotero.CiteProc.CSL.FIELD_CATEGORY_REMAP[field];
				if (category) {
					for (let raw of getFieldValues(cslItem, field, category)) {
						register(category, raw);
						if (field === "jurisdiction") {
							register(category, raw.split(":")[0]);
						}
					}
					continue;
				}
				if ((Zotero.CiteProc.CSL.CREATORS || []).includes(field)) {
					for (let raw of getLiteralNames(value)) {
						register("institution-entire", raw);
						for (let part of raw.split(/\s*\|\s*/)) {
							register("institution-part", part);
						}
					}
				}
			}
			for (let name of getCreatorNames(cslItem)) {
				register("nickname", name);
			}
			if (cslItem.id) {
				register("classic", cslItem.id);
			}
		}
		return [...candidates.values()].sort((a, b) => {
			return compareJuris(a.jurisdiction, b.jurisdiction)
				|| a.category.localeCompare(b.category)
				|| a.longForm.localeCompare(b.longForm);
		});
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

	function getFieldValues(item, field, category) {
		let value = item[field];
		if (!value) {
			return [];
		}
		if (["container-title", "collection-title", "number", "title", "place"].includes(category)) {
			if (category === "number" && field !== "number") {
				return [];
			}
			if (category === "title" && !["title", "title-short", "genre", "event", "medium"].includes(field)) {
				return [];
			}
			if (category === "place"
					&& !["archive-place", "publisher-place", "event-place", "country", "jurisdiction", "language-name", "language-name-original"].includes(field)) {
				return [];
			}
			return [value];
		}
		return [];
	}

	function getLiteralNames(names) {
		let values = [];
		for (let name of names || []) {
			if (name?.literal) {
				values.push(name.literal);
			}
		}
		return values;
	}

	function getCreatorNames(item) {
		let values = [];
		for (let varname of Zotero.CiteProc.CSL.CREATORS || []) {
			for (let name of item[varname] || []) {
				if (!name.literal) {
					values.push(Zotero.CiteProc.CSL.Util.Names.getRawName(name));
				}
			}
		}
		return values;
	}

	function getRowKey(jurisdiction, category, longForm) {
		return `${jurisdiction || "default"}\t${category || ""}\t${longForm || ""}`;
	}
	
	function parseValue(value) {
		value = value === undefined || value === null ? "" : "" + value;
		let pos = value.indexOf(">>>");
		if (pos === -1) {
			return {
				marker: "",
				abbreviation: value
			};
		}
		return {
			marker: value.slice(0, pos),
			abbreviation: value.slice(pos + 3)
		};
	}
	
	function serializeValue(marker, abbreviation) {
		marker = marker.trim();
		if (!marker) {
			return abbreviation;
		}
		return marker.replace(/>+$/, "") + ">>>" + abbreviation;
	}
	
	function pruneEmpty(xdata) {
		for (let jurisdiction of Object.keys(xdata)) {
			for (let category of Object.keys(xdata[jurisdiction])) {
				if (!Object.keys(xdata[jurisdiction][category]).length) {
					delete xdata[jurisdiction][category];
				}
			}
			if (jurisdiction !== "default" && !Object.keys(xdata[jurisdiction]).length) {
				delete xdata[jurisdiction];
			}
		}
		if (!xdata.default) {
			xdata.default = {};
		}
	}
	
	function compareJuris(a, b) {
		if (a === "default") {
			return -1;
		}
		if (b === "default") {
			return 1;
		}
		return a.localeCompare(b);
	}
}();
