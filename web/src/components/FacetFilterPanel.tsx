import { useEffect, useMemo, useRef } from 'react';
import type { FlatItem } from '../data/loadChecklist';
import { facetVocab } from '../data/loadFacets';
import { valuesForFacet, type FacetCategory, type FacetSelections } from '../hooks/useAuditState';

const CATEGORY_ORDER: FacetCategory[] = ['mechanisms', 'topics', 'roles', 'patterns', 'owasp', 'regulatory'];

const CATEGORY_LABELS: Record<FacetCategory, string> = {
  mechanisms: 'Observe mechanism',
  topics: 'Topic',
  roles: 'Role',
  patterns: 'Architecture pattern',
  owasp: 'OWASP Top 10',
  regulatory: 'Regulatory framework',
};

export function FacetFilterPanel({
  scoped,
  facets,
  nodeSpecificOnly,
  onToggleFacet,
  onSetNodeSpecificOnly,
  onClear,
  onClose,
}: {
  scoped: FlatItem[];
  facets: FacetSelections;
  nodeSpecificOnly: boolean;
  onToggleFacet: (category: FacetCategory, value: string) => void;
  onSetNodeSpecificOnly: (v: boolean) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onClickOutside);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  // Counts scope to the current section/priority/search only, ignoring
  // already-active facet selections — a simplification of "true" faceted
  // search (which would recompute counts per category against every OTHER
  // active facet too) that keeps this cheap and easy to reason about, at
  // the cost of a checkbox's count not shrinking as sibling-category
  // filters are added.
  const counts = useMemo(() => {
    const result: Record<FacetCategory, Map<string, number>> = {
      mechanisms: new Map(),
      topics: new Map(),
      roles: new Map(),
      patterns: new Map(),
      owasp: new Map(),
      regulatory: new Map(),
    };
    let nodeSpecific = 0;
    for (const { item } of scoped) {
      if (item.facets.node_specific) nodeSpecific += 1;
      for (const category of CATEGORY_ORDER) {
        const bucket = result[category];
        for (const v of valuesForFacet(item, category)) {
          bucket.set(v, (bucket.get(v) ?? 0) + 1);
        }
      }
    }
    return { byCategory: result, nodeSpecific };
  }, [scoped]);

  const anyActive =
    nodeSpecificOnly || CATEGORY_ORDER.some((c) => facets[c].length > 0);

  return (
    <div className="facet-panel" ref={panelRef}>
      <div className="facet-panel-header">
        <h6>Filter by tag</h6>
        {anyActive && (
          <button type="button" className="facet-panel-clear" onClick={onClear}>
            Clear all
          </button>
        )}
      </div>
      <label className="facet-checkbox facet-node-specific">
        <input
          type="checkbox"
          checked={nodeSpecificOnly}
          onChange={(e) => onSetNodeSpecificOnly(e.target.checked)}
        />
        Node.js/V8-specific only
        <span className="facet-count">{counts.nodeSpecific}</span>
      </label>
      {CATEGORY_ORDER.map((category) => {
        const values = facetVocab[category].filter(
          (v) => (counts.byCategory[category].get(v) ?? 0) > 0 || facets[category].includes(v)
        );
        // Alphabetical, so a value is findable by eye; mechanisms keep their canonical order
        // (only four), and OWASP's zero-padded A01–A10 ids already sort into list order.
        if (category !== 'mechanisms') values.sort((a, b) => a.localeCompare(b));
        if (values.length === 0) return null;
        return (
          <fieldset className="facet-group" key={category}>
            <legend>{CATEGORY_LABELS[category]}</legend>
            {values.map((v) => (
              <label className="facet-checkbox" key={v}>
                <input
                  type="checkbox"
                  checked={facets[category].includes(v)}
                  onChange={() => onToggleFacet(category, v)}
                />
                <span className="facet-checkbox-label">{v}</span>
                <span className="facet-count">{counts.byCategory[category].get(v) ?? 0}</span>
              </label>
            ))}
          </fieldset>
        );
      })}
    </div>
  );
}
