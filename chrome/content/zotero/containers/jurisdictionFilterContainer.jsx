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

const defaults = {
	jurisdictions: [],
	courts: [],
	loaded: false
};

function getJurisdictionLabel(id) {
	let label = Zotero.Utilities.Item.jurisdictionNameFromID(
		id,
		false,
		{ omitUSFromLabels: true }
	) || id;
	let parts = label.split('|');
	return parts[parts.length - 1];
}

function getCourtLabel(jurisdictionID, courtID) {
	return Zotero.Utilities.Item.courtNameFromID(jurisdictionID, courtID) || courtID;
}

function makeCourtKey(jurisdictionID, courtID) {
	return jurisdictionID + "\t" + courtID;
}

function getParentJurisdictionID(id) {
	let parts = id.split(':');
	parts.pop();
	return parts.join(':');
}

Zotero.JurisdictionFilter = class JurisdictionFilterContainer extends React.PureComponent {
	constructor(props) {
		super(props);
		this.selectedGroups = new Set();
		this.selectedJurisdictions = new Set();
		this.selectedCourts = new Set();
		this.collapsedRows = new Set();
		this.state = {
			...defaults,
			includeMissingFields: true
		};
	}
	
	componentDidCatch(error, info) {
		if (this._uninitialized) return;
		Zotero.debug("JurisdictionFilterContainer: React threw an error");
		Zotero.logError(error);
		Zotero.debug(info);
		Zotero.crash();
	}
	
	async onItemViewChanged({ collectionTreeRow }) {
		this.collectionTreeRow = collectionTreeRow;
		let scope = await collectionTreeRow.getJurisdictionFilterData();
		this.setState({
			loaded: true,
			jurisdictions: scope.jurisdictions,
			courts: scope.courts
		});
	}
	
	getFilterSelection() {
		return {
			groups: new Set(this.selectedGroups),
			jurisdictions: new Set(this.selectedJurisdictions),
			courts: new Set(this.selectedCourts),
			includeMissingFields: this.state.includeMissingFields
		};
	}
	
	clearSelection() {
		this.selectedGroups = new Set();
		this.selectedJurisdictions = new Set();
		this.selectedCourts = new Set();
		this.forceUpdate();
	}
	
	deselectAll = () => {
		this.clearSelection();
		this.props.onSelection(this.getFilterSelection());
	}
	
	_isMultiSelectEvent(event) {
		return event.ctrlKey || event.metaKey;
	}
	
	handleGroupSelected = (id, event) => {
		if (this._isMultiSelectEvent(event)) {
			if (this.selectedGroups.has(id)) {
				this.selectedGroups.delete(id);
			}
			else {
				this.selectedGroups.add(id);
			}
		}
		else {
			this.selectedGroups = new Set([id]);
			this.selectedJurisdictions = new Set();
			this.selectedCourts = new Set();
		}
		this.forceUpdate();
		this.props.onSelection(this.getFilterSelection());
	}
	
	handleJurisdictionSelected = (id, event) => {
		if (this._isMultiSelectEvent(event)) {
			if (this.selectedJurisdictions.has(id)) {
				this.selectedJurisdictions.delete(id);
			}
			else {
				this.selectedJurisdictions.add(id);
			}
		}
		else {
			this.selectedGroups = new Set();
			this.selectedJurisdictions = new Set([id]);
			this.selectedCourts = new Set();
		}
		this.forceUpdate();
		this.props.onSelection(this.getFilterSelection());
	}
	
	handleCourtSelected = (key, event) => {
		if (this._isMultiSelectEvent(event)) {
			if (this.selectedCourts.has(key)) {
				this.selectedCourts.delete(key);
			}
			else {
				this.selectedCourts.add(key);
			}
		}
		else {
			this.selectedGroups = new Set();
			this.selectedJurisdictions = new Set();
			this.selectedCourts = new Set([key]);
		}
		this.forceUpdate();
		this.props.onSelection(this.getFilterSelection());
	}
	
	toggleCollapsed = (key) => {
		if (this.collapsedRows.has(key)) {
			this.collapsedRows.delete(key);
		}
		else {
			this.collapsedRows.add(key);
		}
		this.forceUpdate();
	}
	
	toggleIncludeMissingFields = () => {
		this.setState((state) => ({
			includeMissingFields: !state.includeMissingFields
		}), () => {
			this.props.onSelection(this.getFilterSelection());
		});
	}
	
	getRows() {
		let data = Zotero.Utilities.Item._loadJurisdictionData();
		let jurisdictionScope = new Set(this.state.jurisdictions);
		let courtScope = new Set(this.state.courts);
		let courtsByJurisdiction = new Map();
		for (let key of courtScope) {
			let [jurisdictionID, courtID] = key.split("\t");
			if (!courtsByJurisdiction.has(jurisdictionID)) {
				courtsByJurisdiction.set(jurisdictionID, []);
			}
			courtsByJurisdiction.get(jurisdictionID).push(courtID);
			jurisdictionScope.add(jurisdictionID);
		}
		
		let childJurisdictions = new Map();
		let jurisdictionRows = data.searchRows
			.filter(row => row.id != 'us' && jurisdictionScope.has(row.id))
			.map(row => ({
				type: 'jurisdiction',
				key: 'jurisdiction:' + row.id,
				id: row.id,
				label: getJurisdictionLabel(row.id),
				depth: row.id.split(':').length - 1,
				federal: Zotero.Utilities.Item.isFederalJurisdiction(row.id),
				parentID: getParentJurisdictionID(row.id)
			}));
		for (let row of jurisdictionRows) {
			if (!childJurisdictions.has(row.parentID)) {
				childJurisdictions.set(row.parentID, []);
			}
			childJurisdictions.get(row.parentID).push(row);
		}
		
		let rows = [];
		let appendJurisdiction = (row) => {
			let childRows = childJurisdictions.get(row.id) || [];
			let courtRows = (courtsByJurisdiction.get(row.id) || [])
				.sort((a, b) => {
					return Zotero.Intl.collation.compareString(
						1,
						getCourtLabel(row.id, a),
						getCourtLabel(row.id, b)
					);
				})
				.map(courtID => ({
					type: 'court',
					key: 'court:' + makeCourtKey(row.id, courtID),
					id: makeCourtKey(row.id, courtID),
					label: getCourtLabel(row.id, courtID),
					depth: row.depth + 1
				}));
			rows.push({
				...row,
				collapsible: !!(childRows.length || courtRows.length),
				collapsed: this.collapsedRows.has(row.key)
			});
			if (this.collapsedRows.has(row.key)) {
				return;
			}
			// A jurisdiction's own courts come before its sub-jurisdictions
			// (e.g. Fourth Circuit's Court of Appeals above D. Maryland)
			rows.push(...courtRows);
			childRows.forEach(appendJurisdiction);
		};
		
		for (let group of [
			{
				key: 'group:federal',
				id: 'federal',
				label: Zotero.getString('pane.jurisdictionFilter.federalCourts'),
				rootInScope: jurisdictionScope.has('us'),
				rows: (childJurisdictions.get('us') || []).filter(row => row.federal)
			},
			{
				key: 'group:state',
				id: 'state',
				label: Zotero.getString('pane.jurisdictionFilter.stateCourts'),
				rootInScope: false,
				rows: (childJurisdictions.get('us') || []).filter(row => !row.federal)
			}
		]) {
			if (!group.rows.length && !group.rootInScope && !this.selectedGroups.has(group.id)) {
				continue;
			}
			rows.push({
				type: 'group',
				key: group.key,
				id: group.id,
				label: group.label,
				collapsible: !!group.rows.length,
				collapsed: group.rows.length && this.collapsedRows.has(group.key),
				selected: this.selectedGroups.has(group.id)
			});
			if (group.rows.length && !this.collapsedRows.has(group.key)) {
				group.rows.forEach(appendJurisdiction);
			}
		}
		return rows;
	}
	
	renderRow(row) {
		if (row.type == 'group') {
			return (
				<button
					type="button"
					className={`jurisdiction-filter-group${row.selected ? ' selected' : ''}`}
					role="treeitem"
					aria-selected={row.selected ? 'true' : 'false'}
					aria-expanded={row.collapsible ? row.collapsed ? 'false' : 'true' : undefined}
					key={row.key}
					onClick={(event) => this.handleGroupSelected(row.id, event)}
				>
					{row.collapsible
						? <span
							className={`jurisdiction-filter-disclosure${row.collapsed ? '' : ' open'}`}
							onClick={(event) => {
								event.stopPropagation();
								this.toggleCollapsed(row.key);
							}}
						/>
						: <span className="jurisdiction-filter-disclosure-spacer" />}
					<span className="jurisdiction-filter-label">{row.label}</span>
				</button>
			);
		}
		
		let selected = row.type == 'court'
			? this.selectedCourts.has(row.id)
			: this.selectedJurisdictions.has(row.id);
		let handler = row.type == 'court'
			? (event) => this.handleCourtSelected(row.id, event)
			: (event) => this.handleJurisdictionSelected(row.id, event);
		let expanded = row.collapsible ? !row.collapsed : undefined;
		return (
			<button
				type="button"
				className={`jurisdiction-filter-row jurisdiction-filter-${row.type}${selected ? ' selected' : ''}`}
				style={{ '--jurisdiction-filter-depth': String(row.depth) }}
				role="treeitem"
				aria-selected={selected ? 'true' : 'false'}
				aria-expanded={expanded === undefined ? undefined : expanded ? 'true' : 'false'}
				key={row.key}
				onClick={handler}
			>
				{row.collapsible
					? <span
						className={`jurisdiction-filter-disclosure${row.collapsed ? '' : ' open'}`}
						onClick={(event) => {
							event.stopPropagation();
							this.toggleCollapsed(row.key);
						}}
					/>
					: <span className="jurisdiction-filter-disclosure-spacer" />}
				<span className="jurisdiction-filter-label">{row.label}</span>
			</button>
		);
	}
	
	render() {
		let rows = this.getRows();
		let selectedCount = this.selectedGroups.size
			+ this.selectedJurisdictions.size
			+ this.selectedCourts.size;
		return (
			<div className="jurisdiction-filter">
				<div className="jurisdiction-filter-header">
					<div className="jurisdiction-filter-title">
						{Zotero.getString('pane.jurisdictionFilter.title')}
					</div>
					<button
						type="button"
						className={`jurisdiction-filter-mode${this.state.includeMissingFields ? '' : ' selected'}`}
						aria-pressed={this.state.includeMissingFields ? 'false' : 'true'}
						title={Zotero.getString(
							this.state.includeMissingFields
								? 'pane.jurisdictionFilter.includeMissing'
								: 'pane.jurisdictionFilter.excludeMissing'
						)}
						onClick={this.toggleIncludeMissingFields}
					>
						{Zotero.getString('pane.jurisdictionFilter.strict')}
					</button>
					<button
						type="button"
						className="jurisdiction-filter-clear"
						disabled={!selectedCount}
						onClick={this.deselectAll}
					>
						{Zotero.getString('pane.jurisdictionFilter.clear')}
					</button>
				</div>
				<div className="jurisdiction-filter-list" role="tree">
					{!this.state.loaded
						? <div className="jurisdiction-filter-message">
							{Zotero.getString('pane.jurisdictionFilter.loading')}
						</div>
						: rows.length
							? rows.map(row => this.renderRow(row))
							: <div className="jurisdiction-filter-message">
								{Zotero.getString('pane.jurisdictionFilter.empty')}
							</div>}
				</div>
			</div>
		);
	}
	
	static async init(domEl, opts) {
		var ref;
		await new Promise((resolve) => {
			let root = ReactDOM.createRoot(domEl);
			opts.root = root;
			root.render(<JurisdictionFilterContainer ref={(c) => {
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
		onSelection: PropTypes.func.isRequired,
		root: PropTypes.object,
	};
};

})();
