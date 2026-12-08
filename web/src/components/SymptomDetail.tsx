import type { Symptom } from '../types';
import { itemById } from '../data/loadChecklist';
import { renderInlineMarkdown } from '../lib/inlineMarkdown';
import { PrioritySwatch } from './PriorityTag';

export function SymptomDetail({
  symptom,
  onJumpToItem,
  onJumpToTerm,
}: {
  symptom: Symptom | null;
  onJumpToItem: (itemId: string) => void;
  onJumpToTerm: (termId: string) => void;
}) {
  if (!symptom) {
    return (
      <div className="detail-pane detail-pane-empty">
        <div className="empty-state">
          <span className="empty-state-shape" aria-hidden="true" />
          <p>No symptoms defined.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="detail-pane">
      <h4 className="detail-title">{symptom.title}</h4>
      {symptom.aliases.length > 0 && (
        <p className="text-muted symptom-aliases">
          Also described as: {symptom.aliases.join(', ')}
        </p>
      )}

      <section className="symptom-section">
        <h6 className="detail-block-label">How do I know if this is happening?</h6>
        <ul className="symptom-list">
          {symptom.how_to_know.map((line, i) => (
            <li key={i}>{renderInlineMarkdown(line, onJumpToTerm)}</li>
          ))}
        </ul>
      </section>

      <section className="symptom-section">
        <h6 className="detail-block-label">What likely explains it (roughly ranked)</h6>
        <ol className="symptom-list">
          {symptom.likely_causes.map((line, i) => (
            <li key={i}>{renderInlineMarkdown(line, onJumpToTerm)}</li>
          ))}
        </ol>
      </section>

      <section className="symptom-section">
        <h6 className="detail-block-label">What to do next</h6>
        <ol className="symptom-list">
          {symptom.next_steps.map((line, i) => (
            <li key={i}>{renderInlineMarkdown(line, onJumpToTerm)}</li>
          ))}
        </ol>
      </section>

      {symptom.nodesource && (
        <section className="symptom-section symptom-nodesource">
          <h6 className="detail-block-label">
            How NodeSource helps — {symptom.nodesource.product} ({symptom.nodesource.coverage})
          </h6>
          <p>{renderInlineMarkdown(symptom.nodesource.pitch, onJumpToTerm)}</p>
        </section>
      )}

      <section className="symptom-section">
        <h6 className="detail-block-label">Checklist items this draws on</h6>
        <div className="symptom-item-links">
          {symptom.checklist_items.map((itemId) => {
            const found = itemById.get(itemId);
            if (!found) return null;
            return (
              <button
                type="button"
                key={itemId}
                className="item-row symptom-item-link"
                onClick={() => onJumpToItem(itemId)}
              >
                <PrioritySwatch priority={found.item.priority} />
                <span className="item-row-text">
                  <span className="item-row-title">{found.item.title}</span>
                  <span className="item-row-section">
                    {found.section.number}. {found.section.title}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
