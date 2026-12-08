import type { GlossaryTerm } from '../types';
import { renderInlineMarkdown } from '../lib/inlineMarkdown';
import { categoryLabel } from '../lib/glossaryCategories';
import { Tag } from './Tag';

export function GlossaryDetail({
  term,
  onJumpToTerm,
  onSearchChecklist,
}: {
  term: GlossaryTerm | null;
  onJumpToTerm: (termId: string) => void;
  onSearchChecklist: (query: string) => void;
}) {
  if (!term) {
    return (
      <div className="detail-pane detail-pane-empty">
        <div className="empty-state">
          <span className="empty-state-shape" aria-hidden="true" />
          <p>No glossary terms defined.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="detail-pane">
      <div className="detail-meta">
        <Tag variant="neutral">{categoryLabel(term.category)}</Tag>
      </div>
      <h4 className="detail-title">{term.term}</h4>
      <p className="detail-description">{renderInlineMarkdown(term.definition, onJumpToTerm)}</p>

      {term.learn_more.length > 0 && (
        <div className="card detail-block">
          <h6 className="detail-block-label">Learn more</h6>
          <ul className="symptom-list">
            {term.learn_more.map((l) => (
              <li key={l.url}>
                <a href={l.url} target="_blank" rel="noreferrer">
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      <button
        type="button"
        className="btn btn-secondary glossary-search-checklist"
        onClick={() => onSearchChecklist(term.aliases[0] ?? term.term)}
      >
        Find checklist items mentioning "{term.aliases[0] ?? term.term}" →
      </button>
    </div>
  );
}
