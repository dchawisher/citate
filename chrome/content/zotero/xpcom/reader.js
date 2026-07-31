/*
    ***** BEGIN LICENSE BLOCK *****
    
    Copyright © 2021 Corporation for Digital Scholarship
                     Vienna, Virginia, USA
                     http://digitalscholar.org/
    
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

var { FilePicker } = ChromeUtils.importESModule('chrome://zotero/content/modules/filePicker.mjs');

const { BlockingObserver } = ChromeUtils.importESModule("chrome://zotero/content/BlockingObserver.mjs");

const { CitateSemanticSnapshot } = ChromeUtils.importESModule("chrome://zotero/content/citateSemanticSnapshot.mjs");

// `body:is(...)` selector matching current and legacy semantic snapshot body markers
const SEMANTIC_BODY = CitateSemanticSnapshot.BODY_SELECTOR;
// Blocks carrying one of these attributes stay visible in condensed previews
const CONDENSED_HEAD_SELECTOR = '[data-citate-condensed-head], [data-juris-lit-condensed-head]';
const NEVER_COLLAPSE_SELECTOR = '[data-citate-never-collapse], [data-juris-lit-never-collapse]';
const SNAPSHOT_PREVIEW_CSS_ID = 'citate-reader-preview-css';
const SEMANTIC_SNAPSHOT_SOURCE_CACHE_LIMIT = 15;
const SEMANTIC_SNAPSHOT_DETECTION_BYTES = 64 * 1024;

const ZipReader = Components.Constructor(
	"@mozilla.org/libjar/zip-reader;1",
	"nsIZipReader",
	"open"
);

var { InlineSpellChecker } = ChromeUtils.importESModule("resource://gre/modules/InlineSpellChecker.sys.mjs");

// https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Errors/Invalid_array_length
const ARRAYBUFFER_MAX_LENGTH = Services.appinfo.is64Bit
	? Math.pow(2, 33)
	: Math.pow(2, 32) - 1;

const READ_ALOUD_ENABLED_VOICES_PATH = PathUtils.join(Zotero.Profile.dir, 'readAloudEnabledVoices.json');
const READ_ALOUD_VOICE_DEFAULTS_PATH = PathUtils.join(Zotero.Profile.dir, 'readAloudVoiceDefaults.json');

// The Fluent strings passed to every reader instance are identical for a given
// locale list, so read them from disk only once per locale configuration
var _ftlCache = null;
var _semanticSnapshotSourceCache = new Map();
function getReaderFTL() {
	// Reverse app locales so primary overrides fallbacks
	let locales = Services.locale.appLocalesAsBCP47.reverse();
	let cacheKey = locales.join(',');
	if (_ftlCache && _ftlCache.key === cacheKey) {
		return _ftlCache.ftl;
	}
	let ftlURLs = locales.flatMap(locale => [
		`resource://app/localization/${locale}/branding/brand.ftl`,
		`resource://app/localization/${locale}/zotero.ftl`,
		`resource://app/localization/${locale}/reader.ftl`,
	]);
	let ftl = [];
	for (let ftlURL of ftlURLs) {
		try {
			ftl.push(Zotero.File.getContentsFromURL(ftlURL));
		}
		catch {
			// Ignore
		}
	}
	_ftlCache = { key: cacheKey, ftl };
	return ftl;
}

class ReaderInstance {
	constructor(options) {
		this.stateFileName = '.zotero-reader-state';
		this.annotationItemIDs = [];
		this._item = options.item;
		this._instanceID = Zotero.Utilities.randomString();
		this._window = null;
		this._iframeWindow = null;
		this._title = '';
		this._isReaderInitialized = false;
		this._showContextPaneToggle = false;
		this._initPromise = new Promise((resolve, reject) => {
			this._resolveInitPromise = resolve;
			this._rejectInitPromise = reject;
		});
		this._pendingWriteStateTimeout = null;
		this._pendingWriteStateFunction = null;

		this._type = this._item.isNote?.() ? 'snapshot' : this._item.attachmentReaderType;
		if (!this._type) {
			throw new Error('Unsupported attachment type');
		}

		return new Proxy(this, {
			get(target, prop) {
				if (target[prop] === undefined
					&& target._internalReader
					&& target._internalReader[prop] !== undefined) {
					if (typeof target._internalReader[prop] === 'function') {
						return function (...args) {
							return target._internalReader[prop](...args);
						};
					}
					return target._internalReader[prop];
				}
				return target[prop];
			},
			set(originalTarget, prop, value) {
				let target = originalTarget;
				if (!originalTarget.hasOwnProperty(prop)
					&& originalTarget._internalReader
					&& target._internalReader[prop] !== undefined) {
					target = originalTarget._internalReader;
				}
				target[prop] = value;
				return true;
			}
		});
	}

	get type() {
		return this._type;
	}

	async focus() {
		await this._waitForReader();
		this._iframeWindow.focus();
		this._internalReader?.focus();
	}

	getSecondViewState() {
		let state = this._iframeWindow?.wrappedJSObject?.getSecondViewState?.();
		return state ? JSON.parse(JSON.stringify(state)) : undefined;
	}

	async migrateMendeleyColors(libraryID, annotations) {
		let colorMap = new Map();
		colorMap.set('#fff5ad', '#ffd400');
		colorMap.set('#ffb5b6', '#ff6666');
		colorMap.set('#bae2ff', '#2ea8e5');
		colorMap.set('#d3c2ff', '#a28ae5');
		colorMap.set('#dcffb0', '#5fb236');
		let updatedAnnotations = [];
		for (let annotation of annotations) {
			let color = colorMap.get(annotation.color);
			if (color) {
				annotation.color = color;
				updatedAnnotations.push(annotation);
			}
		}
		if (!updatedAnnotations.length) {
			return false;
		}
		Zotero.debug('Migrating Mendeley colors');
		let notifierQueue = new Zotero.Notifier.Queue();
		try {
			for (let annotation of updatedAnnotations) {
				let { id: key, color } = annotation;
				let item = Zotero.Items.getByLibraryAndKey(libraryID, key);
				if (item && item.isEditable()) {
					item.annotationColor = color;
					await item.saveTx({ skipDateModifiedUpdate: true, notifierQueue });
				}
			}
		}
		finally {
			await Zotero.Notifier.commit(notifierQueue);
		}
		return true;
	}

	displayError(error) {
		if (this._internalReader) {
			let errorMessage = `${Zotero.getString('general.error')}: '${error.message}'`;
			this._internalReader.setErrorMessage(errorMessage);
		}
	}

	async _open({ state, location, secondViewState, preview }) {
		// Set `ReaderTab` title as fast as possible
		this.updateTitle();
		let openTiming = { start: Date.now() };

		// Run the independent data loads concurrently while the reader iframe loads
		let syncedSettingsPromise = Zotero.SyncedSettings.loadAll(Zotero.Libraries.userLibraryID);
		let dataPromise = this._getData();
		let annotationsPromise = (async () => {
			let annotationItems = this._item.isNote?.() ? [] : this._item.getAnnotations();
			let annotations = (await Promise.all(annotationItems.map(x => this._getAnnotation(x)))).filter(x => x);
			// TODO: Remove after some time
			// Migrate Mendeley colors to Zotero PDF reader colors
			let migrated = await this.migrateMendeleyColors(this._item.libraryID, annotations);
			if (migrated) {
				annotationItems = this._item.isNote?.() ? [] : this._item.getAnnotations();
				annotations = (await Promise.all(annotationItems.map(x => this._getAnnotation(x)))).filter(x => x);
			}
			return { annotationItems, annotations };
		})();
		// _getState() reads synced settings, so it has to wait for loadAll()
		let statePromise = state
			? Promise.resolve(state)
			: syncedSettingsPromise.then(() => this._getState());
		let enableReadAloud = Zotero.Prefs.get('reader.enableReadAloud');
		let readAloudEnabledVoicesPromise = enableReadAloud
			? this._getReadAloudEnabledVoices()
			: Promise.resolve({});

		let data = await dataPromise;
		if (openTiming) {
			openTiming.data = Date.now();
		}
		let { annotationItems, annotations } = await annotationsPromise;
		if (openTiming) {
			openTiming.annotations = Date.now();
		}

		this.annotationItemIDs = annotationItems.map(x => x.id);
		state = await statePromise;
		let readAloudEnabledVoices = await readAloudEnabledVoicesPromise;
		await syncedSettingsPromise;

		await this._waitForReader();

		this._iframeWindow.addEventListener('customEvent', (event) => {
			let data = event.detail.wrappedJSObject;
			let append = data.append;
			data.append = (...args) => {
				append(...Components.utils.cloneInto(args, this._iframeWindow, { wrapReflectors: true, cloneFunctions: true }));
			};
			data.reader = this;
			Zotero.Reader._dispatchEvent(data);
		});

		this._blockingObserver = new BlockingObserver({
			shouldBlock(uri) {
				return uri.scheme === 'http' || uri.scheme === 'https';
			}
		});
		try {
			this._blockingObserver.register(this._iframe);
		}
		catch {
			// Reader was closed before it could be initialized
			// No need to log this
			this._blockingObserver = null;
		}

		// Prepare Fluent data
		let ftl = getReaderFTL();
		if (openTiming) {
			openTiming.setup = Date.now();
		}

		this._internalReader = this._iframeWindow.wrappedJSObject.createReader(Components.utils.cloneInto({
			type: this._type,
			data,
			annotations,
			primaryViewState: state,
			secondaryViewState: secondViewState,
			location,
			readOnly: this._isReadOnly(),
			preview,
			authorName: this._item.library.libraryType === 'group' ? Zotero.Users.getCurrentName() : '',
			showContextPaneToggle: this._showContextPaneToggle,
			sidebarWidth: this._sidebarWidth,
			sidebarOpen: this._sidebarOpen,
			bottomPlaceholderHeight: this._bottomPlaceholderHeight,
			contextPaneOpen: this._contextPaneOpen,
			rtl: Zotero.rtl,
			fontSize: Zotero.Prefs.get('fontSize'),
			ftl,
			showAnnotations: true,
			textSelectionAnnotationMode: Zotero.Prefs.get('reader.textSelectionAnnotationMode'),
			customThemes: Zotero.SyncedSettings.get(Zotero.Libraries.userLibraryID, 'readerCustomThemes') ?? [],
			lightTheme: Zotero.Prefs.get('reader.lightTheme'),
			darkTheme: Zotero.Prefs.get('reader.darkTheme'),
			fontFamily: Zotero.Prefs.get('reader.ebookFontFamily'),
			hyphenate: Zotero.Prefs.get('reader.ebookHyphenate'),
			autoDisableNoteTool: Zotero.Prefs.get('reader.autoDisableTool.note'),
			autoDisableTextTool: Zotero.Prefs.get('reader.autoDisableTool.text'),
			autoDisableImageTool: Zotero.Prefs.get('reader.autoDisableTool.image'),
			sidebarView: Zotero.Prefs.get('reader.lastSidebarTab'),
			enableReadAloud,
			readAloudVoices: enableReadAloud ? this._getReadAloudVoices() : {},
			readAloudEnabledVoices: readAloudEnabledVoices,
			readAloudRemoteInterface: enableReadAloud
				? this._getReadAloudRemoteInterface(this._iframeWindow)
				: null,
			loggedIn: Zotero.Sync.Runner.enabled,
			onOpenContextMenu: () => {
				// Functions can only be passed over wrappedJSObject (we call back onClick for context menu items)
				return this._openContextMenu(this._iframeWindow.wrappedJSObject.contextMenuParams);
			},
			onAddToNote: (annotations) => {
				this._addToNote(annotations);
			},
			onSaveAnnotations: async (annotations, callback) => {
				// Reader iframe will wait for this function to finish to make sure there
				// aren't simultaneous transaction waiting to modify the same annotation item.
				// Although simultaneous changes are still possible from different reader instances,
				// but unlikely to be a problem.
				// It's best to test that by running the code below in Run JavaScript tool:
				// await Zotero.DB.executeTransaction(async function () {
				//     await Zotero.Promise.delay(15000);
				// });
				let attachment = Zotero.Items.get(this.itemID);
				let notifierQueue = new Zotero.Notifier.Queue();
				try {
					for (let annotation of annotations) {
						annotation.key = annotation.id;
						// Label new snapshot annotations with the page or footnote
						// number indicator governing the annotated passage. Only
						// fill empty labels so a user-entered label survives edits.
						if (this._type === 'snapshot' && !annotation.pageLabel) {
							let pageLabel = this._getSemanticSnapshotAnnotationPageLabel(annotation.position);
							if (pageLabel) {
								annotation.pageLabel = pageLabel;
							}
						}
						let saveOptions = {
							notifierQueue,
							notifierData: {
								instanceID: this._instanceID
							}
						};

						if (annotation.onlyTextOrComment) {
							saveOptions.notifierData.autoSyncDelay = Zotero.Notes.AUTO_SYNC_DELAY;
						}

						let item = Zotero.Items.getByLibraryAndKey(attachment.libraryID, annotation.key);
						// If annotation isn't editable, only save image to cache.
						// This is the only case when saving can be triggered for non-editable annotation
						if (annotation.image && item && !item.isEditable()) {
							let blob = this._dataURLtoBlob(annotation.image);
							await Zotero.Annotations.saveCacheImage(item, blob);
						}
						// Save annotation, and save image to cache
						else {
							// Delete authorName to prevent setting annotationAuthorName unnecessarily
							delete annotation.authorName;
							let savedAnnotation = await Zotero.Annotations.saveFromJSON(attachment, annotation, saveOptions);
							if (annotation.image) {
								let blob = this._dataURLtoBlob(annotation.image);
								await Zotero.Annotations.saveCacheImage(savedAnnotation, blob);
							}
						}
					}
				}
				catch (e) {
					// Enter read-only mode if annotation saving fails
					this.displayError(e);
					this._internalReader.setReadOnly(true);
					throw e;
				}
				finally {
					// Reader iframe doesn't have permissions to wait for onSaveAnnotations
					// promise, therefore using callback to inform when saving finishes
					callback();
					await Zotero.Notifier.commit(notifierQueue);
				}
			},
			onDeleteAnnotations: async (ids) => {
				let keys = ids;
				let attachment = this._item;
				let libraryID = attachment.libraryID;
				let notifierQueue = new Zotero.Notifier.Queue();
				try {
					for (let key of keys) {
						let annotation = Zotero.Items.getByLibraryAndKey(libraryID, key);
						// Make sure the annotation actually belongs to the current PDF
						if (annotation && annotation.isAnnotation() && annotation.parentID === this._item.id) {
							this.annotationItemIDs = this.annotationItemIDs.filter(id => id !== annotation.id);
							await annotation.eraseTx({ notifierQueue });
						}
					}
				}
				catch (e) {
					this.displayError(e);
					throw e;
				}
				finally {
					await Zotero.Notifier.commit(notifierQueue);
				}
			},
			onChangeViewState: async (state, primary) => {
				state = JSON.parse(JSON.stringify(state));
				if (primary) {
					await this._setState(state);
				}
				else if (this.tabID) {
					let win = Zotero.getMainWindow();
					if (win) {
						win.Zotero_Tabs.setTabData(this.tabID, { secondViewState: state });
					}
				}
			},
			onOpenTagsPopup: (id, x, y) => {
				let key = id;
				let attachment = Zotero.Items.get(this._item.id);
				let libraryID = attachment.libraryID;
				let annotation = Zotero.Items.getByLibraryAndKey(libraryID, key);
				if (annotation) {
					this._openTagsPopup(annotation, x, y);
				}
			},
			onClosePopup: () => {
				// Note: This currently only closes tags popup when annotations are
				// disappearing from pdf-reader sidebar
				for (let child of Array.from(this._popupset.children)) {
					if (child.classList.contains('tags-popup')) {
						child.hidePopup();
					}
				}
			},
			onOpenLink: (url) => {
				let win = Services.wm.getMostRecentWindow('navigator:browser');
				if (win) {
					win.ZoteroPane.loadURI(url);
				}
			},
			onToggleSidebar: (open) => {
				if (this._onToggleSidebarCallback) {
					this._onToggleSidebarCallback(open);
				}
			},
			onChangeSidebarWidth: (width) => {
				if (this._onChangeSidebarWidthCallback) {
					this._onChangeSidebarWidthCallback(width);
				}
			},
			onChangeSidebarView: (view) => {
				Zotero.Prefs.set('reader.lastSidebarTab', view);
			},
			onFocusContextPane: () => {
				if (this instanceof ReaderWindow || !this._window.ZoteroContextPane.focus()) {
					this.focusFirst();
				}
			},
			onSetDataTransferAnnotations: (dataTransfer, annotations, fromText) => {
				try {
					// A little hack to force serializeAnnotations to include image annotation
					// even if image isn't saved and imageAttachmentKey isn't available
					for (let annotation of annotations) {
						annotation.attachmentItemID = this._item.id;
					}
					dataTransfer.setData('zotero/annotation', JSON.stringify(annotations));
					// Don't set Markdown or HTML if copying or dragging text
					if (fromText) {
						return;
					}
					// annotations are wrapped in a temp note for translation
					let items = [Zotero.QuickCopy.annotationsToNote(annotations)];
					let format = Zotero.QuickCopy.getNoteFormat();
					Zotero.debug(`Copying/dragging (${annotations.length}) annotation(s) with ${format}`);
					format = Zotero.QuickCopy.unserializeSetting(format);
					// Basically the same code is used in itemTree.jsx onDragStart
					if (format.mode === 'export') {
						// If exporting with virtual "Markdown + Rich Text" translator, call Note Markdown
						// and Note HTML translators instead
						if (format.id === Zotero.Translators.TRANSLATOR_ID_MARKDOWN_AND_RICH_TEXT) {
							let markdownFormat = { mode: 'export', id: Zotero.Translators.TRANSLATOR_ID_NOTE_MARKDOWN, options: format.markdownOptions };
							let htmlFormat = { mode: 'export', id: Zotero.Translators.TRANSLATOR_ID_NOTE_HTML, options: format.htmlOptions };
							Zotero.QuickCopy.getContentFromItems(items, markdownFormat, (obj, worked) => {
								if (!worked) {
									return;
								}
								Zotero.QuickCopy.getContentFromItems(items, htmlFormat, (obj2, worked) => {
									if (!worked) {
										return;
									}
									dataTransfer.setData('text/plain', obj.string.replace(/\r\n/g, '\n'));
									dataTransfer.setData('text/html', obj2.string.replace(/\r\n/g, '\n'));
								});
							});
						}
						else {
							Zotero.QuickCopy.getContentFromItems(items, format, (obj, worked) => {
								if (!worked) {
									return;
								}
								var text = obj.string.replace(/\r\n/g, '\n');
								// For Note HTML translator use body content only
								if (format.id === Zotero.Translators.TRANSLATOR_ID_NOTE_HTML) {
									// Use body content only
									let parser = new DOMParser();
									let doc = parser.parseFromString(text, 'text/html');
									text = doc.body.innerHTML;
								}
								dataTransfer.setData('text/plain', text);
							});
						}
					}
				}
				catch (e) {
					this.displayError(e);
					throw e;
				}
			},
			onConfirm: function (title, text, confirmationButtonTitle) {
				let ps = Services.prompt;
				let buttonFlags = ps.BUTTON_POS_0 * ps.BUTTON_TITLE_IS_STRING
					+ ps.BUTTON_POS_1 * ps.BUTTON_TITLE_CANCEL;
				let index = ps.confirmEx(null, title, text, buttonFlags,
					confirmationButtonTitle, null, null, null, {});
				return !index;
			},
			onCopyImage: async (dataURL) => {
				try {
					let parts = dataURL.split(',');
					if (!parts[0].includes('base64')) {
						return;
					}
					let mime = parts[0].match(/:(.*?);/)[1];
					let bstr = atob(parts[1]);
					let n = bstr.length;
					let u8arr = new Uint8Array(n);
					while (n--) {
						u8arr[n] = bstr.charCodeAt(n);
					}
					let imgTools = Components.classes["@mozilla.org/image/tools;1"].getService(Components.interfaces.imgITools);
					let transferable = Components.classes['@mozilla.org/widget/transferable;1'].createInstance(Components.interfaces.nsITransferable);
					let clipboardService = Components.classes['@mozilla.org/widget/clipboard;1'].getService(Components.interfaces.nsIClipboard);
					let img = imgTools.decodeImageFromArrayBuffer(u8arr.buffer, mime);
					transferable.init(null);
					let kNativeImageMime = 'application/x-moz-nativeimage';
					transferable.addDataFlavor(kNativeImageMime);
					transferable.setTransferData(kNativeImageMime, img);
					clipboardService.setData(transferable, null, Components.interfaces.nsIClipboard.kGlobalClipboard);
				}
				catch (e) {
					this.displayError(e);
				}
			},
			onSaveImageAs: async (dataURLOrBlob) => {
				try {
					let fp = new FilePicker();
					fp.init(this._iframeWindow, Zotero.getString('reader-save-image-as'), fp.modeSave);
					fp.appendFilter("PNG", "*.png");
					fp.defaultString = Zotero.getString('file-type-image').toLowerCase() + '.png';
					let rv = await fp.show();
					if (rv === fp.returnOK || rv === fp.returnReplace) {
						let outputPath = fp.file;
						if (typeof dataURLOrBlob === 'string') {
							let parts = dataURLOrBlob.split(',');
							if (parts[0].includes('base64')) {
								let bstr = atob(parts[1]);
								let n = bstr.length;
								let u8arr = new Uint8Array(n);
								while (n--) {
									u8arr[n] = bstr.charCodeAt(n);
								}
								await IOUtils.write(outputPath, u8arr);
							}
						}
						else {
							let arrayBuffer = await dataURLOrBlob.arrayBuffer();
							let u8arr = new Uint8Array(arrayBuffer);
							await IOUtils.write(outputPath, u8arr);
						}
					}
				}
				catch (e) {
					this.displayError(e);
					throw e;
				}
			},
			onRotatePages: async (pageIndexes, degrees) => {
				this._internalReader.freeze();
				try {
					await Zotero.PDFWorker.rotatePages(this._item.id, pageIndexes, degrees, true);
				}
				catch (e) {
					this.displayError(e);
				}
				await this.reload();
				this._internalReader.unfreeze();
			},
			onDeletePages: async (pageIndexes) => {
				if (this._promptToDeletePages(pageIndexes.length)) {
					this._internalReader.freeze();
					try {
						await Zotero.PDFWorker.deletePages(this._item.id, pageIndexes, true);
					}
					catch (e) {
						this.displayError(e);
					}
					await this.reload();
					this._internalReader.unfreeze();
				}
			},
			onToggleContextPane: () => {
				Zotero.debug('toggle context pane');
				let win = Zotero.getMainWindow();
				win.ZoteroContextPane.togglePane();
			},
			onToolbarShiftTab: () => {
				// Shift-tab from the toolbar focuses the sync button (if reader instance is opened in a tab)
				if (!this.tabID) return;
				let win = Zotero.getMainWindow();
				win.Zotero_Tabs.focusBack();
			},
			onIframeTab: () => {
				// Tab after the last tabstop will focus the contextPane (if reader instance is opened in a tab)
				if (!this.tabID) return;
				let win = Zotero.getMainWindow();
				win.Zotero_Tabs.focusForward();
			},
			onSetZoom: (iframe, zoom) => {
				iframe.browsingContext.textZoom = 1;
				iframe.browsingContext.fullZoom = zoom;
			},
			onTextSelectionAnnotationModeChange: (mode) => {
				Zotero.Prefs.set('reader.textSelectionAnnotationMode', mode);
			},
			onBringReaderToFront: (bring) => {
				// Temporary bring reader iframe to front to make sure popups and context menus
				// aren't overlapped by contextPane, in Stacked View mode
				if (bring) {
					if (Zotero.Prefs.get('layout') === 'stacked') {
						this._iframe.parentElement.style.zIndex = 1;
					}
				}
				else {
					this._iframe.parentElement.style.zIndex = 'unset';
				}
			},
			onSaveCustomThemes: async (customThemes) => {
				// If a custom theme is deleted, clear the theme preference.
				// This ensures that the correct light/dark theme is auto-picked and also fixes #5070.
				const lightTheme = Zotero.Prefs.get('reader.lightTheme');
				const darkTheme = Zotero.Prefs.get('reader.darkTheme');

				if (lightTheme.startsWith('custom') && !customThemes?.some(theme => theme.id === lightTheme)) {
					Zotero.Prefs.clear('reader.lightTheme');
				}

				if (darkTheme.startsWith('custom') && !customThemes?.some(theme => theme.id === darkTheme)) {
					Zotero.Prefs.clear('reader.darkTheme');
				}
				
				if (customThemes?.length) {
					await Zotero.SyncedSettings.set(Zotero.Libraries.userLibraryID, 'readerCustomThemes', customThemes);
				}
				else {
					await Zotero.SyncedSettings.clear(Zotero.Libraries.userLibraryID, 'readerCustomThemes');
				}
			},
			onSetLightTheme: (themeName) => {
				Zotero.Prefs.set('reader.lightTheme', themeName || false);
			},
			onSetDarkTheme: (themeName) => {
				Zotero.Prefs.set('reader.darkTheme', themeName || false);
			},
			onSetReadAloudVoice: this._setReadAloudVoice.bind(this),
			onSetReadAloudEnabledVoices: this._setReadAloudEnabledVoices.bind(this),
			onSetReadAloudStatus: this._setReadAloudStatus.bind(this),
			onPurchaseReadAloudCredits: () => {
				Zotero.launchURL(ZOTERO_CONFIG.READ_ALOUD_URL);
			},
			onLogIn: () => {
				// This causes a segfault without the timeout...
				setTimeout(() => Zotero.Utilities.Internal.openPreferences('zotero-prefpane-sync', { action: 'logIn' }));
			},
			onOpenReadAloudFirstRunPopup: ({ lang }) => {
				// As above
				setTimeout(() => this._openReadAloudFirstRunDialog({ lang, ftl }));
			},
			onOpenReadAloudVoicesPopup: ({ lang, tier }) => {
				// As above
				setTimeout(() => this._openReadAloudVoicesDialog({ lang, tier, ftl }));
			},
		}, this._iframeWindow, { cloneFunctions: true }));
		if (openTiming) {
			let now = Date.now();
			let message = `Zotero ${this._type} reader ${preview ? 'preview' : 'tab'} startup: `
				+ `browser=${this._usedPreloadedBrowser ? 'preloaded' : 'cold'}, `
				+ `data=${openTiming.data - openTiming.start}ms, `
				+ `annotations=${openTiming.annotations - openTiming.data}ms, `
				+ `setup=${openTiming.setup - openTiming.annotations}ms, `
				+ `create=${now - openTiming.setup}ms, `
				+ `total=${now - openTiming.start}ms`;
			Zotero.debug(message, 5);
			Zotero.CitatePerfLog?.write(message);
		}

		this._resolveInitPromise();
		if (this._type === 'snapshot') {
			await this._applySemanticSnapshotCSS();
		}
		// Set title once again, because `ReaderWindow` isn't loaded the first time
		this.updateTitle();

		if (enableReadAloud && (Zotero.isBetaBuild || Zotero.isDevBuild || Zotero.isSourceBuild)) {
			this._showReadAloudGuidance();
		}

		this._prefObserverIDs = [
			Zotero.Prefs.registerObserver('fontSize', this._handleFontSizeChange),
			Zotero.Prefs.registerObserver('note.fontSize', this._handleNoteFontSizeChange),
			Zotero.Prefs.registerObserver('tabs.title.reader', this._handleTabTitlePrefChange),
			Zotero.Prefs.registerObserver('reader.textSelectionAnnotationMode', this._handleTextSelectionAnnotationModeChange),
			Zotero.Prefs.registerObserver('reader.lightTheme', this._handleLightThemeChange),
			Zotero.Prefs.registerObserver('reader.darkTheme', this._handleDarkThemeChange),
			Zotero.Prefs.registerObserver('reader.ebookFontFamily', this._handleEbookPrefChange),
			Zotero.Prefs.registerObserver('reader.ebookHyphenate', this._handleEbookPrefChange),
			Zotero.Prefs.registerObserver('reader.autoDisableTool.note', this._handleAutoDisableToolPrefChange),
			Zotero.Prefs.registerObserver('reader.autoDisableTool.text', this._handleAutoDisableToolPrefChange),
			Zotero.Prefs.registerObserver('reader.autoDisableTool.image', this._handleAutoDisableToolPrefChange),
			Zotero.Prefs.registerObserver('reader.readAloudVoices', this._handleReadAloudVoicesPrefChange),
		];

		return true;
	}

	async _getData() {
		let item = Zotero.Items.get(this._item.id);
		if (item.isNote()) {
			let title = Zotero.Utilities.htmlSpecialChars(item.getDisplayTitle() || Zotero.getString("item-title-empty-note"));
			return {
				srcDoc: `<!DOCTYPE html>
<html>
<head>
	<meta charset="utf-8">
	<title>${title}</title>
</head>
<body class="citate-note-preview citate-semantic-snapshot">
	<div class="document">${item.getNote()}</div>
</body>
</html>`,
				semanticSnapshot: true,
				...this._getSnapshotInitialData({ item, semanticSnapshot: true }),
			};
		}
		let path = await item.getFilePathAsync();
		// Check file size, otherwise we get uncatchable error:
		// JavaScript error: resource://gre/modules/osfile/osfile_native.jsm, line 60: RangeError: invalid array length
		// See more https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Errors/Invalid_array_length
		let fileInfo = await OS.File.stat(path);
		let fileSize = fileInfo.size;
		if (fileSize > ARRAYBUFFER_MAX_LENGTH) {
			throw new Error(`The file "${path}" is too large`);
		}
		let url = `zotero://attachment/${Zotero.API.getLibraryPrefix(item.libraryID)}/items/${item.key}/`;
		let importedFromURL = this._item.attachmentLinkMode === Zotero.Attachments.LINK_MODE_IMPORTED_URL
			? this._item.getField('url')
			: undefined;

		// Citate semantic snapshots are controlled, self-contained HTML. Keep a
		// small file-versioned source cache so revisiting one can skip both disk
		// I/O and the stock reader's temporary DOM parse/serialize pass.
		if (this._type === 'snapshot') {
			let modified = fileInfo.lastModificationDate?.getTime?.() || 0;
			let cached = _semanticSnapshotSourceCache.get(path);
			let srcDoc;
			if (cached?.size === fileSize && cached.modified === modified) {
				srcDoc = cached.srcDoc;
				_semanticSnapshotSourceCache.delete(path);
				_semanticSnapshotSourceCache.set(path, cached);
			}
			else {
				_semanticSnapshotSourceCache.delete(path);
				let sample = await Zotero.File.getContentsAsync(
					path,
					'utf-8',
					SEMANTIC_SNAPSHOT_DETECTION_BYTES
				);
				if (CitateSemanticSnapshot.isSemanticSnapshotHTML(sample)) {
					srcDoc = fileSize <= SEMANTIC_SNAPSHOT_DETECTION_BYTES
						? sample
						: await Zotero.File.getContentsAsync(path, 'utf-8');
					_semanticSnapshotSourceCache.set(path, { size: fileSize, modified, srcDoc });
					while (_semanticSnapshotSourceCache.size > SEMANTIC_SNAPSHOT_SOURCE_CACHE_LIMIT) {
						_semanticSnapshotSourceCache.delete(_semanticSnapshotSourceCache.keys().next().value);
					}
				}
			}
			if (srcDoc) {
				return {
					srcDoc,
					url,
					importedFromURL,
					semanticSnapshot: true,
					...this._getSnapshotInitialData({ item, semanticSnapshot: true }),
				};
			}
		}

		return {
			url,
			importedFromURL,
			...this._getSnapshotInitialData({ item, semanticSnapshot: false }),
		};
	}

	_getSnapshotInitialData(_options) {
		return {};
	}

	uninit() {
		if (this._prefObserverIDs) {
			this._prefObserverIDs.forEach(id => Zotero.Prefs.unregisterObserver(id));
		}
		this._flushState();
		if (this._item?.id && this._item.isFileAttachment?.() && !this._isTransient()) {
			Zotero.Notifier.trigger('close', 'file', this._item.id);
		}
		if (this._blockingObserver && this._iframe) {
			this._blockingObserver.unregister(this._iframe);
		}
	}

	get itemID() {
		return this._item?.id;
	}

	async updateTitle() {
		this._title = await this._item.getTabTitle();
		this._setTitleValue(this._title);
		this._internalReader?.setTitle(this._title);
	}

	async setAnnotations(items) {
		let annotations = [];
		for (let item of items) {
			let annotation = await this._getAnnotation(item);
			if (annotation) {
				annotations.push(annotation);
			}
		}
		if (annotations.length) {
			this._internalReader.setAnnotations(Components.utils.cloneInto(annotations, this._iframeWindow));
		}
	}

	unsetAnnotations(keys) {
		this._internalReader.unsetAnnotations(Components.utils.cloneInto(keys, this._iframeWindow));
	}

	async navigate(location) {
		this._internalReader.navigate(Components.utils.cloneInto(location, this._iframeWindow));
	}

	async enableAddToNote(enable) {
		await this._initPromise;
		this._internalReader.enableAddToNote(enable);
	}

	focusLastToolbarButton() {
		this._iframeWindow.focus();
		// this._postMessage({ action: 'focusLastToolbarButton' });
	}

	tabToolbar(_reverse) {
		// this._postMessage({ action: 'tabToolbar', reverse });
		// Avoid toolbar find button being focused for a short moment
		setTimeout(() => this._iframeWindow.focus());
	}

	focusFirst() {
		// this._postMessage({ action: 'focusFirst' });
		setTimeout(() => this._iframeWindow.focus());
	}

	async setContextPaneOpen(open) {
		await this._initPromise;
		this._internalReader.setContextPaneOpen(open);
	}

	async setBottomPlaceholderHeight(height) {
		await this._initPromise;
		this._internalReader.setBottomPlaceholderHeight(height);
	}

	async setToolbarPlaceholderWidth(width) {
		await this._initPromise;
		this._internalReader.setToolbarPlaceholderWidth(width);
	}

	promptToTransferAnnotations() {
		let ps = Services.prompt;
		let buttonFlags = ps.BUTTON_POS_0 * ps.BUTTON_TITLE_IS_STRING
			+ ps.BUTTON_POS_1 * ps.BUTTON_TITLE_CANCEL;
		let index = ps.confirmEx(
			null,
			Zotero.ftl.formatValueSync('reader-prompt-transfer-from-pdf-title'),
			Zotero.ftl.formatValueSync('reader-prompt-transfer-from-pdf-text', { target: Zotero.appName }),
			buttonFlags,
			Zotero.getString('general.continue'),
			null, null, null, {}
		);
		return !index;
	}

	_promptToDeletePages(num) {
		let ps = Services.prompt;
		let buttonFlags = ps.BUTTON_POS_0 * ps.BUTTON_TITLE_IS_STRING
			+ ps.BUTTON_POS_1 * ps.BUTTON_TITLE_CANCEL;
		let index = ps.confirmEx(
			null,
			Zotero.ftl.formatValueSync('reader-prompt-delete-pages-title'),
			Zotero.ftl.formatValueSync('reader-prompt-delete-pages-text', { count: num }),
			buttonFlags,
			Zotero.getString('general.continue'),
			null, null, null, {}
		);
		return !index;
	}

	async reload() {
		let data = await this._getData();
		await this._internalReader.reload(Components.utils.cloneInto(data, this._iframeWindow));
	}

	async transferFromPDF() {
		if (this.promptToTransferAnnotations(true)) {
			try {
				await Zotero.PDFWorker.import(this._item.id, true, '', true);
			}
			catch (e) {
				if (e.name === 'PasswordException') {
					Zotero.alert(null, Zotero.getString('general.error'),
						Zotero.getString('reader-prompt-password-protected'));
				}
				throw e;
			}
		}
	}

	/**
	 * @param {string} [path] For tests: used instead of getFilePathAsync()
	 * @returns {Promise<void>}
	 */
	async importFromEPUB(path = null) {
		let getKOReaderInput = async (path) => {
			// KOReader metadata is never embedded, so we just need to check
			// ./[basename-without-.epub].sdr/metadata.epub.lua
			if (path.endsWith('.epub')) {
				path = PathUtils.join(path.slice(0, -5) + '.sdr', 'metadata.epub.lua');
			}
			else if (!path.endsWith('.lua')) {
				return null;
			}
			if (!(await IOUtils.exists(path))) {
				return null;
			}
			return Cu.cloneInto(await IOUtils.read(path), this._iframeWindow);
		};
		
		let getCalibreInput = async (path) => {
			let externalPath = PathUtils.filename(path).endsWith('.opf')
				? path
				: PathUtils.join(PathUtils.parent(path), 'metadata.opf');
			if (await IOUtils.exists(externalPath)) {
				return Zotero.File.getContentsAsync(externalPath);
			}
			if (!path.endsWith('.epub')) {
				return null;
			}
			
			let epubZip;
			try {
				epubZip = new ZipReader(Zotero.File.pathToFile(path));
			}
			catch (e) {
				Zotero.logError(e);
				return null;
			}
			
			try {
				const CALIBRE_BOOKMARKS_PATH = 'META-INF/calibre_bookmarks.txt';
				if (!epubZip.hasEntry(CALIBRE_BOOKMARKS_PATH)) {
					return null;
				}
				// Await before returning for the try-finally
				return await Zotero.File.getContentsAsync(epubZip.getInputStream(CALIBRE_BOOKMARKS_PATH));
			}
			finally {
				epubZip.close();
			}
		};
		
		let selectFile = async () => {
			let fp = new FilePicker();
			fp.init(this._window, Zotero.ftl.formatValueSync('reader-import-from-epub-prompt-title'), fp.modeOpen);
			fp.appendFilter('EPUB Data', '*.epub; *.lua; *.opf');
			if ((await fp.show()) !== fp.returnOK) {
				return null;
			}
			return fp.file;
		};
		
		path ??= await this._item.getFilePathAsync();
		let isOpenFile = true;
		if (!path) {
			path = await selectFile();
			isOpenFile = false;
		}
		while (path) {
			let koReaderInput;
			try {
				koReaderInput = await getKOReaderInput(path);
			}
			catch (e) {
				Zotero.logError(e);
			}
			
			let calibreInput;
			try {
				calibreInput = await getCalibreInput(path);
			}
			catch (e) {
				Zotero.logError(e);
			}
			
			let koReaderStats = koReaderInput && this._internalReader.getKOReaderAnnotationStats(koReaderInput);
			let calibreStats = calibreInput && this._internalReader.getCalibreAnnotationStats(calibreInput);
			let stats = koReaderStats || calibreStats || { count: 0 };
			
			if (stats.count) {
				let ps = Services.prompt;
				let buttonFlags = ps.BUTTON_POS_0 * ps.BUTTON_TITLE_IS_STRING
					+ ps.BUTTON_POS_1 * ps.BUTTON_TITLE_CANCEL
					+ ps.BUTTON_POS_2 * ps.BUTTON_TITLE_IS_STRING;
				let index = ps.confirmEx(
					this._window,
					Zotero.ftl.formatValueSync('reader-import-from-epub-prompt-title'),
					Zotero.ftl.formatValueSync('reader-import-from-epub-prompt-text', {
						count: stats.count,
						lastModifiedRelative: Zotero.Date.toRelativeDate(stats.lastModified),
						tool: stats === koReaderStats ? 'KOReader' : 'Calibre',
					}),
					buttonFlags,
					Zotero.getString('general.import'),
					'',
					Zotero.ftl.formatValueSync('reader-import-from-epub-select-other'),
					'', {}
				);
				if (index === 0) {
					try {
						if (stats === koReaderStats) {
							this._internalReader.importAnnotationsFromKOReaderMetadata(koReaderInput);
						}
						else {
							this._internalReader.importAnnotationsFromCalibreMetadata(calibreInput);
						}
					}
					catch (e) {
						Zotero.alert(this._window, Zotero.getString('general.error'), e.message);
					}
					break;
				}
				else if (index === 1) {
					break;
				}
			}
			else {
				let ps = Services.prompt;
				let buttonFlags = ps.BUTTON_POS_0 * ps.BUTTON_TITLE_IS_STRING
					+ ps.BUTTON_POS_1 * ps.BUTTON_TITLE_CANCEL;
				
				let message = isOpenFile
					? Zotero.ftl.formatValueSync('reader-import-from-epub-no-annotations-current-file')
					: Zotero.ftl.formatValueSync('reader-import-from-epub-no-annotations-other-file', {
						filename: PathUtils.filename(path)
					});
				let index = ps.confirmEx(
					this._window,
					Zotero.ftl.formatValueSync('reader-import-from-epub-prompt-title'),
					message,
					buttonFlags,
					Zotero.ftl.formatValueSync('reader-import-from-epub-select-other'),
					'', '', '', {}
				);
				if (index === 1) {
					break;
				}
			}
			
			path = await selectFile();
			isOpenFile = false;
		}
	}

	export() {
		let zp = Zotero.getActiveZoteroPane();
		zp.exportPDF(this._item.id);
	}

	showInLibrary() {
		let win = Zotero.getMainWindow();
		if (win) {
			let item = Zotero.Items.get(this._item.id);
			let id = item.parentID || item.id;
			win.ZoteroPane.selectItems([id]);
			win.focus();
		}
	}

	async _setState(state) {
		if (this._isTransient()) {
			return;
		}
		let item = Zotero.Items.get(this._item.id);
		if (item) {
			let lastPageIndex;
			if (this._type === 'pdf') {
				lastPageIndex = state.pageIndex;
			}
			else if (this._type === 'epub') {
				lastPageIndex = state.cfi;
			}
			else if (this._type === 'snapshot') {
				lastPageIndex = state.scrollYPercent;
			}
			else {
				throw new Error('Unknown reader type: ' + this._type);
			}
			let pageChanged = item.getAttachmentLastPageIndex() != lastPageIndex;
			item.setAttachmentLastPageIndex(lastPageIndex);

			if ('lastReadAloudPosition' in state) {
				let newPos = state.lastReadAloudPosition ?? null;
				let currentPos = item.getAttachmentLastReadAloudPosition();
				if (JSON.stringify(newPos) !== JSON.stringify(currentPos)) {
					item.setAttachmentLastReadAloudPosition(newPos);
				}
			}

			let file = Zotero.Attachments.getStorageDirectory(item);
			if (!(await OS.File.exists(file.path))) {
				await Zotero.Attachments.createDirectoryForItem(item);
			}
			file.append(this.stateFileName);
			
			// Write the new state to disk
			let path = file.path;

			// State updates can be frequent (every scroll) and we need to debounce actually writing them to disk.
			// We flush the debounced write operation when Zotero shuts down or the window/tab is closed.
			if (this._pendingWriteStateTimeout) {
				clearTimeout(this._pendingWriteStateTimeout);
			}
			this._pendingWriteStateFunction = async () => {
				if (this._pendingWriteStateTimeout) {
					clearTimeout(this._pendingWriteStateTimeout);
				}
				this._pendingWriteStateFunction = null;
				this._pendingWriteStateTimeout = null;
				
				Zotero.debug('Writing reader state to ' + path);
				// Using atomic `writeJSON` instead of `putContentsAsync` to avoid using temp file that causes conflicts
				// on simultaneous writes (on slow systems)
				await IOUtils.writeJSON(path, state);
			};
			this._pendingWriteStateTimeout = setTimeout(this._pendingWriteStateFunction, 5000);

			if (pageChanged) {
				Zotero.Notifier.trigger('pageChange', 'file', item.id);
			}
		}
	}
	
	async _flushState() {
		if (this._pendingWriteStateFunction) {
			await this._pendingWriteStateFunction();
		}
	}

	async _getState() {
		let stateFromFile;
		let item = Zotero.Items.get(this._item.id);
		let directory = Zotero.Attachments.getStorageDirectory(item);
		let file = directory.clone();
		file.append(this.stateFileName);
		try {
			if (await OS.File.exists(file.path)) {
				stateFromFile = JSON.parse(await Zotero.File.getContentsAsync(file.path));
			}
		}
		catch (e) {
			Zotero.logError(e);
		}
		// Try to fall back to the older .zotero-pdf-state file
		if (!stateFromFile && this._type === 'pdf') {
			let file = directory.clone();
			file.append('.zotero-pdf-state');
			try {
				if (await OS.File.exists(file.path)) {
					stateFromFile = JSON.parse(await Zotero.File.getContentsAsync(file.path));
				}
			}
			catch (e) {
				Zotero.logError(e);
			}
		}

		let lastReadAloudPosition = item.getAttachmentLastReadAloudPosition();
		let state = null;

		if (this._type === 'pdf') {
			let pageIndex = item.getAttachmentLastPageIndex();
			if (stateFromFile) {
				if (Number.isInteger(pageIndex) && stateFromFile.pageIndex !== pageIndex) {
					stateFromFile.pageIndex = pageIndex;
					delete stateFromFile.top;
					delete stateFromFile.left;
				}
				state = stateFromFile;
			}
			else if (Number.isInteger(pageIndex)) {
				state = { pageIndex };
			}
		}
		else if (this._type === 'epub') {
			let cfi = item.getAttachmentLastPageIndex();
			if (stateFromFile) {
				stateFromFile.cfi = cfi;
				state = stateFromFile;
			}
			else {
				state = { cfi };
			}
		}
		else if (this._type === 'snapshot') {
			let scrollYPercent = item.getAttachmentLastPageIndex();
			if (stateFromFile) {
				stateFromFile.scrollYPercent = scrollYPercent;
				state = stateFromFile;
			}
			else {
				state = { scrollYPercent };
			}
		}

		if (state) {
			state.lastReadAloudPosition = lastReadAloudPosition;
		}
		return state;
	}

	_isTransient() {
		return false;
	}

	_isReadOnly() {
		let item = Zotero.Items.get(this._item.id);
		return !item.isEditable()
			|| item.deleted
			|| item.parentItem && item.parentItem.deleted;
	}

	_handleFontSizeChange = () => {
		this._internalReader.setFontSize(Zotero.Prefs.get('fontSize'));
	};

	_handleNoteFontSizeChange = () => {
		if (this._type === 'snapshot') {
			this._applySemanticSnapshotCSS();
		}
	};

	_handleTabTitlePrefChange = async () => {
		await this.updateTitle();
	};

	_handleTextSelectionAnnotationModeChange = () => {
		this._internalReader.setTextSelectionAnnotationMode(Zotero.Prefs.get('reader.textSelectionAnnotationMode'));
	};

	_handleLightThemeChange = () => {
		this._internalReader.setLightTheme(Zotero.Prefs.get('reader.lightTheme'));
	};

	_handleDarkThemeChange = () => {
		this._internalReader.setDarkTheme(Zotero.Prefs.get('reader.darkTheme'));
	};

	_handleEbookPrefChange = () => {
		this._internalReader.setFontFamily(Zotero.Prefs.get('reader.ebookFontFamily'));
		this._internalReader.setHyphenate(Zotero.Prefs.get('reader.ebookHyphenate'));
	};

	_handleAutoDisableToolPrefChange = () => {
		this._internalReader.setAutoDisableNoteTool(Zotero.Prefs.get('reader.autoDisableTool.note'));
		this._internalReader.setAutoDisableTextTool(Zotero.Prefs.get('reader.autoDisableTool.text'));
		this._internalReader.setAutoDisableImageTool(Zotero.Prefs.get('reader.autoDisableTool.image'));
	};
	
	_handleReadAloudVoicesPrefChange = () => {
		if (!Zotero.Prefs.get('reader.enableReadAloud')) {
			return;
		}
		this._internalReader.setReadAloudVoices(Cu.cloneInto(this._getReadAloudVoices(), this._iframeWindow));
	};

	_handleReadAloudEnabledVoicesChange = async (voices) => {
		if (!voices) {
			voices = await this._getReadAloudEnabledVoices();
		}
		this._internalReader.setReadAloudEnabledVoices(Cu.cloneInto(voices, this._iframeWindow));
	};

	_dataURLtoBlob(dataurl) {
		let parts = dataurl.split(',');
		let mime = parts[0].match(/:(.*?);/)[1];
		if (parts[0].indexOf('base64') !== -1) {
			let bstr = atob(parts[1]);
			let n = bstr.length;
			let u8arr = new Uint8Array(n);
			while (n--) {
				u8arr[n] = bstr.charCodeAt(n);
			}
			return new this._iframeWindow.Blob([u8arr], { type: mime });
		}
		return undefined;
	}

	_getColorIcon(color, selected) {
		let stroke = selected ? '%23555' : 'transparent';
		let fill = '%23' + color.slice(1);
		return `data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><rect shape-rendering="geometricPrecision" fill="${fill}" stroke-width="2" x="2" y="2" stroke="${stroke}" width="12" height="12" rx="3"/></svg>`;
	}

	_openTagsPopup(item, x, y) {
		let tagsPopup = this._window.document.createXULElement('panel');
		tagsPopup.className = 'tags-popup';
		let tagsbox = this._window.document.createXULElement('tags-box');
		tagsPopup.appendChild(tagsbox);
		tagsbox.setAttribute('flex', '1');
		this._popupset.appendChild(tagsPopup);
		tagsbox.editable = true;
		tagsbox.item = item;
		tagsbox.render();
		// remove unnecessary tabstop from the section header
		tagsbox.querySelector(".head").removeAttribute("tabindex");

		// <panel> completely takes over Escape keydown event, by attaching a capturing keydown
		// listener to document which just closes the popup. It leads to unwanted edits being saved.
		// Attach our own listener to this._window.document to properly handle Escape on edited tags
		let handleKeyDown = (event) => {
			if (event.key !== "Escape") return;
			let focusedTag = tagsPopup.querySelector("editable-text.focused");
			if (focusedTag) {
				if (focusedTag.closest("[isNew]")) {
					// remove newly added tag
					focusedTag.closest(".row").remove();
				}
				else {
					// or reset to initial value if the tag is not new
					focusedTag.value = focusedTag.initialValue;
				}
			}
			// now that all tags values are reset, close the popup
			tagsPopup.hidePopup();
		};
		this._window.document.addEventListener("keydown", handleKeyDown, true);
		
		tagsPopup.addEventListener("popupshown", () => {
			// Ensure tagsbox is open
			tagsbox.open = true;
			if (tagsbox.count == 0) {
				tagsbox.newTag();
			}
			else {
				// Focus + button
				Services.focus.setFocus(tagsbox.querySelector("toolbarbutton"), Services.focus.FLAG_NOSHOWRING);
			}
			tagsbox.collapsible = false;
		});

		tagsPopup.addEventListener("popuphidden", (event) => {
			if (event.target !== tagsPopup) {
				return;
			}
			this._window.document.removeEventListener("keydown", handleKeyDown, true);
			tagsPopup.remove();
		});

		let rect = this._iframe.getBoundingClientRect();
		x += rect.left;
		y += rect.top;
		tagsPopup.openPopup(null, 'before_start', x, y, true);
	}

	async _openContextMenu({ x, y, itemGroups }) {
		let { resolve, promise } = Zotero.Promise.defer();
		let popup = this._window.document.createXULElement('menupopup');
		this._popupset.appendChild(popup);
		popup.addEventListener('popuphidden', function () {
			popup.remove();
			resolve();
		});
		let appendItems = (parentNode, itemGroups) => {
			for (let itemGroup of itemGroups) {
				for (let item of itemGroup) {
					if (item.groups) {
						let menu = parentNode.ownerDocument.createXULElement('menu');
						menu.setAttribute('label', item.label);
						let menupopup = parentNode.ownerDocument.createXULElement('menupopup');
						menu.append(menupopup);
						appendItems(menupopup, item.groups);
						parentNode.appendChild(menu);
					}
					else {
						let menuitem = parentNode.ownerDocument.createXULElement('menuitem');
						menuitem.setAttribute('label', item.label);
						menuitem.setAttribute('disabled', item.disabled);
						if (item.color) {
							menuitem.className = 'menuitem-iconic';
							menuitem.setAttribute('image', this._getColorIcon(item.color, item.checked));
						}
						else if (item.checked) {
							menuitem.setAttribute('type', 'checkbox');
							menuitem.setAttribute('checked', item.checked);
						}
						menuitem.addEventListener('command', () => item.onCommand());
						parentNode.appendChild(menuitem);
					}
				}
				if (itemGroups.indexOf(itemGroup) !== itemGroups.length - 1) {
					let separator = parentNode.ownerDocument.createXULElement('menuseparator');
					parentNode.appendChild(separator);
				}
			}
		};
		appendItems(popup, itemGroups);
		let rect = this._iframe.getBoundingClientRect();
		rect = this._window.windowUtils.toScreenRectInCSSUnits(rect.x + x, rect.y + y, 0, 0);
		setTimeout(() => popup.openPopupAtScreen(rect.x, rect.y, true));
		return promise;
	}

	_handleReaderTextboxContextMenuOpen = (event) => {
		this._window.goUpdateGlobalEditMenuItems(true);

		function isEditableTextBox(node) {
			return (
				node.nodeName === 'TEXTAREA'
				|| (node.nodeName === 'INPUT' && node.type === 'text' && !node.disabled && !node.readOnly)
				|| node.isContentEditable === true
			);
		}

		if (
			!event.target
			|| !((event.view === this._iframeWindow || this._type === 'pdf')
			&& isEditableTextBox(event.target))
		) {
			return;
		}

		let iframeWindow = event.target.ownerGlobal;

		this._window.MozXULElement.insertFTLIfNeeded("toolkit/global/textActions.ftl");
		this._window.MozXULElement.insertFTLIfNeeded("browser/menubar.ftl");

		let popup = this._window.document.createXULElement('menupopup');
		this._popupset.appendChild(popup);

		popup.addEventListener('popuphidden', (event) => {
			if (event.target !== popup) {
				return;
			}
			popup.remove();
		});

		popup.appendChild(
			this._window.MozXULElement.parseXULToFragment(`
			  <menuitem data-l10n-id="text-action-undo" command="cmd_undo" data-action="undo"></menuitem>
			  <menuitem data-l10n-id="text-action-redo" command="cmd_redo" data-action="redo"></menuitem>
			  <menuseparator></menuseparator>
			  <menuitem data-l10n-id="text-action-cut" command="cmd_cut" data-action="cut"></menuitem>
			  <menuitem data-l10n-id="text-action-copy" command="cmd_copy" data-action="copy"></menuitem>
			  <menuitem data-l10n-id="text-action-paste" command="cmd_paste" data-action="paste"></menuitem>
			  <menuitem data-l10n-id="text-action-delete" command="cmd_delete" data-action="delete"></menuitem>
			  <menuitem data-l10n-id="text-action-select-all" command="cmd_selectAll" data-action="selectAll"></menuitem>
			  <menuseparator></menuseparator>
			  <menuitem data-l10n-id="menu-edit-bidi-switch-text-direction" command="cmd_switchTextDirection" data-action="switchTextDirection"></menuitem>
			`)
		);

		let menuitemSwitchTextDirection = popup.querySelector("[command='cmd_switchTextDirection']");
		let showSwitchTextDirection = Services.prefs.getBoolPref("bidi.browser.ui", false);
		menuitemSwitchTextDirection.hidden = !showSwitchTextDirection;
		menuitemSwitchTextDirection.previousElementSibling.hidden = !showSwitchTextDirection;

		let selection = event.target.ownerGlobal.getSelection();
		if (!selection || !selection.anchorNode) {
			return;
		}
		let node = selection.anchorNode.nodeType === Node.ELEMENT_NODE
			? selection.anchorNode
			: selection.anchorNode.parentElement;

		let insideContentEditable = node && node.closest('[contenteditable]') !== null;
		if (insideContentEditable) {
			let editingSession = iframeWindow.docShell.editingSession;
			let spellChecker = new InlineSpellChecker(
				editingSession.getEditorForWindow(iframeWindow)
			);

			// Separator
			var separator = popup.ownerDocument.createXULElement('menuseparator');
			popup.appendChild(separator);
			// Check Spelling
			var menuitem = popup.ownerDocument.createXULElement('menuitem');
			menuitem.setAttribute('data-l10n-id', 'text-action-spell-check-toggle');
			menuitem.setAttribute('checked', !!Zotero.Prefs.get('layout.spellcheckDefault', true));
			menuitem.setAttribute('type', 'checkbox');
			menuitem.addEventListener('command', () => {
				spellChecker.toggleEnabled();
				// Possible values: 0 - off, 1 - only multi-line, 2 - multi and single line input boxes
				Zotero.Prefs.set('layout.spellcheckDefault', !!Zotero.Prefs.get('layout.spellcheckDefault', true) ? 0 : 1, true);
			});
			popup.append(menuitem);

			if (spellChecker.enabled) {
				// Languages menu
				var menu = popup.ownerDocument.createXULElement('menu');
				menu.setAttribute('data-l10n-id', 'text-action-spell-dictionaries');
				popup.append(menu);
				// Languages menu popup
				var menupopup = popup.ownerDocument.createXULElement('menupopup');
				menu.append(menupopup);

				spellChecker.addDictionaryListToMenu(menupopup, null);

				// The menu is prepopulated with names from InlineSpellChecker::getDictionaryDisplayName(),
				// which will be in English, so swap in native locale names where we have them
				for (var menuitem of menupopup.children) {
					// 'spell-check-dictionary-en-US'
					let locale = menuitem.id.slice(23);
					let label = Zotero.Dictionaries.getBestDictionaryName(locale);
					if (label && label != locale) {
						menuitem.setAttribute('label', label);
					}
				}

				// Separator
				var separator = popup.ownerDocument.createXULElement('menuseparator');
				menupopup.appendChild(separator);
				// Add Dictionaries
				var menuitem = popup.ownerDocument.createXULElement('menuitem');
				menuitem.setAttribute('data-l10n-id', 'text-action-spell-add-dictionaries');
				menuitem.addEventListener('command', () => {
					Services.ww.openWindow(null, "chrome://zotero/content/dictionaryManager.xhtml",
						"dictionary-manager", "chrome,centerscreen", {});
				});
				menupopup.append(menuitem);

				let selection = iframeWindow.getSelection();
				if (selection) {
					spellChecker.initFromEvent(selection.anchorNode, selection.anchorOffset);
				}

				let firstElementChild = popup.firstElementChild;
				let showSeparator = false;
				let suggestionCount = spellChecker.addSuggestionsToMenuOnParent(popup, firstElementChild, 5);
				if (suggestionCount) {
					showSeparator = true;
				}

				if (spellChecker.overMisspelling) {
					let addToDictionary = popup.ownerDocument.createXULElement('menuitem');
					addToDictionary.setAttribute('data-l10n-id', 'text-action-spell-add-to-dictionary');
					addToDictionary.addEventListener('command', () => {
						spellChecker.addToDictionary();
					});
					popup.insertBefore(addToDictionary, firstElementChild);
					showSeparator = true;
				}
				if (spellChecker.canUndo()) {
					let undo = popup.ownerDocument.createXULElement('menuitem');
					undo.setAttribute('data-l10n-id', 'text-action-spell-undo-add-to-dictionary');
					undo.addEventListener('command', () => {
						spellChecker.undoAddToDictionary();
					});
					popup.insertBefore(undo, firstElementChild);
					showSeparator = true;
				}

				if (showSeparator) {
					let separator = popup.ownerDocument.createXULElement('menuseparator');
					popup.insertBefore(separator, firstElementChild);
				}
			}
		}
		popup.openPopupAtScreen(event.screenX, event.screenY, true);
	};

	_updateSecondViewState() {
		if (this.tabID) {
			let win = Zotero.getMainWindow();
			if (win) {
				win.Zotero_Tabs.setTabData(this.tabID, { secondViewState: this.getSecondViewState() });
			}
		}
	}

	_wrapConsole() {
		let win = this._iframeWindow;
		let console = win.console;
		let wrapper = Cu.createObjectIn(win);
		for (let method of ['log', 'info', 'warn', 'error', 'debug', 'trace']) {
			let level = method === 'error' ? 1 : method === 'warn' ? 2 : 5;
			Cu.exportFunction((...args) => {
				try {
					let message = args.map(a => typeof a === 'string' ? a : Zotero.Utilities.varDump(a))
						.join(' ');
					Zotero.debug(`${this.constructor.name} "${this._title}": ${message}`, level);
				}
				catch (e) {
					Zotero.logError(e);
				}
				console[method](...args);
			}, wrapper, { defineAs: method });
		}
		Object.defineProperty(win.wrappedJSObject, 'console', { value: wrapper });
	}

	_injectCSS(doc, content, id) {
		if (!content) {
			return;
		}
		if (id && doc.getElementById(id)) {
			return;
		}
		let style = doc.createElement("style");
		if (id) {
			style.id = id;
		}
		style.textContent = content;
		doc.head.appendChild(style);
	}

	_setSemanticSnapshotFontSize(doc) {
		let root = doc?.documentElement;
		if (!root) {
			return false;
		}
		let fontSize = this._getSemanticSnapshotNoteFontSize();
		let previewStyle = doc.getElementById(SNAPSHOT_PREVIEW_CSS_ID);
		if (previewStyle?.textContent.includes(`--citate-note-font-size: ${fontSize}`)
				|| root.style.getPropertyValue('--citate-note-font-size').trim() === fontSize) {
			return false;
		}
		if (doc.defaultView?.getComputedStyle(root)
				.getPropertyValue('--citate-note-font-size').trim() === fontSize) {
			return false;
		}
		root.style.setProperty('--citate-note-font-size', fontSize);
		return true;
	}

	_getSemanticSnapshotNoteFontSize() {
		let fontSize = parseFloat(Zotero.Prefs.get('note.fontSize'));
		if (!(fontSize >= 6)) {
			fontSize = 11;
		}
		return `${fontSize}px`;
	}

	/**
	 * Derive a page label for a snapshot annotation from the page-number /
	 * footnote-number indicators in the semantic snapshot document,
	 * e.g. "412" or "n.5". Returns "" for non-semantic snapshots or when no
	 * indicator governs the annotated passage.
	 *
	 * @param {Object} position - WADM annotation position
	 * @return {String}
	 */
	_getSemanticSnapshotAnnotationPageLabel(position) {
		try {
			let doc = this._internalReader?._primaryView?._iframeWindow?.document;
			return CitateSemanticSnapshot.getAnnotationPageLabel(doc, position);
		}
		catch (e) {
			Zotero.logError(e);
			return "";
		}
	}

	async _applySemanticSnapshotCSS() {
		let n = 0;
		while (!this._internalReader?._primaryView?._iframeWindow) {
			if (n >= 500) {
				return;
			}
			await Zotero.Promise.delay(10);
			n++;
		}
		try {
			await this._internalReader._primaryView.initializedPromise;
			let doc = this._internalReader._primaryView._iframeWindow.document;
			this._setSemanticSnapshotFontSize(doc);
			// Update legacy copies, but leave current embedded CSS untouched so an
			// already-laid-out snapshot does not pay another restyle.
			CitateSemanticSnapshot.applyCSS(doc);
			CitateSemanticSnapshot.applyBlockMetadata(doc);
		}
		catch (e) {
			Zotero.debug(`Failed to apply semantic snapshot CSS: ${e}`);
		}
	}

	async _waitForReader() {
		if (this._isReaderInitialized) {
			return;
		}
		let n = 0;
		while (!this._iframeWindow) {
			if (n >= 1000) {
				throw new Error('Waiting for reader failed');
			}
			await Zotero.Promise.delay(10);
			n++;
		}
		this._isReaderInitialized = true;
	}

	/**
	 * Return item JSON in the pdf-reader ready format
	 *
	 * @param {Zotero.Item} item
	 * @returns {Object|null}
	 */
	async _getAnnotation(item) {
		try {
			if (!item || !item.isAnnotation()) {
				return null;
			}
			let json = await Zotero.Annotations.toJSON(item);
			json.id = item.key;
			delete json.key;
			for (let key in json) {
				json[key] = json[key] || '';
			}
			json.tags = json.tags || [];
			return json;
		}
		catch (e) {
			Zotero.logError(e);
			return null;
		}
	}

	async _getReadAloudEnabledVoices() {
		try {
			return await IOUtils.readJSON(READ_ALOUD_ENABLED_VOICES_PATH);
		}
		catch {
			return {};
		}
	}

	async _setReadAloudEnabledVoices(enabledVoicesByLang) {
		let existing = await this._getReadAloudEnabledVoices();
		for (let [lang, enabledByTier] of Object.entries(enabledVoicesByLang)) {
			let existingEnabledByTier = existing[lang] || {};
			existing[lang] = { ...existingEnabledByTier, ...enabledByTier };
		}
		await IOUtils.writeJSON(READ_ALOUD_ENABLED_VOICES_PATH, existing);
		for (let reader of Zotero.Reader._readers) {
			reader._handleReadAloudEnabledVoicesChange(existing);
		}
	}

	async _getReadAloudVoiceDefaults() {
		try {
			return await IOUtils.readJSON(READ_ALOUD_VOICE_DEFAULTS_PATH);
		}
		catch {
			return {};
		}
	}

	async _setReadAloudVoiceDefaults(defaults) {
		await IOUtils.writeJSON(READ_ALOUD_VOICE_DEFAULTS_PATH, defaults);
	}

	async _processReadAloudVoiceDefaults(voices) {
		let previousDefaults = await this._getReadAloudVoiceDefaults();
		let newDefaults = {};
		for (let voice of voices) {
			newDefaults[voice.id] = voice.default ?? false;
		}

		// On first fetch, just cache and return
		if (!Object.keys(previousDefaults).length) {
			await this._setReadAloudVoiceDefaults(newDefaults);
			return;
		}

		let readAloudEnabledVoices = await this._getReadAloudEnabledVoices();
		let readAloudVoices = this._getReadAloudVoices();
		let modified = false;

		for (let voice of voices) {
			let wasDefault = previousDefaults[voice.id];
			let isDefault = newDefaults[voice.id];
			if (wasDefault === undefined || wasDefault === isDefault) continue;

			for (let [lang, langConfig] of Object.entries(readAloudEnabledVoices)) {
				let enabledIDs = langConfig?.[voice.tier];
				if (!Array.isArray(enabledIDs)) continue;

				if (!wasDefault && isDefault) {
					// false -> true: auto-enable
					if (!enabledIDs.includes(voice.id)) {
						enabledIDs.push(voice.id);
						modified = true;
					}
				}
				else if (wasDefault && !isDefault) {
					// true -> false: auto-disable, unless it's the user's selected voice
					let voiceConfig = readAloudVoices[lang];
					if (voiceConfig?.tierVoices?.[voice.tier] === voice.id) continue;
					let index = enabledIDs.indexOf(voice.id);
					if (index !== -1) {
						enabledIDs.splice(index, 1);
						modified = true;
					}
				}
			}
		}

		await this._setReadAloudVoiceDefaults(newDefaults);
		if (modified) {
			await IOUtils.writeJSON(READ_ALOUD_ENABLED_VOICES_PATH, readAloudEnabledVoices);
		}
	}

	_getReadAloudVoices() {
		try {
			return JSON.parse(Zotero.Prefs.get('reader.readAloudVoices'));
		}
		catch {
			return {};
		}
	}

	_setReadAloudVoice({ lang, region, voice, speed, tier }) {
		let existing = this._getReadAloudVoices()[lang] || {};
		let tierVoices = { ...existing.tierVoices };
		if (tier) {
			// Push to the end of the object
			delete tierVoices[tier];
			tierVoices[tier] = voice;
		}
		Zotero.Prefs.set('reader.readAloudVoices', JSON.stringify({
			...this._getReadAloudVoices(),
			[lang]: { region, voice, speed, tierVoices },
		}));
	}
	
	_setReadAloudStatus(_status) {
		// Do nothing in the base class -- instance types override this
	}

	_getReadAloudRemoteInterface(targetWindow) {
		if (!this._window) return null;
		// Wrap return values in child window Promises to avoid permissions errors
		let audioCache = this._window.caches.open('read-aloud');
		return {
			getVoices: () => {
				return new targetWindow.Promise(async (resolve) => {
					let apiKey = await Zotero.Sync.Data.Local.getAPIKey();
					let client = Zotero.Sync.Runner.getAPIClient({ apiKey });
					let result = await client.getReadAloudVoices();
					resolve(Cu.cloneInto(result, targetWindow));
				});
			},

			getAudio: (segment, voice) => {
				return new targetWindow.Promise(async (resolve) => {
					let cacheURL = 'https://read-aloud.zotero.invalid/audio?'
						+ new URLSearchParams({ voice: voice.id, text: segment.text });
					let cache;
					try {
						cache = await audioCache;
						let cached = await cache.match(cacheURL);
						if (cached) {
							resolve(Cu.cloneInto({ audio: await cached.blob() }, targetWindow));
							return;
						}
					}
					catch (e) {
						Zotero.logError(e);
					}
					let apiKey = segment === 'sample' ? null : await Zotero.Sync.Data.Local.getAPIKey();
					let client = Zotero.Sync.Runner.getAPIClient({ apiKey });
					let result = await client.getReadAloudAudio(segment, voice.id);
					if (result.audio && cache) {
						try {
							await cache.put(cacheURL, new Response(result.audio));
						}
						catch (e) {
							Zotero.logError(e);
						}
					}
					resolve(Cu.cloneInto(result, targetWindow));
				});
			},

			getCreditsRemaining: () => {
				return new targetWindow.Promise(async (resolve) => {
					let apiKey = await Zotero.Sync.Data.Local.getAPIKey();
					let client = Zotero.Sync.Runner.getAPIClient({ apiKey });
					resolve(Cu.cloneInto(await client.getReadAloudCreditsRemaining(), targetWindow));
				});
			},

			resetCredits: () => {
				return new targetWindow.Promise(async (resolve) => {
					let apiKey = await Zotero.Sync.Data.Local.getAPIKey();
					let client = Zotero.Sync.Runner.getAPIClient({ apiKey });
					resolve(Cu.cloneInto(await client.resetReadAloudCredits(), targetWindow));
				});
			},
		};
	}

	async _showReadAloudGuidance() {
		await this._internalReader._primaryView.initializedPromise;

		// Anchor to the toolbar button in the iframe
		let readAloudButton = this._iframeWindow.document.getElementById('read-aloud');
		if (!readAloudButton) return;

		let guidancePanel = this._window.document.createXULElement('guidance-panel');
		guidancePanel.setAttribute('about', 'readAloud');
		guidancePanel.setAttribute('position', 'after_end');
		guidancePanel.setAttribute('noautohide', 'true');
		this._popupset.append(guidancePanel);
		this._readAloudGuidancePanel = guidancePanel;
		await guidancePanel.show({ forEl: readAloudButton });
	}

	_hideReadAloudGuidance() {
		if (this._readAloudGuidancePanel) {
			this._readAloudGuidancePanel.hide();
			this._readAloudGuidancePanel = null;
		}
	}

	async _openReadAloudFirstRunDialog({ lang, ftl }) {
		this._hideReadAloudGuidance();
		let io = {
			dataIn: {
				lang,
				readAloudEnabledVoices: await this._getReadAloudEnabledVoices(),
				ftl,
				getReadAloudRemoteInterface: win => this._getReadAloudRemoteInterface(win),
			},
			dataOut: null,
			openVoicesDialog: ({ tier }) => {
				setTimeout(async () => {
					await this._openReadAloudVoicesDialog({ lang, tier, ftl });
					io.updateEnabledVoices?.(await this._getReadAloudEnabledVoices());
				});
			},
		};
		this._window.openDialog(
			'chrome://zotero/content/readAloudFirstRunDialog.xhtml',
			'',
			'chrome,modal,centerscreen,resizable=no',
			io,
		);
		if (io.dataOut) {
			let { lang, region, voice, speed, tier } = io.dataOut;
			this._setReadAloudVoice({ lang, region, voice, speed, tier });
			this._internalReader.toggleReadAloudPopup(true);
		}
	}

	async _openReadAloudVoicesDialog({ lang, tier, ftl }) {
		let io = {
			dataIn: {
				lang,
				tier,
				readAloudEnabledVoices: await this._getReadAloudEnabledVoices(),
				ftl,
				getReadAloudRemoteInterface: win => this._getReadAloudRemoteInterface(win),
			},
			dataOut: null,
		};
		this._window.openDialog(
			'chrome://zotero/content/readAloudVoicesDialog.xhtml',
			'',
			'chrome,modal,centerscreen,resizable=no',
			io,
		);
		if (io.dataOut) {
			await this._setReadAloudEnabledVoices(io.dataOut);
		}
	}
}

class ReaderTab extends ReaderInstance {
	constructor(options) {
		super(options);
		this._sidebarWidth = options.sidebarWidth;
		this._sidebarOpen = options.sidebarOpen;
		this._contextPaneOpen = options.contextPaneOpen;
		this._bottomPlaceholderHeight = options.bottomPlaceholderHeight;
		this._showContextPaneToggle = true;
		this._window = Services.wm.getMostRecentWindow('navigator:browser');
		let existingTabID = options.tabID;
		let select = !options.background;
		// If an unloaded tab for this item already exists, load the reader in it.
		// Otherwise, create a new tab
		if (existingTabID) {
			this.tabID = existingTabID;
			this._tabContainer = this._window.document.getElementById(existingTabID);
		}
		else {
			let { id, container } = this._window.Zotero_Tabs.add({
				id: options.tabID,
				type: 'reader',
				title: options.title || '',
				index: options.index,
				data: {
					itemID: this._item.id
				},
				select,
				preventJumpback: options.preventJumpback
			});
			this.tabID = id;
			this._tabContainer = container;
		}

		// Adopt a preloaded browser with reader.html already loaded, if one is
		// available, to skip the reader bundle load/parse cost
		let preloaded = Zotero.Reader._takePreloadedBrowser(this._window);
		this._usedPreloadedBrowser = !!preloaded;
		if (preloaded) {
			this._tabContainer = this._adoptPreloadedContainer(preloaded);
			this._iframe = preloaded.browser;
		}
		else {
			this._iframe = this._window.document.createXULElement('browser');
			this._iframe.setAttribute('class', 'reader');
			this._iframe.setAttribute('flex', '1');
			this._iframe.setAttribute('type', 'content');
			this._iframe.setAttribute('transparent', 'true');
			this._iframe.setAttribute('src', 'resource://zotero/reader/reader.html');
			this._tabContainer.appendChild(this._iframe);
		}
		this._iframe.docShell.windowDraggingAllowed = true;

		this._popupset = this._window.document.createXULElement('popupset');
		this._tabContainer.appendChild(this._popupset);

		this._window.addEventListener('DOMContentLoaded', this._handleLoad);
		this._window.addEventListener('pointerdown', this._handlePointerDown);
		this._window.addEventListener('pointerup', this._handlePointerUp);

		this._iframe.setAttribute('tooltip', 'html-tooltip');

		// If the preloaded browser had already finished loading, run the
		// DOMContentLoaded handler work immediately
		if (preloaded && preloaded.iframeWindow) {
			this._initAdoptedIframeWindow(preloaded.iframeWindow);
		}

		this._onToggleSidebarCallback = (open) => {
			if (open) {
				this._window.Zotero_Tabs.updateSidebarLayout({ width: true });
			}
			else {
				this._window.Zotero_Tabs.updateSidebarLayout({ width: false });
			}

			if (options.onToggleSidebar) {
				options.onToggleSidebar(open);
			}
		};
		
		this._onChangeSidebarWidthCallback = (width) => {
			this._window.Zotero_Tabs.updateSidebarLayout({ width });

			if (options.onChangeSidebarWidth) {
				options.onChangeSidebarWidth(width);
			}
		};

		this._open({ location: options.location, secondViewState: options.secondViewState }).then(() => {
			this._tabContainer.addEventListener('tab-bottom-placeholder-resize', (event) => {
				this.setBottomPlaceholderHeight(event.detail.height);
			});

			this._tabContainer.addEventListener('tab-context-pane-toggle', (event) => {
				this.setContextPaneOpen(event.detail.open);
			});

			this._tabContainer.addEventListener('tab-selection-change', (event) => {
				if (event.detail.selected) {
					this._updateLayout();
				}
			});
			if (select) {
				this._updateLayout();
			}
		});
	}
	
	close() {
		this._window.removeEventListener('DOMContentLoaded', this._handleLoad);
		this._window.removeEventListener('pointerdown', this._handlePointerDown);
		this._window.removeEventListener('pointerup', this._handlePointerUp);
		if (this.tabID) {
			this._window.Zotero_Tabs.close(this.tabID);
		}
	}

	_handleLoad = (event) => {
		if (this._iframe && this._iframe.contentWindow && this._iframe.contentWindow.document === event.target) {
			this._window.removeEventListener('DOMContentLoaded', this._handleLoad);
			this._iframeWindow = this._iframe.contentWindow;
			this._iframeWindow.addEventListener('error', event => Zotero.logError(event.error));
			this._wrapConsole();
			this._iframe.addEventListener('contextmenu', this._handleReaderTextboxContextMenuOpen);
		}
	};

	// Make the preloaded container this tab's container: the browser inside it
	// must never be reparented, or its docShell would be destroyed and
	// reader.html reloaded, so the tab id moves to the preloaded container
	// instead
	_adoptPreloadedContainer(preloaded) {
		let placeholder = this._window.document.getElementById(this.tabID);
		if (placeholder && placeholder !== preloaded.container) {
			placeholder.remove();
		}
		preloaded.container.id = this.tabID;
		// Removing the placeholder shifts deck child indices, and the selected
		// tab's container may now be at a different position, so re-resolve it
		let tabs = this._window.Zotero_Tabs;
		let selectedIndex = Array.from(tabs.deck.children).findIndex(x => x.id == tabs.selectedID);
		if (selectedIndex !== -1 && tabs.deck.selectedIndex !== selectedIndex) {
			tabs.deck.selectedIndex = selectedIndex;
		}
		return preloaded.container;
	}

	// Same work _handleLoad() would do, for an adopted browser whose
	// DOMContentLoaded fired before this instance existed
	_initAdoptedIframeWindow(iframeWindow) {
		this._window.removeEventListener('DOMContentLoaded', this._handleLoad);
		this._iframeWindow = iframeWindow;
		this._iframeWindow.addEventListener('error', event => Zotero.logError(event.error));
		this._wrapConsole();
		this._iframe.addEventListener('contextmenu', this._handleReaderTextboxContextMenuOpen);
	}

	// We don't want to send fake pointerup event, if pointerdown and pointerup was in the same iframe
	_handlePointerDown = (event) => {
		if (this._window.Zotero_Tabs.selectedID === this.tabID
			&& event.target.closest('#outerContainer')) {
			this._pointerDownWindow = event.target.ownerDocument.defaultView;
		}
	};

	// This is a nonsense work-around to trigger mouseup and pointerup
	// events in PDF reader iframe when mouse up happens over another iframe
	// i.e. note-editor. There should be a better way to solve this
	_handlePointerUp = (event) => {
		try {
			var _window = event.target.ownerDocument.defaultView;
			if (this._window.Zotero_Tabs.selectedID === this.tabID
				// If the event isn't inside a reader PDF.js iframe, or isn't the same iframe (if using split view)
				&& (!event.target.closest('#outerContainer') || this._pointerDownWindow !== _window)
				&& this._pointerDownWindow
			) {
				let evt = new this._internalReader._primaryView._iframeWindow.MouseEvent('mouseup', { ...event, bubbles: false });
				this._internalReader._primaryView._iframeWindow.dispatchEvent(evt);
				this._internalReader._secondaryView?._iframeWindow.dispatchEvent(evt);
				if (evt.defaultPrevented) {
					event.preventDefault();
					return;
				}
				if (evt.clickEventPrevented && evt.clickEventPrevented()) {
					event.preventClickEvent();
				}
				evt = new this._internalReader._primaryView._iframeWindow.PointerEvent('pointerup', { ...event, bubbles: false });
				this._internalReader._primaryView._iframeWindow.dispatchEvent(evt);
				this._internalReader._secondaryView?._iframeWindow.dispatchEvent(evt);
				if (evt.defaultPrevented) {
					event.preventDefault();
				}
			}
			this._pointerDownWindow = null;
		}
		catch (e) {
			if (!e.message.includes("can't access dead object")) {
				Zotero.logError(e);
			}
		}
	};

	_setTitleValue() {}

	_addToNote(annotations) {
		annotations = annotations.map(x => ({ ...x, attachmentItemID: this._item.id }));
		if (!this._window.ZoteroContextPane) {
			return;
		}
		let noteEditor = this._window.ZoteroContextPane.activeEditor;
		if (!noteEditor) {
			return;
		}
		let editorInstance = noteEditor.getCurrentInstance();
		if (editorInstance) {
			editorInstance.focus();
			editorInstance.insertAnnotations(annotations);
		}
	}

	_setReadAloudStatus(status) {
		if (status.active) {
			this._hideReadAloudGuidance();
		}
		if (status.active && !status.paused) {
			// Wake up the docShell even if this tab is in the background,
			// so event-loop tasks run immediately. Without this, playing
			// sometimes doesn't take effect immediately.
			this._iframe.docShellIsActive = true;

			// If this tab was unpaused, pause all others
			for (let reader of Zotero.Reader._readers) {
				if (reader === this) continue;
				try {
					reader.toggleReadAloudPaused(true);
				}
				catch (e) {
					// Failed to pause the other reader.
					// This seems to be caused by the _internalReader being a
					// dead object. Not clear why, but we can log and continue;
					// if the other reader is dead, it's not playing audio.
					Zotero.logError(e);
				}
			}
		}
		this._window.Zotero_Tabs.setAudioStatus(this.tabID, status);
	}
	
	toggleReadAloudPaused(paused = undefined) {
		this._internalReader.toggleReadAloudPaused(paused);
	}

	_updateLayout() {
		let { sidebarState } = this._window.Zotero_Tabs.updateSidebarLayout();
		this.toggleSidebar(sidebarState.open);
		this.setSidebarWidth(sidebarState.width);
	}
}


class ReaderWindow extends ReaderInstance {
	constructor(options) {
		super(options);
		this._sidebarWidth = options.sidebarWidth;
		this._sidebarOpen = options.sidebarOpen;
		this._contextPaneOpen = false;
		this._bottomPlaceholderHeight = 0;
		this._onClose = options.onClose;

		let win = Services.wm.getMostRecentWindow('navigator:browser');
		if (!win) return;

		this._window = win.open(
			'chrome://zotero/content/reader.xhtml', '', 'chrome,resizable'
		);

		this._window.addEventListener('DOMContentLoaded', (event) => {
			if (event.target === this._window.document) {
				this._popupset = this._window.document.getElementById('zotero-reader-popupset');
				this._window.onFileMenuOpen = this._onFileMenuOpen.bind(this);
				this._window.onEditMenuOpen = this._onEditMenuOpen.bind(this);
				this._window.onGoMenuOpen = this._onGoMenuOpen.bind(this);
				this._window.onViewMenuOpen = this._onViewMenuOpen.bind(this);
				this._window.onWindowMenuOpen = this._onWindowMenuOpen.bind(this);
				this._window.reader = this;
				this._iframe = this._window.document.getElementById('reader');
				this._iframe.docShell.windowDraggingAllowed = true;
			}

			if (this._iframe.contentWindow && this._iframe.contentWindow.document === event.target) {
				this._iframeWindow = this._window.document.getElementById('reader').contentWindow;
				this._iframeWindow.addEventListener('error', event => Zotero.logError(event.error));
				this._wrapConsole();
					this._iframe.addEventListener('contextmenu', this._handleReaderTextboxContextMenuOpen);
			}

			this._switchReaderSubtype(this._type);
		});

		this._open({ state: options.state, location: options.location, secondViewState: options.secondViewState });
	}

	_switchReaderSubtype(subtype) {
		// Do the same as in standalone.js
		this._window.document.querySelectorAll(
			'.menu-type-reader.pdf, .menu-type-reader.epub, .menu-type-reader.snapshot'
		).forEach(el => el.hidden = true);
		this._window.document.querySelectorAll('.menu-type-reader.' + subtype).forEach(el => el.hidden = false);
	}

	close() {
		this.uninit();
		this._window.close();
		this._onClose();
	}

	_setTitleValue(title) {
		// Tab titles render Citeproc.js markup. There's no good way
		// to show rich text in a window title, but we can at least
		// strip the markup.
		this._window.document.title = Zotero.Utilities.Internal.renderItemTitle(title);
	}

	_onFileMenuOpen(event, popup) {
		if (event.target !== popup) {
			return;
		}
		let item = Zotero.Items.get(this._item.id);
		let library = Zotero.Libraries.get(item.libraryID);
		
		let transferFromPDFMenuitem = this._window.document.getElementById('menu_transferFromPDF');
		let importFromEPUBMenuitem = this._window.document.getElementById('menu_importFromEPUB');
		
		if (item
			&& library.filesEditable
			&& library.editable
			&& !(item.deleted || item.parentItem && item.parentItem.deleted)) {
			let annotations = item.getAnnotations();
			let canTransferFromPDF = annotations.find(x => x.annotationIsExternal);
			transferFromPDFMenuitem.setAttribute('disabled', !canTransferFromPDF);
			importFromEPUBMenuitem.setAttribute('disabled', false);
		}
		else {
			transferFromPDFMenuitem.setAttribute('disabled', true);
			importFromEPUBMenuitem.setAttribute('disabled', true);
		}

		this.onUpdateCustomMenus(event, 'file', popup);
	}

	_onEditMenuOpen(event, popup) {
		if (event.target !== popup) {
			return;
		}
		this._window.goUpdateGlobalEditMenuItems(true);

		this.onUpdateCustomMenus(event, 'edit', popup);
	}

	_onViewMenuOpen(event, popup) {
		if (event.target !== popup) {
			return;
		}
		if (this._type === 'pdf' || this._type === 'epub') {
			this._window.document.getElementById('view-menuitem-no-spreads').setAttribute('checked', this._internalReader.spreadMode === 0);
			this._window.document.getElementById('view-menuitem-odd-spreads').setAttribute('checked', this._internalReader.spreadMode === 1);
			this._window.document.getElementById('view-menuitem-even-spreads').setAttribute('checked', this._internalReader.spreadMode === 2);
		}
		if (this._type === 'pdf') {
			this._window.document.getElementById('view-menuitem-vertical-scrolling').setAttribute('checked', this._internalReader.scrollMode === 0);
			this._window.document.getElementById('view-menuitem-horizontal-scrolling').setAttribute('checked', this._internalReader.scrollMode === 1);
			this._window.document.getElementById('view-menuitem-wrapped-scrolling').setAttribute('checked', this._internalReader.scrollMode === 2);
			this._window.document.getElementById('view-menuitem-hand-tool').setAttribute('checked', this._internalReader.toolType === 'hand');
			this._window.document.getElementById('view-menuitem-zoom-auto').setAttribute('checked', this._internalReader.zoomAutoEnabled);
			this._window.document.getElementById('view-menuitem-zoom-page-width').setAttribute('checked', this._internalReader.zoomPageWidthEnabled);
			this._window.document.getElementById('view-menuitem-zoom-page-height').setAttribute('checked', this._internalReader.zoomPageHeightEnabled);
		}
		else if (this._type === 'epub') {
			this._window.document.getElementById('view-menuitem-scrolled').setAttribute('checked', this._internalReader.flowMode === 'scrolled');
			this._window.document.getElementById('view-menuitem-paginated').setAttribute('checked', this._internalReader.flowMode === 'paginated');
		}
		this._window.document.getElementById('view-menuitem-split-vertically').setAttribute('checked', this._internalReader.splitType === 'vertical');
		this._window.document.getElementById('view-menuitem-split-horizontally').setAttribute('checked', this._internalReader.splitType === 'horizontal');

		this.onUpdateCustomMenus(event, 'view', popup);
	}

	_onGoMenuOpen(event, popup) {
		if (event.target !== popup) {
			return;
		}
		let keyBack = this._window.document.getElementById('key_back');
		let keyForward = this._window.document.getElementById('key_forward');

		if (Zotero.isMac) {
			keyBack.setAttribute('key', '[');
			keyBack.setAttribute('modifiers', 'meta');
			keyForward.setAttribute('key', ']');
			keyForward.setAttribute('modifiers', 'meta');
		}
		else {
			keyBack.setAttribute('keycode', 'VK_LEFT');
			keyBack.setAttribute('modifiers', 'alt');
			keyForward.setAttribute('keycode', 'VK_RIGHT');
			keyForward.setAttribute('modifiers', 'alt');
		}

		let menuItemBack = this._window.document.getElementById('go-menuitem-back');
		let menuItemForward = this._window.document.getElementById('go-menuitem-forward');
		menuItemBack.setAttribute('key', 'key_back');
		menuItemForward.setAttribute('key', 'key_forward');

		if (['pdf', 'epub'].includes(this._type)) {
			this._window.document.getElementById('go-menuitem-first-page').setAttribute('disabled', !this._internalReader.canNavigateToFirstPage);
			this._window.document.getElementById('go-menuitem-last-page').setAttribute('disabled', !this._internalReader.canNavigateToLastPage);
		}
		this._window.document.getElementById('go-menuitem-back').setAttribute('disabled', !this._internalReader.canNavigateBack);
		this._window.document.getElementById('go-menuitem-forward').setAttribute('disabled', !this._internalReader.canNavigateForward);

		this.onUpdateCustomMenus(event, 'go', popup);
	}

	_onWindowMenuOpen(event, popup) {
		if (event.target !== popup) {
			return;
		}

		this.onUpdateCustomMenus(event, 'window', popup);
	}

	onUpdateCustomMenus = function (event, type, popup) {
		let tabType = "reader";
		let tabSubType = this._type;
		Zotero.MenuManager.updateMenuPopup(popup, `reader/menubar/${type}`, {
			event,
			tabType,
			tabSubType,
			tabID: undefined,
			getContext: () => ({
				items: this._item ? [this._item] : [],
				tabType,
				tabSubType,
			})
		});
	};
}


class ReaderPreview extends ReaderInstance {
	// TODO: implement these inside reader after redesign is done there
	static CSS = {
		global: `
		#split-view, .split-view {
			top: 0 !important;
			inset-inline-start: 0 !important;
		}
		#reader-ui {
			display: none !important;
		}`,
		pdf: `
		#mainContainer {
			/* Hide left-side vertical line */
			margin-inline-start: -1px;
		}
		#viewerContainer {
			overflow: hidden;
		}
		.pdfViewer {
			padding: 6px 0px;
		}
		.pdfViewer .page {
			border-radius: 5px;
			box-shadow: none;
		}
		.pdfViewer .page::before {
			content: "";
			position: absolute;
			height: 100%;
			width: 100%;
			border-radius: 5px;
		}
		@media (prefers-color-scheme: light) {
			body #viewerContainer {
				background-color: #f2f2f2 !important;
			}
			.pdfViewer .page::before {
				box-shadow: inset 0 0 0px 1px #0000001a;
			}
		}
		@media (prefers-color-scheme: dark) {
			body #viewerContainer {
				background-color: #303030 !important;
			}
			.pdfViewer .page::before {
				box-shadow: inset 0 0 0px 1px #ffffff1f;
			}
		}`,
		epub: `
		body.flow-mode-paginated {
			margin: 8px !important;
		}
		body.flow-mode-paginated > .sections {
			min-height: calc(100vh - 16px);
			max-height: calc(100vh - 16px);
		}
		body.flow-mode-paginated > .sections.spread-mode-odd {
			column-width: calc(50vw - 16px);
		}
		body.flow-mode-paginated replaced-body img, body.flow-mode-paginated replaced-body svg,
		body.flow-mode-paginated replaced-body audio, body.flow-mode-paginated replaced-body video {
			max-width: calc(50vw - 16px) !important;
			max-height: calc(100vh - 16px) !important;
		}
		body.flow-mode-paginated replaced-body .table-like {
			max-height: calc(100vh - 16px);
		}
		`,
		snapshot: `
		html {
			pointer-events: none !important;
			user-select: none !important;
			min-width: 1024px;
			overflow-x: hidden;
			overflow-anchor: none;
		}
		
		body {
			overflow-y: visible;
			overflow-anchor: none;
		}

		html.citate-semantic-snapshot-preview {
			min-width: 0 !important;
		}

		html.citate-semantic-snapshot-preview ${SEMANTIC_BODY} > .document {
			width: var(--citate-snapshot-layout-width, auto) !important;
			max-width: none !important;
		}

		html.citate-generic-snapshot-preview {
			min-width: var(--citate-snapshot-layout-width, 0) !important;
			width: var(--citate-snapshot-layout-width, auto);
		}

		html.citate-generic-snapshot-preview body {
			min-width: 0 !important;
		}

		${SEMANTIC_BODY},
		${SEMANTIC_BODY} * {
			pointer-events: auto !important;
			user-select: text !important;
		}

		${SEMANTIC_BODY} #annotation-overlay,
		${SEMANTIC_BODY} #annotation-overlay * {
			pointer-events: none !important;
		}

		${SEMANTIC_BODY} > .document {
			box-sizing: border-box;
			margin-inline: 0 !important;
			padding-inline: .5rem !important;
		}

		/* The preview's side margin is only .5rem: toned boxes take .35rem of
		   it, leaving a .15rem gap to the pane bounds, with the text keeping
		   its normal column position (same rule as the full reader's 1.4rem
		   of 2rem) */
		${SEMANTIC_BODY} :is(.opinion.concurrence, .opinion.dissent, .opinion.separate, .subdocument[class*="tone-"]) {
			padding-inline: .35rem !important;
			margin-inline: -.35rem !important;
		}

		${SEMANTIC_BODY}.citate-condensed-snapshot .documentHeader,
		${SEMANTIC_BODY}.citate-condensed-snapshot .citate-condensed-hidden {
			display: none !important;
		}

		${SEMANTIC_BODY}.citate-condensed-snapshot > .document {
			padding-block-start: 0 !important;
		}

		${SEMANTIC_BODY}.citate-condensed-snapshot > .document > :is(.opinion, .subdocument):first-of-type {
			margin-block-start: 0 !important;
		}

		${SEMANTIC_BODY}.citate-condensed-snapshot > .document > :is(.opinion, .subdocument):first-of-type > :is(${CONDENSED_HEAD_SELECTOR}):first-of-type {
			margin-block-start: 0 !important;
		}

		${SEMANTIC_BODY} .citate-snapshot-omission {
			display: block;
			box-sizing: border-box;
			width: 100%;
			margin: .85rem 0;
			padding: .15rem 0;
			border: 0;
			background: transparent;
			color: #8a7d6c;
			cursor: pointer;
			font: inherit;
			font-size: .9em;
			line-height: 1.2;
			pointer-events: auto !important;
			text-align: center;
		}

		${SEMANTIC_BODY} .citate-snapshot-reveal {
			animation: citate-snapshot-reveal 180ms ease-out both;
			transform-origin: top center;
			will-change: filter, opacity, transform;
		}

		@keyframes citate-snapshot-reveal {
			from {
				filter: blur(2px);
				opacity: .28;
				transform: translateY(-.2rem) scaleY(.985);
			}
			to {
				filter: blur(0);
				opacity: 1;
				transform: none;
			}
		}`,
		note: `
		html {
			min-width: 0 !important;
			overflow-x: hidden;
		}

		body.citate-note-preview {
			box-sizing: border-box;
			margin: 0;
			padding: 12px;
			user-select: text !important;
		}`
	};

	constructor(options) {
		super(options);
		this._iframe = options.iframe;
		this._iframeWindow = this._iframe.contentWindow;
		this._iframeWindow.addEventListener('error', event => Zotero.logError(event.error));
		this._snapshotPreviewWindow = null;
		this._resetSnapshotPreviewState();
		this._wrapConsole();
	}

	_getSnapshotInitialData({ item, semanticSnapshot }) {
		let initialCSS = ReaderPreview.CSS[item.isNote() ? 'note' : 'snapshot'];
		if (semanticSnapshot) {
			initialCSS = `:root { --citate-note-font-size: ${this._getSemanticSnapshotNoteFontSize()}; }\n`
				+ initialCSS;
		}
		return {
			initialCSS,
			initialCSSID: SNAPSHOT_PREVIEW_CSS_ID,
			initialRootClass: item.isNote()
				? undefined
				: semanticSnapshot
					? 'citate-semantic-snapshot-preview'
					: 'citate-generic-snapshot-preview',
		};
	}

	async _open({ state, location, secondViewState }) {
		let success;
		try {
			success = await super._open({ state, location, secondViewState, preview: true });

			this._injectCSS(this._iframeWindow.document, ReaderPreview.CSS.global);

			let ready = await this._waitForInternalReader();
			if (!ready) {
				return false;
			}

			let win = this._internalReader._primaryView._iframeWindow;
			if (this._type === "snapshot" && !this._item.isNote()) {
				this._resetSnapshotPreviewState();
				this._attachSnapshotPreviewHandlers(win);
			}
			else if (this._type === "pdf") {
				let viewer = win?.PDFViewerApplication?.pdfViewer;
				let t = 0;
				while (!viewer?.firstPagePromise && t < 100) {
					t++;
					await Zotero.Promise.delay(10);
					viewer = win?.PDFViewerApplication?.pdfViewer;
				}
				await viewer?.firstPagePromise;
				win.addEventListener("resize", this.updatePDFAttr);
				this.updatePDFAttr();
			}
			else if (this._type === "epub") {
				this.updateEPUBAttr();
			}

			this._injectCSS(
				win.document,
				ReaderPreview.CSS[this._item.isNote() ? "note" : this._type],
				SNAPSHOT_PREVIEW_CSS_ID
			);
			if (this._type === "snapshot" && !this._item.isNote()) {
				this._refreshSnapshotPreviewMode(win);
			}
			else if (this._type === "snapshot") {
				this._finishSnapshotPreviewLayout();
			}

			return success;
		}
		catch (e) {
			Zotero.warn(`Failed to load preview for attachment ${this._item?.libraryID}/${this._item?.key}: ${String(e)}`);
			this._item = null;
			return false;
		}
	}

	_resetSnapshotPreviewState() {
		this._snapshotPreviewContentBounds = null;
		this._snapshotPreviewDefaultWidth = null;
		this._snapshotPreviewCondensedBlocks = null;
		this._snapshotPreviewCondensedBlocksDocument = null;
		this._snapshotPreviewExpanded = false;
		this._snapshotPreviewCollapsePending = false;
	}

	_getSnapshotPreviewWindow() {
		return this._internalReader?._primaryView?._iframeWindow;
	}

	_getSnapshotDocumentSignature(win = this._getSnapshotPreviewWindow()) {
		let text = win?.document?.body?.textContent || "";
		let hash = 0;
		for (let i = 0; i < text.length; i++) {
			hash = ((hash * 31) + text.charCodeAt(i)) >>> 0;
		}
		return `${text.length}:${hash.toString(16)}`;
	}

	_attachSnapshotPreviewHandlers(win = this._getSnapshotPreviewWindow()) {
		if (!win || this._snapshotPreviewWindow === win) {
			return;
		}
		this._detachSnapshotPreviewHandlers();
		win.addEventListener("resize", this.updateSnapshotAttr, true);
		win.addEventListener("blur", this._handleSnapshotPreviewBlur, true);
		win.addEventListener("copy", this._handleSnapshotPreviewCopy, true);
		win.addEventListener("keydown", this._handleSnapshotPreviewKeyDown, true);
		win.addEventListener("mousedown", this._handleSnapshotPreviewPointerEvent, true);
		win.addEventListener("mouseup", this._handleSnapshotPreviewPointerEvent, true);
		win.addEventListener("click", this._handleSnapshotPreviewPointerEvent, true);
		win.addEventListener("dblclick", this._handleSnapshotPreviewDoubleClick, true);
		this._snapshotPreviewWindow = win;
	}

	_detachSnapshotPreviewHandlers(win = this._snapshotPreviewWindow) {
		if (!win) {
			return;
		}
		try {
			win.removeEventListener("resize", this.updateSnapshotAttr, true);
			win.removeEventListener("blur", this._handleSnapshotPreviewBlur, true);
			win.removeEventListener("copy", this._handleSnapshotPreviewCopy, true);
			win.removeEventListener("keydown", this._handleSnapshotPreviewKeyDown, true);
			win.removeEventListener("mousedown", this._handleSnapshotPreviewPointerEvent, true);
			win.removeEventListener("mouseup", this._handleSnapshotPreviewPointerEvent, true);
			win.removeEventListener("click", this._handleSnapshotPreviewPointerEvent, true);
			win.removeEventListener("dblclick", this._handleSnapshotPreviewDoubleClick, true);
		}
		catch (e) {
			if (!e.message?.includes("can't access dead object")) {
				Zotero.logError(e);
			}
		}
		if (win === this._snapshotPreviewWindow) {
			this._snapshotPreviewWindow = null;
		}
	}

	async swapItem(itemID, { state, location = {}, secondViewState } = {}) {
		let started = Date.now();
		let bucketStarted = started;
		let timings = {};
		let success = false;
		let previousItemID = this._item?.id || "none";
		let previousItemKey = this._item?.key || "none";
		let targetItemKey = "none";
		let dataURL = "none";
		let loadedBase = "none";
		let loadedURL = "none";
		let docSignature = "none";
		let mark = (name) => {
			timings[name] = Date.now() - bucketStarted;
			bucketStarted = Date.now();
		};
		let time = name => timings[name] === undefined ? 'n/a' : `${timings[name]}ms`;

		try {
			if (this._type !== "snapshot" || !this._internalReader) {
				throw new Error("ReaderPreview.swapItem only supports initialized DOM previews");
			}

			await this._flushState();
			mark('flush');

			this._detachSnapshotPreviewHandlers();

			let item = Zotero.Items.get(itemID);
			if (!item || !(item.isNote() || item.attachmentReaderType === "snapshot")) {
				throw new Error(`Cannot swap DOM preview to unsupported item ${itemID}`);
			}
			targetItemKey = item.key;

			this._item = item;
			this._type = item.isNote() ? "snapshot" : item.attachmentReaderType;

			let data = await this._getData();
			dataURL = data.url || "none";
			mark('data');

			let primaryViewState = state || (await this._getState());
			mark('state');

			let annotationItems = this._item.isNote() ? [] : this._item.getAnnotations();
			let annotations = (await Promise.all(annotationItems.map(x => this._getAnnotation(x)))).filter(x => x);
			this.annotationItemIDs = annotationItems.map(x => x.id);
			mark('annotations');

			this._resetSnapshotPreviewState();
			let reloadOptions = {
				primaryViewState,
				location,
				annotations
			};
			if (secondViewState !== undefined) {
				reloadOptions.secondaryViewState = secondViewState;
			}
			await this._internalReader.reload(
				Components.utils.cloneInto(data, this._iframeWindow),
				Components.utils.cloneInto(reloadOptions, this._iframeWindow)
			);
			mark('reload');

			let ready = await this._waitForInternalReader();
			mark('ready');
			if (!ready) {
				throw new Error(`Timed out waiting for swapped snapshot preview ${itemID}`);
			}

			let semanticStarted = Date.now();
			await this._applySemanticSnapshotCSS();
			let win = this._getSnapshotPreviewWindow();
			if (!win?.document) {
				throw new Error(`Swapped snapshot preview ${itemID} did not create a view document`);
			}
			loadedBase = win.document.head.querySelector('base')?.href || "none";
			loadedURL = win.document.location.href || "none";
			docSignature = this._getSnapshotDocumentSignature(win);
			this._injectCSS(
				win.document,
				ReaderPreview.CSS[this._item.isNote() ? "note" : this._type],
				SNAPSHOT_PREVIEW_CSS_ID
			);
			if (!this._item.isNote()) {
				this._attachSnapshotPreviewHandlers(win);
				this._refreshSnapshotPreviewMode(win);
			}
			else {
				this._finishSnapshotPreviewLayout();
			}
			timings.semantic = Date.now() - semanticStarted;
			success = true;
			return true;
		}
		catch (e) {
			Zotero.warn(`Failed to swap preview for attachment ${itemID}: ${String(e)}`);
			return false;
		}
		finally {
			let message = `Citate snapshot preview swap: `
				+ `fromItemID=${previousItemID}, `
				+ `fromKey=${previousItemKey}, `
				+ `toItemID=${itemID}, `
				+ `toKey=${targetItemKey}, `
				+ `dataURL=${dataURL}, `
				+ `loadedBase=${loadedBase}, `
				+ `loadedURL=${loadedURL}, `
				+ `docSignature=${docSignature}, `
				+ `flush=${time('flush')}, `
				+ `data=${time('data')}, `
				+ `state=${time('state')}, `
				+ `annotations=${time('annotations')}, `
				+ `reload=${time('reload')}, `
				+ `ready=${time('ready')}, `
				+ `semantic=${time('semantic')}, `
				+ `total=${Date.now() - started}ms, `
				+ `success=${success}`;
			Zotero.debug(message, 5);
			Zotero.CitatePerfLog?.write(message);
		}
	}

	uninit() {
		if (this._type === "snapshot") {
			this._detachSnapshotPreviewHandlers();
		}
		else if (this._type === "pdf") {
			this._internalReader?._primaryView?._iframeWindow.removeEventListener(
				"resize", this.updatePDFAttr);
		}
		super.uninit();
	}

	/**
	 * Goto previous/next page
	 * @param {"prev" | "next"} type goto previous or next page
	 * @returns {void}
	 */
	goto(type) {
		if (type === "prev") {
			this._internalReader.navigateToPreviousPage();
		}
		else {
			this._internalReader.navigateToNextPage();
		}
	}

	/**
	 * Check if can goto previous/next page
	 * @param {"prev" | "next"} type goto previous or next page
	 * @returns {boolean}
	 */
	canGoto(type) {
		if (type === "prev") {
			return this._internalReader?._state?.primaryViewStats?.canNavigateToPreviousPage;
		}
		else {
			return this._internalReader?._state?.primaryViewStats?.canNavigateToNextPage;
		}
	}

	_isTransient() {
		return true;
	}

	_isReadOnly() {
		return true;
	}

	async _getState() {
		if (this._type === "pdf") {
			return { pageIndex: 0, scale: "page-height", scrollMode: 0, spreadMode: 0 };
		}
		else if (this._type === "epub") {
			return Object.assign(await super._getState(), {
				scale: 1,
				flowMode: "paginated",
				spreadMode: 0
			});
		}
		else if (this._type === "snapshot") {
			return { scale: 1, scrollYPercent: 0 };
		}
		return super._getState();
	}

	updateTitle() {}

	getOpenLocationFromPreviewEvent(event) {
		if (this._type !== "snapshot") {
			return null;
		}
		let win = this._internalReader?._primaryView?._iframeWindow;
		let doc = win?.document;
		if (!doc) {
			return null;
		}
		let iframeRect = this._iframe.getBoundingClientRect();
		let x = event.clientX - iframeRect.left;
		let y = event.clientY - iframeRect.top;
		return this._getOpenLocationFromSnapshotPoint(doc, x, y);
	}

	_handleSnapshotPreviewDoubleClick = (event) => {
		let doc = event.target?.ownerDocument;
		if (!this._isSemanticSnapshotDocument(doc)) {
			return;
		}
		event.preventDefault();
		event.stopImmediatePropagation();
		let options = {
			location: this._getOpenLocationFromSnapshotPoint(doc, event.clientX, event.clientY) || {}
		};
		let pane = Zotero.getMainWindow()?.ZoteroPane;
		if (!pane) {
			return;
		}
		try {
			pane.viewAttachment(this._item.id, event, false, options).catch(e => Zotero.logError(e));
		}
		catch (e) {
			Zotero.logError(e);
		}
	};

	_handleSnapshotPreviewKeyDown = (event) => {
		if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) {
			return;
		}
		if (event.key?.toLowerCase() !== 'c') {
			return;
		}
		let doc = event.target?.ownerDocument;
		if (!this._isSemanticSnapshotDocument(doc)) {
			return;
		}
		let text = this._getSnapshotPreviewSelectionText(doc);
		if (!text) {
			return;
		}
		try {
			this._copySnapshotPreviewText(text);
		}
		catch (e) {
			Zotero.logError(e);
			return;
		}
		event.preventDefault();
		event.stopImmediatePropagation();
	};

	_handleSnapshotPreviewCopy = (event) => {
		let doc = event.target?.ownerDocument;
		if (!this._isSemanticSnapshotDocument(doc)) {
			return;
		}
		let text = this._getSnapshotPreviewSelectionText(doc);
		if (!text) {
			return;
		}
		if (event.clipboardData) {
			event.clipboardData.setData('text/plain', text);
		}
		else {
			this._copySnapshotPreviewText(text);
		}
		event.preventDefault();
		event.stopImmediatePropagation();
	};

	_getSnapshotPreviewSelectionText(doc) {
		let selection = doc.defaultView?.getSelection();
		if (!selection || selection.isCollapsed) {
			return "";
		}
		return selection.toString();
	}

	_copySnapshotPreviewText(text) {
		Zotero.Utilities.Internal.copyTextToClipboard(text);
	}

	_handleSnapshotPreviewPointerEvent = (event) => {
		let doc = event.target?.ownerDocument;
		if (!this._isSemanticSnapshotDocument(doc)) {
			return;
		}
		if (event.target?.closest?.('.citate-snapshot-omission')) {
			return;
		}
		event.stopImmediatePropagation();
	};

	_getOpenLocationFromSnapshotPoint(doc, x, y) {
		let win = doc.defaultView;
		if (!win || x < 0 || y < 0 || x > win.innerWidth || y > win.innerHeight) {
			return null;
		}
		let target = doc.elementFromPoint(x, y);
		if (!target) {
			return null;
		}
		let overlay = target.closest?.('#annotation-overlay');
		if (overlay) {
			overlay.style.pointerEvents = 'none';
			try {
				target = doc.elementFromPoint(x, y);
			}
			finally {
				overlay.style.pointerEvents = '';
			}
		}
		if (target.classList?.contains('citate-snapshot-omission')) {
			target = this._getSnapshotOmittedBlockForMarker(target) || target;
		}
		let annotationTarget = target.closest?.('[data-citate-annotation], [data-juris-lit-annotation], [id^="wl-annotation-"]');
		target = this._snapshotCondensedBlock(annotationTarget || target);
		let selector = this._getSnapshotSelectorForElement(target);
		return selector ? {
			position: {
				type: 'CssSelector',
				value: selector
			}
		} : null;
	}

	async setAnnotations(items) {
		await super.setAnnotations(items);
		if (this._type === "snapshot" && !this._item.isNote?.()) {
			this._refreshSnapshotPreviewMode();
		}
	}

	unsetAnnotations(keys) {
		super.unsetAnnotations(keys);
		if (this._type === "snapshot" && !this._item.isNote?.()) {
			this._refreshSnapshotPreviewMode();
		}
	}

	_handleFontSizeChange = () => {
		this._internalReader.setFontSize(Zotero.Prefs.get('fontSize'));
	};

	_handleNoteFontSizeChange = async () => {
		if (this._type !== "snapshot") {
			return;
		}
		await this._applySemanticSnapshotCSS();
		if (this._item.isNote?.()) {
			return;
		}
		this._snapshotPreviewContentBounds = null;
		this._snapshotPreviewDefaultWidth = null;
		this._refreshSnapshotPreviewMode();
	};

	updateSnapshotAttr = () => {
		let win = this._internalReader?._primaryView?._iframeWindow;
		let doc = win?.document;
		let root = doc?.documentElement;
		if (!win || !doc || !root) {
			return;
		}

		let previewWidth = this._iframe.getBoundingClientRect().width;
		if (previewWidth <= 0) {
			return;
		}

		let padding = 8;
		if (this._isSemanticSnapshotDocument(doc)) {
			let defaultWidth = this._getSnapshotPreviewDefaultWidth(win);
			let minReflowWidth = defaultWidth / 2;
			let availableWidth = Math.max(1, previewWidth - padding);
			let layoutWidth = Math.min(defaultWidth, Math.max(minReflowWidth, availableWidth));
			let scale = Math.min(1, availableWidth / layoutWidth);
			root.classList.remove('citate-generic-snapshot-preview');
			root.classList.add('citate-semantic-snapshot-preview');
			root.style.setProperty('--citate-snapshot-layout-width', `${layoutWidth}px`);
			// Use the snapshot reader's scale path so annotation rects and text share coordinates.
			root.style.setProperty('--scale', String(scale));
			return;
		}

		root.classList.remove('citate-semantic-snapshot-preview');
		// Generic saved-webpage snapshots: lay the page out at the pane width so
		// pages that can reflow do, and scale down only by whatever still
		// overflows (fixed-width layouts). Recomputed on every resize.
		let minReflowWidth = 360;
		let availableWidth = Math.max(1, previewWidth - padding);
		let layoutWidth = Math.max(minReflowWidth, availableWidth);
		root.classList.add('citate-generic-snapshot-preview');
		root.style.setProperty('--citate-snapshot-layout-width', `${layoutWidth}px`);
		this._snapshotPreviewContentBounds = this._getSnapshotPreviewContentBounds(win);
		let fitWidth = this._getSnapshotPreviewOverflowWidth(win, this._snapshotPreviewContentBounds);
		if (fitWidth > 0) {
			let scale = Math.min(1, availableWidth / fitWidth);
			// Use the snapshot reader's scale path so annotation rects and text share coordinates.
			root.style.setProperty('--scale', String(scale));
			this._resetSnapshotPreviewHorizontalScroll(win);
		}
	};

	refreshSnapshotPreviewLayout() {
		if (this._type !== "snapshot" || this._item?.isNote?.()) {
			return;
		}
		if (this._snapshotPreviewCollapsePending && this._isSnapshotPreviewVisible()) {
			this._snapshotPreviewCollapsePending = false;
			this._refreshSnapshotPreviewMode();
			return;
		}
		this.updateSnapshotAttr();
		this._internalReader?._primaryView?._handleViewUpdate(false);
	}

	_handleSnapshotPreviewBlur = () => {
		this.collapseSnapshotPreview();
	};

	/**
	 * Revert an expanded preview to condensed mode. While the preview is
	 * hidden the document can't be measured, so the DOM refresh is deferred
	 * until the preview is next laid out (the resize observer fires when it
	 * becomes visible again).
	 */
	collapseSnapshotPreview() {
		if (this._type !== "snapshot" || this._item?.isNote?.() || !this._snapshotPreviewExpanded) {
			return;
		}
		this._snapshotPreviewExpanded = false;
		if (this._isSnapshotPreviewVisible()) {
			this._refreshSnapshotPreviewMode();
		}
		else {
			this._snapshotPreviewCollapsePending = true;
		}
	}

	_isSnapshotPreviewVisible() {
		let rect = this._iframe?.getBoundingClientRect();
		return !!rect && rect.width > 0 && rect.height > 0;
	}

	_refreshSnapshotPreviewMode(win = this._internalReader?._primaryView?._iframeWindow) {
		if (!win) {
			return;
		}
		let started = this._type === "snapshot" ? Date.now() : 0;
		if (!this._snapshotPreviewExpanded) {
			this._applySnapshotPreviewMode(win);
		}
		this.updateSnapshotAttr();
		this._finishSnapshotPreviewLayout();
		if (started && this._isSemanticSnapshotDocument(win.document)) {
			let message = `Citate semantic snapshot preview refresh took ${Date.now() - started}ms`;
			Zotero.debug(message, 5);
			Zotero.CitatePerfLog?.write(message);
		}
	}

	_finishSnapshotPreviewLayout() {
		let view = this._internalReader?._primaryView;
		if (view?.finishInitialLayout) {
			view.finishInitialLayout();
		}
		else {
			view?._handleViewUpdate(false);
		}
	}

	_applySnapshotPreviewMode(win) {
		let doc = win?.document;
		let body = doc?.body;
		if (!this._isSemanticSnapshotDocument(doc)) {
			return;
		}
		if (this._snapshotPreviewExpanded) {
			return;
		}

		let annotatedBlocks = this._getSnapshotAnnotatedBlocks(doc);
		if (!annotatedBlocks.size) {
			return;
		}

		this._clearSnapshotPreviewMode(doc);
		this._snapshotPreviewContentBounds = this._getSnapshotPreviewContentBounds(win);
		this._snapshotPreviewDefaultWidth = this._snapshotPreviewContentBounds.width;

		let blocks = this._getSnapshotCondensedBlocks(doc);
		let keptBlocks = new Set(annotatedBlocks);
		this._addSnapshotIndentAncestorBlocks(annotatedBlocks, keptBlocks, blocks);
		for (let block of blocks) {
			if (block.closest?.(NEVER_COLLAPSE_SELECTOR)) {
				keptBlocks.add(block);
			}
		}
		let includedOpinions = new Set(
			Array.from(annotatedBlocks)
				.map(block => block.closest?.('.opinion, .subdocument'))
				.filter(Boolean)
		);
		for (let head of doc.querySelectorAll(CONDENSED_HEAD_SELECTOR)) {
			let kind = head.getAttribute('data-citate-condensed-head')
				|| head.getAttribute('data-juris-lit-condensed-head');
			let opinion = head.closest('.opinion, .subdocument');
			if (['opinion-author', 'subdocument-byline'].includes(kind) && opinion && !includedOpinions.has(opinion)) {
				continue;
			}
			keptBlocks.add(this._snapshotCondensedBlock(head));
		}
		CitateSemanticSnapshot.addContainingBlockAncestors(keptBlocks, blocks);

		if (!blocks.length || blocks.every(block => keptBlocks.has(block))) {
			return;
		}

		for (let block of blocks) {
			block.classList.toggle('citate-condensed-hidden', !keptBlocks.has(block));
		}

		this._insertSnapshotOmissionMarkers(doc, blocks, keptBlocks);
		body.classList.add('citate-condensed-snapshot');
	}

	_clearSnapshotPreviewMode(doc, { preserveExpansionAnchor = false } = {}) {
		let body = doc?.body;
		if (!body) {
			return;
		}
		body.classList.remove('citate-condensed-snapshot');
		for (let elem of doc.querySelectorAll('.citate-condensed-hidden')) {
			elem.classList.remove('citate-condensed-hidden');
		}
		for (let elem of doc.querySelectorAll('.citate-snapshot-omission')) {
			elem.remove();
		}
		for (let elem of doc.querySelectorAll('.citate-snapshot-reveal')) {
			elem.classList.remove('citate-snapshot-reveal');
		}
		if (!preserveExpansionAnchor) {
			for (let elem of doc.querySelectorAll('.citate-snapshot-expansion-anchor')) {
				elem.remove();
			}
		}
	}

	_setSnapshotPreviewFullView(win, scrollAnchor) {
		this._clearSnapshotPreviewMode(win?.document, { preserveExpansionAnchor: true });
		this._snapshotPreviewExpanded = true;
		this._animateSnapshotExpansionContent(win, scrollAnchor);
		this.updateSnapshotAttr();
		this._refreshSnapshotPreviewAnnotationsAfterExpansion(win);
		if (scrollAnchor) {
			this._scrollSnapshotPreviewToAnchor(win, scrollAnchor);
			this._internalReader?._primaryView?._handleViewUpdate(true);
			return;
		}
		this._internalReader?._primaryView?._handleViewUpdate(true);
	}

	_refreshSnapshotPreviewAnnotationsAfterExpansion(win) {
		if (!win) {
			return;
		}
		let view = this._internalReader?._primaryView;
		win.setTimeout(() => {
			if (win !== this._getSnapshotPreviewWindow()
					|| view !== this._internalReader?._primaryView) {
				return;
			}
			win.requestAnimationFrame(() => {
				view?._handleViewUpdate(true);
			});
		}, 340);
	}

	_getSnapshotAnnotatedBlocks(doc) {
		let blocks = new Set();
		let annotations = this._internalReader?._state?.annotations || [];
		for (let annotation of annotations) {
			let position = annotation.position;
			if (!position || position.type !== 'CssSelector' || !position.value) {
				continue;
			}
			let target = this._getSnapshotElementForSelector(doc, position.value);
			if (target) {
				blocks.add(this._snapshotCondensedBlock(target));
			}
		}

		for (let block of Array.from(blocks)) {
			if (!block || block.closest?.('.documentHeader')) {
				blocks.delete(block);
			}
		}
		return blocks;
	}

	_snapshotCondensedBlock(node) {
		return node.closest?.('p, blockquote, li, h1, h2, h3, h4, h5, h6, .footnote')
			|| node.closest?.('.document > *, .opinion > *, .subdocument > *')
			|| node;
	}

	_getSnapshotCondensedBlocks(doc) {
		if (this._snapshotPreviewCondensedBlocksDocument === doc
				&& this._snapshotPreviewCondensedBlocks) {
			return this._snapshotPreviewCondensedBlocks;
		}

		let indexedBlocks = Array.from(doc.querySelectorAll(
			`${SEMANTIC_BODY} > .document [data-citate-block-index]`
		));
		this._snapshotPreviewCondensedBlocks = indexedBlocks.length
			? indexedBlocks
			: Array.from(doc.querySelectorAll(
				['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'blockquote', 'li', '.footnote']
					.map(selector => `${SEMANTIC_BODY} > .document ${selector}`)
					.join(', ')
			)).filter(block => !block.closest('.documentHeader, .citate-snapshot-omission'));
		this._snapshotPreviewCondensedBlocksDocument = doc;
		return this._snapshotPreviewCondensedBlocks;
	}

	_addSnapshotIndentAncestorBlocks(annotatedBlocks, keptBlocks, blocks) {
		let blockIndexes = new Map(blocks.map((block, index) => [block, index]));
		for (let block of annotatedBlocks) {
			let index = blockIndexes.get(block);
			if (index === undefined || !this._snapshotBlockCanHaveIndentAncestors(block)) {
				continue;
			}
			let scope = this._snapshotIndentScope(block);
			let currentIndent = this._snapshotBlockIndent(block);
			for (let i = index - 1; i >= 0 && currentIndent > 0; i--) {
				let candidate = blocks[i];
				if (this._snapshotIndentScope(candidate) !== scope) {
					break;
				}
				if (!this._snapshotBlockCanHaveIndentAncestors(candidate)) {
					continue;
				}
				let indent = this._snapshotBlockIndent(candidate);
				if (indent < currentIndent - 4) {
					keptBlocks.add(candidate);
					currentIndent = indent;
				}
			}
		}
	}

	_snapshotBlockCanHaveIndentAncestors(block) {
		return !!block && /^(P|LI|BLOCKQUOTE)$/.test(block.tagName);
	}

	_snapshotIndentScope(block) {
		return block.closest?.('.opinion, .subdocument') || block.closest?.('.document') || block.parentElement;
	}

	_snapshotBlockIndent(block) {
		let precomputed = parseInt(block.getAttribute?.('data-citate-block-indent') || '');
		if (Number.isFinite(precomputed)) {
			return precomputed;
		}
		let win = block.ownerDocument?.defaultView;
		let style = win?.getComputedStyle(block);
		let semanticPadding = this._snapshotSemanticNestingIndent(block);
		let listDepth = 0;
		for (let parent = block.parentElement; parent; parent = parent.parentElement) {
			if (parent.tagName === 'UL' || parent.tagName === 'OL') {
				listDepth++;
			}
		}
		return listDepth * 24
			+ this._snapshotCSSLength(style?.marginLeft)
			+ (semanticPadding || this._snapshotCSSLength(style?.paddingLeft))
			+ Math.max(0, this._snapshotCSSLength(style?.textIndent));
	}

	_snapshotSemanticNestingIndent(block) {
		let level = parseInt(
			block.getAttribute?.('data-citate-nesting-level')
				|| block.getAttribute?.('data-juris-lit-nesting-level')
				|| ''
		);
		if (!Number.isFinite(level) || level <= 0) {
			for (let className of block.classList || []) {
				let match = /^nestingLevel-(\d+)$/.exec(className);
				if (match) {
					level = parseInt(match[1]);
					break;
				}
			}
		}
		return Number.isFinite(level) && level > 0 ? level * 20 : 0;
	}

	_snapshotCSSLength(value) {
		let length = parseFloat(value);
		return Number.isFinite(length) ? length : 0;
	}

	_insertSnapshotOmissionMarkers(doc, blocks, keptBlocks) {
		let omitted = false;
		let firstOmittedRunBlock = null;
		let omittedRunNeedsMarker = false;
		let sawKeptBlock = false;
		let insertOmissionMarker = () => {
			if (!omitted || !omittedRunNeedsMarker || !firstOmittedRunBlock) {
				return;
			}
			firstOmittedRunBlock.parentElement?.insertBefore(
				this._createSnapshotOmissionMarker(doc),
				firstOmittedRunBlock
			);
		};

		for (let block of blocks) {
			if (keptBlocks.has(block)) {
				insertOmissionMarker();
				omitted = false;
				firstOmittedRunBlock = null;
				omittedRunNeedsMarker = false;
				sawKeptBlock = true;
				continue;
			}
			if (!omitted) {
				firstOmittedRunBlock = block;
			}
			omitted = true;
			if (this._snapshotBlockNeedsOmissionMarker(block)) {
				omittedRunNeedsMarker = true;
			}
		}

		if (omitted && sawKeptBlock && omittedRunNeedsMarker) {
			insertOmissionMarker();
		}
	}

	_scrollSnapshotPreviewToAnchor(win, scrollAnchor) {
		if (!win || !scrollAnchor?.sentinel) {
			return;
		}
		let align = () => {
			let target;
			let targetViewportY;
			if (scrollAnchor.previousBlock?.isConnected) {
				target = scrollAnchor.previousBlock;
				targetViewportY = target.getBoundingClientRect().bottom;
			}
			else if (scrollAnchor.nextBlock?.isConnected) {
				// No content above the dinkus: keep the content below it stationary
				target = scrollAnchor.nextBlock;
				targetViewportY = target.getBoundingClientRect().top;
			}
			else {
				target = scrollAnchor.sentinel;
				targetViewportY = target.getBoundingClientRect().top;
			}
			if (!target.isConnected) {
				return;
			}
			let delta = targetViewportY - scrollAnchor.viewportY;
			if (Math.abs(delta) >= 1) {
				this._scrollSnapshotPreviewByDelta(win, delta);
			}
		};
		align();
		win.requestAnimationFrame(() => {
			align();
			win.requestAnimationFrame(() => {
				align();
				this._internalReader?._primaryView?._handleViewUpdate(true);
				scrollAnchor.sentinel.remove();
			});
		});
	}

	_scrollSnapshotPreviewByDelta(win, delta) {
		let scroller = win.document.scrollingElement || win.document.documentElement;
		let top = Math.max(0, (scroller?.scrollTop ?? win.scrollY) + delta);
		if (scroller) {
			scroller.scrollTop = top;
		}
		win.scrollTo({
			top,
			behavior: 'instant'
		});
	}

	_getSnapshotOmittedBlockForMarker(marker) {
		return this._getSnapshotOmittedBlocksForMarker(marker, 1)[0] || null;
	}

	_animateSnapshotExpansionContent(win, scrollAnchor) {
		if (!win || !scrollAnchor?.revealedBlocks?.length) {
			return;
		}
		for (let block of scrollAnchor.revealedBlocks) {
			if (!block.isConnected) {
				continue;
			}
			block.classList.add('citate-snapshot-reveal');
			let clear = () => block.classList.remove('citate-snapshot-reveal');
			block.addEventListener('animationend', clear, { once: true });
			win.setTimeout(clear, 320);
		}
	}

	_snapshotBlockNeedsOmissionMarker(block) {
		return !/^H[1-6]$/.test(block.tagName)
			&& !!(block.textContent || '').trim();
	}

	_getSnapshotElementForSelector(doc, selector) {
		if (!selector) {
			return null;
		}
		let idMatch = selector.match(/^#([A-Za-z][A-Za-z0-9_-]*)$/);
		if (idMatch) {
			return doc.getElementById(idMatch[1]);
		}
		try {
			return doc.querySelector(selector);
		}
		catch (e) {
			return null;
		}
	}

	_createSnapshotOmissionMarker(doc) {
		let marker = doc.createElement('button');
		marker.type = 'button';
		marker.className = 'citate-snapshot-omission';
		marker.textContent = '* * *';
		marker.setAttribute('aria-label', 'Show full snapshot');
		marker.addEventListener('click', (event) => {
			event.preventDefault();
			event.stopPropagation();
			this._setSnapshotPreviewFullView(doc.defaultView, this._createSnapshotExpansionAnchor(marker));
		});
		return marker;
	}

	_createSnapshotExpansionAnchor(marker) {
		let markerRect = marker.getBoundingClientRect();
		let previousBlock = this._getSnapshotExpansionPreviousBlock(marker);
		let previousRect = previousBlock?.getBoundingClientRect();
		// A block scrolled entirely above the viewport isn't what the user is
		// reading, so it makes a poor stationary point
		if (previousRect && previousRect.bottom <= 0) {
			previousBlock = null;
			previousRect = null;
		}
		// With no content visible above the dinkus, the user is presumably
		// reading the content below it, so that's what stays stationary
		let nextBlock = previousBlock ? null : this._getSnapshotExpansionNextBlock(marker);
		let nextRect = nextBlock?.getBoundingClientRect();
		let sentinel = marker.ownerDocument.createElement('span');
		sentinel.className = 'citate-snapshot-expansion-anchor';
		sentinel.setAttribute('aria-hidden', 'true');
		sentinel.style.cssText = 'display:block;height:0;margin:0;padding:0;border:0;overflow:hidden;pointer-events:none;';
		marker.parentElement?.insertBefore(sentinel, marker);
		return {
			sentinel,
			previousBlock,
			nextBlock,
			revealedBlocks: this._getSnapshotOmittedBlocksForMarker(marker, 8),
			viewportY: previousRect ? previousRect.bottom : (nextRect ? nextRect.top : markerRect.top)
		};
	}

	_getSnapshotOmittedBlocksForMarker(marker, limit = Infinity) {
		let blocks = [];
		let node = marker.nextElementSibling;
		while (node?.classList.contains('citate-condensed-hidden')
				&& blocks.length < limit) {
			blocks.push(node);
			node = node.nextElementSibling;
		}
		return blocks;
	}

	_getSnapshotExpansionPreviousBlock(marker) {
		let node = marker.previousElementSibling;
		while (node) {
			// Another dinkus directly above means there's no displayed content
			// above this one for the user to be reading
			if (node.classList.contains('citate-snapshot-omission')) {
				return null;
			}
			if (!node.classList.contains('citate-condensed-hidden')
					&& !node.classList.contains('citate-snapshot-expansion-anchor')
					&& node.getBoundingClientRect().height > 0) {
				return node;
			}
			node = node.previousElementSibling;
		}

		// The marker starts its container (e.g. the top of a subdocument), so
		// scan the whole document for the nearest visible block or dinkus
		// above. A dinkus there (e.g. ending the previous subdocument) again
		// means no displayed content sits between it and this marker.
		let doc = marker.ownerDocument;
		let previous = null;
		let candidates = [
			...this._getSnapshotCondensedBlocks(doc).filter(block => (
				!block.classList.contains('citate-condensed-hidden')
				&& block.getBoundingClientRect().height > 0
			)),
			...doc.querySelectorAll('.citate-snapshot-omission')
		];
		for (let elem of candidates) {
			if (elem === marker
					|| !(elem.compareDocumentPosition(marker) & Node.DOCUMENT_POSITION_FOLLOWING)) {
				continue;
			}
			if (!previous || (previous.compareDocumentPosition(elem) & Node.DOCUMENT_POSITION_FOLLOWING)) {
				previous = elem;
			}
		}
		if (!previous || previous.classList.contains('citate-snapshot-omission')) {
			return null;
		}
		return previous;
	}

	_getSnapshotExpansionNextBlock(marker) {
		let node = marker.nextElementSibling;
		while (node) {
			if (!node.classList.contains('citate-condensed-hidden')
					&& !node.classList.contains('citate-snapshot-omission')
					&& !node.classList.contains('citate-snapshot-expansion-anchor')
					&& node.getBoundingClientRect().height > 0) {
				return node;
			}
			node = node.nextElementSibling;
		}

		for (let block of this._getSnapshotCondensedBlocks(marker.ownerDocument)) {
			if (!(marker.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING)) {
				continue;
			}
			if (block.classList.contains('citate-condensed-hidden')
					|| block.getBoundingClientRect().height <= 0) {
				continue;
			}
			return block;
		}
		return null;
	}

	_getSnapshotSelectorForElement(elem) {
		if (!elem || elem.nodeType !== Node.ELEMENT_NODE) {
			return "";
		}
		if (elem.id) {
			return "#" + CSS.escape(elem.id);
		}

		let parts = [];
		let current = elem;
		while (current && current.nodeType === Node.ELEMENT_NODE && current.tagName !== 'BODY') {
			if (current.id) {
				parts.unshift("#" + CSS.escape(current.id));
				break;
			}
			let selector = current.localName;
			let parent = current.parentElement;
			if (!parent) {
				return "";
			}
			let sameTagSiblings = Array.from(parent.children).filter(child => child.localName === current.localName);
			if (sameTagSiblings.length > 1) {
				selector += `:nth-of-type(${sameTagSiblings.indexOf(current) + 1})`;
			}
			parts.unshift(selector);
			current = parent;
		}
		return parts.length ? parts.join(" > ") : "";
	}

	_isSemanticSnapshotDocument(doc) {
		return CitateSemanticSnapshot.isSemanticSnapshotBody(doc?.body);
	}

	_getSnapshotPreviewDefaultWidth(win) {
		if (this._snapshotPreviewDefaultWidth) {
			return this._snapshotPreviewDefaultWidth;
		}
		let doc = win.document;
		let root = doc.documentElement;
		let hadSemanticPreview = root.classList.contains('citate-semantic-snapshot-preview');
		let previousLayoutWidth = root.style.getPropertyValue('--citate-snapshot-layout-width');
		root.classList.remove('citate-semantic-snapshot-preview');
		root.classList.remove('citate-generic-snapshot-preview');
		root.style.removeProperty('--citate-snapshot-layout-width');
		try {
			this._snapshotPreviewDefaultWidth = this._getSnapshotPreviewContentBounds(win).width;
		}
		finally {
			if (hadSemanticPreview) {
				root.classList.add('citate-semantic-snapshot-preview');
			}
			if (previousLayoutWidth) {
				root.style.setProperty('--citate-snapshot-layout-width', previousLayoutWidth);
			}
		}
		return this._snapshotPreviewDefaultWidth || 1024;
	}

	_getSnapshotPreviewContentBounds(win) {
		let doc = win.document;
		let root = doc.documentElement;
		let previousScale = root.style.getPropertyValue('--scale');
		root.style.setProperty('--scale', '1');
		try {
			let candidates = Array.from(doc.querySelectorAll(
				`${SEMANTIC_BODY} > .document`
			));
			if (!candidates.length) {
				candidates = Array.from(doc.body?.children || []).filter((elem) => {
					if (elem.id === 'annotation-overlay' || ['SCRIPT', 'STYLE', 'LINK'].includes(elem.tagName)) {
						return false;
					}
					let style = win.getComputedStyle(elem);
					return style.display !== 'none' && style.visibility !== 'hidden';
				});
			}

			let bounds = candidates.map((elem) => {
				let rect = elem.getBoundingClientRect();
				let width = Math.max(rect.width, elem.scrollWidth || 0);
				return {
					left: rect.left + win.scrollX,
					right: rect.left + win.scrollX + width,
					width,
					height: rect.height
				};
			}).filter(rect => rect.width > 0 && rect.height > 0);

			if (!bounds.length) {
				return { left: 0, right: 1024, width: 1024 };
			}

			let left = Math.min(...bounds.map(rect => rect.left));
			let right = Math.max(...bounds.map(rect => rect.right));
			return { left, right, width: Math.max(1, right - left) };
		}
		finally {
			if (previousScale) {
				root.style.setProperty('--scale', previousScale);
			}
			else {
				root.style.removeProperty('--scale');
			}
		}
	}

	_getSnapshotPreviewOverflowWidth(win, bounds) {
		let doc = win.document;
		let root = doc.documentElement;
		let body = doc.body;
		let previousScale = root.style.getPropertyValue('--scale');
		root.style.setProperty('--scale', '1');
		try {
			// Measure the content itself, not the viewport, so a page that
			// reflowed to the pane width keeps scale = 1
			return Math.max(
				1,
				bounds.width || 0,
				body?.scrollWidth || 0,
				body?.offsetWidth || 0
			);
		}
		finally {
			if (previousScale) {
				root.style.setProperty('--scale', previousScale);
			}
			else {
				root.style.removeProperty('--scale');
			}
		}
	}

	_resetSnapshotPreviewHorizontalScroll(win) {
		let scroller = win.document.scrollingElement || win.document.documentElement;
		if (!win.scrollX && !scroller?.scrollLeft) {
			return;
		}
		if (scroller) {
			scroller.scrollLeft = 0;
		}
		win.scrollTo({
			left: 0,
			top: scroller?.scrollTop ?? win.scrollY,
			behavior: 'instant'
		});
	}

	updateEPUBAttr() {
		let view = this._internalReader?._primaryView;
		let currentSize = parseFloat(
			view._iframeWindow?.getComputedStyle(view?._iframeDocument?.documentElement).fontSize);
		let scale = 12 / currentSize;
		view?._setScale(scale);
	}

	updatePDFAttr = () => {
		this._internalReader._primaryView._iframeWindow.PDFViewerApplication.pdfViewer.currentScaleValue = 'page-height';
		this._internalReader._primaryView._iframeWindow.PDFViewerApplication.pdfViewer.scrollMode = 3;
	};

	getPageWidthHeightRatio() {
		if (this._type !== 'pdf') {
			return NaN;
		}
		try {
			let viewport = this._internalReader?._primaryView?._iframeWindow
				?.PDFViewerApplication?.pdfViewer._pages[0].viewport;
			return viewport?.width / viewport?.height;
		}
		catch (e) {
			return NaN;
		}
	}

	async _waitForInternalReader() {
		let n = 0;
		try {
			while (!this._internalReader?._primaryView?._iframeWindow) {
				if (n >= 500) {
					return false;
				}
				await Zotero.Promise.delay(10);
				n++;
			}
			await this._internalReader._primaryView.initializedPromise;
			return true;
		}
		catch (e) {
			return false;
		}
	}
}


/**
 * @class
 * @classdesc Reader class for managing reader tabs and windows
 */
class Reader {
	constructor() {
		this._sidebarWidth = 240;
		this._sidebarOpen = false;
		this._bottomPlaceholderHeight = 0;
		this._readers = [];
		this._preloadedBrowsers = new Map();
		this._notifierID = Zotero.Notifier.registerObserver(this, ['item', 'setting', 'tab', 'api-key'], 'reader');
		this._registeredListeners = [];
		this.onChangeSidebarWidth = null;
		this.onToggleSidebar = null;

		this._debounceSidebarWidthUpdate = Zotero.Utilities.debounce(() => {
			let readers = this._readers.filter(r => r instanceof ReaderTab);
			for (let reader of readers) {
				reader.setSidebarWidth(this._sidebarWidth);
			}
			this._setSidebarState();
		}, 500);

		Zotero.Plugins.addObserver({
			shutdown: ({ id: pluginID }) => {
				this._unregisterEventListenerByPluginID(pluginID);
			}
		});
	}

	_dispatchEvent(event) {
		for (let listener of this._registeredListeners) {
			if (listener.type === event.type) {
				listener.handler(event);
			}
		}
	}

	/**
	 * @typedef {"renderTextSelectionPopup" | "renderSidebarAnnotationHeader" | "renderToolbar" |
	 *           "createColorContextMenu" | "createViewContextMenu" | "createAnnotationContextMenu" |
	 *           "createThumbnailContextMenu" | "createSelectorContextMenu"} ReaderEventType
	 */

	/**
	 * @typedef {Object} ReaderEvent
	 * @property {ReaderInstance} reader - Reader instance
	 * @property {Document} doc - Document
	 * @property {Object} params - Event parameters
	 * @property {function(...Element): void} append - Append function
	 */

	/**
	 * @typedef {function} ReaderEventHandler
	 * @param {ReaderEvent} event - Event
	 * @returns {void}
	 */

	/**
	 * @param {ReaderEventType} type - Event type
	 * @param {ReaderEventHandler} handler - Event handler
	 * @param {string} [pluginID] - Plugin ID
	 * @returns {void}
	 *
	 * @example
	 * Inject DOM nodes to reader UI parts:
	 *
	 * - renderTextSelectionPopup
	 * - renderSidebarAnnotationHeader
	 * - renderToolbar
	 *
	 * ```javascript
	 * Zotero.Reader.registerEventListener('renderTextSelectionPopup', (event) => {
	 * 	let { reader, doc, params, append } = event;
	 * 	let container = doc.createElement('div');
	 * 	container.append('Loading…');
	 * 	append(container);
	 * 	setTimeout(() => container.replaceChildren('Translated text: ' + params.annotation.text), 1000);
	 * }, 'my-plugin@my-namespace.com');
	 * ```
	 *
	 * @example
	 * Add options to context menus:
	 *
	 * - createColorContextMenu
	 * - createViewContextMenu
	 * - createAnnotationContextMenu
	 * - createThumbnailContextMenu
	 * - createSelectorContextMenu
	 *
	 * ```javascript
	 * Zotero.Reader.registerEventListener('createAnnotationContextMenu', (event) => {
	 * 	let { reader, params, append } = event;
	 * 	append({
	 * 		label: 'Test',
	 * 		onCommand(){ reader._iframeWindow.alert('Selected annotations: ' + params.ids.join(', ')); }
	 * 	});
	 * }, 'my-plugin@my-namespace.com');
	 * ```
	 */
	registerEventListener(type, handler, pluginID = undefined) {
		this._registeredListeners.push({ pluginID, type, handler });
	}

	/**
	 * @param {ReaderEventType} type - Event type
	 * @param {ReaderEventHandler} handler - Event handler
	 * @returns {void}
	 */
	unregisterEventListener(type, handler) {
		this._registeredListeners = this._registeredListeners.filter(x => x.type === type && x.handler === handler);
	}

	_unregisterEventListenerByPluginID(pluginID) {
		this._registeredListeners = this._registeredListeners.filter(x => x.pluginID !== pluginID);
	}
	
	getSidebarWidth() {
		return this._sidebarWidth;
	}
	
	async init() {
		await Zotero.uiReadyPromise;
		Zotero.Session.state.windows
			.filter(x => x.type == 'reader' && Zotero.Items.exists(x.itemID))
			.forEach(x => this.open(x.itemID, null, { title: x.title, openInWindow: true, secondViewState: x.secondViewState }));
	}
	
	_loadSidebarState() {
		let win = Zotero.getMainWindow();
		if (win) {
			let state = win.Zotero_Tabs.getSidebarState('reader');
			this._sidebarOpen = state.open;
			if (state.width) {
				this._sidebarWidth = parseInt(state.width);
			}
		}
	}
	
	notify(event, type, ids, extraData) {
		if (type === 'tab') {
			if (event === 'close') {
				for (let id of ids) {
					let reader = Zotero.Reader.getByTabID(id);
					if (reader) {
						reader.uninit();
						this._readers.splice(this._readers.indexOf(reader), 1);
					}
				}
			}
			else if (event === 'select') {
				for (let reader of this._readers) {
					if (reader instanceof ReaderTab && reader._window.Zotero_Tabs.canUnload(reader.tabID)) {
						reader._iframe.docShellIsActive = false;
					}
				}

				let reader = Zotero.Reader.getByTabID(ids[0]);
				if (reader) {
					reader._iframe.docShellIsActive = true;
					this.triggerAnnotationsImportCheck(reader.itemID);
				}
			}
			
			if (event === 'add' || event === 'close') {
				Zotero.Session.debounceSave();
			}
		}
		// Listen for parent item, PDF attachment and its annotations updates
		else if (type === 'item') {
			for (let reader of this._readers.slice()) {
				if (event === 'delete' && ids.includes(reader.itemID)) {
					reader.close();
				}

				// Ignore other notifications if the attachment no longer exists
				let item = Zotero.Items.get(reader.itemID);
				if (item) {
					if (event === 'trash' && (ids.includes(item.id) || ids.includes(item.parentItemID))) {
						reader.close();
					}
					else if (item.isNote?.()) {
						if (['refresh', 'modify'].includes(event) && ids.includes(item.id)) {
							reader.reload();
						}
					}
					else if (event === 'delete') {
						let disappearedIDs = reader.annotationItemIDs.filter(x => ids.includes(x));
						if (disappearedIDs.length) {
							let keys = disappearedIDs.map(id => extraData[id].key);
							reader.unsetAnnotations(keys);
						}
					}
					else {
						if (['add', 'modify'].includes(event)) {
							let annotationItems = item.getAnnotations();
							reader.annotationItemIDs = annotationItems.map(x => x.id);
							let affectedAnnotations = annotationItems.filter(({ id }) => (
								ids.includes(id)
								&& !(extraData && extraData[id] && extraData[id].instanceID === reader._instanceID)
							));
							if (affectedAnnotations.length) {
								reader.setAnnotations(affectedAnnotations);
							}
						}
						// Update title if the PDF attachment or the parent item changes
						if (ids.includes(reader.itemID) || ids.includes(item.parentItemID)) {
							reader.updateTitle();
						}
					}
				}
			}
		}
		else if (type === 'setting') {
			let id = ids[0];
			if (id === `${Zotero.Libraries.userLibraryID}/readerCustomThemes`) {
				let newCustomThemes = Zotero.SyncedSettings.get(Zotero.Libraries.userLibraryID, 'readerCustomThemes') ?? [];
				this._readers.forEach((reader) => {
					reader._internalReader.setCustomThemes(
						Components.utils.cloneInto(newCustomThemes, reader._iframeWindow)
					);
				});
			}
		}
		else if (type === 'api-key') {
			for (let reader of this._readers) {
				reader._internalReader.setLoggedIn(Zotero.Sync.Runner.enabled);
			}
		}
	}
	
	getByTabID(tabID) {
		return this._readers.find(r => (r instanceof ReaderTab) && r.tabID === tabID);
	}
	
	getWindowStates() {
		return this._readers
			.filter(r => r instanceof ReaderWindow)
			.map(r => ({
				type: 'reader',
				itemID: r.itemID,
				title: r._title,
				secondViewState: r.getSecondViewState()
			}));
	}

	async openURI(itemURI, location, options) {
		let item = await Zotero.URI.getURIItem(itemURI);
		if (!item) return;
		await this.open(item.id, location, options);
	}

	/**
	 * Park a hidden browser with reader.html already loaded in the given
	 * window's tab deck, so the next reader tab skips the reader bundle
	 * load/parse cost. The container sits in the deck exactly like a
	 * background tab's container, but has no tab entry, so it's never
	 * selected. ReaderTab adopts it via _takePreloadedBrowser().
	 *
	 * The browser element is never moved in the DOM after creation --
	 * reparenting a browser destroys its docShell and reloads the content,
	 * which would defeat the preload.
	 *
	 * @param {Window} [win] Main window; defaults to the most recent one
	 */
	preloadBrowser(win) {
		try {
			// Kill switch: set extensions.zotero.citate.readerPreload to false
			// to always use the cold open path
			if (Zotero.Prefs.get('citate.readerPreload') === false) {
				return;
			}
			win = win || Zotero.getMainWindow();
			if (!win || win.closed) {
				return;
			}
			let existing = this._preloadedBrowsers.get(win);
			if (existing) {
				if (existing.container.isConnected) {
					return;
				}
				this._discardPreloadedBrowser(win);
			}
			let doc = win.document;
			let deck = doc.getElementById('tabs-deck');
			if (!deck) {
				return;
			}
			// Remove stale preload containers that lost their map entry
			// (e.g. after a Zotero reload replaced this Reader singleton)
			for (let el of deck.querySelectorAll(':scope > .citate-reader-preload')) {
				el.remove();
			}
			let container = doc.createXULElement('tab-content');
			container.className = 'citate-reader-preload';
			let browser = doc.createXULElement('browser');
			browser.setAttribute('class', 'reader');
			browser.setAttribute('flex', '1');
			browser.setAttribute('type', 'content');
			browser.setAttribute('transparent', 'true');
			browser.setAttribute('src', 'resource://zotero/reader/reader.html');
			browser.setAttribute('tooltip', 'html-tooltip');
			container.appendChild(browser);
			let entry = { container, browser, iframeWindow: null };
			entry.handleLoad = (event) => {
				if (browser.contentWindow && browser.contentWindow.document === event.target) {
					win.removeEventListener('DOMContentLoaded', entry.handleLoad);
					entry.iframeWindow = browser.contentWindow;
				}
			};
			entry.handleUnload = () => this._discardPreloadedBrowser(win);
			win.addEventListener('DOMContentLoaded', entry.handleLoad);
			win.addEventListener('unload', entry.handleUnload);
			deck.appendChild(container);
			browser.docShell.windowDraggingAllowed = true;
			this._preloadedBrowsers.set(win, entry);
		}
		catch (e) {
			Zotero.logError(e);
		}
	}

	_discardPreloadedBrowser(win) {
		let entry = this._preloadedBrowsers.get(win);
		if (!entry) {
			return;
		}
		this._preloadedBrowsers.delete(win);
		win.removeEventListener('DOMContentLoaded', entry.handleLoad);
		win.removeEventListener('unload', entry.handleUnload);
		try {
			entry.container.remove();
		}
		catch (e) {
			Zotero.logError(e);
		}
	}

	/**
	 * Take the preloaded browser for the given window, if usable, and warm up
	 * a replacement. A browser that is still loading reader.html is returned
	 * with a null iframeWindow -- the adopting ReaderTab's own
	 * DOMContentLoaded handler picks it up when the load finishes, which is
	 * still faster than starting a fresh load.
	 *
	 * @return {{ container: XULElement, browser: XULElement, iframeWindow: Window? } | null}
	 */
	_takePreloadedBrowser(win) {
		let scheduleNext = () => {
			let preload = () => this.preloadBrowser(win);
			if (win.requestIdleCallback) {
				win.requestIdleCallback(preload, { timeout: 15000 });
			}
			else {
				win.setTimeout(preload, 3000);
			}
		};
		let entry = this._preloadedBrowsers.get(win);
		if (!entry) {
			scheduleNext();
			return null;
		}
		this._preloadedBrowsers.delete(win);
		win.removeEventListener('DOMContentLoaded', entry.handleLoad);
		win.removeEventListener('unload', entry.handleUnload);
		scheduleNext();
		let usable = entry.container.isConnected
			&& entry.browser.contentWindow
			&& (!entry.iframeWindow || (
				!entry.iframeWindow.closed
				&& typeof entry.iframeWindow.wrappedJSObject?.createReader === 'function'
				&& !entry.iframeWindow.wrappedJSObject._reader
			));
		if (!usable) {
			try {
				entry.container.remove();
			}
			catch (e) {
				Zotero.logError(e);
			}
			return null;
		}
		entry.container.classList.remove('citate-reader-preload');
		return entry;
	}

	async open(itemID, location, { title, tabIndex, tabID, openInBackground, openInWindow, allowDuplicate, secondViewState, preventJumpback } = {}) {
		let { libraryID } = Zotero.Items.getLibraryAndKeyFromID(itemID);
		let library = Zotero.Libraries.get(libraryID);
		let win = Zotero.getMainWindow();

		await library.waitForDataLoad('item');

		let item = Zotero.Items.get(itemID);
		if (!item) {
			throw new Error('Item does not exist');
		}

		this._loadSidebarState();
		this.triggerAnnotationsImportCheck(itemID);
		let reader;
		// If duplicating is not allowed, and no reader instance is loaded for itemID,
		// try to find an unloaded tab and select it. Zotero.Reader.open will then be called again
		if (!allowDuplicate && !this._readers.find(r => r.itemID === itemID)) {
			if (win) {
				let existingTabID = win.Zotero_Tabs.getTabIDByItemID(itemID);
				if (existingTabID) {
					win.Zotero_Tabs.select(existingTabID, false, { location });
					return undefined;
				}
			}
		}

		if (openInWindow) {
			reader = this._readers.find(r => r.itemID === itemID && (r instanceof ReaderWindow));
		}
		else if (!allowDuplicate) {
			reader = this._readers.find(r => r.itemID === itemID);
		}

		if (reader) {
			if (reader instanceof ReaderTab) {
				reader._window.Zotero_Tabs.select(reader.tabID, true);
			}
			
			if (location) {
				reader.navigate(location);
			}
		}
		else if (openInWindow) {
			reader = new ReaderWindow({
				item,
				location,
				secondViewState,
				sidebarWidth: this._sidebarWidth,
				sidebarOpen: this._sidebarOpen,
				bottomPlaceholderHeight: this._bottomPlaceholderHeight,
				onClose: () => {
					this._readers.splice(this._readers.indexOf(reader), 1);
					Zotero.Session.debounceSave();
				}
			});
			this._readers.push(reader);
			Zotero.Session.debounceSave();
		}
		else {
			reader = new ReaderTab({
				item,
				location,
				secondViewState,
				title,
				index: tabIndex,
				tabID,
				background: openInBackground,
				sidebarWidth: this._sidebarWidth,
				sidebarOpen: this._sidebarOpen,
				contextPaneOpen: !win.ZoteroContextPane.collapsed,
				bottomPlaceholderHeight: this._bottomPlaceholderHeight,
				preventJumpback: preventJumpback,
				onToggleSidebar: (open) => {
					this._sidebarOpen = open;
					if (this.onToggleSidebar) {
						this.onToggleSidebar(open);
					}
				},
				onChangeSidebarWidth: (width) => {
					this._sidebarWidth = width;
					if (this.onChangeSidebarWidth) {
						this.onChangeSidebarWidth(width);
					}
				}
			});
			this._readers.push(reader);
		}
		
		if (!openInBackground
			&& !win.Zotero_Tabs.focusOptions.keepTabFocused) {
			// Do not change focus when tabs are traversed/selected using a keyboard
			reader.focus();
		}
		return reader;
	}

	async openPreview(itemID, iframe) {
		let { libraryID } = Zotero.Items.getLibraryAndKeyFromID(itemID);
		let library = Zotero.Libraries.get(libraryID);
		await library.waitForDataLoad('item');

		let item = Zotero.Items.get(itemID);
		if (!item) {
			throw new Error('Item does not exist');
		}

		let reader = new ReaderPreview({
			item,
			sidebarWidth: 0,
			sidebarOpen: false,
			bottomPlaceholderHeight: 0,
			iframe,
		});
		return reader;
	}

	/**
	 * Trigger annotations import
	 *
	 * @param {Integer} itemID Attachment item id
	 * @returns {Promise}
	 */
	async triggerAnnotationsImportCheck(itemID) {
		let item = await Zotero.Items.getAsync(itemID);
		if (!item.isPDFAttachment()
			|| !item.isEditable()
			|| item.deleted
			|| item.parentItem && item.parentItem.deleted
		) {
			return;
		}
		let mtime = await item.attachmentModificationTime;
		if (item.attachmentLastProcessedModificationTime < Math.floor(mtime / 1000)) {
			await Zotero.PDFWorker.import(itemID, true);
		}
	}
	
	async flushAllReaderStates() {
		for (let reader of this._readers) {
			try {
				await reader._flushState();
			}
			catch (e) {
				Zotero.logError(e);
			}
		}
	}
}


/**
 * @namespace Zotero
 */


/**
 * @memberof Zotero
 * @type {Reader}
 */
Zotero.Reader = new Reader();
Zotero.addShutdownListener(() => Zotero.Reader.flushAllReaderStates());
