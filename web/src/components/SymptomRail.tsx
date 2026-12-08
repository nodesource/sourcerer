import type { Symptom } from '../types';

export function SymptomRail({
  symptoms,
  selectedSymptomId,
  onSelect,
}: {
  symptoms: Symptom[];
  selectedSymptomId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <nav className="rail rail-wide" aria-label="Symptoms">
      {symptoms.map((s) => (
        <button
          type="button"
          key={s.id}
          className={`rail-row${s.id === selectedSymptomId ? ' rail-row-selected' : ''}`}
          onClick={() => onSelect(s.id)}
        >
          <span className="rail-row-title">{s.title}</span>
        </button>
      ))}
    </nav>
  );
}
