import { useAuditState, type FacetCategory } from './hooks/useAuditState';
import { useView } from './hooks/useView';
import { useSymptomsState } from './hooks/useSymptomsState';
import { useGlossaryState } from './hooks/useGlossaryState';
import { TopBar } from './components/TopBar';
import { SectionRail } from './components/SectionRail';
import { ItemList } from './components/ItemList';
import { DetailPane } from './components/DetailPane';
import { SymptomRail } from './components/SymptomRail';
import { SymptomDetail } from './components/SymptomDetail';
import { GlossaryRail } from './components/GlossaryRail';
import { GlossaryDetail } from './components/GlossaryDetail';
import { ActiveFacetChips } from './components/ActiveFacetChips';
import { ScopeView } from './components/ScopeView';
import { flatItems } from './data/loadChecklist';
import { checklistVersion } from './data/loadMeta';
import { pushHistoryCheckpoint } from './lib/urlHistory';

export default function App() {
  const { view, setView, setViewRaw } = useView();
  const {
    sections,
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
    jumpToItem,
    showOnlyFacet,
    facets,
    toggleFacet,
    nodeSpecificOnly,
    setNodeSpecificOnly,
    clearFacets,
  } = useAuditState(view === 'checklist');
  const {
    symptoms,
    selectedSymptomId,
    setSelectedSymptomId,
    setSelectedSymptomIdRaw,
    selected: selectedSymptom,
  } = useSymptomsState(view === 'symptoms');
  const {
    terms,
    selectedTermId,
    setSelectedTermId,
    setSelectedTermIdRaw,
    selected: selectedTerm,
  } = useGlossaryState(view === 'glossary');

  // Each of these composes setters from two hooks into one logical
  // navigation — a single explicit checkpoint plus the "raw" (non-
  // checkpointing) setter variants keeps that as one "back" stop instead of
  // two, so back/forward undoes the jump as a whole.
  const jumpToItemFromSymptom = (itemId: string) => {
    jumpToItem(itemId); // already checkpoints its own combined change
    setViewRaw('checklist');
  };

  const jumpToSymptomFromItem = (symptomId: string) => {
    pushHistoryCheckpoint();
    setSelectedSymptomIdRaw(symptomId);
    setViewRaw('symptoms');
  };

  const jumpToTerm = (termId: string) => {
    pushHistoryCheckpoint();
    setSelectedTermIdRaw(termId);
    setViewRaw('glossary');
  };

  const showRegulatoryItemsFromScope = (framework: string) => {
    showOnlyFacet('regulatory', framework); // already checkpoints its own combined change
    setViewRaw('checklist');
  };

  const searchChecklistFromGlossary = (q: string) => {
    pushHistoryCheckpoint();
    setSectionIdRaw('all');
    setPriorityRaw('all');
    setQuery(q);
    setViewRaw('checklist');
  };

  // Clicking a tag directly on the item you're viewing means "show me
  // everything else with this tag" — clear the section filter along with
  // it so the search isn't silently scoped to whatever section you started
  // in. The Filters panel's own checkboxes don't get this treatment: there,
  // combining a facet with a deliberately-chosen section is a legitimate
  // use, not something to reset out from under the user.
  const toggleFacetFromDetail = (category: FacetCategory, value: string) => {
    setSectionIdRaw('all');
    toggleFacet(category, value); // already checkpoints its own combined change
  };

  return (
    <div className="app-shell">
      <TopBar
        view={view}
        onViewChange={setView}
        query={query}
        onQueryChange={setQuery}
        priority={priority}
        onPriorityChange={setPriority}
        totalItems={flatItems.length}
        version={checklistVersion}
        scoped={scoped}
        facets={facets}
        nodeSpecificOnly={nodeSpecificOnly}
        onToggleFacet={toggleFacet}
        onSetNodeSpecificOnly={setNodeSpecificOnly}
        onClearFacets={clearFacets}
      />
      {view === 'checklist' && (
        <>
          <ActiveFacetChips
            facets={facets}
            nodeSpecificOnly={nodeSpecificOnly}
            onRemoveFacet={toggleFacet}
            onClearNodeSpecific={() => setNodeSpecificOnly(false)}
            onClearAll={clearFacets}
          />
          <div className="audit-body">
            <SectionRail
              sections={sections}
              totalItems={flatItems.length}
              sectionId={sectionId}
              onSelect={setSectionId}
            />
            <ItemList items={filtered} selectedItemId={selected?.item.id ?? null} onSelect={selectItem} />
            <DetailPane
              selected={selected}
              query={query}
              onJumpToSymptom={jumpToSymptomFromItem}
              onJumpToTerm={jumpToTerm}
              facets={facets}
              onToggleFacet={toggleFacetFromDetail}
            />
          </div>
        </>
      )}
      {view === 'scope' && (
        <div className="audit-body">
          <ScopeView onShowItems={showRegulatoryItemsFromScope} onJumpToTerm={jumpToTerm} />
        </div>
      )}
      {view === 'symptoms' && (
        <div className="audit-body">
          <SymptomRail symptoms={symptoms} selectedSymptomId={selectedSymptomId} onSelect={setSelectedSymptomId} />
          <SymptomDetail symptom={selectedSymptom} onJumpToItem={jumpToItemFromSymptom} onJumpToTerm={jumpToTerm} />
        </div>
      )}
      {view === 'glossary' && (
        <div className="audit-body">
          <GlossaryRail terms={terms} selectedTermId={selectedTermId} onSelect={setSelectedTermId} />
          <GlossaryDetail term={selectedTerm} onJumpToTerm={jumpToTerm} onSearchChecklist={searchChecklistFromGlossary} />
        </div>
      )}
      <footer className="app-footer text-muted">
        This checklist is general engineering guidance, not legal advice. For what a law or standard requires of you,
        read its text or ask counsel.
      </footer>
    </div>
  );
}
