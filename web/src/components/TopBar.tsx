import { useState } from 'react';
import type { FlatItem } from '../data/loadChecklist';
import type { PriorityFilter } from '../types';
import type { View } from '../hooks/useView';
import type { FacetCategory, FacetSelections } from '../hooks/useAuditState';
import { ViewSwitcher } from './ViewSwitcher';
import { FacetFilterPanel } from './FacetFilterPanel';

const PRIORITY_OPTIONS: { value: PriorityFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'critical', label: 'Critical' },
  { value: 'important', label: 'Important' },
  { value: 'hardening', label: 'Hardening' },
];

export function TopBar({
  view,
  onViewChange,
  query,
  onQueryChange,
  priority,
  onPriorityChange,
  totalItems,
  version,
  scoped,
  facets,
  nodeSpecificOnly,
  onToggleFacet,
  onSetNodeSpecificOnly,
  onClearFacets,
}: {
  view: View;
  onViewChange: (v: View) => void;
  query: string;
  onQueryChange: (v: string) => void;
  priority: PriorityFilter;
  onPriorityChange: (v: PriorityFilter) => void;
  totalItems: number;
  version: string;
  scoped: FlatItem[];
  facets: FacetSelections;
  nodeSpecificOnly: boolean;
  onToggleFacet: (category: FacetCategory, value: string) => void;
  onSetNodeSpecificOnly: (v: boolean) => void;
  onClearFacets: () => void;
}) {
  const [filterPanelOpen, setFilterPanelOpen] = useState(false);
  const activeFacetCount =
    (nodeSpecificOnly ? 1 : 0) +
    (Object.keys(facets) as FacetCategory[]).reduce((n, c) => n + facets[c].length, 0);

  return (
    <div className="topbar">
      <span className="nav-brand">Production Readiness Checklist</span>
      {/* A dev build (0.1.0-dev.7) says so; a release (1.0.0) shows its version alone. */}
      {version.includes('-') ? (
        <span className="tag tag-neutral nav-version" title="Pre-release — content and schema may still change">
          v{version} · pre-release
        </span>
      ) : (
        <span className="tag tag-neutral nav-version">v{version}</span>
      )}
      <ViewSwitcher view={view} onChange={onViewChange} />
      {view === 'checklist' && (
        <>
          <input
            className="input topbar-search"
            type="search"
            placeholder={`Search ${totalItems} items…`}
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            aria-label="Search checklist items"
          />
          <div className="seg topbar-seg" role="radiogroup" aria-label="Filter by priority">
            {PRIORITY_OPTIONS.map((opt) => (
              <label className="seg-opt" key={opt.value}>
                <input
                  type="radio"
                  name="priority"
                  value={opt.value}
                  checked={priority === opt.value}
                  onChange={() => onPriorityChange(opt.value)}
                />
                {opt.label}
              </label>
            ))}
          </div>
          <div className="facet-trigger-wrap">
            <button
              type="button"
              className={`btn-filters${activeFacetCount > 0 ? ' btn-filters-active' : ''}`}
              onClick={() => setFilterPanelOpen((v) => !v)}
              aria-expanded={filterPanelOpen}
            >
              Filters{activeFacetCount > 0 ? ` (${activeFacetCount})` : ''}
            </button>
            {filterPanelOpen && (
              <FacetFilterPanel
                scoped={scoped}
                facets={facets}
                nodeSpecificOnly={nodeSpecificOnly}
                onToggleFacet={onToggleFacet}
                onSetNodeSpecificOnly={onSetNodeSpecificOnly}
                onClear={onClearFacets}
                onClose={() => setFilterPanelOpen(false)}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}
