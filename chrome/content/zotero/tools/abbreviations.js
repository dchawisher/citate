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
		
		let categoryList = document.getElementById("abbreviation-category");
		for (let [value, label] of CATEGORIES) {
			categoryList.appendItem(label, value);
		}
		categoryList.value = "container-title";
		currentCategory = categoryList.value;
		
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
		
		let rows = [];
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
		
		if (!rows.length) {
			this.addRow();
			return;
		}
		for (let row of rows) {
			this.addRow(row);
		}
	};
	
	this.readRows = function () {
		for (let jurisdiction of Object.keys(localData.xdata)) {
			if (localData.xdata[jurisdiction]) {
				delete localData.xdata[jurisdiction][currentCategory];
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
