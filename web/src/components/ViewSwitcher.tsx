import type { View } from '../hooks/useView';

const OPTIONS: { value: View; label: string }[] = [
  { value: 'checklist', label: 'Checklist' },
  { value: 'scope', label: 'Scope' },
  { value: 'symptoms', label: 'Symptoms' },
  { value: 'glossary', label: 'Glossary' },
];

export function ViewSwitcher({ view, onChange }: { view: View; onChange: (v: View) => void }) {
  return (
    <div className="seg" role="radiogroup" aria-label="Switch view">
      {OPTIONS.map((opt) => (
        <label className="seg-opt" key={opt.value}>
          <input
            type="radio"
            name="view"
            value={opt.value}
            checked={view === opt.value}
            onChange={() => onChange(opt.value)}
          />
          {opt.label}
        </label>
      ))}
    </div>
  );
}
