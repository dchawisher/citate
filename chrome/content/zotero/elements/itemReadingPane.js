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
			<attachment-preview class="citate-reading-preview" tabindex="0" data-l10n-id="attachment-preview"/>
			<html:div class="citate-reading-annotations" hidden="true"/>
			<html:div class="citate-reading-empty" data-l10n-id="attachment-preview-placeholder" hidden="true"/>
		`);

		init() {
			this._preview = this.querySelector('attachment-preview');
			this._annotationsList = this.querySelector('.citate-reading-annotations');
			this._empty = this.querySelector('.citate-reading-empty');
			this._annotationsList.addEventListener('click', this._handleAnnotationClick);
			this._annotationsList.addEventListener('keydown', this._handleAnnotationKeyDown);
			this._notifierID = Zotero.Notifier.registerObserver(this, ['item'], 'itemReadingPane');
			this._annotationItems = this._annotationItems || [];
			this._syncVisibility();
		}

		destroy() {
			Zotero.Notifier.unregisterObserver(this._notifierID);
			this._preview?._clearPendingTasks();
			this._preview?.discard?.();
		}

		get readingItem() {
			return this._readingItem;
		}

		set readingItem(item) {
			this._readingItem = this._isSupportedReadingItem(item) ? item : null;
			// Revert an expanded condensed preview on any navigation away from
			// its item, even when this pane stays hidden or unrendered because
			// the new selection has nothing to display
			this.collapseSnapshotPreview(this._readingItem?.id ?? null);
			this._syncVisibility();
			if (!this._readingItem) {
				if (this._preview) {
					this._preview.item = null;
				}
				return;
			}
		}

		/**
		 * In a reader tab's context pane the tab itself displays the document,
		 * so instead of embedding a redundant preview the pane lists the open
		 * attachment's annotations. Clicking one navigates the reader to it.
		 */
		get annotationsAttachment() {
			return this._annotationsAttachment;
		}

		set annotationsAttachment(attachment) {
			this._annotationsAttachment = (attachment instanceof Zotero.Item && attachment.isFileAttachment())
				? attachment
				: null;
			this._annotationItems = this._getSortedAnnotations();
			if (this._annotationsAttachment && this._preview) {
				this._preview.item = null;
			}
			this._syncVisibility();
		}

		/**
		 * Revert the preview's condensed snapshot from its expanded state
		 * unless it is displaying the given item
		 * @param {?number} exceptItemID
		 */
		collapseSnapshotPreview(exceptItemID = null) {
			this._preview?.collapseSnapshotPreview?.(exceptItemID);
		}

		get showEmptyState() {
			return this._showEmptyState;
		}

		set showEmptyState(show) {
			this._showEmptyState = !!show;
			this._syncVisibility();
		}

		get readerEnabled() {
			return this._readerEnabled !== false;
		}

		set readerEnabled(enabled) {
			this._readerEnabled = enabled !== false;
			this._syncVisibility();
		}

		get _renderDependencies() {
			return super._renderDependencies.concat(
				this._readingItem?.id || null,
				// Notes are edited in place, so content freshness must be part of
				// the render identity, not just the item id
				this._readingItem?.dateModified || null,
				this._annotationsAttachment?.id || null
			);
		}

		render() {}

		async asyncRender() {
			if (this.hidden) {
				return;
			}
			if (this._annotationsAttachment) {
				await this._renderAnnotations();
				return;
			}
			if (!this._readingItem) {
				return;
			}
			this._preview ||= this.querySelector('attachment-preview');
			if (!await this._waitForPreviewReady()) {
				return;
			}
			this._preview.item = this._readingItem;
			this._preview.disableResize = false;
			if (this._isAlreadyRendered('async')
					&& this._preview.hasPreview
					&& this._preview.item?.id === this._readingItem.id) {
				this._preview.keepAlive();
				return;
			}
			await this._preview.render();
		}

		async _waitForPreviewReady() {
			for (let i = 0; i < 20; i++) {
				if (this._preview?.initialized && this._preview.clientWidth && this._preview.clientHeight) {
					return true;
				}
				await new Promise(resolve => requestAnimationFrame(resolve));
			}
			return !!(this._preview?.initialized && this._preview.clientWidth && this._preview.clientHeight);
		}

		discard() {
			if (!this._preview || this._readingItem) {
				return;
			}
			this._preview.deferredDiscard(60000);
		}

		notify(event, _type, ids) {
			if (!this._annotationsAttachment || !this._annotationsList) {
				return;
			}
			this._annotationItems = this._getSortedAnnotations();
			if (['add', 'modify'].includes(event)) {
				for (let annotation of this._annotationItems.filter(a => ids.includes(a.id))) {
					let row = this._annotationsList.querySelector(`annotation-row[annotation-id="${annotation.id}"]`);
					if (row) {
						row.render();
					}
					else {
						this._addAnnotationRow(annotation);
					}
				}
			}
			this._syncAnnotationRowOrder();
			this._syncVisibility();
		}

		/**
		 * Reconcile DOM row order with the sorted annotation list, so sortIndex
		 * changes (e.g. the reader repairing imported Westlaw annotations on
		 * load) reorder the visible list immediately. Also drops rows for
		 * annotations that no longer exist (deleted or trashed).
		 */
		_syncAnnotationRowOrder() {
			let desiredRows = [];
			let seen = new Set();
			for (let annotation of this._annotationItems) {
				let row = this._annotationsList.querySelector(`annotation-row[annotation-id="${annotation.id}"]`);
				if (row) {
					desiredRows.push(row);
					seen.add(row);
				}
			}
			for (let row of [...this._annotationsList.children]) {
				if (!seen.has(row)) {
					row.remove();
				}
			}
			let currentRows = [...this._annotationsList.children];
			if (desiredRows.every((row, i) => row === currentRows[i])) {
				return;
			}
			this._annotationsList.append(...desiredRows);
		}

		async _renderAnnotations() {
			this._annotationsList ||= this.querySelector('.citate-reading-annotations');
			if (!this._annotationsList) {
				return;
			}
			if (this._isAlreadyRendered('async')) {
				// No full rebuild needed, but keep the order current in case a
				// sortIndex update was missed (e.g. while the tab was hidden)
				this._annotationItems = this._getSortedAnnotations();
				this._syncAnnotationRowOrder();
				this._syncVisibility();
				return;
			}
			this._annotationItems = this._getSortedAnnotations();
			this._annotationsList.replaceChildren();
			let imageAnnotationRendered = false;
			for (let annotation of this._annotationItems) {
				if (!imageAnnotationRendered
						&& ['image', 'ink'].includes(annotation.annotationType)
						&& !await Zotero.Annotations.hasCacheImage(annotation)) {
					try {
						await Zotero.PDFWorker.renderAttachmentAnnotations(annotation.parentID);
						imageAnnotationRendered = true;
					}
					catch (e) {
						Zotero.logError(e);
					}
				}
				this._addAnnotationRow(annotation);
			}
			this._syncVisibility();
		}

		// Document order: annotationSortIndex encodes position in the page
		_getSortedAnnotations() {
			if (!this._annotationsAttachment) {
				return [];
			}
			return this._annotationsAttachment.getAnnotations().sort((a, b) => {
				let x = a.annotationSortIndex || '';
				let y = b.annotationSortIndex || '';
				return x < y ? -1 : (x > y ? 1 : 0);
			});
		}

		_addAnnotationRow(annotation) {
			let row = document.createXULElement('annotation-row');
			row.annotation = annotation;
			let index = this._annotationItems.findIndex(item => item.id == annotation.id);
			if (index < 0 || index >= this._annotationsList.children.length) {
				this._annotationsList.append(row);
			}
			else {
				this._annotationsList.insertBefore(row, this._annotationsList.children[index]);
			}
			return row;
		}

		_handleAnnotationClick = (event) => {
			let row = event.target.closest('annotation-row');
			if (row?.annotation) {
				this._navigateToAnnotation(row.annotation);
			}
		};

		_handleAnnotationKeyDown = (event) => {
			if (['Enter', ' '].includes(event.key)) {
				let row = event.target.closest('annotation-row');
				if (row?.annotation) {
					event.preventDefault();
					this._navigateToAnnotation(row.annotation);
				}
				return;
			}
			if (!['ArrowUp', 'ArrowDown'].includes(event.key)) {
				return;
			}
			let currentRow = event.target.closest('annotation-row');
			if (!currentRow) {
				return;
			}
			let rows = [...this._annotationsList.querySelectorAll('annotation-row')];
			let nextIndex = rows.indexOf(currentRow) + (event.key == 'ArrowDown' ? 1 : -1);
			if (nextIndex >= 0 && nextIndex < rows.length) {
				rows[nextIndex].focus();
				event.preventDefault();
			}
		};

		_navigateToAnnotation(annotation) {
			let reader = Zotero.Reader.getByTabID(this.tabID);
			if (reader) {
				reader.navigate({ annotationID: annotation.key });
			}
		}

		_isSupportedReadingItem(item) {
			return item
				&& !item.deleted
				&& (item.isNote?.() || item.isSnapshotAttachment?.() || item.isPDFAttachment?.());
		}

		_syncVisibility() {
			let enabled = this._readerEnabled !== false;
			let annotationsMode = !!this._annotationsAttachment;
			let hasAnnotations = !!this._annotationItems?.length;
			this.hidden = !enabled || (!annotationsMode && !this._readingItem && !this._showEmptyState);
			if (this._preview) {
				this._preview.hidden = !enabled || annotationsMode || !this._readingItem;
			}
			if (this._annotationsList) {
				this._annotationsList.hidden = !enabled || !annotationsMode || !hasAnnotations;
			}
			if (this._empty) {
				if (annotationsMode) {
					this._empty.hidden = !enabled || hasAnnotations;
					document.l10n.setAttributes(this._empty, 'citate-context-annotations-empty');
				}
				else {
					this._empty.hidden = !enabled || !!this._readingItem || !this._showEmptyState;
					document.l10n.setAttributes(this._empty, 'attachment-preview-placeholder');
				}
			}
		}
	}

	customElements.define('item-reading-pane', ItemReadingPane);
}
