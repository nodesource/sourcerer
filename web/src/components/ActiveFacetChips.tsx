import type { FacetCategory, FacetSelections } from '../hooks/useAuditState';

const CATEGORY_ORDER: FacetCategory[] = ['mechanisms', 'topics', 'roles', 'patterns', 'owasp', 'regulatory'];

export function ActiveFacetChips({
  facets,
  nodeSpecificOnly,
  onRemoveFacet,
  onClearNodeSpecific,
  onClearAll,
}: {
  facets: FacetSelections;
  nodeSpecificOnly: boolean;
  onRemoveFacet: (category: FacetCategory, value: string) => void;
  onClearNodeSpecific: () => void;
  onClearAll: () => void;
}) {
  const hasAny = nodeSpecificOnly || CATEGORY_ORDER.some((c) => facets[c].length > 0);
  if (!hasAny) return null;

  return (
    <div className="active-facets">
      {nodeSpecificOnly && (
        <button type="button" className="tag tag-accent tag-clickable" onClick={onClearNodeSpecific}>
          Node-specific only ×
        </button>
      )}
      {CATEGORY_ORDER.flatMap((category) =>
        facets[category].map((value) => (
          <button
            type="button"
            className="tag tag-accent tag-clickable"
            key={`${category}-${value}`}
            onClick={() => onRemoveFacet(category, value)}
          >
            {value} ×
          </button>
        ))
      )}
      <button type="button" className="active-facets-clear" onClick={onClearAll}>
        Clear all
      </button>
    </div>
  );
}
