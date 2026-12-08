import type { GlossaryTerm } from '../types';
import { categoryLabel } from '../lib/glossaryCategories';

export function GlossaryRail({
  terms,
  selectedTermId,
  onSelect,
}: {
  terms: GlossaryTerm[];
  selectedTermId: string | null;
  onSelect: (id: string) => void;
}) {
  const byCategory = new Map<string, GlossaryTerm[]>();
  for (const t of terms) {
    if (!byCategory.has(t.category)) byCategory.set(t.category, []);
    byCategory.get(t.category)!.push(t);
  }
  const categories = [...byCategory.keys()].sort((a, b) => categoryLabel(a).localeCompare(categoryLabel(b)));
  for (const list of byCategory.values()) list.sort((a, b) => a.term.localeCompare(b.term));

  return (
    <nav className="rail rail-wide" aria-label="Glossary terms">
      {categories.map((cat) => (
        <div key={cat}>
          <div className="rail-category-header">{categoryLabel(cat)}</div>
          {byCategory.get(cat)!.map((t) => (
            <button
              type="button"
              key={t.id}
              className={`rail-row${t.id === selectedTermId ? ' rail-row-selected' : ''}`}
              onClick={() => onSelect(t.id)}
            >
              <span className="rail-row-title">{t.term}</span>
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
}
