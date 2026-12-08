import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { checklist, flatItems, searchTextById, type FlatItem } from '../data/loadChecklist';
import type { ChecklistItem, PriorityFilter } from '../types';
import { pushHistoryCheckpoint } from '../lib/urlHistory';

export type FacetCategory = 'topics' | 'roles' | 'patterns' | 'owasp' | 'regulatory' | 'mechanisms';

export type FacetSelections = Record<FacetCategory, string[]>;

const EMPTY_FACETS: FacetSelections = {
  topics: [],
  roles: [],
  patterns: [],
  owasp: [],
  regulatory: [],
  mechanisms: [],
};

const FACET_CATEGORIES: FacetCategory[] = ['topics', 'roles', 'patterns', 'owasp', 'regulatory', 'mechanisms'];

// observe.mechanisms sometimes compounds two shapes into one string ("CI
// Gate + Runtime Enforcement") rather than two array entries, and one shape
// ("Runtime Metric + Alert") has a literal "+" in its own name — so a raw
// value can't just be split on "+" blindly. Must stay in sync with the
// matching helper in web/scripts/build-data.mjs, which derives the
// mechanism vocabulary using the same rule.
const CANONICAL_MECHANISMS = ['CI Gate', 'Runtime Metric + Alert', 'Scheduled Check', 'Runtime Enforcement'];
function atomicMechanisms(mechanisms: string[]): string[] {
  return mechanisms.flatMap((m) => (CANONICAL_MECHANISMS.includes(m) ? [m] : m.split('+').map((s) => s.trim())));
}

// Which values on a ChecklistItem each facet category filters against —
// centralized here so the filter predicate and the count-computing UI (see
// FacetFilterPanel) agree on exactly the same mapping.
export function valuesForFacet(item: ChecklistItem, category: FacetCategory): string[] {
  switch (category) {
    case 'topics':
      return item.facets.topics;
    case 'roles':
      return item.facets.roles;
    case 'patterns':
      return item.facets.patterns;
    case 'owasp':
      return item.owasp_top_10;
    case 'regulatory':
      return item.regulatory_frameworks;
    case 'mechanisms':
      return atomicMechanisms(item.observe.mechanisms);
  }
}

function filterKey(
  sectionId: string,
  priority: PriorityFilter,
  query: string,
  facets: FacetSelections,
  nodeSpecificOnly: boolean
) {
  const facetPart = FACET_CATEGORIES.map((c) => facets[c].join(',')).join('|');
  return `${sectionId}|${priority}|${query}|${facetPart}|${nodeSpecificOnly}`;
}

function readListParam(params: URLSearchParams, key: string): string[] {
  const raw = params.get(key);
  return raw ? raw.split(',').filter(Boolean) : [];
}

function readParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    section: params.get('section') ?? 'all',
    priority: (params.get('priority') as PriorityFilter | null) ?? 'all',
    query: params.get('q') ?? '',
    item: params.get('item'),
    facets: {
      topics: readListParam(params, 'topics'),
      roles: readListParam(params, 'roles'),
      patterns: readListParam(params, 'patterns'),
      owasp: readListParam(params, 'owasp'),
      regulatory: readListParam(params, 'regulatory'),
      mechanisms: readListParam(params, 'mechanisms'),
    } as FacetSelections,
    nodeSpecificOnly: params.get('node_specific') === '1',
  };
}

export function useAuditState(active: boolean) {
  const initial = useMemo(readParams, []);
  const [sectionId, setSectionIdRaw] = useState<string>(initial.section);
  const [priority, setPriorityRaw] = useState<PriorityFilter>(initial.priority);
  const [query, setQuery] = useState<string>(initial.query);
  const [selectedItemId, setSelectedItemIdRaw] = useState<string | null>(initial.item);
  const [facets, setFacetsRaw] = useState<FacetSelections>(initial.facets);
  const [nodeSpecificOnly, setNodeSpecificOnlyRaw] = useState<boolean>(initial.nodeSpecificOnly);

  // The section/priority/search-scoped result set, before facet filters are
  // applied — reused both as the base for the fully-filtered list below and
  // by FacetFilterPanel to compute per-checkbox counts, so both places agree
  // on exactly what "matches the current section/priority/search" means.
  const scoped: FlatItem[] = useMemo(() => {
    const q = query.trim().toLowerCase();
    return flatItems.filter(({ item, section }) => {
      if (sectionId !== 'all' && section.id !== sectionId) return false;
      if (priority !== 'all' && item.priority !== priority) return false;
      if (q && !searchTextById.get(item.id)?.includes(q)) return false;
      return true;
    });
  }, [sectionId, priority, query]);

  const filtered: FlatItem[] = useMemo(() => {
    return scoped.filter(({ item }) => {
      if (nodeSpecificOnly && !item.facets.node_specific) return false;
      for (const category of FACET_CATEGORIES) {
        const selected = facets[category];
        if (selected.length === 0) continue;
        const values = valuesForFacet(item, category);
        if (!values.some((v) => selected.includes(v))) return false;
      }
      return true;
    });
  }, [scoped, facets, nodeSpecificOnly]);

  // Changing section, priority, query, or a facet selection resets selection
  // to the first row of the new result set — deliberately not keyed on
  // `selectedItemId`. On the initial mount, honor a deep-linked `item` URL
  // param instead of clobbering it, as long as it's actually in the initial
  // filtered set. Tracked by comparing the filter-key *value* (not a
  // "have we run yet" boolean) specifically because React StrictMode
  // double-invokes this effect in development with unchanged dependencies —
  // a boolean flag flips on the harmless first invocation and wrongly
  // treats the second, identical one as a real filter change; a value
  // comparison is a no-op both times since the key hasn't actually changed.
  // `jumpToItem` below and the popstate handler both rely on the same ref to
  // pre-seed the key so this effect doesn't fight a deliberate selection of
  // its own.
  const prevFilterKey = useRef<string | null>(null);
  useEffect(() => {
    const key = filterKey(sectionId, priority, query, facets, nodeSpecificOnly);
    const isInitial = prevFilterKey.current === null;
    if (isInitial) {
      prevFilterKey.current = key;
      if (selectedItemId && filtered.some((f) => f.item.id === selectedItemId)) {
        return;
      }
    } else if (prevFilterKey.current === key) {
      return;
    } else {
      prevFilterKey.current = key;
    }
    setSelectedItemIdRaw(filtered[0]?.item.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionId, priority, query, facets, nodeSpecificOnly]);

  // Starts from the *current* URL params (not a fresh empty set) and only
  // touches the keys this hook owns — useView/useSymptomsState sync their
  // own keys (view, symptom) the same way, independently, so neither hook's
  // write clobbers the other's params. Only writes while the Checklist view
  // is actually active, so a shared Symptoms-view link doesn't carry
  // section/priority/q/item/facet params nobody's looking at.
  useEffect(() => {
    if (!active) return;
    const params = new URLSearchParams(window.location.search);
    if (sectionId === 'all') params.delete('section');
    else params.set('section', sectionId);
    if (priority === 'all') params.delete('priority');
    else params.set('priority', priority);
    if (!query) params.delete('q');
    else params.set('q', query);
    if (!selectedItemId) params.delete('item');
    else params.set('item', selectedItemId);
    for (const category of FACET_CATEGORIES) {
      if (facets[category].length === 0) params.delete(category);
      else params.set(category, facets[category].join(','));
    }
    if (!nodeSpecificOnly) params.delete('node_specific');
    else params.set('node_specific', '1');
    const qs = params.toString();
    const url = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, '', url);
  }, [sectionId, priority, query, selectedItemId, facets, nodeSpecificOnly, active]);

  // Browser back/forward bypasses our setters — re-sync every piece of state
  // from the URL, and pre-seed prevFilterKey so the reset-to-first-row
  // effect above treats the restored combination as already-current instead
  // of clobbering the restored item with "first row of this result set".
  useEffect(() => {
    const onPopState = () => {
      const params = readParams();
      prevFilterKey.current = filterKey(
        params.section,
        params.priority,
        params.query,
        params.facets,
        params.nodeSpecificOnly
      );
      setSectionIdRaw(params.section);
      setPriorityRaw(params.priority);
      setQuery(params.query);
      setSelectedItemIdRaw(params.item);
      setFacetsRaw(params.facets);
      setNodeSpecificOnlyRaw(params.nodeSpecificOnly);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const selected = useMemo(
    () => flatItems.find((f) => f.item.id === selectedItemId) ?? null,
    [selectedItemId]
  );

  // Checkpointed setters for direct, single-step UI interactions (the
  // section rail, the priority filter, an item row, a facet checkbox) —
  // each is a discrete navigation worth its own "back" stop. `query`
  // deliberately stays uncheckpointed (exported as-is below): pushing an
  // entry per keystroke would make "back" undo one character at a time.
  const setSectionId = useCallback((id: string) => {
    pushHistoryCheckpoint();
    setSectionIdRaw(id);
  }, []);
  const setPriority = useCallback((p: PriorityFilter) => {
    pushHistoryCheckpoint();
    setPriorityRaw(p);
  }, []);
  const selectItem = useCallback((id: string) => {
    pushHistoryCheckpoint();
    setSelectedItemIdRaw(id);
  }, []);

  // Toggling one facet value on/off — used both by the filter panel's
  // checkboxes and by clicking a tag directly in the detail pane.
  const toggleFacet = useCallback((category: FacetCategory, value: string) => {
    pushHistoryCheckpoint();
    setFacetsRaw((prev) => {
      const current = prev[category];
      const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
      return { ...prev, [category]: next };
    });
  }, []);
  const setNodeSpecificOnly = useCallback((v: boolean) => {
    pushHistoryCheckpoint();
    setNodeSpecificOnlyRaw(v);
  }, []);
  const clearFacets = useCallback(() => {
    pushHistoryCheckpoint();
    setFacetsRaw(EMPTY_FACETS);
    setNodeSpecificOnlyRaw(false);
  }, []);

  // Show every item carrying one facet value, from outside the normal filter UI (the Scope view's
  // "N checklist items tagged" links): resets the other filters so the result is exactly that set.
  const showOnlyFacet = useCallback((category: FacetCategory, value: string) => {
    pushHistoryCheckpoint();
    setSectionIdRaw('all');
    setPriorityRaw('all');
    setQuery('');
    setFacetsRaw({ ...EMPTY_FACETS, [category]: [value] });
    setNodeSpecificOnlyRaw(false);
  }, []);

  // Navigate straight to a specific item from outside the normal filter UI
  // (e.g. a "checklist items this draws on" link from the Symptoms view).
  // Clears priority/query/facets and switches to the item's own section so
  // it's guaranteed visible, and pre-seeds prevFilterKey so the reset effect
  // above sees no change and doesn't overwrite this explicit selection with
  // "first row of the new result set". One checkpoint covers the whole
  // combined change.
  const jumpToItem = useCallback((itemId: string) => {
    const target = flatItems.find((f) => f.item.id === itemId);
    if (!target) return;
    pushHistoryCheckpoint();
    prevFilterKey.current = filterKey(target.section.id, 'all', '', EMPTY_FACETS, false);
    setSectionIdRaw(target.section.id);
    setPriorityRaw('all');
    setQuery('');
    setFacetsRaw(EMPTY_FACETS);
    setNodeSpecificOnlyRaw(false);
    setSelectedItemIdRaw(itemId);
  }, []);

  return {
    sections: checklist.sections,
    sectionId,
    setSectionId,
    setSectionIdRaw,
    priority,
    setPriority,
    setPriorityRaw,
    query,
    setQuery,
    scoped,
    filtered,
    selected,
    selectItem,
    setSelectedItemIdRaw,
    jumpToItem,
    showOnlyFacet,
    facets,
    toggleFacet,
    nodeSpecificOnly,
    setNodeSpecificOnly,
    clearFacets,
  };
}
