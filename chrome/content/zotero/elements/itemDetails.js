/*
	***** BEGIN LICENSE BLOCK *****
	
	Copyright © 2024 Corporation for Digital Scholarship
					 Vienna, Virginia, USA
					 https://www.zotero.org
	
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

{
	const waitFrame = async () => {
		return waitNoLongerThan(new Promise((resolve) => {
			requestAnimationFrame(resolve);
		}), 30);
	};
	
	const waitFrames = async (n) => {
		for (let i = 0; i < n; i++) {
			await waitFrame();
		}
	};

	const waitDOMUpdate = async (timeout = 50) => {
		return new Promise((resolve) => {
			requestIdleCallback(resolve, { timeout });
		});
	};

	const waitNoLongerThan = async (promise, ms = 1000) => {
		return Promise.race([
			promise,
			Zotero.Promise.delay(ms)
		]);
	};

	class ItemDetails extends XULElementBase {
		content = MozXULElement.parseXULToFragment(`
			<hbox id="zotero-view-item-container" class="zotero-view-item-container" flex="1">
				<html:div class="zotero-view-item-main">
					<item-pane-header id="zotero-item-pane-header" />

					<html:div class="citate-standard-primary-host" data-citate-reading-host-empty="">
						<item-reading-pane id="zotero-citate-reading-pane" data-pane="citate-reading-pane"
							data-citate-reading-primary=""
							data-sidenav-options='{"l10nID":"sidenav-attachment-preview","icon":"chrome://zotero/skin/itempane/20/attachment-preview.svg"}'/>
					</html:div>
					<html:div class="citate-standard-splitter" role="separator" aria-orientation="horizontal" tabindex="0" hidden="true"/>
					
					<html:div id="zotero-view-item" class="zotero-view-item" tabindex="0" data-l10n-id="item-details-pane">
						<info-box id="zotero-editpane-info-box" data-pane="info"/>

						<attachments-box id="zotero-editpane-attachments" data-pane="attachments"/>

						<abstract-box id="zotero-editpane-abstract" class="zotero-editpane-abstract" data-pane="abstract"/>

						<notes-box id="zotero-editpane-notes" class="zotero-editpane-notes" data-pane="notes"/>

						<note-box id="zotero-note-box" data-pane="note-info" hidden="true"/>

						<attachment-box id="zotero-attachment-box" data-pane="attachment-info" data-use-preview="true" hidden="true"/>
						
						<attachment-annotations-box id="zotero-editpane-attachment-annotations" data-pane="attachment-annotations" hidden="true"/>
						
						<libraries-collections-box id="zotero-editpane-libraries-collections" class="zotero-editpane-libraries-collections" data-pane="libraries-collections"/>

						<tags-box id="zotero-editpane-tags" class="zotero-editpane-tags" data-pane="tags"/>

						<related-box id="zotero-editpane-related" class="zotero-editpane-related" data-pane="related"/>
					</html:div>
				</html:div>
				<html:div class="citate-stacked-splitter" role="separator" aria-orientation="vertical" tabindex="0" hidden="true"/>
				<html:div class="citate-stacked-primary-host" hidden="true"/>
			</hbox>
		`);

		get item() {
			return this._item;
		}

		set item(item) {
			this._item = item;
		}

		/*
		 * For contextPane update
		 */
		get parentID() {
			return this._cachedParentID;
		}

		set parentID(parentID) {
			this._cachedParentID = parentID;
		}

		get editable() {
			return this._editable;
		}

		set editable(editable) {
			this._editable = editable;
			this.toggleAttribute('readonly', !editable);
		}

		get tabID() {
			return this._tabID;
		}
	
		set tabID(tabID) {
			this._tabID = tabID;
		}

		get tabType() {
			return this.getAttribute('tabType');
		}

		set tabType(tabType) {
			this.setAttribute('tabType', tabType);
		}
		
		get collectionTreeRow() {
			return this._collectionTreeRow;
		}
		
		set collectionTreeRow(collectionTreeRow) {
			this._collectionTreeRow = collectionTreeRow;
		}

		get pinnedPane() {
			return this.getAttribute('pinnedPane');
		}
		
		set pinnedPane(val) {
			if (val && !this.getEnabledPane(val)) {
				// Store pinned pane because custom sections may not be ready yet
				this._pendingPinnedPane = val;
				val = '';
			}
			this.setAttribute('pinnedPane', val || '');
			if (val) {
				this._pendingPinnedPane = '';
				this._pinnedPaneMinScrollHeight = this._getMinScrollHeightForPane(this.getEnabledPane(val));
			}
			this.sidenav.updatePaneStatus(val);
			this._savePinnedPane();
		}

		get _minScrollHeight() {
			return parseFloat(this._paneParent.style.getPropertyValue('--min-scroll-height') || 0);
		}
		
		set _minScrollHeight(val) {
			this._paneParent.style.setProperty('--min-scroll-height', val + 'px');
		}

		/**
		 * Convenience getter that delegates to our <item-pane> / <context-pane>
		 * parent. This exists because the sidenav controls us, not the <item-pane>,
		 * but needs to get/set its collapsed state.
		 * @returns {boolean}
		 */
		get _collapsed() {
			let parentPane = this.closest('item-pane, context-pane');
			if (!parentPane) {
				return false;
			}
			return parentPane.collapsed;
		}
		
		/**
		 * Convenience setter for collapsed state. See above.
		 * @param {boolean} val
		 */
		set _collapsed(val) {
			let parentPane = this.closest('item-pane, context-pane');
			if (!parentPane) {
				return;
			}
			parentPane.collapsed = val;
		}

		get sidenav() {
			return this._sidenav;
		}

		set sidenav(sidenav) {
			this._sidenav = sidenav;
			sidenav.container = this;
			// Manually update once and further changes will be synced automatically to sidenav
			this.forceUpdateSideNav();
		}

		get skipRender() {
			return this._skipRender;
		}

		set skipRender(val) {
			this._skipRender = val;
			let panes = this.getPanes();
			for (let pane of [this._header, ...panes]) {
				pane.skipRender = val;
			}
		}

		static get observedAttributes() {
			return ['pinnedPane'];
		}

		init() {
			this._container = this.querySelector('#zotero-view-item-container');
			this._header = this.querySelector('#zotero-item-pane-header');
			this._paneParent = this.querySelector('#zotero-view-item');
			this._readingPane = this.querySelector('#zotero-citate-reading-pane');
			this._standardPrimaryHost = this.querySelector('.citate-standard-primary-host');
			this._standardSplitter = this.querySelector('.citate-standard-splitter');
			this._stackedSplitter = this.querySelector('.citate-stacked-splitter');
			this._stackedPrimaryHost = this.querySelector('.citate-stacked-primary-host');
			this._itemPane = this.closest('item-pane');

			this._container.addEventListener("keydown", this._handleKeydown);
			this._container.addEventListener('citate-reading-document-select', this._handleCitateReadingDocumentSelect);
			this._paneParent.addEventListener('scroll', this._handleContainerScroll);
			this._standardSplitter.addEventListener('mousedown', this._handleCitateStandardSplitterMouseDown);
			this._standardSplitter.addEventListener('keydown', this._handleCitateStandardSplitterKeyDown);
			this._stackedSplitter.addEventListener('mousedown', this._handleCitateStackedSplitterMouseDown);
			this._stackedSplitter.addEventListener('keydown', this._handleCitateStackedSplitterKeyDown);
			this._citateItemPaneClassObserver = new MutationObserver(() => {
				if (this.item) {
					this._setCitateReadingPanePlacement();
					this._applyCitatePaneOrder(this.item);
				}
			});
			this._itemPane && this._citateItemPaneClassObserver.observe(this._itemPane, {
				attributes: true,
				attributeFilter: ["class"],
			});

			this._paneHiddenOb = new MutationObserver(this._handlePaneStatus);
			this._paneHiddenOb.observe(this._container, {
				attributes: true,
				attributeFilter: ["hidden"],
				subtree: true,
			});
			this._initIntersectionObserver();

			this._notifierID = Zotero.Notifier.registerObserver(
				this, ['item', 'itempane', 'tab'], 'ItemDetails');
			this._prefsObserverIDs = [
				Zotero.Prefs.registerObserver('pinnedPane', this._restorePinnedPane.bind(this)),
				Zotero.Prefs.registerObserver(
					'citate.itemReadingPane.enabled',
					this._handleCitateReadingPaneEnabledChange
				),
			];

			this._disableScrollHandler = false;
			this._pinnedPaneMinScrollHeight = 0;

			this._lastUpdateCustomSection = "";

			this._lastScrollTop = 0;
			this._lastScrollPaneID = '';

			// If true, will render on tab select
			this._pendingRender = false;
			// If true, will skip render
			this._skipRender = false;
		}

		destroy() {
			this._container.removeEventListener("keydown", this._handleKeydown);
			this._container.removeEventListener('citate-reading-document-select', this._handleCitateReadingDocumentSelect);
			this._paneParent.removeEventListener('scroll', this._handleContainerScroll);
			this._standardSplitter?.removeEventListener('mousedown', this._handleCitateStandardSplitterMouseDown);
			this._standardSplitter?.removeEventListener('keydown', this._handleCitateStandardSplitterKeyDown);
			this._stackedSplitter?.removeEventListener('mousedown', this._handleCitateStackedSplitterMouseDown);
			this._stackedSplitter?.removeEventListener('keydown', this._handleCitateStackedSplitterKeyDown);
			this._citateItemPaneClassObserver?.disconnect();

			this._paneHiddenOb.disconnect();
			this._intersectionOb.disconnect();

			Zotero.Notifier.unregisterObserver(this._notifierID);
			this._prefsObserverIDs?.forEach(id => Zotero.Prefs.unregisterObserver(id));
		}

		async render() {
			if (!this.initialized || !this.item) {
				return;
			}

			if (this.skipRender) {
				this._pendingRender = true;
				return;
			}
			this._pendingRender = false;

			let item = this.item;
			Zotero.debug('Viewing item');
			this._isRendering = true;
			// For tests
			let resolve;
			if (Zotero.test) {
				this._renderPromise = new Promise(r => resolve = r);
			}

			this.renderCustomSections();
			this._restorePinnedPane();
			await this._updateCitateReadingPane(item);

			let panes = this.getPanes();

			// Unobserve intersection to prevent unwanted rendering.
			// Checking flags in _handleIntersection is not reliable because it's async.
			this._toggleIntersectionObserver(false);

			let collapsed = this._collapsed;

			for (let box of [this._header, ...panes]) {
				box.editable = this.editable;
				box.tabID = this.tabID;
				box.tabType = this.tabType;
				box.item = item;
				box.collectionTreeRow = this.collectionTreeRow;
				// Discard hidden panes
				if (box.hidden && box.discard) {
					box.discard();
				}
				// Execute sync render immediately
				if (!collapsed && !box.hidden && box.render) {
					box.render();
				}
			}

			if (!collapsed) {
				let scrollPaneElem = this.getEnabledPane(this._lastScrollPaneID);
				// If the last scroll pane is not found, try the pinned pane
				if (!scrollPaneElem) {
					scrollPaneElem = this.getEnabledPane(this.pinnedPane);
				}

				let scrollPaneIndex = panes.indexOf(scrollPaneElem);
				
				this._paneParent.style.paddingBottom = '';

				if (scrollPaneIndex > -1) {
					let paneID = scrollPaneElem.dataset.pane;
					await this.scrollToPane(paneID, 'instant');
					this._lastScrollPaneID = '';
				}
				else {
					// Keep the scroll position after reordering
					this._paneParent.scrollTo(0, this._lastScrollTop);
					this._lastScrollTop = 0;
				}

				// Only execute async render for visible panes
				for (let box of panes) {
					if (!box.asyncRender) {
						continue;
					}
					if (scrollPaneIndex > -1 && panes.indexOf(box) < scrollPaneIndex) {
						continue;
					}
					if (!this.isPaneVisible(box.dataset.pane)) {
						continue;
					}
					await waitNoLongerThan(box.asyncRender(), 500);
					// Make sure the layout is updated for next isPaneVisible check
					await waitDOMUpdate();
				}
			}

			if (this.item.id == item.id) {
				this._isRendering = false;
			}

			// Re-enable intersection observer
			this._toggleIntersectionObserver(true);

			if (Zotero.test) {
				resolve();
			}
		}

		renderCustomSections() {
			let { options: targetPanes, updateID } = Zotero.ItemPaneManager.customSectionData;
			if (this._lastUpdateCustomSection == updateID) return;
			this._lastUpdateCustomSection = updateID;

			let currentPaneElements = this.getCustomPanes();
			// Remove
			for (let elem of currentPaneElements) {
				let elemPaneID = elem.dataset.pane;
				if (targetPanes.find(pane => pane.paneID == elemPaneID)) continue;
				this._intersectionOb.unobserve(elem);
				elem.remove();
				this.sidenav.removePane(elemPaneID);
			}
			// Create
			let currentPaneIDs = currentPaneElements.map(elem => elem.dataset.pane);
			for (let section of targetPanes) {
				let { paneID, header, sidenav, bodyXHTML,
					onInit, onDestroy, onItemChange, onRender, onAsyncRender, onToggle,
					sectionButtons } = section;
				if (currentPaneIDs.includes(paneID)) continue;
				let elem = document.createXULElement("item-pane-custom-section");
				elem.dataset.sidenavOptions = JSON.stringify(sidenav || {});
				elem.paneID = paneID;
				elem.bodyXHTML = bodyXHTML;
				elem.registerSectionIcon({ icon: header.icon, darkIcon: header.darkIcon });
				elem.registerHook({ type: "init", callback: onInit });
				elem.registerHook({ type: "destroy", callback: onDestroy });
				elem.registerHook({ type: "itemChange", callback: onItemChange });
				elem.registerHook({ type: "render", callback: onRender });
				elem.registerHook({ type: "asyncRender", callback: onAsyncRender });
				elem.registerHook({ type: "toggle", callback: onToggle });
				if (sectionButtons) {
					for (let buttonOptions of sectionButtons) {
						elem.registerSectionButton(buttonOptions);
					}
				}
				if (this._pendingRender) {
					elem.pendingRender = true;
				}
				this._paneParent.append(elem);
				elem.setL10nID(header.l10nID);
				elem.setL10nArgs(header.l10nArgs);
				this._intersectionOb.observe(elem);
				this.sidenav.addPane(paneID);
				this.sidenav.updatePaneStatus(paneID);
			}
			// Update pending pinned pane
			if (this._pendingPinnedPane && this.getEnabledPane(this._pendingPinnedPane)) {
				this.pinnedPane = this._pendingPinnedPane;
			}

			if (this.sidenav) {
				this.initPaneOrder(this.sidenav.getPersistedOrder());
			}
		}

		renderCustomHead(callback) {
			this._header.renderCustomHead(callback);
		}

		notify = async (action, type, ids, _extraData) => {
			if (type == 'item' && this.item && ['add', 'modify', 'refresh', 'delete', 'trash'].includes(action)) {
				let item = this.item;
				if (this._isCurrentItemOrChildNotification(item, ids)) {
					this._lastScrollTop = this._paneParent.scrollTop;
					await this.render();
				}
			}

			if (action == 'refresh' && this.item) {
				if (type == 'itempane') {
					this.renderCustomSections();
				}
				// Keep the scroll position after refresh
				this._lastScrollTop = this._paneParent.scrollTop;
				await this.render();
			}

			if (action == 'select' && type == 'tab') {
				this._handleTabSelect(ids);
			}
		};

		_isCurrentItemOrChildNotification(item, ids) {
			if (!Array.isArray(ids)) {
				ids = [ids];
			}
			if (ids.includes(item.id)) {
				return true;
			}
			if (!item.isRegularItem?.()) {
				return false;
			}

			let childIDs = item.getAttachments(true).concat(item.getNotes());
			if (ids.some(id => childIDs.includes(id))) {
				return true;
			}

			// Fresh translator imports can notify about a child before the selected parent's
			// cached child list reflects it. Check the notified item's parent directly.
			return ids.some(id => {
				try {
					return Zotero.Items.get(id)?.parentID == item.id;
				}
				catch {
					return false;
				}
			});
		}

		getPane(id) {
			return this._container.querySelector(`:scope .citate-standard-primary-host > [data-pane="${CSS.escape(id)}"], :scope .zotero-view-item > [data-pane="${CSS.escape(id)}"], :scope .citate-stacked-primary-host > [data-pane="${CSS.escape(id)}"]`);
		}

		_applyCitatePaneOrder(item) {
			let order = ['info', 'abstract', 'attachments', 'notes', 'libraries-collections', 'tags', 'related'];
			this.initPaneOrder(order);
		}

		async _updateCitateReadingPane(item) {
			// In a reader tab the tab itself displays the document, so the pane
			// lists the open attachment's annotations instead of a redundant preview
			let readerAttachment = this._getCitateReaderTabAttachment();
			let readingItem = readerAttachment ? null : await this._getCitateReadingItem(item);
			this._readingPane.item = item;
			this._readingPane.tabID = this.tabID;
			this._readingPane.annotationsAttachment = readerAttachment;
			this._readingPane.readingItem = readingItem;
			this._setCitateReadingPanePlacement();
			this._applyCitatePaneOrder(item);
			await waitDOMUpdate();
			if ((readingItem || readerAttachment) && !this._collapsed) {
				await waitNoLongerThan(this._readingPane.asyncRender(), 500);
			}
			this.sidenav?.updatePaneStatus('citate-reading-pane');
		}

		_getCitateReaderTabAttachment() {
			if (this.tabType != 'reader' || !this.tabID || typeof Zotero_Tabs === 'undefined') {
				return null;
			}
			let { tab } = Zotero_Tabs._getTab(this.tabID) || {};
			if (!tab?.data?.itemID) {
				return null;
			}
			let attachment = Zotero.Items.get(tab.data.itemID);
			return (attachment && attachment.isFileAttachment()) ? attachment : null;
		}

		async _getCitateReadingItem(item) {
			if (!item?.isRegularItem() || item.isFeedItem) {
				return null;
			}

			let persisted = await this._getPersistedCitateReadingDocument(item);
			let persistedItem = this._resolveCitateReadingDocument(item, persisted);
			if (persistedItem) {
				return persistedItem;
			}

			let snapshot = (await this._getCitateSnapshotAttachments(item))[0];
			if (snapshot) {
				return snapshot;
			}

			let noteIDs = item.getNotes();
			if (noteIDs.length == 1) {
				let note = Zotero.Items.get(noteIDs[0]);
				if (this._isCitateReadingItemForParent(item, note)) {
					return note;
				}
			}
			return null;
		}

		_resolveCitateReadingDocument(parentItem, data) {
			if (!data?.key || !['note', 'snapshot'].includes(data.type)) {
				return null;
			}
			let item = Zotero.Items.getByLibraryAndKey(parentItem.libraryID, data.key);
			if (!this._isCitateReadingItemForParent(parentItem, item)) {
				return null;
			}
			if (data.type == 'note' && item.isNote()) {
				return item;
			}
			if (data.type == 'snapshot' && item.isSnapshotAttachment()) {
				return item;
			}
			return null;
		}

		_isCitateReadingItemForParent(parentItem, item) {
			return item
				&& !item.deleted
				&& item.parentID == parentItem.id
				&& (item.isNote?.() || item.isSnapshotAttachment?.());
		}

		async _getCitateSnapshotAttachments(item) {
			let attachments = Zotero.Items.get(item.getAttachments(true)) || [];
			if (!Array.isArray(attachments)) {
				attachments = [attachments];
			}
			let snapshots = attachments.filter(attachment => {
				return this._isCitateReadingItemForParent(item, attachment)
					&& attachment.isSnapshotAttachment()
					&& !Zotero.Attachments.isCitateRawHTMLDebugAttachment(attachment);
			});
			let withMetadata = await Promise.all(snapshots.map(async attachment => ({
				attachment,
				semantic: await this._isCitateSemanticSnapshotAttachment(attachment)
			})));
			return withMetadata
				.sort((a, b) => Number(b.semantic) - Number(a.semantic))
				.map(({ attachment }) => attachment);
		}

		async _isCitateSemanticSnapshotAttachment(attachment) {
			try {
				let path = await attachment.getFilePathAsync();
				if (!path) {
					return false;
				}
				let html = await Zotero.File.getContentsAsync(path, attachment.attachmentCharset || 'utf-8', 262144);
				return /<body\b[^>]*\bclass\s*=\s*["'][^"']*\b(citate-semantic-snapshot|westlaw-snapshot)\b/i.test(html);
			}
			catch (e) {
				Zotero.debug(`Unable to inspect Citate snapshot attachment ${attachment.id}: ${e}`, 2);
				return false;
			}
		}

		_getCitateReadingSettingKey(item) {
			return `${item.libraryID}/${item.key}`;
		}

		async _getPersistedCitateReadingDocument(item) {
			let value = await Zotero.DB.valueQueryAsync(
				"SELECT value FROM settings WHERE setting=? AND key=?",
				['citateReadingDocument', this._getCitateReadingSettingKey(item)]
			);
			if (!value) {
				return null;
			}
			try {
				return JSON.parse(value);
			}
			catch (e) {
				Zotero.logError(e);
				return null;
			}
		}

		async _setPersistedCitateReadingDocument(parentItem, readingItem) {
			let value = {
				type: readingItem.isNote() ? 'note' : 'snapshot',
				key: readingItem.key
			};
			await Zotero.DB.queryAsync(
				"REPLACE INTO settings (setting, key, value) VALUES (?, ?, ?)",
				['citateReadingDocument', this._getCitateReadingSettingKey(parentItem), JSON.stringify(value)]
			);
		}

		_handleCitateReadingDocumentSelect = async (event) => {
			event.stopPropagation();
			let parentItem = this.item;
			let readingItem = Zotero.Items.get(event.detail?.itemID);
			if (!this._isCitateReadingItemForParent(parentItem, readingItem)) {
				return;
			}
			await this._setPersistedCitateReadingDocument(parentItem, readingItem);
			// A reader tab's context pane shows annotations, not the preview
			if (this._getCitateReaderTabAttachment()) {
				return;
			}
			this._readingPane.item = parentItem;
			this._readingPane.readingItem = readingItem;
			this._setCitateReadingPanePlacement();
			this._applyCitatePaneOrder(parentItem);
			await this._readingPane._forceRenderAll();
			this.sidenav?.updatePaneStatus('citate-reading-pane');
		};

		_handleCitateReadingPaneEnabledChange = () => {
			if (!this.item) {
				return;
			}
			this._setCitateReadingPanePlacement();
			this._applyCitatePaneOrder(this.item);
			this.sidenav?.updatePaneStatus('citate-reading-pane');
		};

		_isCitateReadingPaneEnabled() {
			return Zotero.Prefs.get('citate.itemReadingPane.enabled') !== false;
		}

		_setCitateReadingPanePlacement() {
			let readerEnabled = this._isCitateReadingPaneEnabled();
			let useSplit = readerEnabled && this._itemPane?.classList.contains('stacked');
			let targetHost = useSplit ? this._stackedPrimaryHost : this._standardPrimaryHost;
			if (this._readingPane) {
				this._readingPane.readerEnabled = readerEnabled;
				this._readingPane.showEmptyState = useSplit && !this._readingPane.readingItem;
			}
			this._container.toggleAttribute('data-citate-stacked-split', useSplit);
			this._paneParent.toggleAttribute('data-citate-stacked-split', useSplit);
			this._itemPane?.toggleAttribute('data-citate-stacked-split', useSplit);
			this._stackedSplitter.hidden = !useSplit;
			this._stackedPrimaryHost.hidden = !useSplit;
			this._standardPrimaryHost.hidden = useSplit;
			this._standardSplitter.hidden = useSplit || this._readingPane.hidden;
			this._standardPrimaryHost.toggleAttribute(
				'data-citate-reading-host-empty',
				!useSplit && this._readingPane.hidden
			);
			this._readingPane.setAttribute('data-citate-reading-primary', '');

			if (this._readingPane?.parentElement === targetHost) {
				return;
			}

			this._minScrollHeight = 0;
			targetHost.append(this._readingPane);
		}

		_handleCitateStandardSplitterMouseDown = (event) => {
			if (event.button !== 0) {
				return;
			}
			event.preventDefault();
			this._draggingCitateStandardSplitter = true;
			this._citateStandardDragItemPane = this.closest('item-pane');
			this._citateStandardDragItemPane?.setAttribute('data-citate-standard-dragging', '');
			document.addEventListener('mousemove', this._handleCitateStandardSplitterMouseMove, true);
			document.addEventListener('mouseup', this._handleCitateStandardSplitterMouseUp, true);
			this._setCitateStandardSplitFromClientY(event.clientY);
		};

		_handleCitateStandardSplitterMouseMove = (event) => {
			if (!this._draggingCitateStandardSplitter) {
				return;
			}
			event.preventDefault();
			this._setCitateStandardSplitFromClientY(event.clientY);
		};

		_handleCitateStandardSplitterMouseUp = () => {
			this._draggingCitateStandardSplitter = false;
			this._citateStandardDragItemPane?.removeAttribute('data-citate-standard-dragging');
			this._citateStandardDragItemPane = null;
			document.removeEventListener('mousemove', this._handleCitateStandardSplitterMouseMove, true);
			document.removeEventListener('mouseup', this._handleCitateStandardSplitterMouseUp, true);
		};

		_handleCitateStandardSplitterKeyDown = (event) => {
			if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
				return;
			}
			event.preventDefault();
			let host = this._getCitateStandardSplitHost();
			let current = parseFloat(host.style.getPropertyValue('--citate-standard-reader-ratio'))
				|| (this._itemPane ? 0.45 : 0.75);
			let next = current;
			if (event.key === 'Home') {
				next = 0.25;
			}
			else if (event.key === 'End') {
				next = 0.75;
			}
			else {
				next += (event.key === 'ArrowUp' ? -0.05 : 0.05);
			}
			this._setCitateStandardSplitRatio(next);
		};

		_setCitateStandardSplitFromClientY(clientY) {
			let mainRect = this._standardPrimaryHost.parentElement.getBoundingClientRect();
			let headerRect = this._header.getBoundingClientRect();
			let top = headerRect.bottom;
			let height = mainRect.bottom - top;
			if (!height) {
				return;
			}
			let ratio = (clientY - top) / height;
			this._setCitateStandardSplitRatio(ratio);
		}

		// In the library the ratio lives on <item-pane>; in a reader tab's context
		// pane it lives on this element, so it's per-tab and never persisted
		_getCitateStandardSplitHost() {
			return this._itemPane || this;
		}

		_setCitateStandardSplitRatio(ratio) {
			ratio = Math.min(0.75, Math.max(0.2, ratio));
			this._getCitateStandardSplitHost().style.setProperty('--citate-standard-reader-ratio', ratio.toFixed(3));
		}

		_handleCitateStackedSplitterMouseDown = (event) => {
			if (event.button !== 0) {
				return;
			}
			event.preventDefault();
			this._draggingCitateStackedSplitter = true;
			this._citateStackedDragItemPane = this.closest('item-pane');
			this._citateStackedDragItemPane?.setAttribute('data-citate-stacked-dragging', '');
			document.addEventListener('mousemove', this._handleCitateStackedSplitterMouseMove, true);
			document.addEventListener('mouseup', this._handleCitateStackedSplitterMouseUp, true);
			this._setCitateStackedSplitFromClientX(event.clientX);
		};

		_handleCitateStackedSplitterMouseMove = (event) => {
			if (!this._draggingCitateStackedSplitter) {
				return;
			}
			event.preventDefault();
			this._setCitateStackedSplitFromClientX(event.clientX);
		};

		_handleCitateStackedSplitterMouseUp = () => {
			this._draggingCitateStackedSplitter = false;
			this._citateStackedDragItemPane?.removeAttribute('data-citate-stacked-dragging');
			this._citateStackedDragItemPane = null;
			document.removeEventListener('mousemove', this._handleCitateStackedSplitterMouseMove, true);
			document.removeEventListener('mouseup', this._handleCitateStackedSplitterMouseUp, true);
		};

		_handleCitateStackedSplitterKeyDown = (event) => {
			if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
				return;
			}
			event.preventDefault();
			let itemPane = this.closest('item-pane');
			let current = parseFloat(itemPane?.style.getPropertyValue('--citate-stacked-left-ratio')) || 0.5;
			let next = current;
			if (event.key === 'Home') {
				next = 0.25;
			}
			else if (event.key === 'End') {
				next = 0.75;
			}
			else {
				next += (event.key === 'ArrowLeft' ? -0.05 : 0.05);
			}
			this._setCitateStackedSplitRatio(next);
		};

		_setCitateStackedSplitFromClientX(clientX) {
			let rect = this._container.getBoundingClientRect();
			if (!rect.width) {
				return;
			}
			let ratio = (clientX - rect.left) / rect.width;
			this._setCitateStackedSplitRatio(ratio);
		}

		_setCitateStackedSplitRatio(ratio) {
			ratio = Math.min(0.75, Math.max(0.25, ratio));
			this._itemPane?.style.setProperty('--citate-stacked-left-ratio', ratio.toFixed(3));
		}

		getEnabledPane(id) {
			return this._container.querySelector(`:scope .citate-standard-primary-host > [data-pane="${CSS.escape(id)}"]:not([hidden]), :scope .zotero-view-item > [data-pane="${CSS.escape(id)}"]:not([hidden]), :scope .citate-stacked-primary-host > [data-pane="${CSS.escape(id)}"]:not([hidden])`);
		}

		getPanes() {
			return Array.from(this._container.querySelectorAll(':scope .citate-standard-primary-host > [data-pane], :scope .zotero-view-item > [data-pane], :scope .citate-stacked-primary-host > [data-pane]'));
		}

		getEnabledPanes() {
			return Array.from(this._container.querySelectorAll(':scope .citate-standard-primary-host > [data-pane]:not([hidden]), :scope .zotero-view-item > [data-pane]:not([hidden]), :scope .citate-stacked-primary-host > [data-pane]:not([hidden])'));
		}

		getVisiblePanes() {
			let panes = this.getPanes();
			let visiblePanes = [];
			for (let paneElem of panes) {
				if (this.isPaneVisible(paneElem.dataset.pane)) {
					visiblePanes.push(paneElem);
				}
				else if (visiblePanes.length > 0) {
					// Early stop at first invisible pane after some visible panes
					break;
				}
			}
			return visiblePanes;
		}

		getCustomPanes() {
			return Array.from(this._paneParent.querySelectorAll(':scope > item-pane-custom-section[data-pane]'));
		}

		isPaneVisible(paneID) {
			let paneElem = this.getEnabledPane(paneID);
			if (!paneElem) return false;
			let paneRect = paneElem.getBoundingClientRect();
			let containerRect = (paneElem.parentElement === this._paneParent
				? this._paneParent
				: paneElem.parentElement).getBoundingClientRect();
			if (paneRect.top >= containerRect.bottom || paneRect.bottom <= containerRect.top) {
				return false;
			}
			return true;
		}

		forceUpdateSideNav() {
			this.getPanes().forEach(elem => this._sidenav.updatePaneStatus(elem.dataset.pane));
		}

		initPaneOrder(order) {
			let panes = this.getPanes().filter(elem => elem.parentElement === this._paneParent);
			let paneIDs = panes.map(elem => elem.dataset.pane);

			// Compare the order of paneIDs with the given order
			let isOrderDifferent = false;
			let lastOrderIdx = -1;
			for (let paneID of paneIDs) {
				let idx = order.indexOf(paneID);
				if (idx == -1) {
					continue;
				}
				if (idx < lastOrderIdx) {
					isOrderDifferent = true;
					break;
				}
				lastOrderIdx = idx;
			}

			if (!isOrderDifferent) {
				return;
			}

			// Rearrange panes according to the given order. Unordered panes will stay at the end
			for (let i = order.length - 1; i >= 0; i--) {
				let paneID = order[i];
				let idx = paneIDs.indexOf(paneID);
				if (idx == -1) {
					continue;
				}
				this._paneParent.prepend(panes[idx]);
			}
		}

		/**
		 * Change the order of panes
		 * @param {string} paneID
		 * @param {number} newIdx
		 * @param {Object} options
		 * @param {boolean} options.render - Whether to rerender panes after reordering
		 */
		async changePaneOrder(paneID, newIdx, options = {}) {
			let panes = this.getPanes().filter(elem => elem.parentElement === this._paneParent);
			let paneIDs = panes.map(elem => elem.dataset.pane);
			let currentIndex = paneIDs.indexOf(paneID);
			if (currentIndex == -1) return;
			if (currentIndex == newIdx || currentIndex == newIdx - 1) return;
			let currentPane = panes[currentIndex];
			if (newIdx < panes.length) {
				this._paneParent.insertBefore(currentPane, panes[newIdx]);
			}
			else {
				this._paneParent.appendChild(currentPane);
			}

			// Rerender panes after reordering
			if (options.render !== false) {
				this._lastScrollTop = this._paneParent.scrollTop;
				await this.render();
			}
		}

		async scrollToPane(paneID, behavior = 'smooth') {
			let panes = this.getEnabledPanes();
			let paneIndex = panes.findIndex(elem => elem.dataset.pane == paneID);
			let pane = panes[paneIndex];
			if (!pane) return null;

			let scrollPromise;

			// If the itemPane is collapsed, just remember which pane needs to be scrolled to
			// when itemPane is expanded.
			if (this._collapsed) {
				this._lastScrollPaneID = paneID;
				return null;
			}

			if (pane.parentElement !== this._paneParent) {
				pane.focus();
				if (pane.asyncRender) {
					await pane.asyncRender();
				}
				return true;
			}

			// If the pane is already at the top, no need to scroll
			if (Math.abs(pane.getBoundingClientRect().top - this._paneParent.getBoundingClientRect().top) < 1) {
				return true;
			}

			// Temporarily disable intersection observer to prevent unwanted rendering
			this._toggleIntersectionObserver(false);

			// The pane should always be at the very top
			// If there isn't enough stuff below it for it to be at the top, we add padding
			// We use a ::before pseudo-element for this so that we don't need to add another level to the DOM
			this._makeSpaceForPane(pane);
			if (behavior == 'smooth') {
				this._disableScrollHandler = true;
				scrollPromise = this._waitForScroll();
				scrollPromise.then(() => this._disableScrollHandler = false);
			}
			else {
				// Wait for the next DOM update to make sure the height is updated before rendering
				scrollPromise = waitDOMUpdate();
			}
			pane.scrollIntoView({ block: 'start', behavior });
			pane.focus();
			await scrollPromise;

			// Check current and following panes for async render
			for (let i = paneIndex; i < panes.length; i++) {
				let nextPane = panes[i];
				// Stop if the pane is not visible anymore
				if (!this.isPaneVisible(nextPane.dataset.pane)) {
					break;
				}
				if (nextPane.asyncRender) {
					await nextPane.asyncRender();
					// Wait for the next DOM update to make sure the layout is updated
					await waitDOMUpdate();
				}
			}

			// Re-enable intersection observer
			this._toggleIntersectionObserver(true);
			return true;
		}
		
		_makeSpaceForPane(pane) {
			let oldMinScrollHeight = this._minScrollHeight;
			let newMinScrollHeight = this._getMinScrollHeightForPane(pane);
			if (newMinScrollHeight > oldMinScrollHeight) {
				this._minScrollHeight = newMinScrollHeight;
			}
		}
		
		_getMinScrollHeightForPane(pane) {
			let paneRect = pane.getBoundingClientRect();
			let containerRect = this._paneParent.getBoundingClientRect();
			// No offsetTop property for XUL elements
			let offsetTop = paneRect.top - containerRect.top + this._paneParent.scrollTop;
			return offsetTop + containerRect.height;
		}

		async _waitForScroll() {
			let scrollPromise = Zotero.Promise.defer();
			let lastScrollTop = this._paneParent.scrollTop;
			const checkScrollStart = () => {
				// If the scrollTop is not changed, wait for scroll to happen
				if (lastScrollTop === this._paneParent.scrollTop) {
					requestAnimationFrame(checkScrollStart);
				}
				// Wait for scroll to end
				else {
					requestAnimationFrame(checkScrollEnd);
				}
			};
			const checkScrollEnd = async () => {
				// Wait for 3 frames to make sure not further scrolls
				await waitFrames(3);
				if (lastScrollTop === this._paneParent.scrollTop) {
					scrollPromise.resolve();
				}
				else {
					lastScrollTop = this._paneParent.scrollTop;
					requestAnimationFrame(checkScrollEnd);
				}
			};
			checkScrollStart();
			// Abort after 3 seconds, which should be enough
			return Promise.race([
				scrollPromise.promise,
				Zotero.Promise.delay(3000)
			]);
		}

		async blurOpenField() {
			let panes = [this._header, ...this.getPanes()];
			for (let pane of panes) {
				if (pane.blurOpenField && pane.contains(document.activeElement)) {
					await pane.blurOpenField();
					break;
				}
			}
			this._paneParent.focus();
		}

		_initIntersectionObserver() {
			if (this._intersectionOb) {
				this._intersectionOb.disconnect();
			}
			this._intersectionOb = new IntersectionObserver(this._handleIntersection);
			this._toggleIntersectionObserver(true);
		}

		_toggleIntersectionObserver(enabled) {
			let panes = this.getPanes();
			if (enabled) {
				panes.forEach(elem => this._intersectionOb.observe(elem));
			}
			else {
				panes.forEach(elem => this._intersectionOb.unobserve(elem));
			}
		}

		_handleContainerScroll = () => {
			// Don't scroll hidden pane
			if (this.hidden || this._disableScrollHandler) return;

			let minHeight = this._minScrollHeight;
			if (minHeight) {
				let newMinScrollHeight = this._paneParent.scrollTop + this._paneParent.clientHeight;
				// Ignore overscroll (which generates scroll events on Windows 11, unlike on macOS)
				// and don't shrink below the pinned pane's min scroll height
				if (newMinScrollHeight > this._paneParent.scrollHeight
						|| this.getEnabledPane(this.pinnedPane) && newMinScrollHeight < this._pinnedPaneMinScrollHeight) {
					return;
				}
				this._minScrollHeight = newMinScrollHeight;
			}
		};

		// Keyboard navigation within the itemPane. Also handles contextPane keyboard nav
		_handleKeydown = (event) => {
			let stopEvent = () => {
				event.preventDefault();
				event.stopPropagation();
			};
			let isLibraryTab = Zotero_Tabs.selectedIndex == 0;

			// Tab from the scrollable area focuses the pinned pane if it exists
			if (event.target.classList.contains("zotero-view-item") && event.key == "Tab" && !event.shiftKey && this.pinnedPane) {
				let pane = this.getPane(this.pinnedPane);
				pane.firstChild._head.focus();
				stopEvent();
				return;
			}
			// On Escape/Enter on editable-text, return focus to the item tree or reader
			if (event.key == "Escape" || (event.key == "Enter" && event.target.classList.contains('input'))) {
				if (isLibraryTab) {
					document.querySelector('#zotero-items-tree .virtualized-table').focus();
				}
				else {
					let reader = Zotero.Reader.getByTabID(Zotero_Tabs.selectedID);
					if (reader) {
						reader.focus();
					}
				}
			}
		};

		_handlePaneStatus = (muts) => {
			for (let mut of muts) {
				let paneID = mut.target.dataset.pane;
				if (paneID) {
					this.sidenav.updatePaneStatus(paneID);
				}
			}
		};

		/**
		 * This function handles the intersection of panes with the viewport.
		 * It triggers rendering and discarding of panes based on their visibility.
		 * Panes are not rendered until they become visible in the viewport.
		 * This approach prevents unnecessary rendering of all panes at once when switching items,
		 * which can lead to slow performance and excessive battery usage,
		 * especially for slow panes, e.g. attachment preview.
		 * @param {IntersectionObserverEntry[]} entries
		 * @returns {Promise<void>}
		 */
		_handleIntersection = async (entries) => {
			if (this._isRendering) return;
			let needsRefresh = [];
			let needsDiscard = [];
			entries.forEach((entry) => {
				let targetPaneElem = entry.target;
				if (entry.isIntersecting
						&& (targetPaneElem.render || targetPaneElem.asyncRender)) {
					needsRefresh.push(targetPaneElem);
				}
				else if (targetPaneElem.discard) {
					needsDiscard.push(targetPaneElem);
				}
			});
			let needsCheckVisibility = false;
			// Sidenav is in smooth scrolling mode
			if (this._disableScrollHandler) {
				// Wait for scroll to finish
				await this._waitForScroll();
				needsCheckVisibility = true;
			}
			if (needsRefresh.length > 0) {
				needsRefresh.forEach(async (paneElem) => {
					if (needsCheckVisibility && !this.isPaneVisible(paneElem.dataset.pane)) {
						return;
					}
					if (paneElem.render) paneElem.render();
					if (paneElem.asyncRender) await paneElem.asyncRender();
				});
			}
			if (needsDiscard.length > 0) {
				needsDiscard.forEach((paneElem) => {
					if (needsCheckVisibility && this.isPaneVisible(paneElem.dataset.pane)) {
						return;
					}
					if (paneElem.discard) paneElem.discard();
				});
			}
		};

		_handleTabSelect(tabIDs) {
			if (!this.tabID || typeof Zotero_Tabs === 'undefined') {
				return;
			}
			let isTabSelected = tabIDs.includes(this.tabID);
			this.skipRender = !isTabSelected;
			if (isTabSelected && this._pendingRender) {
				this.render();
			}
		}

		_savePinnedPane() {
			if (this.tabType !== 'library') {
				return;
			}
			let pinnedPane = this.pinnedPane;
			if (pinnedPane) {
				Zotero.Prefs.set('pinnedPane', pinnedPane);
			}
			else {
				Zotero.Prefs.clear('pinnedPane');
			}
		}

		_restorePinnedPane() {
			if (this.tabType !== 'library') {
				return;
			}
			let pinnedPane = Zotero.Prefs.get('pinnedPane') || '';
			if (this.pinnedPane !== pinnedPane) {
				this.pinnedPane = pinnedPane;
			}
		}
	}

	customElements.define("item-details", ItemDetails);
}
