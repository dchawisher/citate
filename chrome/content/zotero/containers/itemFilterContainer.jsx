/*
    ***** BEGIN LICENSE BLOCK *****

    Copyright © 2026 Corporation for Digital Scholarship
                     Vienna, Virginia, USA
                     https://digitalscholar.org

    This file is part of Zotero.

    Zotero is free software: you can redistribute it and/or modify it under the
    terms of the GNU Affero General Public License as published by the Free
    Software Foundation, either version 3 of the License, or (at your option)
    any later version.

    Zotero is distributed in the hope that it will be useful, but WITHOUT ANY
    WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
    FOR A PARTICULAR PURPOSE.  See the GNU Affero General Public License for
    more details.

    You should have received a copy of the GNU Affero General Public License
    along with Zotero.  If not, see <http://www.gnu.org/licenses/>.

    ***** END LICENSE BLOCK *****
*/

/* global Zotero: false */
'use strict';

(function () {

const React = require('react');
const ReactDOM = require('react-dom');
const PropTypes = require('prop-types');

if (!Zotero.CitateItemTypeFamilies) {
	Services.scriptloader.loadSubScript(
		"chrome://zotero/content/elements/itemTypeFamilies.js",
		window
	);
}

// Sort fields surfaced at the top of the sort section, in display order.
// Everything else sortable is available behind "More Fields".
const PRIORITY_SORT_FIELDS = [
	'title',
	'date',
	'firstCreator',
	'dateAdded',
	'dateModified',
	'jurisdiction'
];

const EMPTY_JURISDICTION_SELECTION = {
	groups: new Set(),
	jurisdictions: new Set(),
	courts: new Set(),
	includeMissingFields: true
};

function getJurisdictionPillLabel(id) {
	let label = Zotero.Utilities.Item.jurisdictionNameFromID(
		id,
		false,
		{ omitUSFromLabels: true }
	) || id;
	let parts = label.split('|');
	return parts[parts.length - 1];
}

Zotero.ItemFilter = class ItemFilterContainer extends React.PureComponent {
	constructor(props) {
		super(props);
		this.selectedFamilies = new Set();
		this.selectedTypes = new Set();
		this.collapsedFamilies = new Set();
		this._jurisdictionRef = null;
		this.state = {
			loaded: false,
			itemTypeIDs: [],
			showAllSortFields: false
		};
	}

	componentDidCatch(error, info) {
		if (this._uninitialized) return;
		Zotero.debug("ItemFilterContainer: React threw an error");
		Zotero.logError(error);
		Zotero.debug(info);
	}

	async onItemViewChanged({ collectionTreeRow }) {
		this.collectionTreeRow = collectionTreeRow;
		let jurisdictionPromise = this._jurisdictionRef
			? this._jurisdictionRef.onItemViewChanged({ collectionTreeRow })
			: Promise.resolve();
		let scope = await collectionTreeRow.getItemTypeFilterData();
		this.setState({
			loaded: true,
			itemTypeIDs: scope.itemTypeIDs
		});
		await jurisdictionPromise;
		// Re-render so the sort section reflects the current sort state
		this.forceUpdate();
	}

	getItemTypeSelection() {
		let itemTypeIDs = new Set();
		for (let familyID of this.selectedFamilies) {
			for (let type of Zotero.CitateItemTypeFamilies.getTypesForFamily(familyID)) {
				itemTypeIDs.add(type.id);
			}
		}
		for (let id of this.selectedTypes) {
			itemTypeIDs.add(id);
		}
		return { itemTypeIDs: Array.from(itemTypeIDs) };
	}

	getJurisdictionSelection() {
		if (this._jurisdictionRef) {
			return this._jurisdictionRef.getFilterSelection();
		}
		return {
			groups: new Set(EMPTY_JURISDICTION_SELECTION.groups),
			jurisdictions: new Set(EMPTY_JURISDICTION_SELECTION.jurisdictions),
			courts: new Set(EMPTY_JURISDICTION_SELECTION.courts),
			includeMissingFields: true
		};
	}

	hasItemTypeSelection() {
		return !!(this.selectedFamilies.size || this.selectedTypes.size);
	}

	hasJurisdictionSelection() {
		let selection = this.getJurisdictionSelection();
		return !!(selection.groups.size || selection.jurisdictions.size || selection.courts.size);
	}

	// Clear all selections without notifying (used when switching collections)
	clearSelection() {
		this.selectedFamilies = new Set();
		this.selectedTypes = new Set();
		if (this._jurisdictionRef) {
			this._jurisdictionRef.clearSelection();
		}
		this.forceUpdate();
	}

	/**
	 * Summary of the active filters for the toolbar filter button: the names
	 * of the fields being filtered on, plus a tooltip with the full detail
	 *
	 * @return {Object} - { fieldLabels: String[], tooltip: String }
	 */
	getFilterSummary() {
		let fieldLabels = [];
		let tooltipLines = [];
		let selection = this.getJurisdictionSelection();

		if (selection.groups.size || selection.jurisdictions.size) {
			let labels = [];
			if (selection.groups.has('federal')) {
				labels.push(Zotero.getString('pane.jurisdictionFilter.federalCourts'));
			}
			if (selection.groups.has('state')) {
				labels.push(Zotero.getString('pane.jurisdictionFilter.stateCourts'));
			}
			for (let id of selection.jurisdictions) {
				labels.push(getJurisdictionPillLabel(id));
			}
			let field = Zotero.getString('itemFields.jurisdiction');
			fieldLabels.push(field);
			tooltipLines.push(field + ': ' + labels.join(', '));
		}

		if (selection.courts.size) {
			let labels = [];
			for (let key of selection.courts) {
				let [jurisdictionID, courtID] = key.split("\t");
				let courtLabel = Zotero.Utilities.Item.courtNameFromID(jurisdictionID, courtID)
					|| courtID;
				labels.push(getJurisdictionPillLabel(jurisdictionID) + ' — ' + courtLabel);
			}
			let field = Zotero.getString('itemFields.court');
			fieldLabels.push(field);
			tooltipLines.push(field + ': ' + labels.join(', '));
		}

		if ((selection.groups.size || selection.jurisdictions.size || selection.courts.size)
				&& !selection.includeMissingFields) {
			tooltipLines.push(Zotero.getString('pane.jurisdictionFilter.excludeMissing'));
		}

		if (this.hasItemTypeSelection()) {
			let labels = [];
			for (let family of Zotero.CitateItemTypeFamilies.getFamilies()) {
				if (this.selectedFamilies.has(family.id)) {
					labels.push(family.label);
				}
			}
			for (let typeID of this.selectedTypes) {
				labels.push(Zotero.ItemTypes.getLocalizedString(typeID));
			}
			let field = Zotero.getString('pane.itemFilter.field.type');
			fieldLabels.push(field);
			tooltipLines.push(field + ': ' + labels.join(', '));
		}

		return { fieldLabels, tooltip: tooltipLines.join('\n') };
	}

	_notifyItemTypeSelection() {
		this.forceUpdate();
		this.props.onFilterChange('itemType', this.getItemTypeSelection());
	}

	handleFamilySelected = (familyID) => {
		if (this.selectedFamilies.has(familyID)) {
			this.selectedFamilies.delete(familyID);
		}
		else {
			this.selectedFamilies.add(familyID);
			// Explicit selections within the family are now redundant
			for (let type of Zotero.CitateItemTypeFamilies.getTypesForFamily(familyID)) {
				this.selectedTypes.delete(type.id);
			}
		}
		this._notifyItemTypeSelection();
	};

	handleTypeSelected = (typeID) => {
		if (this.selectedTypes.has(typeID)) {
			this.selectedTypes.delete(typeID);
		}
		else {
			this.selectedTypes.add(typeID);
		}
		this._notifyItemTypeSelection();
	};

	toggleFamilyCollapsed = (familyID) => {
		if (this.collapsedFamilies.has(familyID)) {
			this.collapsedFamilies.delete(familyID);
		}
		else {
			this.collapsedFamilies.add(familyID);
		}
		this.forceUpdate();
	};

	clearItemTypes = () => {
		if (!this.hasItemTypeSelection()) {
			return;
		}
		this.selectedFamilies = new Set();
		this.selectedTypes = new Set();
		this._notifyItemTypeSelection();
	};

	handleJurisdictionSelection = (selection) => {
		this.props.onFilterChange('jurisdiction', selection);
		// Selection also affects the jurisdiction pill
		this.forceUpdate();
	};

	handleSortSelected = async (dataKey) => {
		await this.props.onSortSelected(dataKey);
		this.forceUpdate();
	};

	getTypeRows() {
		let scope = new Set(this.state.itemTypeIDs);
		let rows = [];
		for (let family of Zotero.CitateItemTypeFamilies.getFamilies()) {
			let types = Zotero.CitateItemTypeFamilies.getTypesForFamily(family.id)
				.filter(type => scope.has(type.id) || this.selectedTypes.has(type.id));
			if (!types.length && !this.selectedFamilies.has(family.id)) {
				continue;
			}
			let collapsible = types.length > 1;
			let collapsed = !collapsible || this.collapsedFamilies.has(family.id);
			rows.push({
				type: 'family',
				key: 'family:' + family.id,
				id: family.id,
				label: family.label,
				collapsible,
				collapsed,
				selected: this.selectedFamilies.has(family.id)
			});
			if (collapsible && !collapsed) {
				for (let type of types) {
					rows.push({
						type: 'itemType',
						key: 'itemType:' + type.id,
						id: type.id,
						label: type.localized,
						selected: this.selectedTypes.has(type.id)
							|| this.selectedFamilies.has(family.id)
					});
				}
			}
		}
		return rows;
	}

	renderTypeRow(row) {
		let isFamily = row.type == 'family';
		let handler = isFamily
			? () => this.handleFamilySelected(row.id)
			: () => this.handleTypeSelected(row.id);
		return (
			<button
				type="button"
				className={`item-filter-row item-filter-${isFamily ? 'family' : 'type'}${row.selected ? ' selected' : ''}`}
				style={{ '--item-filter-depth': isFamily ? '0' : '1' }}
				role="option"
				aria-selected={row.selected ? 'true' : 'false'}
				key={row.key}
				onClick={handler}
			>
				{row.collapsible
					? <span
						className={`item-filter-disclosure${row.collapsed ? '' : ' open'}`}
						onClick={(event) => {
							event.stopPropagation();
							this.toggleFamilyCollapsed(row.id);
						}}
					/>
					: <span className="item-filter-disclosure-spacer" />}
				<span className="item-filter-label">{row.label}</span>
			</button>
		);
	}

	renderTypeSection() {
		let rows = this.getTypeRows();
		return (
			<div className="item-filter-section item-filter-section-types">
				<div className="item-filter-section-header">
					<div className="item-filter-section-title">
						{Zotero.getString('pane.itemFilter.itemTypes.title')}
					</div>
					<button
						type="button"
						className="item-filter-clear"
						disabled={!this.hasItemTypeSelection()}
						onClick={this.clearItemTypes}
					>
						{Zotero.getString('pane.jurisdictionFilter.clear')}
					</button>
				</div>
				<div className="item-filter-list" role="listbox" aria-multiselectable="true">
					{!this.state.loaded
						? <div className="item-filter-message">
							{Zotero.getString('pane.items.loading')}
						</div>
						: rows.length
							? rows.map(row => this.renderTypeRow(row))
							: <div className="item-filter-message">
								{Zotero.getString('pane.itemFilter.itemTypes.empty')}
							</div>}
				</div>
			</div>
		);
	}

	renderSortRow(column) {
		return (
			<button
				type="button"
				className={`item-filter-row item-filter-sort-field${column.sorted ? ' selected' : ''}`}
				role="option"
				aria-selected={column.sorted ? 'true' : 'false'}
				key={'sort:' + column.dataKey}
				onClick={() => this.handleSortSelected(column.dataKey)}
			>
				<span className="item-filter-disclosure-spacer" />
				<span className="item-filter-label">{column.label}</span>
				{column.sorted
					? <span className="item-filter-sort-direction">
						{column.sortDirection == -1 ? '▾' : '▴'}
					</span>
					: null}
			</button>
		);
	}

	renderSortSection() {
		let columns = this.props.getSortColumns();
		if (!columns.length) {
			return null;
		}
		let byKey = new Map(columns.map(column => [column.dataKey, column]));
		let priorityColumns = PRIORITY_SORT_FIELDS
			.map(dataKey => byKey.get(dataKey))
			.filter(Boolean);
		let moreColumns = columns
			.filter(column => !PRIORITY_SORT_FIELDS.includes(column.dataKey))
			.sort((a, b) => Zotero.Intl.collation.compareString(1, a.label, b.label));
		return (
			<div className="item-filter-section item-filter-section-sort">
				<div className="item-filter-section-header">
					<div className="item-filter-section-title">
						{Zotero.getString('pane.itemFilter.sort.title')}
					</div>
				</div>
				<div className="item-filter-list" role="listbox">
					{priorityColumns.map(column => this.renderSortRow(column))}
					{moreColumns.length
						? <button
							type="button"
							className="item-filter-row item-filter-sort-more"
							onClick={() => this.setState(state => ({
								showAllSortFields: !state.showAllSortFields
							}))}
						>
							<span
								className={`item-filter-disclosure${this.state.showAllSortFields ? ' open' : ''}`}
							/>
							<span className="item-filter-label">
								{Zotero.getString(
									this.state.showAllSortFields
										? 'pane.itemFilter.sort.fewerFields'
										: 'pane.itemFilter.sort.moreFields'
								)}
							</span>
						</button>
						: null}
					{this.state.showAllSortFields
						? moreColumns.map(column => this.renderSortRow(column))
						: null}
				</div>
			</div>
		);
	}

	render() {
		return (
			<div className="item-filter">
				<div className="item-filter-section item-filter-section-jurisdiction">
					<Zotero.JurisdictionFilter
						ref={(c) => {
							this._jurisdictionRef = c;
						}}
						onSelection={this.handleJurisdictionSelection}
					/>
				</div>
				{this.renderTypeSection()}
				{this.renderSortSection()}
			</div>
		);
	}

	static async init(domEl, opts) {
		var ref;
		await new Promise((resolve) => {
			let root = ReactDOM.createRoot(domEl);
			opts.root = root;
			root.render(<ItemFilterContainer ref={(c) => {
				ref = c;
				resolve();
			}} {...opts} />);
		});
		return ref;
	}

	uninit() {
		this._uninitialized = true;
		this.props.root.unmount();
	}

	static propTypes = {
		onFilterChange: PropTypes.func.isRequired,
		onSortSelected: PropTypes.func.isRequired,
		getSortColumns: PropTypes.func.isRequired,
		root: PropTypes.object,
	};
};

})();
