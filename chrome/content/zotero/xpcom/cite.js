"use strict";

/**
 * Utility functions for dealing with citations
 * @namespace
 */
Zotero.Cite = {
	/**
	 * Locator labels
	 */
	"labels": [
		"act",
		"appendix",
		"article-locator",
		"book",
		"canon",
		"chapter",
		"column",
		"elocation",
		"equation",
		"figure",
		"folio",
		"issue",
		"line",
		"note",
		"opus",
		"page",
		"paragraph",
		"part",
		"rule",
		"scene",
		"section",
		"sub-verbo",
		"table",
		"timestamp",
		"title-locator",
		"verse",
		"volume"
	],
	
	_locatorStrings: new Map(),
	
	/**
	 * Get localized string for locator
	 *
	 * @param {String} locator - Locator name (e.g., 'book')
	 * @param {string} form - Fetch a specific form of the locator. E.g. form="short" for "page" is "p."
	 * @return {String} - Localized string (e.g., 'Livre')
	 */
	getLocatorString: function (locator, form = null) {
		// Get the best CSL locale for the current Zotero locale
		var cslLocale = Zotero.Utilities.Internal.resolveLocale(
			Zotero.locale,
			Object.keys(Zotero.Styles.locales)
		);
		
		// If locator strings are already cached for the current locale, use that
		if (this._locatorStrings.has(cslLocale)) {
			// If a specific form is requested, try to return it. Fallback to the regular form if not found.
			if (form) {
				let locatorWithForm = this._locatorStrings.get(cslLocale).get(locator + `_${form}`);
				if (locatorWithForm) return locatorWithForm;
			}
			return this._locatorStrings.get(cslLocale).get(locator);
		}
		var map = new Map();
		this._locatorStrings.set(cslLocale, map);
		
		var localeXML = Zotero.Cite.Locale.get(cslLocale);
		var parser;
		if (Zotero.platformMajorVersion > 60) {
			parser = new DOMParser();
		}
		else {
			parser = Components.classes["@mozilla.org/xmlextras/domparser;1"]
				.createInstance(Components.interfaces.nsIDOMParser);
		}
		var doc = parser.parseFromString(localeXML, 'text/xml');
		var englishDoc;
		// Cache all locators for the current locale
		for (let locator of this.labels) {
			// 'timestamp' not included in CSL locales
			if (locator == 'timestamp') {
				map.set(locator, Zotero.getString('citation.locator.timestamp'));
				continue;
			}
			
			// Fetch all <term>s - including the short form
			let terms = [...doc.querySelectorAll(`term[name="${locator}"]`)];
			if (!terms.length) {
				// If locator not found, get from the U.S. English locale
				if (cslLocale != 'en-US') {
					Zotero.logError(`Locator '${locator}' not found in ${cslLocale} locale -- trying en-US`);
					if (!englishDoc) {
						englishDoc = parser.parseFromString(Zotero.Cite.Locale.get('en-US'), 'text/xml');
					}
					terms = englishDoc.querySelectorAll(`term[name="${locator}"]}`);
					if (!terms.length) {
						Zotero.logError(`Locator '${locator}' not found in en-US locale -- using name`);
					}
				}
				else {
					Zotero.logError(`Locator '${locator}' not found in en-US locale -- using name`);
				}
				// If still not found, use the locator name directly
				if (!terms.length) {
					map.set(locator, Zotero.Utilities.capitalize(locator));
					continue;
				}
			}
			// Add all terms to the cache. If a term has a form, add "_<form>" suffix after the locator.
			// E.g. <term name="page" form="short"> is saved as "page_short" = "p."
			for (let elem of terms) {
				let single = elem.querySelector("single");
				// If <single> is empty, use the locator name directly
				if (!single) {
					single = elem;
				}
				let str = single.textContent;
				if (!str) {
					Zotero.logError(`Locator '${locator}' is empty in ${cslLocale} locale -- using name`);
					map.set(locator, Zotero.Utilities.capitalize(locator));
					continue;
				}
				let form = elem.getAttribute('form');
				map.set(locator + (form ? `_${form}` : ''), Zotero.Utilities.capitalize(str));
			}
		}

		return map.get(locator + (form ? `_${form}` : ''));
	},
	
	/**
	 * Remove specified item IDs in-place from a citeproc-js bibliography object returned
	 * by makeBibliography()
	 * @param {bib} citeproc-js bibliography object
	 * @param {Set} itemsToRemove Set of items to remove
	 */
	"removeFromBibliography":function (bib, itemsToRemove) {
		var removeItems = [];
		for(let i in bib[0].entry_ids) {
			for(let j in bib[0].entry_ids[i]) {
				if(itemsToRemove.has(`${bib[0].entry_ids[i][j]}`)) {
					removeItems.push(i);
					break;
				}
			}
		}
		for(let i=removeItems.length-1; i>=0; i--) {
			bib[0].entry_ids.splice(removeItems[i], 1);
			bib[1].splice(removeItems[i], 1);
		}
	},

	/**
	 * Convert formatting data from citeproc-js bibliography object into explicit format
	 * parameters for RTF or word processors
	 * @param {bib} citeproc-js bibliography object
	 * @return {Object} Bibliography style parameters.
	 */
	"getBibliographyFormatParameters":function getBibliographyFormatParameters(bib) {
		var bibStyle = {"tabStops":[], "indent":0, "firstLineIndent":0,
						"lineSpacing":(240*bib[0].linespacing),
						"entrySpacing":(240*bib[0].entryspacing)};
		if(bib[0].hangingindent) {
			bibStyle.indent = 720;				// 720 twips = 0.5 in
			bibStyle.firstLineIndent = -720;	// -720 twips = -0.5 in
		} else if(bib[0]["second-field-align"]) {
			// this is a really sticky issue. the below works for first fields that look like "[1]"
			// and "1." otherwise, i have no idea. luckily, this will be good enough 99% of the time.
			var alignAt = 24+bib[0].maxoffset*120;
			bibStyle.firstLineIndent = -alignAt;
			if(bib[0]["second-field-align"] == "margin") {
				bibStyle.tabStops = [0];
			} else {
				bibStyle.indent = alignAt;
				bibStyle.tabStops = [alignAt];
			}
		}
		
		return bibStyle;
	},

	/**
	 * Makes a formatted bibliography, if the style defines one; otherwise makes a
	 * formatted list of citations for the items.
	 * @param {Zotero.Style} style The style to use
	 * @param {Zotero.Item[]} items An array of items
	 * @param {String} format The format of the output (html, text, or rtf)
	 * @param {boolean} [asCitationList]
	 * @return {String} Bibliography or citation list in specified format
	 */
	"makeFormattedBibliographyOrCitationList":function (cslEngine, items, format, asCitationList) {
		cslEngine.setOutputFormat(format);
		Zotero.Cite.getAbbreviation.preloadAbbreviations(cslEngine, {
			citationItems: items.map(item => ({ id: item.id })),
			properties: {}
		});
		cslEngine.updateItems(items.map(item => item.id));
		 		
		if(!asCitationList) {
			var bibliography = Zotero.Cite.makeFormattedBibliography(cslEngine, format);
			if(bibliography) return bibliography;
		}
		
		var styleClass = cslEngine.opt.class;
		var citations=[];
		for (let item of items) {
			citations.push(cslEngine.previewCitationCluster(
				{ citationItems: [{ id: item.id }], properties: {} },
				[],
				[],
				format,
			));
		}
		
		if(styleClass == "note") {
			if(format == "html") {
				return "<ol>\n\t<li>"+citations.join("</li>\n\t<li>")+"</li>\n</ol>";
			} else if(format == "text") {
				var output = [];
				for(var i=0; i<citations.length; i++) {
					output.push((i+1)+". "+citations[i]+"\r\n");
				}
				return output.join("");
			} else if(format == "rtf") {
				var output = ["{\\rtf \n{\\*\\listtable{\\list\\listtemplateid1\\listhybrid{\\listlevel"+
					"\\levelnfc0\\levelnfcn0\\leveljc0\\leveljcn0\\levelfollow0\\levelstartat1"+
					"\\levelspace360\\levelindent0{\\*\\levelmarker \\{decimal\\}.}{\\leveltext"+
					"\\leveltemplateid1\\'02\\'00.;}{\\levelnumbers\\'01;}\\fi-360\\li720\\lin720 }"+
					"{\\listname ;}\\listid1}}\n{\\*\\listoverridetable{\\listoverride\\listid1"+
					"\\listoverridecount0\\ls1}}\n\\tx720\\li720\\fi-480\\ls1\\ilvl0\n"];
				for(var i=0; i<citations.length; i++) {
					output.push("{\\listtext "+(i+1)+".	}"+citations[i]+"\\\n");
				}
				output.push("}");
				return output.join("");
			} else {
				throw new Error("Unimplemented bibliography format "+format);
			}
		} else {
			if(format == "html") {
				return citations.join("<br />");
			} else if(format == "text") {
				return citations.join("\r\n");
			} else if(format == "rtf") {
				return "<\\rtf \n"+citations.join("\\\n")+"\n}";
			}
		}
	},
	
	/**
	 * Makes a formatted bibliography
	 * @param {Zotero.Style} style The style
	 * @param {String} format The format of the output (html, text, or rtf)
	 * @return {String} Bibliography in specified format
	 */
	"makeFormattedBibliography":function makeFormattedBibliography(cslEngine, format) {
		var bib = cslEngine.makeBibliography();
		if(!bib) return false;
		
		if(format == "html") {
			var output = [bib[0].bibstart];
			for(var i in bib[1]) {
				output.push(bib[1][i]);
				
				// add COinS
				for (let itemID of bib[0].entry_ids[i]) {
					try {
						var co = Zotero.OpenURL.createContextObject(Zotero.Items.get(itemID), "1.0");
						if(!co) continue;
						output.push('  <span class="Z3988" title="'+
							co.replace("&", "&amp;", "g").replace("<", "&lt;", "g").replace(">", "&gt;", "g")+
							'"></span>\n');
					} catch(e) {
						Zotero.logError(e);
					}
				}
			}
			output.push(bib[0].bibend);
			var html = output.join("");
			
			var inlineCSS = true;
			if (!inlineCSS) {
				return html;
			}
			
			//Zotero.debug("maxoffset: " + bib[0].maxoffset);
			//Zotero.debug("entryspacing: " + bib[0].entryspacing);
			//Zotero.debug("linespacing: " + bib[0].linespacing);
			//Zotero.debug("hangingindent: " + bib[0].hangingindent);
			//Zotero.debug("second-field-align: " + bib[0]["second-field-align"]);
			
			var maxOffset = parseInt(bib[0].maxoffset);
			var entrySpacing = parseInt(bib[0].entryspacing);
			var lineSpacing = parseInt(bib[0].linespacing);
			var hangingIndent = bib[0].hangingindent;
			var secondFieldAlign = bib[0]["second-field-align"];
			
			// Validate input
			if(maxOffset == NaN) throw new Error("Invalid maxoffset");
			if(entrySpacing == NaN) throw new Error("Invalid entryspacing");
			if(lineSpacing == NaN) throw new Error("Invalid linespacing");
			
			var str;
			var parser = new DOMParser(),
				doc = parser.parseFromString("<!DOCTYPE html><html><body></body></html>", "text/html");
			doc.body.insertAdjacentHTML("afterbegin", html);
			var div = doc.body.firstChild,
				leftMarginDivs = Zotero.Utilities.xpath(doc, '//div[@class="csl-left-margin"]'),
				multiField = !!leftMarginDivs.length,
				clearEntries = multiField;
			
			// One of the characters is usually a period, so we can adjust this down a bit
			maxOffset = Math.max(1, maxOffset - 2);
			
			// Force a minimum line height
			if(lineSpacing <= 1.35) lineSpacing = 1.35;
			
			var style = div.getAttribute("style");
			if(!style) style = "";
			style += "line-height: " + lineSpacing + "; ";
			
			if(hangingIndent) {
				if (multiField && !secondFieldAlign) {
					throw ("second-field-align=false and hangingindent=true combination is not currently supported");
				}
				// If only one field, apply hanging indent on root
				else if (!multiField) {
					style += "margin-left: 2em; text-indent:-2em;";
				}
			}
			
			if(style) div.setAttribute("style", style);
			
			// csl-entry
			var divs = Zotero.Utilities.xpath(doc, '//div[@class="csl-entry"]');
			for(var i=0, n=divs.length; i<n; i++) {
				var div = divs[i],
					divStyle = div.getAttribute("style");
				if(!divStyle) divStyle = "";
				
				if (clearEntries) {
					divStyle += "clear: left; ";
				}
				
				if(entrySpacing && i !== n - 1) {
					divStyle += "margin-bottom: " + entrySpacing + "em;";
				}
				
				if(divStyle) div.setAttribute("style", divStyle);
			}
			
			// Padding on the label column, which we need to include when
			// calculating offset of right column
			var rightPadding = .5;
			
			// div.csl-left-margin
			for (let div of leftMarginDivs) {
				var divStyle = div.getAttribute("style");
				if(!divStyle) divStyle = "";
				
				divStyle = "float: left; padding-right: " + rightPadding + "em;";
				
				// Right-align the labels if aligning second line, since it looks
				// better and we don't need the second line of text to align with
				// the left edge of the label
				if (secondFieldAlign) {
					divStyle += "text-align: right; width: " + maxOffset + "em;";
				}
				
				div.setAttribute("style", divStyle);
			}
			
			// div.csl-right-inline
			for (let div of Zotero.Utilities.xpath(doc, '//div[@class="csl-right-inline"]')) {
				var divStyle = div.getAttribute("style");
				if(!divStyle) divStyle = "";
				
				divStyle = "margin: 0 .4em 0 " + (secondFieldAlign ? maxOffset + rightPadding : "0") + "em;";
				
				if (hangingIndent) {
					divStyle += "padding-left: 2em; text-indent:-2em;";
				}
				
				div.setAttribute("style", divStyle);
			}
			
			// div.csl-indent
			for (let div of Zotero.Utilities.xpath(doc, '//div[@class="csl-indent"]')) {
				div.setAttribute("style", "margin: .5em 0 0 2em; padding: 0 0 .2em .5em; border-left: 5px solid #ccc;");
			}
			
			return doc.body.innerHTML;
		} else if(format == "text") {
			return bib[0].bibstart+bib[1].join("")+bib[0].bibend;
		} else if(format == "rtf") {
			var bibStyle = Zotero.Cite.getBibliographyFormatParameters(bib);
			
			var preamble = (bibStyle.tabStops.length ? "\\tx"+bibStyle.tabStops.join(" \\tx")+" " : "");
			preamble += "\\li"+bibStyle.indent+" \\fi"+bibStyle.firstLineIndent+" "
					   +"\\sl"+bibStyle.lineSpacing+" \\slmult1 "
					   +"\\sa"+bibStyle.entrySpacing+" ";
			
			return bib[0].bibstart+preamble+bib[1].join("\\\r\n")+"\\\r\n"+bib[0].bibend;
		} else {
			throw new Error("Unimplemented bibliography format "+format);
		}
	},

	/**
	 * Get an item by ID, either by retrieving it from the library or looking for the document it
	 * belongs to.
	 * @param {String|Number|Array} id
	 * @return {Zotero.Item} item
	 */
	"getItem":function getItem(id) {
		var slashIndex;
		
		if(id instanceof Array) {
			return id.map(anId => Zotero.Cite.getItem(anId));
		} else if(typeof id === "string" && (slashIndex = id.indexOf("/")) !== -1) {		
			var sessionID = id.substr(0, slashIndex),
				session = Zotero.Integration.sessions[sessionID],
				item;
			if (session) {
				item = session.embeddedZoteroItems[id.substr(slashIndex+1)];
			}
			
			if(!item) {
				item = new Zotero.Item("document");
				item.setField("title", "Missing Item");
				Zotero.log("CSL item "+id+" not found");
			}
			return item;
		} else {
			return Zotero.Items.get(id);
		}
	},
	
	extraToCSL: function (extra) {
		Zotero.debug(`Zotero.Cite.extraToCSL() is deprecated -- use Zotero.Utilities.Item.extraToCSL() instead`);
		return Zotero.Utilities.Item.extraToCSL(extra);
	}
};

/**
 * Get a CSL abbreviation in the format expected by citeproc-js
 */
Zotero.Cite.getAbbreviation = new function () {
	var abbreviations,
		abbreviationCategories,
		// Pristine per-layer data, highest precedence first (local, legacy,
		// bundled). The merged `abbreviations` object loses provenance, so the
		// editor resolves display values and "overrides bundled" badges from
		// these instead.
		layerStores;

	// Categories whose runtime lookup keys arrive from citeproc already
	// normalized (lowercased, punctuation stripped, via normalizeAbbrevsKey).
	// Entries authored with raw display text ("Harvard Law Review") get an
	// in-memory alias under the normalized key so they match at cite time;
	// the on-disk files keep only the authored text.
	var NORMALIZED_KEY_CATEGORIES = [
		"container-title",
		"collection-title",
		"title",
		"number",
		"nickname",
		"classic"
	];

	var LOCAL_ABBREVIATIONS_FILE = "citate-abbreviations.json";
	// Data directories created before the Citate rename keep their local
	// abbreviations under the old filename; keep reading it until a save
	// writes the current one.
	var LEGACY_LOCAL_ABBREVIATIONS_FILES = ["juris-lit-abbreviations.json"];
	var BUNDLED_JURIS_M_ABBREVIATIONS = [
		{
			label: "United States legal authorities",
			url: "resource://zotero/schema/citate/abbreviations/auto-us.json"
		},
		{
			label: "Bluebook secondary materials",
			url: "resource://zotero/schema/citate/abbreviations/secondary-us-bluebook.json"
		}
	];

	/**
	 * Initialize abbreviations database.
	 */
	function init() {
		if(!abbreviations) loadAbbreviations();
	}

	function loadAbbreviations() {
		var legacyFile = Zotero.File.pathToFile(Zotero.DataDirectory.dir);
		legacyFile.append("abbreviations.json");

		var legacyJurisMData = false;
		var json = Zotero.File.getContentsFromURL("resource://zotero/schema/abbreviations.json");
		var origin = "resource://zotero/schema/abbreviations.json";
		var baseLayer = "bundled";
		if (legacyFile.exists()) {
			let userJSON = Zotero.File.getContents(legacyFile);
			let userData;
			try {
				userData = JSON.parse(userJSON);
			}
			catch(e) {
				throw new Zotero.Exception.Alert("styles.abbreviations.parseError", legacyFile.path,
					"styles.abbreviations.title", e);
			}
			if (userData.xdata) {
				legacyJurisMData = userData;
			}
			else {
				json = userJSON;
				origin = legacyFile.path;
				baseLayer = "legacy";
			}
		}

		var baseData;
		try {
			baseData = JSON.parse(json);
		} catch(e) {
			throw new Zotero.Exception.Alert("styles.abbreviations.parseError", origin,
				"styles.abbreviations.title", e);
		}

		if(!baseData.info || !baseData.info.name || !baseData.info.URI) {
			throw new Zotero.Exception.Alert("styles.abbreviations.missingInfo", origin,
				"styles.abbreviations.title");
		}

		var baseXdata = {};
		for (let jurisdiction in baseData) {
			if (jurisdiction !== "info") {
				baseXdata[jurisdiction] = baseData[jurisdiction];
			}
		}

		var stores = [];
		abbreviations = {};
		var mergeLayer = (xdata) => {
			mergeJurisMAbbreviations(abbreviations, xdata);
			// Aliases are applied per layer, immediately after its merge, so a
			// later layer's raw-keyed entry ("Harvard Law Review" in the local
			// file) overrides an earlier layer's normalized key ("harvard law
			// review" in the bundled data)
			addNormalizedAliases(abbreviations, xdata);
		};

		mergeLayer(baseXdata);
		stores.push({ layer: baseLayer, label: origin, xdata: baseXdata });

		for (let resource of BUNDLED_JURIS_M_ABBREVIATIONS) {
			try {
				let jurisMData = JSON.parse(Zotero.File.getContentsFromURL(resource.url));
				mergeLayer(jurisMData.xdata);
				stores.push({ layer: "bundled", label: resource.label, xdata: jurisMData.xdata });
			}
			catch (e) {
				Zotero.debug(`Unable to load Juris-M abbreviation data from ${resource.url}: ${e}`, 2);
			}
		}

		if (legacyJurisMData) {
			mergeLayer(legacyJurisMData.xdata);
			stores.push({ layer: "legacy", label: legacyFile.path, xdata: legacyJurisMData.xdata });
		}

		let localJurisMData = loadLocalJurisMData();
		mergeLayer(localJurisMData.xdata);
		stores.push({ layer: "local", label: getLocalFile(), xdata: localJurisMData.xdata });

		// Highest precedence first for resolve()
		layerStores = stores.reverse();

		abbreviationCategories = {};
		for(var jurisdiction in abbreviations) {
			for(var category in abbreviations[jurisdiction]) {
				abbreviationCategories[category] = true;
			}
		}
	}

	/**
	 * Write normalized-key aliases for one layer's entries into the merged
	 * runtime object. An alias never clobbers an explicit entry of its own
	 * layer, but does overwrite earlier layers (that's what makes a raw-keyed
	 * local override beat a normalized bundled key at cite time).
	 */
	function addNormalizedAliases(target, sourceXdata) {
		if (!sourceXdata) {
			return;
		}
		for (let jurisdiction in sourceXdata) {
			let sourceJur = sourceXdata[jurisdiction];
			let targetJur = target[jurisdiction];
			if (!sourceJur || typeof sourceJur !== "object" || !targetJur) {
				continue;
			}
			for (let category of NORMALIZED_KEY_CATEGORIES) {
				let sourceCat = sourceJur[category];
				let targetCat = targetJur[category];
				if (!sourceCat || typeof sourceCat !== "object" || !targetCat) {
					continue;
				}
				for (let key of Object.keys(sourceCat)) {
					let alias = lookupKey(normalizeKey(key));
					if (!alias || alias === key || sourceCat[alias] !== undefined) {
						continue;
					}
					targetCat[alias] = sourceCat[key];
				}
			}
			// Place keys are uppercase jurisdiction codes at lookup time
			let sourcePlace = sourceJur.place;
			let targetPlace = targetJur.place;
			if (sourcePlace && typeof sourcePlace === "object" && targetPlace) {
				for (let key of Object.keys(sourcePlace)) {
					let alias = key.toUpperCase();
					if (alias === key || sourcePlace[alias] !== undefined) {
						continue;
					}
					targetPlace[alias] = sourcePlace[key];
				}
			}
		}
	}

	function mergeJurisMAbbreviations(target, xdata, mode) {
		if (!xdata) {
			return;
		}
		for (let jurisdiction in xdata) {
			if (!xdata[jurisdiction] || typeof xdata[jurisdiction] !== "object") {
				continue;
			}
			if (!target[jurisdiction]) {
				target[jurisdiction] = {};
			}
			for (let category in xdata[jurisdiction]) {
				if (!xdata[jurisdiction][category] || typeof xdata[jurisdiction][category] !== "object") {
					continue;
				}
				if (mode === "replace") {
					target[jurisdiction][category] = Object.assign({}, xdata[jurisdiction][category]);
					continue;
				}
				if (!target[jurisdiction][category]) {
					target[jurisdiction][category] = {};
				}
				for (let key in xdata[jurisdiction][category]) {
					if (mode === "fill-gaps" && target[jurisdiction][category][key] !== undefined) {
						continue;
					}
					// Normalized-key aliases are derived in memory by
					// addNormalizedAliases() after the merge, so authored/
					// imported data stays clean of mirror keys.
					target[jurisdiction][category][key] = xdata[jurisdiction][category][key];
				}
			}
		}
	}
	
	function getLocalFile() {
		let file = Zotero.File.pathToFile(Zotero.DataDirectory.dir);
		file.append(LOCAL_ABBREVIATIONS_FILE);
		return file.path;
	}
	
	function makeEmptyJurisMData() {
		return {
			filename: LOCAL_ABBREVIATIONS_FILE,
			name: "Citate local abbreviations",
			version: 1,
			xdata: {
				default: {}
			}
		};
	}
	
	function loadLocalJurisMData() {
		let path = getLocalFile();
		let file = Zotero.File.pathToFile(path);
		if (!file.exists()) {
			for (let legacyName of LEGACY_LOCAL_ABBREVIATIONS_FILES) {
				let legacyFile = Zotero.File.pathToFile(Zotero.DataDirectory.dir);
				legacyFile.append(legacyName);
				if (legacyFile.exists()) {
					path = legacyFile.path;
					file = legacyFile;
					break;
				}
			}
		}
		if (!file.exists()) {
			return makeEmptyJurisMData();
		}
		
		let data;
		try {
			data = JSON.parse(Zotero.File.getContents(file));
		}
		catch (e) {
			throw new Zotero.Exception.Alert("styles.abbreviations.parseError", path,
				"styles.abbreviations.title", e);
		}
		if (!data.xdata) {
			data.xdata = {};
		}
		if (!data.xdata.default) {
			data.xdata.default = {};
		}
		return data;
	}
	
	/**
	 * Normalizes a key
	 */
	function normalizeKey(key) {
		// Strip periods, normalize spacing, and convert to lowercase
		return key.toString().
			replace(/(?:\b|^)(?:and|et|y|und|l[ae]|the|[ld]')(?:\b|$)|[\x21-\x2C.\/\x3A-\x40\x5B-\x60\\\x7B-\x7E]/ig, "").
			replace(/\s+/g, " ").trim();
	}

	function lookupKey(key) {
		return key.toLowerCase().replace(/\s*\./g, "." );
	}

	function getJurisdictionList(jurisdiction) {
		var jurisdictions = [];
		if (jurisdiction && jurisdiction !== "default") {
			let juris = ("" + jurisdiction).toLowerCase();
			let parts = juris.split(":");
			for (let i = parts.length; i > 0; i--) {
				jurisdictions.push(parts.slice(0, i).join(":"));
			}
		}
		jurisdictions.push("default");
		return jurisdictions;
	}

	function getLookupKeys(key, normalizedKey, lcNormalizedKey) {
		var candidates = [
			key,
			("" + key).trim(),
			normalizedKey,
			lcNormalizedKey,
			normalizedKey ? normalizedKey.toLowerCase().replace(/\s+/g, ".") : "",
			("" + key).trim().toLowerCase(),
			("" + key).trim().toUpperCase()
		];
		return candidates.filter((candidate, pos) => {
			return candidate && candidates.indexOf(candidate) === pos;
		});
	}

	function lookupAbbreviation(jurisdictions, category, key, normalizedKey, lcNormalizedKey) {
		let candidates = getLookupKeys(key, normalizedKey, lcNormalizedKey);
		for (let i = 0; i < jurisdictions.length; i++) {
			let jur = abbreviations[jurisdictions[i]];
			let cat = jur && jur[category];
			if (!cat) {
				continue;
			}
			for (let candidate of candidates) {
				if (cat[candidate] !== undefined) {
					return cat[candidate];
				}
			}
		}
	}

	function cleanDisplayAbbreviation(abbreviation) {
		abbreviation = abbreviation ? ("" + abbreviation).trim() : "";
		if (!abbreviation) {
			return "";
		}

		let quashMarker = abbreviation.match(/^![^:>]+(?::([^>]*))?>>>(.*)$/);
		if (quashMarker) {
			abbreviation = (quashMarker[1] || quashMarker[2] || "").trim();
		}
		return abbreviation;
	}
	
	function lookupAbbreviationExact(jurisdiction, category, key, humanKey) {
		let normalizedKey = normalizeKey(key);
		if (!normalizedKey) {
			return;
		}
		let keys = [
			key,
			normalizedKey,
			lookupKey(normalizedKey)
		];
		if (humanKey) {
			let normalizedHumanKey = normalizeKey(humanKey);
			keys.push(humanKey, normalizedHumanKey, lookupKey(normalizedHumanKey));
		}
		keys = keys.filter((candidate, pos) => {
			return candidate && keys.indexOf(candidate) === pos;
		});
		
		let jur = abbreviations[jurisdiction];
		let cat = jur && jur[category];
		if (!cat) {
			return;
		}
		let abbreviation;
		for (let candidate of keys) {
			if (cat[candidate] !== undefined) {
				abbreviation = cat[candidate];
				break;
			}
		}
		if (abbreviation === undefined) {
			return;
		}
		return {
			abbreviation,
			keys
		};
	}
	
	function setCachedAbbreviation(obj, jurisdiction, category, key, humanKey) {
		let result = lookupAbbreviationExact(jurisdiction, category, key, humanKey);
		if (!result) {
			return;
		}
		if (!obj[jurisdiction]) {
			obj[jurisdiction] = new Zotero.CiteProc.CSL.AbbreviationSegments();
		}
		if (!obj[jurisdiction][category]) {
			obj[jurisdiction][category] = {};
		}
		for (let candidate of result.keys) {
			obj[jurisdiction][category][candidate] = result.abbreviation;
		}
	}
	
	/**
	 * Replace getAbbreviation on citeproc-js with our own handler.
	 */
	function getAbbreviation(listname, obj, jurisdiction, category, key) {
		init();

		if (category === "hereinafter") {
			if (!obj.default) {
				obj.default = new Zotero.CiteProc.CSL.AbbreviationSegments();
			}
			if (!obj.default.hereinafter) {
				obj.default.hereinafter = {};
			}
			let hereinafter = this.getDocumentHereinafter
				? this.getDocumentHereinafter(key)
				: "";
			if (hereinafter) {
				obj.default.hereinafter[key] = hereinafter;
			}
			else {
				delete obj.default.hereinafter[key];
			}
			return "default";
		}

		// Explicit abbreviation entries are always consulted, including for
		// items with no jurisdiction (e.g. Bluebook T13 periodical names live
		// under "default"). The automaticJournalAbbreviations pref governs
		// only the word-by-word auto-abbreviation fallback below.

		// Short circuit if we know we don't handle this kind of abbreviation
		if(!abbreviationCategories[category] && !abbreviationCategories[category+"-word"]) return;

		var normalizedKey = normalizeKey(key),
			lcNormalizedKey = lookupKey(normalizedKey),
			abbreviation;
		if(!normalizedKey) return;
		
		var jurisdictions = getJurisdictionList(jurisdiction);

		// Look for full abbreviation
		var jur, cat;
		abbreviation = lookupAbbreviation(jurisdictions, category, key, normalizedKey, lcNormalizedKey);

		if(!abbreviation) {
			// The key citeproc hands us is the normalized form (lowercased,
			// punctuation stripped). Caching it as its own abbreviation would
			// make citeproc render the normalized key instead of falling back
			// to the original field value, so on a miss we return nothing.
			// Word-by-word auto-abbreviation is only meaningful for the
			// journal-abbreviations feature.
			if (!this.automaticJournalAbbreviations) {
				return;
			}

			// Abbreviate words individually
			var words = normalizedKey.split(/([ \-])/);

			if(words.length > 1) {
				var lcWords = [];
				for(var j=0; j<words.length; j+=2) {
					lcWords[j] = lookupKey(words[j]);
				}
				for(var j=0; j<words.length; j+=2) {
					var word = words[j],
						lcWord = lcWords[j],
						newWord = undefined,
						exactMatch = false;
					
					for(var i=0; i<jurisdictions.length && newWord === undefined; i++) {
						if(!(jur = abbreviations[jurisdictions[i]])) continue;
						if(!(cat = jur[category+"-word"])) continue;
						
						if(cat.hasOwnProperty(lcWord)) {
							// Complete match
							newWord = cat[lcWord];
							exactMatch = true;
						} else if(lcWord.charAt(lcWord.length-1) == 's' && cat.hasOwnProperty(lcWord.substr(0, lcWord.length-1))) {
							// Try dropping 's'
							newWord = cat[lcWord.substr(0, lcWord.length-1)];
							exactMatch = true;
						} else {
							if(j < words.length-2) {
								// Two-word match
								newWord = cat[lcWord+words[j+1]+lcWords[j+2]];
								if(newWord !== undefined) {
									words.splice(j+1, 2);
									lcWords.splice(j+1, 2);
									exactMatch = true;
								}
							}

							if(newWord === undefined) {
								// Partial match
								for(var k=lcWord.length; k>0 && newWord === undefined; k--) {
									newWord = cat[lcWord.substr(0, k)+"-"];
								}
							}
						}
					}
					
					// Don't substitute with a longer word
					if(newWord && !exactMatch && word.length - newWord.length < 1) {
						newWord = word;
					}
					
					// Fall back to full word
					if(newWord === undefined) newWord = word;
					
					// Don't discard last word (e.g. Climate of the Past => Clim. Past)
					if(!newWord && j == words.length-1) newWord = word;
					
					words[j] = newWord.substr(0, 1).toUpperCase() + newWord.substr(1);
				}
				abbreviation = words.join("").replace(/\s+/g, " ").trim();
			}
		}

		// No real abbreviation found; leave the entry unset so citeproc
		// falls back to the item's original field value.
		if(!abbreviation || abbreviation === key) return;

		Zotero.debug("Abbreviated "+key+" as "+abbreviation);
		
		// Add to jurisdiction object
		if(!obj[jurisdiction]) {
			obj[jurisdiction] = new Zotero.CiteProc.CSL.AbbreviationSegments();
		}
		obj[jurisdiction][category][key] = abbreviation;
		return jurisdiction;
	}
	
	// Bumped on every reload so long-lived citeproc engines can detect that
	// their transform.abbrevs cache is stale (citeproc only ever adds to that
	// cache — deletions and edits would otherwise persist until app restart).
	getAbbreviation.generation = 1;

	getAbbreviation.reload = function () {
		abbreviations = null;
		abbreviationCategories = null;
		layerStores = null;
		getAbbreviation.generation++;
	};

	/**
	 * Drop a citeproc engine's cached abbreviation segments if abbreviation
	 * data has been reloaded since they were populated. Safe to call on any
	 * engine; no-ops for citeproc-rs (no transform).
	 */
	getAbbreviation.flushEngineCache = function (styleEngine) {
		if (!styleEngine || !styleEngine.transform || !styleEngine.transform.abbrevs) {
			return;
		}
		if (styleEngine._citateAbbrevGeneration === getAbbreviation.generation) {
			return;
		}
		styleEngine._citateAbbrevGeneration = getAbbreviation.generation;
		styleEngine.transform.abbrevs = {
			"default": new Zotero.CiteProc.CSL.AbbreviationSegments()
		};
	};

	getAbbreviation.lookupDisplayAbbreviation = function (jurisdiction, category, key, humanKey) {
		init();
		if (!category || (!key && !humanKey)) {
			return "";
		}

		let jurisdictions = getJurisdictionList(jurisdiction);
		for (let candidate of [key, humanKey]) {
			if (!candidate) {
				continue;
			}
			let normalizedKey = normalizeKey(candidate);
			if (!normalizedKey) {
				continue;
			}
			let abbreviation = lookupAbbreviation(
				jurisdictions,
				category,
				candidate,
				normalizedKey,
				lookupKey(normalizedKey)
			);
			abbreviation = cleanDisplayAbbreviation(abbreviation);
			if (abbreviation) {
				return abbreviation;
			}
		}
		return "";
	};
	
	getAbbreviation.preloadAbbreviations = function (styleEngine, citation) {
		init();

		if (!styleEngine || !styleEngine.transform || !citation || !citation.citationItems) {
			return;
		}

		getAbbreviation.flushEngineCache(styleEngine);

		let obj = styleEngine.transform.abbrevs;
		if (!obj.default) {
			obj.default = new Zotero.CiteProc.CSL.AbbreviationSegments();
		}
		
		let CSL = Zotero.CiteProc.CSL;
		let creators = CSL.CREATORS || [];
		let rawFieldFunction = {
			"container-title": function (item, varname) {
				return item[varname] ? [item[varname]] : [];
			},
			"collection-title": function (item, varname) {
				return item[varname] ? [item[varname]] : [];
			},
			"institution-entire": function (item, varname) {
				let ret = [];
				let names = item[varname] || [];
				for (let name of names) {
					if (name && name.literal) {
						ret.push(name.literal);
					}
				}
				return ret;
			},
			"institution-part": function (item, varname) {
				let ret = [];
				let names = item[varname] || [];
				for (let name of names) {
					if (name && name.literal) {
						let nameparts = name.literal.split(/\s*\|\s*/);
						for (let namepart of nameparts) {
							if (namepart) {
								ret.push(namepart);
							}
						}
					}
				}
				return ret;
			},
			"number": function (item, varname) {
				return varname === "number" && item[varname] ? [item[varname]] : [];
			},
			"title": function (item, varname) {
				return [
					"title",
					"title-short",
					"genre",
					"event",
					"medium"
				].indexOf(varname) > -1 && item[varname] ? [item[varname]] : [];
			},
			"place": function (item, varname) {
				return [
					"archive-place",
					"publisher-place",
					"event-place",
					"country",
					"jurisdiction",
					"language-name",
					"language-name-original"
				].indexOf(varname) > -1 && item[varname] ? [item[varname]] : [];
			}
		};
		
		let rawItemFunction = {
			"nickname": function (item) {
				let ret = [];
				for (let varname of creators) {
					if (!item[varname]) {
						continue;
					}
					for (let name of item[varname]) {
						if (!name.literal) {
							ret.push(CSL.Util.Names.getRawName(name));
						}
					}
				}
				return ret;
			},
			"classic": function (item) {
				return item.id ? [item.id] : [];
			}
		};
		
		let registerEntries = (val, jurisdictions, category, passedField) => {
			if (!val) {
				return;
			}
			let humanVal = null;
			if (passedField && styleEngine.sys.normalizeAbbrevsKey) {
				let topCode = jurisdictions.join(":");
				if (passedField === "authority") {
					humanVal = topCode && styleEngine.sys.getHumanForm
						? styleEngine.sys.getHumanForm(topCode, val)
						: null;
					if (humanVal) {
						humanVal = styleEngine.sys.normalizeAbbrevsKey(passedField, humanVal);
					}
					else {
						val = styleEngine.sys.normalizeAbbrevsKey(passedField, val);
					}
				}
				else {
					val = styleEngine.sys.normalizeAbbrevsKey(passedField, val);
				}
			}
			for (let i = jurisdictions.length; i > 0; i--) {
				setCachedAbbreviation(obj, jurisdictions.slice(0, i).join(":"), category, val, humanVal);
			}
			setCachedAbbreviation(obj, "default", category, val, humanVal);
		};
		
		for (let citationItem of citation.citationItems) {
			let item = styleEngine.sys.retrieveItem(citationItem.id);
			let jurisdictions = item.jurisdiction ? item.jurisdiction.split(":") : [];
			
			if (item.language) {
				let lst = item.language.toLowerCase().split("<");
				if (lst.length > 0) {
					item["language-name"] = lst[0];
				}
				if (lst.length === 2) {
					item["language-name-original"] = lst[1];
				}
			}
			
			for (let field of Object.keys(item)) {
				let category = CSL.FIELD_CATEGORY_REMAP[field];
				let rawvals = false;
				if (field === "authority") {
					let spoofItem = typeof item[field] === "string"
						? { authority: [{ literal: item[field] }] }
						: item;
					rawvals = rawFieldFunction["institution-entire"](spoofItem, field).map((val) => {
						return [val, "institution-entire", field];
					});
					rawvals = rawvals.concat(rawFieldFunction["institution-part"](spoofItem, field).map((val) => {
						return [val, "institution-part", field];
					}));
				}
				else if (category) {
					rawvals = rawFieldFunction[category](item, field).map((val) => {
						return [val, category, field];
					});
					if (field === "jurisdiction") {
						rawvals = rawvals.concat(rawFieldFunction[category](item, field).map((val) => {
							return [val.split(":")[0], category, "country"];
						}));
					}
				}
				else if (creators.indexOf(field) > -1) {
					rawvals = rawFieldFunction["institution-entire"](item, field).map((val) => {
						return [val, "institution-entire", field];
					});
					rawvals = rawvals.concat(rawFieldFunction["institution-part"](item, field).map((val) => {
						return [val, "institution-part", field];
					}));
				}
				if (!rawvals) {
					continue;
				}
				for (let rawval of rawvals) {
					registerEntries(rawval[0], jurisdictions, rawval[1], rawval[2]);
				}
			}
			
			for (let functionType in rawItemFunction) {
				for (let val of rawItemFunction[functionType](item)) {
					registerEntries(val, [], functionType);
				}
			}
		}
	};
	
	getAbbreviation.getBundledJurisMAbbreviationResources = function () {
		return BUNDLED_JURIS_M_ABBREVIATIONS.slice();
	};
	
	getAbbreviation.getLocalJurisMData = function () {
		return loadLocalJurisMData();
	};
	
	getAbbreviation.getLocalJurisMDataPath = function () {
		return getLocalFile();
	};

	/**
	 * The normalized identity form of a long-form key, matching the aliases
	 * generated at load time. Lets callers detect that "Harvard Law Review"
	 * and "harvard law review" are the same entry.
	 */
	getAbbreviation.normalizeLookupKey = function (key) {
		return lookupKey(normalizeKey(key || ""));
	};

	/**
	 * Ordered layer descriptions ({ layer, label }), highest precedence first.
	 * Layers are "local", "legacy", and "bundled".
	 */
	getAbbreviation.getLayerInfo = function () {
		init();
		return layerStores.map(store => ({ layer: store.layer, label: store.label }));
	};

	/**
	 * Pristine data for every store of the given layer ("legacy", "bundled",
	 * "local"), highest precedence first. Callers must not mutate the
	 * returned xdata.
	 */
	getAbbreviation.getLayerData = function (layer) {
		init();
		return layerStores
			.filter(store => store.layer === layer)
			.map(store => ({ label: store.label, xdata: store.xdata }));
	};

	/**
	 * Look up the effective abbreviation for a long form the way the runtime
	 * would (jurisdiction fallback chain, key fuzzing), but against the
	 * pristine per-layer stores so the result carries provenance.
	 *
	 * @param {String} jurisdiction Item jurisdiction ("us:nc") or "default"
	 * @param {String} category Abbreviation category ("container-title", ...)
	 * @param {String} key Long form (raw or normalized)
	 * @param {String} [humanKey] Alternate human-readable long form
	 * @param {Object} [options]
	 * @param {String[]} [options.skipLayers] Layer names to ignore (e.g.
	 *     ["local"] when the caller overlays unsaved local edits itself)
	 * @return {Object|null} { value, layer, storeLabel, jurisdiction, matchedKey }
	 */
	getAbbreviation.resolve = function (jurisdiction, category, key, humanKey, options = {}) {
		init();
		if (!category || (!key && !humanKey)) {
			return null;
		}
		let skipLayers = options.skipLayers || [];
		let jurisdictions = getJurisdictionList(jurisdiction);
		for (let candidateKey of [key, humanKey]) {
			if (!candidateKey) {
				continue;
			}
			let normalizedKey = normalizeKey(candidateKey);
			let candidates = getLookupKeys(
				candidateKey,
				normalizedKey,
				normalizedKey ? lookupKey(normalizedKey) : ""
			);
			for (let seg of jurisdictions) {
				for (let candidate of candidates) {
					for (let store of layerStores) {
						if (skipLayers.includes(store.layer)) {
							continue;
						}
						let jur = store.xdata[seg];
						let cat = jur && typeof jur === "object" ? jur[category] : null;
						if (!cat || typeof cat !== "object") {
							continue;
						}
						if (cat[candidate] !== undefined) {
							return {
								value: cat[candidate],
								layer: store.layer,
								storeLabel: store.label,
								jurisdiction: seg,
								matchedKey: candidate
							};
						}
					}
				}
			}
		}
		return null;
	};

	/**
	 * Enumerate every entry in a category across all layers, deduplicated by
	 * normalized identity, with the highest-precedence layer winning. Each
	 * entry carries provenance and, when it overrides a lower layer, the
	 * shadowed entry (so an editor can offer "Revert").
	 *
	 * @return {Object[]} { jurisdiction, category, longForm, value, layer,
	 *     storeLabel, shadows }
	 */
	getAbbreviation.getEffectiveEntries = function (category) {
		init();
		let out = new Map();
		// Lowest precedence first so later layers override
		for (let i = layerStores.length - 1; i >= 0; i--) {
			let store = layerStores[i];
			for (let jurisdiction in store.xdata) {
				let jur = store.xdata[jurisdiction];
				if (!jur || typeof jur !== "object") {
					continue;
				}
				let cat = jur[category];
				if (!cat || typeof cat !== "object") {
					continue;
				}
				for (let longForm in cat) {
					if (typeof cat[longForm] !== "string") {
						continue;
					}
					let identity = jurisdiction.toLowerCase() + "\t"
						+ (getAbbreviation.normalizeLookupKey(longForm) || longForm.toLowerCase());
					let existing = out.get(identity);
					out.set(identity, {
						jurisdiction,
						category,
						longForm,
						value: cat[longForm],
						layer: store.layer,
						storeLabel: store.label,
						shadows: existing || null
					});
				}
			}
		}
		return [...out.values()];
	};

	/**
	 * Parse a stored abbreviation value into its Juris-M components:
	 * "#4!authority:Cal.>>>Cal. Rptr. 2d" =>
	 * { abbreviation: "Cal. Rptr. 2d", citeForms: ["4"],
	 *   quashes: [{ field: "authority", trim: "Cal." }], ... }
	 * A prefix that doesn't match the known grammar is preserved verbatim in
	 * unrecognizedPrefix so round-tripping never loses data.
	 */
	getAbbreviation.parseEntryValue = function (value) {
		value = value === undefined || value === null ? "" : "" + value;
		let pos = value.indexOf(">>>");
		if (pos === -1) {
			return { abbreviation: value, citeForms: [], quashes: [], unrecognizedPrefix: "", raw: value };
		}
		let prefix = value.slice(0, pos);
		let abbreviation = value.slice(pos + 3);
		let citeForms = [];
		let quashes = [];
		let unrecognizedPrefix = "";
		let m = prefix.match(/^((?:#[0-9]+)*)(?:!(.*))?$/);
		if (!m) {
			unrecognizedPrefix = prefix;
		}
		else {
			citeForms = m[1] ? m[1].split("#").filter(Boolean) : [];
			if (m[2] !== undefined) {
				for (let field of m[2].split(",")) {
					let mm = field.match(/^([-_a-z]+)(?::(.*))?$/);
					if (!mm) {
						citeForms = [];
						quashes = [];
						unrecognizedPrefix = prefix;
						break;
					}
					quashes.push({ field: mm[1], trim: mm[2] || "" });
				}
			}
		}
		return { abbreviation, citeForms, quashes, unrecognizedPrefix, raw: value };
	};

	/**
	 * Inverse of parseEntryValue().
	 */
	getAbbreviation.serializeEntryValue = function ({ abbreviation = "", citeForms = [], quashes = [], unrecognizedPrefix = "" }) {
		if (unrecognizedPrefix) {
			return unrecognizedPrefix + ">>>" + abbreviation;
		}
		let prefix = citeForms.map(n => "#" + n).join("");
		if (quashes.length) {
			prefix += "!" + quashes.map(q => q.field + (q.trim ? ":" + q.trim : "")).join(",");
		}
		return prefix ? prefix + ">>>" + abbreviation : abbreviation;
	};
	
	getAbbreviation.mergeJurisMData = function (target, source, mode) {
		if (!target.xdata) {
			target.xdata = {};
		}
		mergeJurisMAbbreviations(target.xdata, source.xdata || source, mode);
		return target;
	};
	
	/**
	 * @param {Object} data Local abbreviation data ({ xdata, ... })
	 * @param {Object} [options]
	 * @param {Boolean} [options.retireLegacyFiles] After a successful save,
	 *     rename legacy Juris-M data files (whose contents the caller has
	 *     merged into `data`) to .bak so they stop layering invisibly.
	 */
	getAbbreviation.saveLocalJurisMData = async function (data, options = {}) {
		if (!data.filename) {
			data.filename = LOCAL_ABBREVIATIONS_FILE;
		}
		if (!data.name) {
			data.name = "Citate local abbreviations";
		}
		if (!data.version) {
			data.version = 1;
		}
		if (!data.xdata) {
			data.xdata = { default: {} };
		}
		if (!data.xdata.default) {
			data.xdata.default = {};
		}
		await Zotero.File.putContentsAsync(
			getLocalFile(),
			JSON.stringify(data, null, 2) + "\n"
		);
		if (options.retireLegacyFiles) {
			let candidates = LEGACY_LOCAL_ABBREVIATIONS_FILES.slice();
			// Only retire a data-dir abbreviations.json that holds Juris-M
			// xdata; a non-xdata file there is a Zotero-style base list that
			// still loads directly.
			let legacyFile = Zotero.File.pathToFile(Zotero.DataDirectory.dir);
			legacyFile.append("abbreviations.json");
			if (legacyFile.exists()) {
				try {
					let legacyData = JSON.parse(Zotero.File.getContents(legacyFile));
					if (legacyData.xdata) {
						candidates.push("abbreviations.json");
					}
				}
				catch (e) {
					Zotero.debug("Not retiring unparseable legacy abbreviations.json: " + e, 2);
				}
			}
			for (let name of candidates) {
				let file = Zotero.File.pathToFile(Zotero.DataDirectory.dir);
				file.append(name);
				if (!file.exists()) {
					continue;
				}
				try {
					await IOUtils.move(file.path, file.path + ".bak", { noOverwrite: false });
					Zotero.debug("Retired legacy abbreviation file " + file.path);
				}
				catch (e) {
					Zotero.logError(e);
				}
			}
		}
		getAbbreviation.reload();
	};
	
	getAbbreviation.importJurisMAbbreviationSQLite = async function (path) {
		let db = new Zotero.DBConnection(path);
		let imported = makeEmptyJurisMData();
		let rowsImported = 0;
		let lists = new Set();

		try {
			let rows = await db.queryAsync(
				"SELECT l.list AS listName, j.jurisdiction, c.category, "
					+ "raw.string AS raw, abbr.string AS abbreviation "
					+ "FROM abbreviations a "
					+ "JOIN list l ON l.listID = a.listID "
					+ "JOIN jurisdiction j ON j.jurisdictionID = a.jurisdictionID "
					+ "JOIN category c ON c.categoryID = a.categoryID "
					+ "JOIN strings raw ON raw.stringID = a.rawID "
					+ "JOIN strings abbr ON abbr.stringID = a.abbrID "
					+ "ORDER BY a.abbreviationIdx"
			);
			for (let row of rows) {
				let jurisdiction = row.jurisdiction || "default";
				let category = row.category;
				let longForm = row.raw;
				let abbreviation = row.abbreviation;

				if (!category || !longForm || !abbreviation) {
					continue;
				}

				jurisdiction = ("" + jurisdiction).trim() || "default";
				category = ("" + category).trim();
				longForm = ("" + longForm).trim();
				abbreviation = ("" + abbreviation).trim();

				if (row.listName) {
					lists.add("" + row.listName);
				}

				if (!imported.xdata[jurisdiction]) {
					imported.xdata[jurisdiction] = {};
				}
				if (!imported.xdata[jurisdiction][category]) {
					imported.xdata[jurisdiction][category] = {};
				}
				imported.xdata[jurisdiction][category][longForm] = abbreviation;
				rowsImported++;
			}
		}
		finally {
			await db.closeDatabase(true);
		}

		if (!rowsImported) {
			throw new Error("No abbreviation rows could be imported from " + path
				+ ". Expected Juris-M tables: abbreviations, list, jurisdiction, category, strings.");
		}

		return {
			data: imported,
			rowsImported,
			// Juris-M kept per-style lists; when several are present they are
			// merged here (last one wins on conflicts) and callers should say so
			lists: [...lists]
		};
	};
	
	return getAbbreviation;
};

Zotero.Cite.StyleModules = new function () {
	let modulesByName;
	let modulesByKey;
	
	this.reload = function () {
		modulesByName = null;
		modulesByKey = null;
	};
	
	this.retrieve = function (jurisdiction, preference) {
		load();
		jurisdiction = normalizeModuleKey(jurisdiction);
		preference = normalizeModuleKey(preference);
		
		let key = jurisdiction + "|" + preference;
		if (modulesByKey[key]) {
			return modulesByKey[key];
		}
		key = jurisdiction + "|";
		if (modulesByKey[key]) {
			return modulesByKey[key];
		}
		
		let names = [];
		if (preference) {
			names.push(jurisdiction + "-" + preference);
			names.push(preference + "-" + jurisdiction);
		}
		names.push(jurisdiction);
		for (let name of names) {
			if (modulesByName[name]) {
				return modulesByName[name];
			}
			if (modulesByName["juris-" + name]) {
				return modulesByName["juris-" + name];
			}
		}
		return false;
	};
	
	this.getDirectoryPath = function () {
		return Zotero.getStyleModulesDirectory().path;
	};

	/**
	 * Statically determine which CSL variables can render for a given item in
	 * a style's citation layout, following macro calls into a jurisdiction
	 * module's macros when one is supplied.
	 *
	 * Conditions the analysis can't evaluate statically (position, locator,
	 * disambiguation, is-numeric, ...) are treated as satisfiable, and
	 * type/variable conditions are evaluated against the passed CSL item. So
	 * a variable ABSENT from the result really cannot print for this item,
	 * while a variable present might still be skipped at runtime — the safe
	 * direction for "this field is not used by the current style" badges.
	 *
	 * @param {String} styleXML Independent style XML
	 * @param {String|false} moduleXML Jurisdiction module XML, if any
	 * @param {Object} cslItem CSL-JSON item the analysis is relative to
	 * @return {Map|null} variable -> { short: Boolean } (short means the
	 *     variable is rendered somewhere with form="short"/short institution
	 *     parts, i.e. abbreviation lists apply); null if analysis failed
	 */
	this.analyzeCiteVariables = function (styleXML, moduleXML, cslItem) {
		try {
			let parser = new DOMParser();
			let styleDoc = parser.parseFromString(styleXML, "application/xml");
			if (styleDoc.querySelector("parsererror")) {
				return null;
			}
			let macros = {};
			for (let macro of styleDoc.getElementsByTagName("macro")) {
				macros[macro.getAttribute("name")] = macro;
			}
			if (moduleXML) {
				let moduleDoc = parser.parseFromString(moduleXML, "application/xml");
				if (!moduleDoc.querySelector("parsererror")) {
					// Module macros take precedence over same-named style macros
					for (let macro of moduleDoc.getElementsByTagName("macro")) {
						macros[macro.getAttribute("name")] = macro;
					}
				}
			}

			let layout = null;
			for (let citation of styleDoc.getElementsByTagName("citation")) {
				let layouts = citation.getElementsByTagName("layout");
				if (layouts.length) {
					layout = layouts[0];
					break;
				}
			}
			if (!layout) {
				return null;
			}

			// Cite-time-only variables whose presence we can't know statically
			const UNKNOWN_VARS = new Set([
				"locator", "locator-extra", "citation-number", "citation-label",
				"first-reference-note-number", "year-suffix", "hereinafter"
			]);

			// Elements that actually render a variable (as opposed to testing one)
			const RENDER_TAGS = new Set(["text", "names", "number", "date", "label"]);

			let variables = new Map();
			let visiting = new Set();

			let varState = (name) => {
				if (UNKNOWN_VARS.has(name)) {
					return "unknown";
				}
				let value = cslItem[name];
				if (value === undefined || value === null || value === "") {
					return "absent";
				}
				if (Array.isArray(value) && !value.length) {
					return "absent";
				}
				return "present";
			};

			// Three-valued logic: true / false / "unknown"
			let combine = (vals, match) => {
				if (match === "none") {
					let inner = combine(vals, "any");
					return inner === "unknown" ? "unknown" : !inner;
				}
				if (match === "nand") {
					let inner = combine(vals, "all");
					return inner === "unknown" ? "unknown" : !inner;
				}
				if (match === "any") {
					if (vals.includes(true)) return true;
					if (vals.includes("unknown")) return "unknown";
					return false;
				}
				// "all" (CSL default)
				if (vals.includes(false)) return false;
				if (vals.includes("unknown")) return "unknown";
				return !!vals.length;
			};

			// Evaluate the condition attributes of an <if>/<else-if>/<condition>
			let evalConditionEl = (el) => {
				let match = el.getAttribute("match") || "all";
				let tests = [];
				if (el.hasAttribute("type")) {
					let types = el.getAttribute("type").split(/\s+/).filter(Boolean);
					tests.push(types.includes(cslItem.type));
				}
				if (el.hasAttribute("variable")) {
					for (let v of el.getAttribute("variable").split(/\s+/).filter(Boolean)) {
						let state = varState(v);
						tests.push(state === "unknown" ? "unknown" : state === "present");
					}
				}
				// Anything else (position, disambiguate, is-numeric, locator,
				// has-subunit, is-uncertain-date, ...) is unknowable here
				for (let i = 0; i < el.attributes.length; i++) {
					if (!["match", "type", "variable"].includes(el.attributes[i].name)) {
						tests.push("unknown");
					}
				}
				if (!tests.length) {
					return true;
				}
				return combine(tests, match);
			};

			let evalBranch = (branch) => {
				if (branch.localName === "else") {
					return true;
				}
				let tests = [evalConditionEl(branch)];
				// CSL-M nested <conditions match="..."><condition .../></conditions>
				for (let conditions of branch.children) {
					if (conditions.localName !== "conditions") {
						continue;
					}
					let condVals = [];
					for (let condition of conditions.children) {
						if (condition.localName === "condition") {
							condVals.push(evalConditionEl(condition));
						}
					}
					if (condVals.length) {
						tests.push(combine(condVals, conditions.getAttribute("match") || "all"));
					}
				}
				return combine(tests, "all");
			};

			let markVariable = (name, short) => {
				let entry = variables.get(name);
				if (!entry) {
					entry = { short: false };
					variables.set(name, entry);
				}
				if (short) {
					entry.short = true;
				}
			};

			let walk;
			let walkMacro = (name) => {
				if (!macros[name] || visiting.has(name)) {
					return;
				}
				visiting.add(name);
				walk(macros[name]);
				visiting.delete(name);
			};

			walk = (node) => {
				for (let child of node.children) {
					let tag = child.localName;
					if (tag === "choose") {
						for (let branch of child.children) {
							if (!["if", "else-if", "else"].includes(branch.localName)) {
								continue;
							}
							let verdict = evalBranch(branch);
							if (verdict === false) {
								continue;
							}
							walk(branch);
							// A definitely-true branch makes every later
							// branch (including <else>) unreachable
							if (verdict === true) {
								break;
							}
						}
						continue;
					}
					if (tag === "conditions" || tag === "condition") {
						// Condition tests carry variable attributes but render
						// nothing; they're evaluated in evalBranch()
						continue;
					}
					if (RENDER_TAGS.has(tag) && child.hasAttribute("variable")) {
						let isShort = child.getAttribute("form") === "short";
						if (tag === "names") {
							// Institutions render authority/creator names; short
							// parts are what abbreviation lists feed
							for (let institution of child.getElementsByTagName("institution")) {
								let parts = institution.getAttribute("institution-parts") || "long";
								if (parts.includes("short") || institution.getAttribute("form") === "short") {
									isShort = true;
								}
							}
						}
						for (let v of child.getAttribute("variable").split(/\s+/).filter(Boolean)) {
							if (varState(v) !== "absent") {
								markVariable(v, isShort);
							}
						}
					}
					if (child.hasAttribute && child.hasAttribute("macro")) {
						walkMacro(child.getAttribute("macro"));
					}
					walk(child);
				}
			};

			walk(layout);
			return variables;
		}
		catch (e) {
			Zotero.debug("analyzeCiteVariables failed: " + e, 2);
			return null;
		}
	};
	
	function load() {
		if (modulesByName) {
			return;
		}
		
		modulesByName = {};
		modulesByKey = {};
		
		let dir = Zotero.getStyleModulesDirectory();
		if (!dir.exists()) {
			return;
		}
		loadDirectory(dir);
	}
	
	function loadDirectory(dir) {
		let entries = dir.directoryEntries;
		while (entries.hasMoreElements()) {
			let file = entries.getNext().QueryInterface(Components.interfaces.nsIFile);
			if (file.isDirectory()) {
				loadDirectory(file);
				continue;
			}
			if (!/\.(?:csl|xml)$/i.test(file.leafName)) {
				continue;
			}
			
			let xml;
			try {
				xml = Zotero.File.getContents(file);
			}
			catch (e) {
				Zotero.debug("Unable to read Juris-M style module " + file.path + ": " + e, 2);
				continue;
			}
			
			let name = normalizeModuleFileName(file.leafName);
			modulesByName[name] = xml;
			
			indexModuleXML(xml, name);
		}
	}
	
	function indexModuleXML(xml, fallbackName) {
		let doc = new DOMParser().parseFromString(xml, "application/xml");
		let nodes = doc.getElementsByTagName("law-module");
		for (let i = 0; i < nodes.length; i++) {
			let node = nodes[i];
			let jurisdiction = normalizeModuleKey(
				node.getAttribute("jurisdiction")
				|| node.getAttribute("jurisdiction-id")
				|| node.getAttribute("country")
				|| fallbackName
			);
			let preference = normalizeModuleKey(
				node.getAttribute("preference")
				|| node.getAttribute("jurisdiction-preference")
				|| node.getAttribute("style")
				|| ""
			);
			modulesByKey[jurisdiction + "|" + preference] = xml;
		}
	}
	
	function normalizeModuleFileName(name) {
		return normalizeModuleKey(name.replace(/\.(?:csl|xml)$/i, ""));
	}
	
	function normalizeModuleKey(value) {
		return value ? ("" + value)
			.toLowerCase()
			.replace(/^(?:juris|style-module)[-_]/, "")
			.replace(/[:_.\s]+/g, "-")
			.replace(/[^a-z0-9-]/g, "")
			.replace(/-+/g, "-")
			.replace(/^-|-$/g, "") : "";
	}
}();

Zotero.CachedJurisdictionData = new function() {
	var _loaded = false;
	var _jurisdictions = {};
	var _courts = {};

	function load() {
		if (_loaded) {
			return;
		}
		_loaded = true;

		let json;
		try {
			json = Zotero.File.getContentsFromURL("resource://zotero/schema/citate/jurisdictions/juris-us-map.json");
		}
		catch (e) {
			Zotero.debug(`Unable to load Citate jurisdiction map: ${e}`, 2);
			return;
		}

		let obj = JSON.parse(json);
		let fullIdVals = {};
		let fullNameVals = {};
		let jurisdictions = obj.jurisdictions.default || [];
		for (let i = 0; i < jurisdictions.length; i++) {
			let jurisdiction = jurisdictions[i];
			let parentPos = jurisdiction[2];
			if (parentPos === null) {
				fullIdVals[i] = jurisdiction[0];
				fullNameVals[i] = jurisdiction[1] + "|" + jurisdiction[0].toUpperCase();
			}
			else {
				fullIdVals[i] = fullIdVals[parentPos] + ":" + jurisdiction[0];
				fullNameVals[i] = fullNameVals[parentPos] + "|" + jurisdiction[1];
			}

			let fullID = fullIdVals[i];
			let longName = fullNameVals[i];
			let shortName = longName;
			if (longName.split("|").length > 2) {
				shortName = longName.slice(longName.indexOf("|") + 1);
			}
			_jurisdictions[fullID] = {
				name: longName,
				shortName
			};

			if (!_courts[fullID]) {
				_courts[fullID] = {};
			}
			for (let courtPos of jurisdiction.slice(3)) {
				let court = obj.courts[courtPos];
				if (court) {
					_courts[fullID][court[0]] = court[1].replace(/^%s\s*/, "").replace(/\s*%s$/, "");
				}
			}
		}
	}

	this.jurisdictionNameFromId = function(id, longForm, strict) {
		load();
		id = id ? ("" + id).toLowerCase() : "";
		if (_jurisdictions[id]) {
			return longForm ? _jurisdictions[id].name : _jurisdictions[id].shortName;
		}
		return strict ? false : id;
	};

	this.courtNameFromId = function(jurisdictionID, courtID, strict) {
		load();
		jurisdictionID = jurisdictionID ? ("" + jurisdictionID).toLowerCase() : "";
		if (_courts[jurisdictionID] && _courts[jurisdictionID][courtID]) {
			return _courts[jurisdictionID][courtID];
		}
		return strict ? false : courtID;
	};
};

/**
 * citeproc-js system object
 *
 * @class
 * @param {Object} options
 * @param {Boolean} [options.automaticJournalAbbreviations]
 * @param {Boolean} [options.uppercaseSubtitles]
 * @param {Boolean} [options.disableIdPositions] - Route ibid/ibid-with-locator
 *     positions to subsequent, so "Id." never renders
 * @param {Boolean} [options.cacheItems] - Memoize itemToCSLJSON conversions.
 *     Callers must call flushItemCache() whenever item metadata may have
 *     changed (e.g. at the start of every integration transaction)
 */
Zotero.Cite.System = function ({ automaticJournalAbbreviations, uppercaseSubtitles, disableIdPositions, cacheItems }) {
	this.automaticJournalAbbreviations = !!automaticJournalAbbreviations;
	this.getAbbreviation = Zotero.Cite.getAbbreviation;
	this.documentHereinaftersByItemID = {};
	if (uppercaseSubtitles) {
		this.uppercase_subtitles = true;
	}
	this.disable_id_positions = !!disableIdPositions;
	this.main_title_from_short_title = true;
	this.prioritize_disambiguate_condition = true;
	// Opt-in memoization of itemToCSLJSON conversions. Item metadata can change
	// at any time, so callers that enable this MUST call flushItemCache() at the
	// start of every operation that should observe current data (e.g. each
	// integration refresh transaction).
	this._cslItemCache = cacheItems ? new Map() : null;
};

Zotero.Cite.System.prototype = {
	/**
	 * citeproc-js CSL-M hook for jurisdiction-specific modules.
	 */
	"retrieveStyleModule": function (jurisdiction, preference) {
		return Zotero.Cite.StyleModules.retrieve(jurisdiction, preference);
	},

	"setDocumentHereinaftersByItemID": function (hereinaftersByItemID) {
		this.documentHereinaftersByItemID = hereinaftersByItemID || {};
	},

	"getDocumentHereinafter": function (itemID) {
		return this.documentHereinaftersByItemID
			? this.documentHereinaftersByItemID[itemID] || ""
			: "";
	},

	/**
	 * citeproc-js system function for getting items
	 * See http://gsl-nagoya-u.net/http/pub/citeproc-doc.html#retrieveitem
	 * @param {String|Integer} item - Item ID, or string item for embedded citations
	 * @return {Object} citeproc-js item
	 */
	"retrieveItem":function retrieveItem(item) {
		var zoteroItem, slashIndex;
		if(typeof item === "object" && item !== null &&  item instanceof Zotero.Item) {
			zoteroItem = item;
		} else if(typeof item === "string" && (slashIndex = item.indexOf("/")) !== -1) {
			// is an embedded item
			var sessionID = item.substr(0, slashIndex);
			var session = Zotero.Integration.sessions[sessionID];
			if(session) {
				var embeddedCitation = session.embeddedItems[item.substr(slashIndex+1)];
				if (embeddedCitation) {
					embeddedCitation.id = item;
					return embeddedCitation;
				}
				var authorityItem = session.authorityItems && session.authorityItems[item.substr(slashIndex+1)];
				if (authorityItem) {
					authorityItem.id = item;
					return authorityItem;
				}
			}
		} else {
			// is an item ID
			try {
				zoteroItem = Zotero.Items.get(item);
			} catch(e) {}
		}

		if(!zoteroItem) {
			throw new Error("Zotero.Cite.System.retrieveItem called on non-item "+item);
		}

		if (this._cslItemCache) {
			let cached = this._cslItemCache.get(zoteroItem.id);
			if (cached) return cached;
		}

		var cslItem = Zotero.Utilities.Item.itemToCSLJSON(zoteroItem);

		// TEMP: citeproc-js currently expects the id property to be the item DB id
		cslItem.id = zoteroItem.id;

		// Surface the Unpublished checkbox on cases as the CSL "status"
		// variable so styles can render a trailing "(unpub.)" parenthetical.
		// Suppressible from the Abbreviations dialog.
		if (Zotero.ItemTypes.getName(zoteroItem.itemTypeID) == 'case'
				&& String(zoteroItem.getField('unpublished')).trim().toLowerCase() == 'true'
				&& Zotero.Prefs.get('cite.unpublishedParenthetical')) {
			cslItem.status = 'unpub.';
		}
		
		if (!Zotero.Prefs.get("export.citePaperJournalArticleURL")) {
			var itemType = Zotero.ItemTypes.getName(zoteroItem.itemTypeID);
			// don't return URL or accessed information for journal articles if a
			// pages field exists
			if (["journalArticle", "newspaperArticle", "magazineArticle"].indexOf(itemType) !== -1
				&& zoteroItem.getField("pages")
			) {
				delete cslItem.URL;
				delete cslItem.accessed;
			}
		}

		if (this._cslItemCache) {
			this._cslItemCache.set(zoteroItem.id, cslItem);
		}

		return cslItem;
	},

	/**
	 * Drop memoized itemToCSLJSON conversions so subsequent retrieveItem calls
	 * observe current item metadata. No-op unless constructed with cacheItems.
	 */
	"flushItemCache": function () {
		if (this._cslItemCache) {
			this._cslItemCache.clear();
		}
	},

	/**
	 * citeproc-js system function for getting locale
	 * See http://gsl-nagoya-u.net/http/pub/citeproc-doc.html#retrieveLocale
	 * @param {String} lang Language to look for a locale for
	 * @return {String|Boolean} The locale as a string if it exists, or false if it doesn't
	 */
	"retrieveLocale":function retrieveLocale(lang) {
		switch (lang) {
			// citeproc-js limitation -- see https://github.com/zotero/zotero/issues/5741
			case 'sr-CYRL':
				lang = 'sr-Cyrl-RS';
				break;
			
			case 'sr-LATN':
				lang = 'sr-Latn-RS';
				break;
		}
		return Zotero.Cite.Locale.get(lang);
	},

	/**
	 * Normalize Juris-M abbreviation keys before lookup. Jurisdiction and country
	 * keys are case-significant in the Juris-M abbreviation data.
	 */
	"normalizeAbbrevsKey": function(variable, key) {
		key = key ? ("" + key).trim() : "";
		if (variable === "authority") {
			return key;
		}
		if (["jurisdiction", "country"].indexOf(variable) > -1) {
			return key.toUpperCase();
		}
		return key.toString()
			.replace(/(?:\b|^)(?:and|et|y|und|l[ae]|the|[ld]')(?:\b|$)|[\x21-\x2C.\/\x3A-\x40\x5B-\x60\\\x7B\x7D-\x7E]/ig, "")
			.replace(/\s*\x7C\s*/g, "\x7C")
			.replace(/\./g, " ")
			.replace(/\s+/g, " ")
			.trim()
			.toLowerCase();
	},

	/**
	 * CSL-M fallback for rendering jurisdiction and court IDs as human-readable labels.
	 */
	"getHumanForm": function(jurisdictionKey, courtKey, useFallback) {
		var ret;
		if (Zotero.CachedJurisdictionData) {
			if (jurisdictionKey && courtKey) {
				ret = Zotero.CachedJurisdictionData.courtNameFromId(jurisdictionKey, courtKey, !useFallback);
			}
			else if (jurisdictionKey) {
				ret = Zotero.CachedJurisdictionData.jurisdictionNameFromId(jurisdictionKey, false, !useFallback);
			}
		}
		return ret ? "" + ret : "";
	}
};

Zotero.Cite.Locale = {
	_cache: new Map(),
	
	get: function (locale) {
		var str = this._cache.get(locale);
		if (str) {
			return str;
		}
		try {
			str = Zotero.File.getResource(`chrome://zotero/content/locale/csl/locales-${locale}.xml`);
			this._cache.set(locale, str);
			return str;
		}
		catch (e) {
			//Zotero.debug(e);
			return false;
		}
	}
};

if (typeof process === 'object' && process + '' === '[object process]'){
    module.exports = Zotero.Cite;
}
