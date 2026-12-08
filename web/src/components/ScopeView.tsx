import { useEffect, useId, useState } from 'react';
import { packFor, sourceUri, toMadr, withScope, type ScopeAnswers, type ScopeStatus } from '../../../scripts/adr-pack.mjs';
import { checklist, flatItems } from '../data/loadChecklist';
import { checklistVersion } from '../data/loadMeta';
import { readDraft, split, today, writeDraft } from '../lib/adrForm';
import { renderInlineMarkdown } from '../lib/inlineMarkdown';
import type { ScopeProfile } from '../types';
import { AdrActions } from './AdrActions';

// Built by the same code as adr-pack/pack.json, so a downloaded ADR matches the pack's entry.
const pack = packFor(checklist, checklistVersion);
const entryFor = (profile: ScopeProfile) => pack.adrs.find((e) => e.source_uri === sourceUri('profile', profile.id))!;

const STATUSES: ScopeStatus[] = ['yes', 'no', 'undetermined'];

type List = ScopeProfile['lists'][number];
type Row = List['entries'][number];

// How many items carry a row's tag, as CHECKLIST.md counts them: regulatory rows match
// regulatory_frameworks exactly, voluntary rows match the start of a free-text compliance tag.
function taggedCount(list: List, row: Row) {
  const prefix = row.tag_prefix ?? row.name;
  return flatItems.filter(({ item }) =>
    list.tag_field === 'regulatory_frameworks'
      ? item.regulatory_frameworks.includes(row.name)
      : item.compliance.some((c) => c.startsWith(prefix))
  ).length;
}

// Only answered rows are stored; a row that's absent is `undetermined`. Rows are keyed by name, so
// a regime renamed in checklist.yaml simply loses its saved answer instead of moving to another row.
const BLANK = { rows: {} as ScopeAnswers['rows'], deciders: '', reviewBy: '', accepted: false };
type Form = typeof BLANK;
const isBlank = (form: Form) => JSON.stringify(form) === JSON.stringify(BLANK);
const draftKey = (profile: ScopeProfile) => `scope:${profile.id}`;

function loadDraft(profile: ScopeProfile): Form | null {
  const saved = readDraft(draftKey(profile)) as Partial<Form> | null;
  return saved && typeof saved === 'object' ? { ...BLANK, ...saved } : null;
}

// The handoff to the user's agent: every row's answer, plus how to record it so the ADR keeps its
// link to the pack entry (imported unchanged, then filled in; see DecisionToRecord's note).
function agentPrompt(profile: ScopeProfile, answers: ScopeAnswers) {
  const lines = [
    `Use the ns-decision-records skill to record this service's ${profile.title.toLowerCase()} in this repository.`,
    '',
    `It answers NodeSource checklist decision-pack entry \`${profile.id}\`: "${profile.question}"`,
  ];
  for (const list of profile.lists) {
    lines.push('', `${list.heading}:`);
    for (const row of list.entries) {
      const a = answers.rows[row.name];
      const why = a?.why.trim();
      lines.push(`- ${row.name}: ${a?.status ?? 'undetermined'}${why ? `. ${why}` : ''}`);
    }
  }
  lines.push(
    '',
    ...(answers.deciders.length ? [`- Decision makers: ${answers.deciders.join(', ')}`] : []),
    ...(answers.reviewBy ? [`- Review by: ${answers.reviewBy}`] : []),
    `- Status: ${answers.accepted ? 'accepted (the decision makers agreed)' : "proposed (the decision makers haven't agreed yet)"}`,
    '',
    `Import the entry from the decision pack unchanged (\`--select ${profile.id}\`), so later pack updates can be checked against it, then set each row of its tables (In scope, and Why) as above and summarize them in Decision Outcome. Show me the result before committing anything or opening a pull request.`
  );
  return lines.join('\n');
}

function ScopeRecord({
  profile,
  onShowItems,
  onJumpToTerm,
}: {
  profile: ScopeProfile;
  onShowItems: (regulatoryFramework: string) => void;
  onJumpToTerm: (termId: string) => void;
}) {
  const id = useId();
  const [form, setForm] = useState<Form>(() => loadDraft(profile) ?? BLANK);
  useEffect(() => {
    writeDraft(draftKey(profile), isBlank(form) ? null : form);
  }, [profile, form]);
  const setRow = (name: string, change: Partial<{ status: ScopeStatus; why: string }>) =>
    setForm((f) => {
      const row = { ...(f.rows[name] ?? { status: 'undetermined' as ScopeStatus, why: '' }), ...change };
      const rows = { ...f.rows };
      if (row.status === 'undetermined' && !row.why) delete rows[name];
      else rows[name] = row;
      return { ...f, rows };
    });

  const answers: ScopeAnswers = {
    rows: form.rows,
    deciders: split(form.deciders, ','),
    accepted: form.accepted,
    date: today(),
    reviewBy: form.reviewBy,
  };
  const entry = entryFor(profile);
  const madr = toMadr(withScope(entry, profile, answers));
  const unexplained = Object.values(form.rows).filter((r) => r.status === 'no' && !r.why.trim()).length;

  return (
    <section className="scope-record">
      <h4 className="detail-title">{profile.title}</h4>
      <p className="detail-rule">
        <strong>{renderInlineMarkdown(profile.question, onJumpToTerm)}</strong>
      </p>
      <p className="detail-description">{renderInlineMarkdown(profile.context, onJumpToTerm)}</p>
      {profile.lists.map((list, li) => (
        <div className="scope-list" key={list.heading}>
          <h6 className="detail-block-label">{list.heading}</h6>
          <p className="scope-list-intro">{renderInlineMarkdown(list.intro, onJumpToTerm)}</p>
          <div className="scope-rows">
            {list.entries.map((row, ri) => {
              const answer = form.rows[row.name];
              const count = taggedCount(list, row);
              return (
                <div className="scope-row" key={row.name}>
                  <div>
                    <div className="scope-row-name">{row.name}</div>
                    <div className="scope-row-applies">Applies when {renderInlineMarkdown(row.applies_when, onJumpToTerm)}</div>
                    {list.tag_field === 'regulatory_frameworks' ? (
                      <button type="button" className="btn btn-ghost scope-row-count" onClick={() => onShowItems(row.name)}>
                        {count} checklist item{count === 1 ? '' : 's'} tagged
                      </button>
                    ) : (
                      <div className="scope-row-count text-muted">
                        {count} checklist item{count === 1 ? '' : 's'} cite it
                      </div>
                    )}
                  </div>
                  <div className="seg" role="radiogroup" aria-label={`${row.name}: in scope?`}>
                    {STATUSES.map((status) => (
                      <label className="seg-opt" key={status}>
                        <input
                          type="radio"
                          name={`${id}-${li}-${ri}`}
                          checked={(answer?.status ?? 'undetermined') === status}
                          onChange={() => setRow(row.name, { status })}
                        />
                        {status}
                      </label>
                    ))}
                  </div>
                  <input
                    className="input"
                    aria-label={`${row.name}: why, for this service`}
                    placeholder="Why, for this service"
                    value={answer?.why ?? ''}
                    onChange={(e) => setRow(row.name, { why: e.target.value })}
                  />
                </div>
              );
            })}
          </div>
        </div>
      ))}
      <div className="scope-footer">
        <div className="field">
          <label htmlFor={`${id}-deciders`}>Decision makers, comma-separated</label>
          <input
            id={`${id}-deciders`}
            className="input"
            value={form.deciders}
            onChange={(e) => {
              const deciders = e.target.value;
              setForm((f) => ({ ...f, deciders }));
            }}
          />
        </div>
        <div className="field">
          <label htmlFor={`${id}-review`}>Review by</label>
          <input
            id={`${id}-review`}
            type="date"
            className="input"
            value={form.reviewBy}
            onChange={(e) => {
              const reviewBy = e.target.value;
              setForm((f) => ({ ...f, reviewBy }));
            }}
          />
        </div>
      </div>
      <label className="facet-checkbox decision-accepted">
        <input
          type="checkbox"
          checked={form.accepted}
          onChange={(e) => {
            const accepted = e.target.checked;
            setForm((f) => ({ ...f, accepted }));
          }}
        />
        The decision makers agreed (status: accepted, otherwise proposed)
      </label>
      {unexplained > 0 && (
        <p className="scope-warning">
          {unexplained} row{unexplained === 1 ? '' : 's'} marked <code>no</code> {unexplained === 1 ? "doesn't" : "don't"} say why yet.
          The record should name the fact that rules each one out.
        </p>
      )}
      <AdrActions
        prompt={agentPrompt(profile, answers)}
        madr={madr}
        fileName={entry.path.split('/').pop()!}
        ready
        notReadyHint=""
        previewNote=""
        canClear={!isBlank(form)}
        onClear={() => setForm(BLANK)}
      />
    </section>
  );
}

export function ScopeView({
  onShowItems,
  onJumpToTerm,
}: {
  onShowItems: (regulatoryFramework: string) => void;
  onJumpToTerm: (termId: string) => void;
}) {
  return (
    <div className="detail-pane scope-pane">
      {(checklist.profiles ?? []).map((profile) => (
        <ScopeRecord key={profile.id} profile={profile} onShowItems={onShowItems} onJumpToTerm={onJumpToTerm} />
      ))}
    </div>
  );
}
