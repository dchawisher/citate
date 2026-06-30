/*
	***** BEGIN LICENSE BLOCK *****
	
	Copyright © 2024 Corporation for Digital Scholarship
                     Vienna, Virginia, USA
					http://zotero.org
	
	This file is part of Zotero.
	
	Zotero is free software: you can redistribute it and/or modify
	it under the terms of the GNU Affero General Public License as published by
	the Free Software Foundation, either version 3 of the License, or
	(at your option) any later version.
	
	Zotero is distributed in the hope that it will be useful,
	but WITHOUT ANY WARRANTY; without even the implied warranty of
	MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
	GNU Affero General Public License for more details.

	You should have received a copy of the GNU Affero General Public License
	along with Zotero.  If not, see <http://www.gnu.org/licenses/>.
	
	***** END LICENSE BLOCK *****
*/

import { Zotero } from "chrome://zotero/content/zotero.mjs";
import { CitationLocatorParser } from "chrome://zotero/content/integration/citationDialog/locatorParser.mjs";

// Handle the logic of opening popups and saving/discarding edits to the citation items
export class CitationDialogPopupsHandler {
	constructor({ doc, dialogState }) {
		this.doc = doc;

		this.bubbleItem = null;
		this.discardItemDetailsEdits = false;
		this.itemDetailsWhenOpened = {};
		this.itemDetailsTimeOpened = null;
		this.autoOpenedItemDetails = false;
		this.refocusInputAfterDetailsClose = false;
		this.literalLocatorMode = false;
		this.pendingLocatorDisplay = null;

		this.dialogState = dialogState;

		this.setUpListeners();
	}

	setUpListeners() {
		this.doc.addEventListener("popupshown", (event) => {
			// make sure overlay doesn't appear on tooltips and etc.
			if (event.target.tagName !== "xul:panel") return;
			// if focus is not in the panel tab into it
			if (!event.target.contains(this.doc.activeElement)) {
				Services.focus.moveFocus(this.doc.defaultView, event.target, Services.focus.MOVEFOCUS_FORWARD, 0);
			}
		});
		// Update bubbles in citation dialog as one makes edits
		this._getNode("#itemDetails").addEventListener("input", this.handleItemDetailsChange.bind(this));
		this._getNode("#itemDetails").addEventListener("change", this.handleItemDetailsChange.bind(this));

		this._getNode("#itemDetails").addEventListener("popupshown", this.handleItemDetailsShown.bind(this));
		this._getNode("#itemDetails").addEventListener("popuphidden", this.handleItemDetailsClosure.bind(this));
		this._getNode("#itemDetails").addEventListener("popuphiding", this.handleItemDetailsClosing.bind(this));

		// Item details Remove btn
		this._getNode("#itemDetails .remove").addEventListener("click", (_) => {
			let event = new CustomEvent("delete-item", {
				bubbles: true,
				detail: {
					dialogReferenceID: this.bubbleItem.dialogReferenceID
				}
			});
			this.doc.dispatchEvent(event);
			this.discardItemDetailsEdits = true;
			this._getNode("#itemDetails").hidePopup();
		});
		// Item details Show in Library btn
		this._getNode("#itemDetails .show").addEventListener("click", (_) => {
			this.discardItemDetailsEdits = true;
			this._getNode("#itemDetails").hidePopup();
			Zotero.Utilities.Internal.showInLibrary(this.bubbleItem.item);
		});
		this._getNode("#itemDetails .done").addEventListener("click", (_) => {
			this._getNode("#itemDetails").hidePopup();
		});
		this._getNode("#locator-editor").addEventListener("click", () => {
			this._getNode("#locator").focus();
			if (!this._getLocatorEditorUserText().trim()) {
				this.doc.defaultView.setTimeout(() => this._moveLocatorCaretToEnd());
			}
		});
		this._getNode("#locator").addEventListener("click", this.handleLocatorClick.bind(this));
		this._getNode("#locator").addEventListener("keydown", this.handleLocatorKeyDown.bind(this));
		

		// Capture the keydown on the document to be able to handle Escape
		// when a popup is opened to discard edits
		this.doc.addEventListener("keydown", (event) => {
			if (this._getNode("#itemDetails").state !== "open") return;
			this.captureItemDetailsKeyDown(event);
		}, true);
	}

	openItemDetails(bubbleItem, itemDescription, { autoOpen = false } = {}) {
		this.bubbleItem = bubbleItem;
		this.autoOpenedItemDetails = autoOpen;
		this.refocusInputAfterDetailsClose = false;
		this.literalLocatorMode = CitationLocatorParser.isLiteral(bubbleItem.structuredLocators);
		this.pendingLocatorDisplay = null;

		let bubble = this._getNode(`[dialogReferenceID='${this.bubbleItem.dialogReferenceID}']`);
		let bubbleRect = bubble.getBoundingClientRect();
		let popup = this._getNode("#itemDetails");
		popup.openPopup(bubble, "after_start", 0, 4, false, false, null);
		// popup should be cenetered on the bubble
		popup.style.left = `${Math.max(10, bubbleRect.left + (bubbleRect.width / 2) - (popup.offsetWidth / 2))}px`;
		popup.style.top = `${bubbleRect.bottom + 10}px`;

		this._getNode("#itemDetails .show").hidden = !this.bubbleItem.item.id;
		let topLevelItem = this.bubbleItem.item.topLevelItem;

		// Add header and fill inputs with their values
		let description = itemDescription;
		this._getNode("#itemDetails").querySelector(".description")?.remove();
		this._getNode("#itemTitle").textContent = topLevelItem.getDisplayTitle();
		this._getNode("#itemTitle").after(description);
		let dataTypeLabel = topLevelItem.getItemTypeIconName(true);
		this._getNode("#itemDetails").querySelector(".icon").setAttribute("data-item-type", dataTypeLabel);

		bubble.classList.add("showingDetails");
		this.itemDetailsTimeOpened = (new Date()).getTime();

		if (this.dialogState.isAddingAnnotations()) {
			let annotationRow = this._getNode("#itemDetails").querySelector("annotation-row");
			annotationRow.annotation = this.bubbleItem.item;
			return;
		}
		// record initial properties when popup is opened to be able to discard edits on Escape
		this.itemDetailsWhenOpened = {
			label: bubbleItem.label,
			locator: bubbleItem.locator,
			structuredLocators: bubbleItem.structuredLocators,
			prefix: bubbleItem.prefix,
			suffix: bubbleItem.suffix,
			suppressAuthor: bubbleItem.suppressAuthor,
			citationForm: bubbleItem.citationForm
		};
		this._renderLocatorEditor(this.bubbleItem.structuredLocators, this.bubbleItem.getLocatorRaw());
		this._getNode("#prefix").value = this.bubbleItem.prefix || "";
		this._getNode("#suffix").value = this.bubbleItem.suffix || "";
		this._getNode("#suppress-author").checked = !!this.bubbleItem.suppressAuthor;
		this._getNode("#citation-form").value = this.bubbleItem.citationForm || "";
	}

	// do not close the popup within 300ms of opening to account for potential double clicking
	// on the bubble to open the popup
	handleItemDetailsClosing(event) {
		if (!this.autoOpenedItemDetails && (new Date()).getTime() - this.itemDetailsTimeOpened < 300) {
			event.preventDefault();
			// return focus to the locator
			this.doc.defaultView.setTimeout(() => {
				this._getNode("#locator").focus();
			}, 10);
		}
	}

	handleItemDetailsShown(event) {
		event.stopPropagation();
		this._getNode("#locator").focus();
		this._moveLocatorCaretToEnd();
	}

	// When item details popup is closed, sync it's data to citationItems
	handleItemDetailsClosure() {
		let bubble = this._getNode(`[dialogReferenceID='${this.bubbleItem.dialogReferenceID}']`);
		if (bubble) {
			bubble.classList.remove("showingDetails");
		}
		// Restore properties to what they were when popup opened
		if (this.discardItemDetailsEdits) {
			this.discardItemDetailsEdits = false;
			this.bubbleItem.label = this.itemDetailsWhenOpened.label;
			this.bubbleItem.locator = this.itemDetailsWhenOpened.locator;
			this.bubbleItem.structuredLocators = this.itemDetailsWhenOpened.structuredLocators;
			this.bubbleItem.prefix = this.itemDetailsWhenOpened.prefix;
			this.bubbleItem.suffix = this.itemDetailsWhenOpened.suffix;
			this.bubbleItem.suppressAuthor = this.itemDetailsWhenOpened.suppressAuthor;
			this.bubbleItem.citationForm = this.itemDetailsWhenOpened.citationForm;
			this.itemDetailsWhenOpened = {};
			this.pendingLocatorDisplay = null;
			this.notifyCitationDialogOfChange();
		}
		let refocusInput = this.refocusInputAfterDetailsClose;
		this.autoOpenedItemDetails = false;
		this.refocusInputAfterDetailsClose = false;
		if (refocusInput) {
			this.doc.defaultView.setTimeout(() => {
				this._getNode("#bubble-input").refocusInput();
			});
		}
	}

	captureItemDetailsKeyDown(event) {
		if (this.autoOpenedItemDetails && event.target.id == "locator" && ["Enter", "Tab"].includes(event.key)) {
			this.refocusInputAfterDetailsClose = true;
			event.stopPropagation();
			event.preventDefault();
			this._getNode("#itemDetails").hidePopup();
			return;
		}
		if (event.key == "Escape") {
			this.discardItemDetailsEdits = true;
			event.stopPropagation();
			event.preventDefault();
		}
	}

	handleLocatorKeyDown(event) {
		if (event.key != "Backspace" || event.defaultPrevented) {
			return;
		}
		let userText = this._getLocatorEditorUserText();
		if (userText.trim()) {
			return;
		}
		if (this.literalLocatorMode) {
			event.stopPropagation();
			event.preventDefault();
			this.literalLocatorMode = false;
			this.bubbleItem.clearLocator();
			this._renderLocatorEditor(null, "");
			this.notifyCitationDialogOfChange();
			return;
		}
		if (this._isDefaultLocatorOnly()) {
			event.stopPropagation();
			event.preventDefault();
		}
	}

	handleLocatorClick(event) {
		let pill = event.target.closest?.(".locator-pill");
		if (!pill || !this._getNode("#locator").contains(pill)) {
			return;
		}
		event.stopPropagation();
		event.preventDefault();
		this._openLocatorLabelMenu(pill);
	}

	// Update item details and notify citation dialog about changes
	handleItemDetailsChange(event) {
		if (!event || event.target?.id == "locator") {
			let userText = this._getLocatorEditorUserText();
			let triggeredLiteralText = this.literalLocatorMode ? null : this._getLiteralTriggerText(userText);
			if (triggeredLiteralText !== null) {
				this.literalLocatorMode = true;
				let literalText = triggeredLiteralText;
				if (literalText.trim()) {
					this.bubbleItem.setLocator(CitationLocatorParser.literal(literalText, triggeredLiteralText));
				}
				else {
					this.bubbleItem.clearLocator();
				}
				this._renderLocatorEditor(CitationLocatorParser.literal(literalText, triggeredLiteralText), triggeredLiteralText);
			}
			else if (this.literalLocatorMode) {
				let literalText = userText;
				if (literalText.trim()) {
					this.bubbleItem.setLocator(CitationLocatorParser.literal(literalText, userText));
				}
				else {
					this.bubbleItem.clearLocator();
				}
				if (!event || this._shouldRenderLiteralLocatorEditor(userText)) {
					this._renderLocatorEditor(CitationLocatorParser.literal(literalText, userText), userText);
				}
			}
			else {
				let locatorText = this._getLocatorEditorText();
				let defaultContext = this._getDefaultLocatorContext();
				let structuredLocators = CitationLocatorParser.parse(locatorText, {
					defaultLabel: defaultContext.label,
					defaultMode: defaultContext.mode
				});
				if (structuredLocators) {
					this.pendingLocatorDisplay = null;
					this.bubbleItem.setLocator(structuredLocators);
				}
				else {
					this.bubbleItem.clearLocator();
				}
				if (!event || this._shouldRenderLocatorEditor(userText, locatorText)) {
					this._renderLocatorEditor(this.bubbleItem.structuredLocators, userText);
				}
			}
		}
		this.bubbleItem.prefix = this._getNode("#prefix").value;
		this.bubbleItem.suffix = this._getNode("#suffix").value;
		this.bubbleItem.suppressAuthor = this._getNode("#suppress-author").checked;
		this.bubbleItem.citationForm = this._getNode("#citation-form").value || null;
		this.notifyCitationDialogOfChange();
	}

	// Tell citation dialog that the item has been updated to refresh the bubble
	notifyCitationDialogOfChange() {
		let event = new CustomEvent("item-details-updated", {
			bubbles: true,
			detail: {
				dialogReferenceID: this.bubbleItem.dialogReferenceID
			}
		});
		this.doc.dispatchEvent(event);
	}

	_getLocatorEditorText() {
		return this._serializeLocatorEditor({
			includeExplicitPills: true,
			trim: true
		});
	}

	_getLocatorEditorUserText() {
		return this._serializeLocatorEditor({
			includeExplicitPills: false,
			trim: false
		});
	}

	_serializeLocatorEditor({ includeExplicitPills, trim }) {
		let parts = [];
		let Node = this.doc.defaultView.Node;
		let serialize = (node) => {
			if (node.nodeType == Node.TEXT_NODE) {
				parts.push(node.nodeValue);
				return;
			}
			if (node.nodeType != Node.ELEMENT_NODE) {
				return;
			}
			if (node.classList.contains("locator-pill")) {
				if (includeExplicitPills && !this._isVirtualLocatorPill(node)) {
					parts.push(` ${node.dataset.label || node.textContent} `);
				}
				return;
			}
			if (node.tagName == "BR") {
				parts.push(" ");
				return;
			}
			for (let child of node.childNodes) {
				serialize(child);
			}
		};
		serialize(this._getNode("#locator"));
		let text = parts.join("").replace(/\u00a0/g, " ");
		if (!trim) {
			return text.replace(/^\s+/, "");
		}
		return text.replace(/\s+/g, " ").trim();
	}

	_shouldRenderLocatorEditor(userText, locatorText) {
		if (!locatorText.trim()) {
			return true;
		}
		return CitationLocatorParser.hasCompletedLabelText(userText);
	}

	_shouldRenderLiteralLocatorEditor(userText) {
		return !this._getNode("#locator .locator-pill.literal");
	}

	_renderLocatorEditor(structuredLocators, fallbackText = "") {
		let editor = this._getNode("#locator");
		let hadFocus = this.doc.activeElement == editor;
		editor.replaceChildren();
		let displayLocators = this._getDisplayLocators(structuredLocators, fallbackText);
		let pieces = CitationLocatorParser.getDisplayPieces(displayLocators, { allowEmptyGroups: true });
		if (!pieces.length) {
			editor.textContent = fallbackText || "";
			if (hadFocus) {
				this._moveLocatorCaretToEnd();
			}
			return;
		}
		for (let piece of pieces) {
			if (piece.type == "pill") {
				let node = this.doc.createElement("span");
				node.className = "locator-pill";
				node.contentEditable = "false";
				node.setAttribute("contenteditable", "false");
				node.dataset.label = piece.label;
				node.dataset.labelSource = piece.labelSource || "explicit";
				node.dataset.path = piece.path || "0";
				node.dataset.hasEntries = piece.hasEntries ? "true" : "false";
				if (piece.inferred) {
					node.classList.add("inferred");
				}
				if (piece.literal) {
					node.classList.add("literal");
				}
				node.textContent = piece.labelText || CitationLocatorParser.getShortLabel(piece.label, piece.plural);
				editor.appendChild(node);
			}
			else {
				editor.appendChild(this.doc.createTextNode(piece.text));
			}
		}
		if (editor.lastElementChild?.classList.contains("locator-pill")) {
			editor.appendChild(this.doc.createTextNode(" "));
		}
		if (hadFocus) {
			this._moveLocatorCaretToEnd();
		}
	}

	_getDisplayLocators(structuredLocators, fallbackText) {
		let displayLocators = structuredLocators || this.pendingLocatorDisplay || this._getFallbackLocatorDisplay(fallbackText);
		if (CitationLocatorParser.isLiteral(displayLocators)) {
			return displayLocators;
		}
		let pendingLabel = CitationLocatorParser.getTrailingCompletedLabel(fallbackText);
		if (!displayLocators || !pendingLabel) {
			return displayLocators;
		}
		displayLocators = this._cloneLocatorStructure(displayLocators);
		let group = displayLocators.groups.at(-1);
		let entry = group?.entries.at(-1);
		if (!entry) {
			return displayLocators;
		}
		if (group.label == pendingLabel.label) {
			if (!CitationLocatorParser.parseLabel(fallbackText)) {
				displayLocators.groups.push({
					label: pendingLabel.label,
					labelSource: "explicit",
					explicitPlural: pendingLabel.plural,
					plural: pendingLabel.plural,
					entries: []
				});
			}
			return displayLocators;
		}
		entry.sublocators ||= [];
		if (!entry.sublocators.some(sublocator => sublocator.label == pendingLabel.label)) {
			entry.sublocators.push({
				label: pendingLabel.label,
				labelSource: "explicit",
				explicitPlural: pendingLabel.plural,
				plural: pendingLabel.plural,
				entries: []
			});
		}
		return displayLocators;
	}

	_openLocatorLabelMenu(pill) {
		let popup = this._getLocatorLabelMenu();
		popup.replaceChildren();
		for (let option of this._getLocatorLabelOptions()) {
			let menuitem = this.doc.createXULElement("menuitem");
			menuitem.setAttribute("label", this._formatLocatorLabelOption(option));
			menuitem.dataset.label = option.label;
			if (option.label == pill.dataset.label) {
				menuitem.setAttribute("checked", "true");
			}
			menuitem.addEventListener("command", () => {
				this._changeLocatorPillLabel(pill.dataset.path || "0", option.label, pill.dataset.hasEntries == "true");
			});
			popup.appendChild(menuitem);
		}
		popup.openPopup(pill, "after_start", 0, 0, false, false, null);
	}

	_getLocatorLabelOptions() {
		let options = new Map();
		for (let option of CitationLocatorParser.getLabelOptions()) {
			options.set(option.label, option);
		}
		for (let label of Zotero.Cite.labels || []) {
			if (options.has(label)) {
				continue;
			}
			let name = Zotero.Cite.getLocatorString(label);
			let short = Zotero.Cite.getLocatorString(label, "short");
			options.set(label, {
				label,
				name: name || label,
				short: short || ""
			});
		}
		return Array.from(options.values());
	}

	_formatLocatorLabelOption(option) {
		if (!option.short || option.short == option.name) {
			return option.name;
		}
		return `${option.name} (${option.short})`;
	}

	_getLocatorLabelMenu() {
		let popup = this._getNode("#locator-label-menu");
		if (!popup) {
			popup = this.doc.createXULElement("menupopup");
			popup.id = "locator-label-menu";
			this._getNode("#popups").appendChild(popup);
		}
		return popup;
	}

	_changeLocatorPillLabel(path, label, pillHasEntries) {
		let userText = this._getLocatorEditorUserText();
		if (this.literalLocatorMode) {
			this.literalLocatorMode = false;
			this.pendingLocatorDisplay = null;
			let value = userText.trim();
			if (value) {
				this.bubbleItem.setLocator(
					CitationLocatorParser.parse(value, { defaultLabel: label })
						|| CitationLocatorParser.fromLegacy(label, value)
				);
				this._renderLocatorEditor(this.bubbleItem.structuredLocators, value);
			}
			else {
				this.bubbleItem.clearLocator();
				this.pendingLocatorDisplay = CitationLocatorParser.emptyStructuredLabel(label, "explicit", "");
				this._renderLocatorEditor(this.pendingLocatorDisplay, "");
			}
			this.notifyCitationDialogOfChange();
			this._getNode("#locator").focus();
			return;
		}

		let displayLocators = this._getDisplayLocators(this.bubbleItem.structuredLocators, userText);
		let updated = CitationLocatorParser.withLabelAtPath(displayLocators, path, label);
		if (!updated) {
			return;
		}
		let changedPillHasEntries = pillHasEntries || CitationLocatorParser.hasEntriesAtPath(updated, path);
		if (changedPillHasEntries) {
			this.pendingLocatorDisplay = null;
			this.bubbleItem.setLocator(updated);
			this._renderLocatorEditor(this.bubbleItem.structuredLocators, userText);
		}
		else {
			if (!this.bubbleItem.structuredLocators) {
				this.bubbleItem.clearLocator();
			}
			this.pendingLocatorDisplay = updated;
			this._renderLocatorEditor(updated, userText);
		}
		this.notifyCitationDialogOfChange();
		this._getNode("#locator").focus();
	}

	_cloneLocatorStructure(structuredLocators) {
		return {
			version: structuredLocators.version,
			raw: structuredLocators.raw,
			groups: structuredLocators.groups.map(group => this._cloneLocatorGroup(group))
		};
	}

	_cloneLocatorGroup(group) {
		return {
			label: group.label,
			labelSource: group.labelSource,
			explicitPlural: group.explicitPlural,
			plural: group.plural,
			entries: group.entries.map(entry => ({
				value: entry.value,
				endValue: entry.endValue,
				endParentValue: entry.endParentValue,
				sublocators: (entry.sublocators || []).map(sublocator => this._cloneLocatorGroup(sublocator))
			}))
		};
	}

	_getFallbackLocatorDisplay(fallbackText) {
		let pendingLabel = CitationLocatorParser.parseLabel(fallbackText);
		if (pendingLabel) {
			return CitationLocatorParser.emptyStructuredLabel(pendingLabel.label, "explicit", fallbackText);
		}
		if (!fallbackText.trim()) {
			let defaultContext = this._getDefaultLocatorContext();
			return CitationLocatorParser.emptyStructuredLabel(defaultContext.label, defaultContext.labelSource, "");
		}
		return null;
	}

	_moveLocatorCaretToEnd() {
		let editor = this._getNode("#locator");
		let selection = this.doc.defaultView.getSelection();
		let range = this.doc.createRange();
		range.selectNodeContents(editor);
		range.collapse(false);
		selection.removeAllRanges();
		selection.addRange(range);
	}

	_getDefaultLocatorLabel() {
		return this._getDefaultLocatorContext().label;
	}

	_getDefaultLocatorContext() {
		return this.bubbleItem?.getDefaultLocatorContext?.() || {
			label: "page",
			labelSource: "inferred",
			mode: ""
		};
	}

	_getLiteralTriggerText(userText) {
		let text = String(userText || "").replace(/\u00a0/g, " ");
		if (!/^\s*\\/.test(text)) {
			return null;
		}
		return text.replace(/^\s*\\ ?/, "");
	}

	_isVirtualLocatorPill(node) {
		return ["inferred", "default", CitationLocatorParser.SECTION_SUFFIX_DEFAULT_SOURCE, "literal"].includes(node.dataset.labelSource);
	}

	_isDefaultLocatorOnly() {
		let pills = Array.from(this._getNode("#locator").querySelectorAll(".locator-pill"));
		return pills.length == 1 && ["inferred", "default", CitationLocatorParser.SECTION_SUFFIX_DEFAULT_SOURCE].includes(pills[0].dataset.labelSource);
	}

	showRetractedWarning(item) {
		var ps = Services.prompt;
		var buttonFlags = ps.BUTTON_POS_0 * ps.BUTTON_TITLE_IS_STRING
			+ ps.BUTTON_POS_1 * ps.BUTTON_TITLE_CANCEL
			+ ps.BUTTON_POS_2 * ps.BUTTON_TITLE_IS_STRING;
		var disableWarningCheckbox = { value: false };
		var result = ps.confirmEx(null,
			Zotero.getString('general.warning'),
			Zotero.getString('retraction.citeWarning.text1') + '\n\n'
				+ Zotero.getString('retraction.citeWarning.text2'),
			buttonFlags,
			Zotero.getString('general.continue'),
			null,
			Zotero.getString('pane.items.showItemInLibrary'),
			Zotero.getString('retraction.citationWarning.dontWarn'), disableWarningCheckbox);
		// Cancel
		if (result == 1) {
			return false;
		}
		// Show in library
		if (result == 2) {
			Zotero.Utilities.Internal.showInLibrary(item);
			return false;
		}
		// Checked "Do not warn about this item"
		if (disableWarningCheckbox.value) {
			Zotero.Retractions.disableCitationWarningsForItem(item);
		}
		return true;
	}

	_getNode(selector) {
		return this.doc.querySelector(selector);
	}
}
