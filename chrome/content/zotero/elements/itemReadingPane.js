/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 Corporation for Digital Scholarship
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

"use strict";

{
	class ItemReadingPane extends ItemPaneSectionElementBase {
		content = MozXULElement.parseXULToFragment(`
			<attachment-preview class="juris-lit-reading-preview" tabindex="0" data-l10n-id="attachment-preview"/>
		`);

		init() {
			this._preview = this.querySelector('attachment-preview');
			this.hidden = !this._readingItem;
		}

		destroy() {
			this._preview?._clearPendingTasks();
			this._preview?.discard?.();
		}

		get readingItem() {
			return this._readingItem;
		}

		set readingItem(item) {
			this._readingItem = this._isSupportedReadingItem(item) ? item : null;
			this.hidden = !this._readingItem;
			if (!this._readingItem) {
				if (this._preview) {
					this._preview.item = null;
				}
				return;
			}
		}

		get _renderDependencies() {
			return super._renderDependencies.concat(this._readingItem?.id || null);
		}

		render() {}

		async asyncRender() {
			if (!this._readingItem || this.hidden) {
				return;
			}
			this._preview ||= this.querySelector('attachment-preview');
			if (this._isAlreadyRendered('async')) {
				this._preview.keepAlive();
				return;
			}
			this._preview.item = this._readingItem;
			await this._preview.render();
		}

		discard() {
			if (!this._preview || this._readingItem) {
				return;
			}
			this._preview.deferredDiscard(60000);
		}

		_isSupportedReadingItem(item) {
			return item
				&& !item.deleted
				&& (item.isNote?.() || item.isSnapshotAttachment?.());
		}
	}

	customElements.define('item-reading-pane', ItemReadingPane);
}
