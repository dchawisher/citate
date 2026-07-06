"use strict";

{
	let lazy = {};
	ChromeUtils.defineESModuleGetters(lazy, {
		NO_AUTO_MERGE_TAG: "chrome://zotero/content/citateAutoMerge.mjs",
	});

	class RecentlyMergedPane extends XULElementBase {
		content = MozXULElement.parseXULToFragment(`
			<groupbox id="citate-recently-merged-main">
				<description data-l10n-id="recently-merged-sources-label"/>
				<richlistbox id="citate-recently-merged-sources" rows="0"/>
				<hbox id="citate-recently-merged-buttons" pack="start">
					<button id="citate-recently-merged-restore" data-l10n-id="recently-merged-restore-button"/>
					<button id="citate-recently-merged-repick" data-l10n-id="recently-merged-repick-button"/>
				</hbox>
				<checkbox id="citate-recently-merged-protect" data-l10n-id="recently-merged-protect-checkbox" native="true"/>
			</groupbox>
			<vbox id="citate-recently-merged-merge-container" hidden="true" flex="1">
				<hbox pack="start">
					<button id="citate-recently-merged-repick-cancel" data-l10n-id="recently-merged-repick-cancel-button"/>
				</hbox>
				<duplicates-merge-pane id="citate-recently-merged-merge-pane" flex="1"/>
			</vbox>
		`);

		init() {
			this._item = null;
			this._sources = [];

			this.querySelector('#citate-recently-merged-sources').addEventListener(
				'select', () => this._updateButtons());
			this.querySelector('#citate-recently-merged-restore').addEventListener(
				'command', () => this.restoreSelectedSource());
			this.querySelector('#citate-recently-merged-repick').addEventListener(
				'command', () => this.openFieldPicker());
			this.querySelector('#citate-recently-merged-repick-cancel').addEventListener(
				'command', () => this.closeFieldPicker());
			this.querySelector('#citate-recently-merged-protect').addEventListener(
				'command', event => this.setProtected(event.target.checked));

			this._notifierID = Zotero.Notifier.registerObserver(this, ['item'], 'recentlyMergedPane');
		}

		destroy() {
			Zotero.Notifier.unregisterObserver(this._notifierID);
		}

		notify(action, type, ids) {
			if (!this._item || this.hidden) {
				return;
			}
			// Re-render when the master or one of its sources changes
			// (e.g. a source was restored or re-merged)
			let relevantIDs = [this._item.id, ...this._sources.map(source => source.id)];
			if (ids.some(id => relevantIDs.includes(id))) {
				this.setItem(this._item);
			}
		}

		async setItem(item) {
			this._item = item;
			this.closeFieldPicker();

			this._sources = await Zotero.Items.getMergedSourceItems(item);

			let list = this.querySelector('#citate-recently-merged-sources');
			list.innerHTML = '';
			for (let source of this._sources) {
				let date = Zotero.Date.sqlToDate(source.dateModified, true);
				list.appendItem(
					`${source.getDisplayTitle()} — ${date.toLocaleString()}`
				);
			}
			list.setAttribute('rows', this._sources.length);
			if (this._sources.length) {
				list.selectedIndex = 0;
			}

			this.querySelector('#citate-recently-merged-protect').checked
				= this._item.hasTag(lazy.NO_AUTO_MERGE_TAG);

			this._updateButtons();
			return true;
		}

		get _selectedSource() {
			let index = this.querySelector('#citate-recently-merged-sources').selectedIndex;
			return index >= 0 ? this._sources[index] : null;
		}

		_updateButtons() {
			let source = this._selectedSource;
			this.querySelector('#citate-recently-merged-restore').disabled = !source;
			// The field picker reuses the duplicates merge pane, which requires
			// matching item types
			this.querySelector('#citate-recently-merged-repick').disabled
				= !source || source.itemTypeID != this._item.itemTypeID;
		}

		async restoreSelectedSource() {
			let source = this._selectedSource;
			if (!source) {
				return;
			}
			// Restoring removes the merge-tracking relation via the item save
			// path, which also drops the master from the Recently Merged view
			// once its last source is restored
			source.deleted = false;
			await source.saveTx();
		}

		openFieldPicker() {
			let source = this._selectedSource;
			if (!source) {
				return;
			}
			let mergePane = this.querySelector('#citate-recently-merged-merge-pane');
			if (!mergePane.setItems([this._item, source])) {
				return;
			}
			this.querySelector('#citate-recently-merged-main').hidden = true;
			this.querySelector('#citate-recently-merged-merge-container').hidden = false;
		}

		closeFieldPicker() {
			this.querySelector('#citate-recently-merged-main').hidden = false;
			this.querySelector('#citate-recently-merged-merge-container').hidden = true;
		}

		async setProtected(protect) {
			if (protect) {
				this._item.addTag(lazy.NO_AUTO_MERGE_TAG);
			}
			else {
				this._item.removeTag(lazy.NO_AUTO_MERGE_TAG);
			}
			await this._item.saveTx();
		}
	}
	customElements.define("recently-merged-pane", RecentlyMergedPane);
}
