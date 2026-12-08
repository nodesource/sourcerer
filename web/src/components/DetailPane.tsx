import { useState, type ReactNode } from 'react';
import type { FlatItem } from '../data/loadChecklist';
import { symptomsByChecklistItemId } from '../data/loadTroubleshooting';
import { renderInlineMarkdown } from '../lib/inlineMarkdown';
import { findGlossaryMatches, glossaryById } from '../data/loadGlossary';
import { valuesForFacet, type FacetCategory, type FacetSelections } from '../hooks/useAuditState';
import { DecisionToRecord } from './DecisionToRecord';
import { PriorityTag } from './PriorityTag';
import { Tag } from './Tag';

function ItemId({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="detail-id"
      title={`${id} — click to copy`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(id);
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        } catch {
          // Clipboard API unavailable or denied — the id is still visible to copy by hand.
        }
      }}
    >
      {copied ? 'Copied!' : id}
    </button>
  );
}

// A compliance/regulatory tag's own text (e.g. "GDPR (EU)", "SOC 2 CC7.1") often contains a
// known glossary alias even though the full tag string isn't itself a glossary entry — reuse the
// same alias matcher prose auto-linking already uses, rather than a second, parallel lookup.
function glossaryMatchFor(tagText: string): string | null {
  const [match] = findGlossaryMatches(tagText);
  return match ? match.termId : null;
}

function Block({
  label,
  children,
  span,
  nodesource,
}: {
  label: string;
  children: ReactNode;
  span?: boolean;
  nodesource?: boolean;
}) {
  return (
    <div className={`card detail-block${span ? ' detail-block-span' : ''}${nodesource ? ' detail-block-nodesource' : ''}`}>
      <h6 className="detail-block-label">{label}</h6>
      <div className="detail-block-body">{children}</div>
    </div>
  );
}

export function DetailPane({
  selected,
  query,
  onJumpToSymptom,
  onJumpToTerm,
  facets,
  onToggleFacet,
}: {
  selected: FlatItem | null;
  query: string;
  onJumpToSymptom: (symptomId: string) => void;
  onJumpToTerm: (termId: string) => void;
  facets: FacetSelections;
  onToggleFacet: (category: FacetCategory, value: string) => void;
}) {
  if (!selected) {
    return (
      <div className="detail-pane detail-pane-empty">
        <div className="empty-state">
          <span className="empty-state-shape" aria-hidden="true" />
          <p>{query ? `No item matches "${query}"` : 'No item matches the current filters'}</p>
        </div>
      </div>
    );
  }

  const { item, section } = selected;
  const relatedSymptoms = symptomsByChecklistItemId.get(item.id) ?? [];

  return (
    <div className="detail-pane">
      <div className="detail-meta">
        <PriorityTag priority={item.priority} />
        <span className="detail-section-label text-muted">
          {section.number}. {section.title}
        </span>
        {item.facets.node_specific && <Tag variant="outline">Node-specific</Tag>}
        <ItemId id={item.id} />
      </div>
      <h4 className="detail-title">{item.title}</h4>
      {item.rule && (
        <p className="detail-rule">
          <strong>Rule:</strong> {renderInlineMarkdown(item.rule, onJumpToTerm)}
        </p>
      )}
      {item.applies_if && (
        <p className="detail-applies-if text-muted">Applies if: {renderInlineMarkdown(item.applies_if, onJumpToTerm)}</p>
      )}
      <p className="detail-description">{renderInlineMarkdown(item.description, onJumpToTerm)}</p>

      <div className="detail-grid">
        {item.decision_record && (
          <Block label="Decision to record" span>
            <DecisionToRecord key={item.id} itemId={item.id} record={item.decision_record} onJumpToTerm={onJumpToTerm} />
          </Block>
        )}
        <Block label="Verify once">
          {item.checks && item.checks.length ? (
            <>
              <ol className="detail-checks">
                {item.checks.map((c, i) => (
                  <li key={i}>
                    {renderInlineMarkdown(c.check, onJumpToTerm)} <strong>Pass if:</strong>{' '}
                    {renderInlineMarkdown(c.pass_if, onJumpToTerm)}
                  </li>
                ))}
              </ol>
              <details>
                <summary>Full verification notes</summary>
                {renderInlineMarkdown(item.verify_once, onJumpToTerm)}
              </details>
            </>
          ) : (
            renderInlineMarkdown(item.verify_once, onJumpToTerm)
          )}
        </Block>
        <Block label="Observe continuously">
          <div className="detail-mechanisms">
            {item.observe.mechanisms.map((m) => (
              <Tag variant="neutral" key={m}>
                {m}
              </Tag>
            ))}
          </div>
          {renderInlineMarkdown(item.observe.text, onJumpToTerm)}
        </Block>
        <Block label="Verify the hook" span>
          {renderInlineMarkdown(item.verify_hook, onJumpToTerm)}
        </Block>
        {item.nodesource && (
          <Block label={`NodeSource: ${item.nodesource.product} (${item.nodesource.coverage})`} span nodesource>
            {renderInlineMarkdown(item.nodesource.pitch, onJumpToTerm)}
          </Block>
        )}
      </div>

      <div className="detail-tags">
        {[...new Set(valuesForFacet(item, 'mechanisms'))].map((m) => (
          <Tag
            variant="neutral"
            key={`mech-${m}`}
            active={facets.mechanisms.includes(m)}
            onClick={() => onToggleFacet('mechanisms', m)}
            title="Click to filter by this observe mechanism"
          >
            {m}
          </Tag>
        ))}
        {item.facets.topics.map((t) => (
          <Tag
            variant="accent"
            key={`topic-${t}`}
            active={facets.topics.includes(t)}
            onClick={() => onToggleFacet('topics', t)}
            title="Click to filter by this topic"
          >
            {t}
          </Tag>
        ))}
        {item.facets.roles.map((r) => (
          <Tag
            variant="neutral"
            key={`role-${r}`}
            active={facets.roles.includes(r)}
            onClick={() => onToggleFacet('roles', r)}
            title="Click to filter by this role"
          >
            {r}
          </Tag>
        ))}
        {item.facets.patterns.map((p) => (
          <Tag
            variant="neutral"
            key={`pattern-${p}`}
            active={facets.patterns.includes(p)}
            onClick={() => onToggleFacet('patterns', p)}
            title="Click to filter by this architecture pattern"
          >
            {p}
          </Tag>
        ))}
        {item.owasp_top_10.map((o) => (
          <Tag
            variant="outline"
            key={`owasp-${o}`}
            active={facets.owasp.includes(o)}
            onClick={() => onToggleFacet('owasp', o)}
            title="Click to filter by this OWASP category"
          >
            {o}
          </Tag>
        ))}
        {item.regulatory_frameworks.map((r) => {
          const termId = glossaryMatchFor(r);
          return (
            <Tag
              variant="outline"
              key={`reg-${r}`}
              onClick={termId ? () => onJumpToTerm(termId) : undefined}
              title={termId ? `${glossaryById.get(termId)?.term} — see glossary for a reference link` : undefined}
            >
              {r}
            </Tag>
          );
        })}
        {item.compliance.map((c) => {
          const termId = glossaryMatchFor(c);
          return (
            <Tag
              variant="neutral"
              key={`compliance-${c}`}
              onClick={termId ? () => onJumpToTerm(termId) : undefined}
              title={termId ? `${glossaryById.get(termId)?.term} — see glossary for a reference link` : undefined}
            >
              {c}
            </Tag>
          );
        })}
      </div>

      {relatedSymptoms.length > 0 && (
        <div className="related-symptoms">
          <h6 className="detail-block-label">Referenced by troubleshooting symptom{relatedSymptoms.length > 1 ? 's' : ''}</h6>
          <div className="related-symptoms-links">
            {relatedSymptoms.map((s) => (
              <button
                type="button"
                key={s.id}
                className="tag tag-outline related-symptom-link"
                onClick={() => onJumpToSymptom(s.id)}
              >
                {s.title}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
