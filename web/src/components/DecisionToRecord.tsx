import { useEffect, useId, useState, type ChangeEvent } from 'react';
import { packFor, toMadr, withDecision, type Decision } from '../../../scripts/adr-pack.mjs';
import { checklist } from '../data/loadChecklist';
import { checklistVersion } from '../data/loadMeta';
import { readDraft, split, today, writeDraft } from '../lib/adrForm';
import { renderInlineMarkdown } from '../lib/inlineMarkdown';
import type { DecisionRecord } from '../types';
import { AdrActions } from './AdrActions';

// Built by the same code as adr-pack/pack.json, so a downloaded ADR matches the pack's entry.
// Keyed by item id, the last part of each entry's urn:nodesource:checklist-item:<id>.
const entryByItemId = new Map(packFor(checklist, checklistVersion).adrs.map((e) => [e.source_uri.split(':').pop(), e]));

const OTHER = -1; // the "Something else" radio; real options are chosen by index

const BLANK = {
  choice: null as number | null,
  other: '',
  because: '',
  title: '',
  good: '',
  bad: '',
  deciders: '',
  accepted: false,
};
type Form = typeof BLANK;
const isBlank = (form: Form) => JSON.stringify(form) === JSON.stringify(BLANK);

// Drafts persist per item in this browser's localStorage only. The chosen option is stored by
// name, so reordering an item's options in checklist.yaml can't silently change a saved answer.
const draftKey = (itemId: string) => `decision:${itemId}`;

function loadDraft(itemId: string, record: DecisionRecord): Form | null {
  const saved = readDraft(draftKey(itemId)) as (Omit<Partial<Form>, 'choice'> & { choice?: string | number | null }) | null;
  if (!saved || typeof saved !== 'object') return null;
  const i = record.options.findIndex((o) => o.name === saved.choice);
  return { ...BLANK, ...saved, choice: saved.choice === OTHER ? OTHER : i >= 0 ? i : null };
}

function saveDraft(itemId: string, record: DecisionRecord, form: Form) {
  const choice = form.choice === null || form.choice === OTHER ? form.choice : record.options[form.choice].name;
  writeDraft(draftKey(itemId), isBlank(form) ? null : { ...form, choice });
}

// What an option suggests for the title and consequences: its adr_title, pros and cons.
function suggestions(record: DecisionRecord, choice: number | null) {
  const o = choice === null || choice === OTHER ? undefined : record.options[choice];
  return { title: o?.adr_title ?? '', good: (o?.pros ?? []).join('\n'), bad: (o?.cons ?? []).join('\n') };
}

// The handoff to the user's agent: the decision itself, plus how to record it so the ADR keeps
// its link to the pack entry. adrctl fingerprints an imported entry and `adrctl import --check`
// compares that with the pack, so the entry is imported unchanged and filled in afterwards.
function agentPrompt(itemId: string, question: string, d: Decision, isNew: boolean) {
  const list = (label: string, values: string[]) => (values.length ? [`- ${label}:`, ...values.map((v) => `  - ${v}`)] : []);
  return [
    'Use the ns-decision-records skill to record this architecture decision in this repository.',
    '',
    `It answers NodeSource checklist decision-pack entry \`${itemId}\`: "${question}"`,
    '',
    `- Chosen option: ${d.option}${isNew ? " (a new option, not one of the entry's)" : ''}`,
    ...(d.because.trim() ? [`- Because: ${d.because.trim()}`] : []),
    ...(d.title.trim() ? [`- Title: ${d.title.trim()}`] : []),
    ...list('Good consequences', d.positive),
    ...list('Bad consequences', d.negative),
    ...(d.deciders.length ? [`- Decision makers: ${d.deciders.join(', ')}`] : []),
    `- Status: ${d.accepted ? 'accepted (the decision makers agreed)' : "proposed (the decision makers haven't agreed yet)"}`,
    '',
    `Import the entry from the decision pack unchanged (\`--select ${itemId}\`), so later pack updates can be checked against it, then fill in the imported proposal with this decision. Show me the result before committing anything or opening a pull request.`,
  ].join('\n');
}

export function DecisionToRecord({
  itemId,
  record,
  onJumpToTerm,
}: {
  itemId: string;
  record: DecisionRecord;
  onJumpToTerm: (termId: string) => void;
}) {
  const id = useId();
  const [draft] = useState(() => loadDraft(itemId, record));
  const [form, setForm] = useState<Form>(draft ?? BLANK);
  useEffect(() => {
    saveDraft(itemId, record, form);
  }, [itemId, record, form]);
  // Choosing an option fills in its suggestions, but only fields that are empty or still hold the
  // previous option's suggestion: the team's own text is never overwritten.
  const choose = (choice: number) =>
    setForm((f) => {
      const before = suggestions(record, f.choice);
      const after = suggestions(record, choice);
      const next = { ...f, choice };
      for (const key of ['title', 'good', 'bad'] as const) if (f[key] === '' || f[key] === before[key]) next[key] = after[key];
      return next;
    });
  const text = (key: 'other' | 'because' | 'title' | 'good' | 'bad' | 'deciders') => ({
    id: `${id}-${key}`,
    className: 'input',
    value: form[key],
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const value = e.target.value;
      setForm((f) => ({ ...f, [key]: value }));
    },
  });

  const option =
    form.choice === OTHER ? form.other.trim() : form.choice === null ? '' : record.options[form.choice].name;
  const decision: Decision = {
    option,
    because: form.because,
    title: form.title,
    positive: split(form.good, '\n'),
    negative: split(form.bad, '\n'),
    deciders: split(form.deciders, ','),
    accepted: form.accepted,
    date: today(),
  };
  const prompt = agentPrompt(itemId, record.question, decision, form.choice === OTHER);

  // The ADR as it stands: the pack's open question until an option is chosen, then the decision.
  const entry = entryByItemId.get(itemId)!;
  const madr = toMadr(option ? withDecision(entry, decision) : entry);

  return (
    <>
      <p>
        <strong>{renderInlineMarkdown(record.question, onJumpToTerm)}</strong>
      </p>
      <ul className="decision-options">
        {record.options.map((o) => (
          <li key={o.name}>
            <strong>{renderInlineMarkdown(o.name)}:</strong> {renderInlineMarkdown(o.description, onJumpToTerm)}
          </li>
        ))}
      </ul>
      <details className="decision-form" open={draft !== null}>
        <summary>Record this decision</summary>
        <fieldset>
          <legend>Chosen option</legend>
          {[...record.options.map((o) => o.name), 'Something else'].map((name, i) => {
            const choice = i < record.options.length ? i : OTHER;
            return (
              <label className="radio" key={name}>
                <input
                  type="radio"
                  name={`${id}-choice`}
                  checked={form.choice === choice}
                  onChange={() => choose(choice)}
                />
                <span className="dot" />
                {renderInlineMarkdown(name)}
              </label>
            );
          })}
          {form.choice === OTHER && <input {...text('other')} aria-label="The option you chose" placeholder="The option you chose" />}
        </fieldset>
        <div className="field">
          <label htmlFor={`${id}-because`}>Because (why this option)</label>
          <textarea {...text('because')} />
        </div>
        <div className="field">
          <label htmlFor={`${id}-title`}>Title: the decision, not the question (optional)</label>
          <input {...text('title')} />
        </div>
        <div className="field">
          <label htmlFor={`${id}-good`}>Good consequences, one per line</label>
          <textarea {...text('good')} />
        </div>
        <div className="field">
          <label htmlFor={`${id}-bad`}>Bad consequences, one per line</label>
          <textarea {...text('bad')} />
        </div>
        <div className="field">
          <label htmlFor={`${id}-deciders`}>Decision makers, comma-separated</label>
          <input {...text('deciders')} />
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
        <AdrActions
          prompt={prompt}
          madr={madr}
          fileName={entry.path.split('/').pop()!}
          ready={option !== ''}
          notReadyHint="Choose an option first."
          previewNote={option ? '' : ' (the open question, until an option is chosen)'}
          canClear={!isBlank(form)}
          onClear={() => setForm(BLANK)}
        />
      </details>
    </>
  );
}
