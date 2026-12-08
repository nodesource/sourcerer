import type { ChecklistSection } from '../types';

export function SectionRail({
  sections,
  totalItems,
  sectionId,
  onSelect,
}: {
  sections: ChecklistSection[];
  totalItems: number;
  sectionId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <nav className="rail" aria-label="Sections">
      <button
        type="button"
        className={`rail-row${sectionId === 'all' ? ' rail-row-selected' : ''}`}
        onClick={() => onSelect('all')}
      >
        <span className="rail-row-title">All sections</span>
        <span className="rail-row-count">{totalItems}</span>
      </button>
      {sections.map((s) => (
        <button
          type="button"
          key={s.id}
          className={`rail-row${sectionId === s.id ? ' rail-row-selected' : ''}`}
          onClick={() => onSelect(s.id)}
        >
          <span className="rail-row-title">
            {s.number}. {s.title}
          </span>
          <span className="rail-row-count">{s.items.length}</span>
        </button>
      ))}
    </nav>
  );
}
