// The decision pack's entries and their MADR, from checklist.yaml's `profiles` (scope records,
// such as which regulations apply) and its `decision-record` items.
// Shared by scripts/generate-adr-pack.js (which writes adr-pack/) and the web app's decision
// form (web/src/components/DecisionToRecord.tsx), so an ADR downloaded from the site matches the
// pack. No I/O and no dependencies: it runs in Node and in the browser. Types: adr-pack.d.mts.

// The pack's name and its tool's name. adrctl records the pack's name in each ADR it imports
// (source-pack, and the "Imported with adrctl import from <name>@<version>" line), so it is
// the package's public name, never a repository's.
const PACK_NAME = '@nodesource/checklist';
const TOOL_NAME = '@nodesource/checklist';
const SCHEMA = 'https://raw.githubusercontent.com/joshrotenberg/adrs/main/schema/json-adr/v1.json';
// Named in each entry's More Information, so an imported ADR carries its license with it.
const PACK_LICENSE = 'licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)';

// Each entry's source_uri, which an imported ADR keeps as its `source`: the URN of the checklist
// item or profile the entry comes from. Builds before sourcerer#15 wrote urn:sourcerer:…, and
// ADRs seeded from them keep it, so a reader accepts both prefixes and maps the old one to the new.
export const SOURCE_URN_PREFIX = {
  'checklist-item': 'urn:nodesource:checklist-item:',
  profile: 'urn:nodesource:profile:',
};
const LEGACY_SOURCE_URN_PREFIX = {
  'checklist-item': 'urn:sourcerer:checklist-item:',
  profile: 'urn:sourcerer:profile:',
};

/** The source URN of a checklist item (kind 'checklist-item') or a profile (kind 'profile'). */
export function sourceUri(kind, id) {
  if (!Object.hasOwn(SOURCE_URN_PREFIX, kind)) throw new Error(`Unknown source kind ${JSON.stringify(kind)}`);
  return `${SOURCE_URN_PREFIX[kind]}${id}`;
}

/**
 * The kind and id a source URN names, as { kind, id, uri } with uri in the current form, or null
 * when it isn't one. The pre-sourcerer#15 form, urn:sourcerer:…, is read as its new equivalent.
 */
export function parseSourceUri(uri) {
  if (typeof uri !== 'string') return null;
  for (const prefixes of [SOURCE_URN_PREFIX, LEGACY_SOURCE_URN_PREFIX]) {
    for (const [kind, prefix] of Object.entries(prefixes)) {
      if (!uri.startsWith(prefix)) continue;
      const id = uri.slice(prefix.length);
      return id === '' ? null : { kind, id, uri: sourceUri(kind, id) };
    }
  }
  return null;
}

/** Drop empty strings, empty lists and undefined, so the JSON carries only real content. */
function compact(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)) continue;
    out[k] = v;
  }
  return out;
}

function toEntry(section, item, number) {
  const dr = item.decision_record;
  const context = [
    ...(item.applies_if ? [`Applies when ${item.applies_if}.`] : []),
    `The checklist's rule: ${item.rule}`,
    item.description.trim(),
  ].join('\n\n');
  const drivers = [
    `Priority in the production-readiness checklist: ${item.priority}`,
    ...(item.regulatory_frameworks || []).map((r) => `Regulatory driver: ${r}`),
    ...(item.owasp_top_10 || []).map((o) => `OWASP Top 10: ${o}`),
    ...(item.compliance || []).map((c) => `Compliance: ${c}`),
  ];
  return compact({
    number,
    title: dr.question,
    status: 'proposed',
    date: dr.updated,
    consulted: item.facets.roles || [],
    tags: (item.facets.topics || []).filter((t) => t !== 'decision-record'),
    source_uri: sourceUri('checklist-item', item.id),
    context,
    decision_drivers: drivers,
    considered_options: dr.options.map((o) => compact({ name: o.name, description: o.description, pros: o.pros, cons: o.cons })),
    confirmation: (item.checks || []).map((c) => `- ${c.check} Passes if: ${c.pass_if}`).join('\n'),
    custom_sections: {
      'Keeping it true': item.observe.text,
      'More Information': `From NodeSource's production-readiness checklist, ${PACK_LICENSE}: item \`${item.id}\` in section ${section.number}, ${section.title}. Import it as a proposal with \`adrctl import\`, choose an option, and record the decision.`,
    },
    path: `adr-pack/madr/${item.id.slice(section.id.length + 1)}.md`,
  });
}

const cell = (text) => String(text).replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');

/**
 * One scope table: a row per regime or framework, `undetermined` until `rows` answers it. The
 * audit reads the filled-in table back, so the names and the In scope values (yes, no,
 * undetermined) are fixed.
 */
function scopeTable(list, rows = {}) {
  return [
    `${list.intro} Set **In scope** to \`yes\`, \`no\` or \`undetermined\` on each row, and give the fact about this service that decides it.`,
    '',
    '| Name | Applies when | In scope | Why, for this service |',
    '|---|---|---|---|',
    ...list.entries.map((e) => {
      const row = rows[e.name] || {};
      return `| ${cell(e.name)} | ${cell(e.applies_when)} | ${row.status || 'undetermined'} | ${cell((row.why || '').trim())} |`;
    }),
  ].join('\n');
}

// A scope record's considered options are the answers each row can take, which keeps it valid
// MADR (adrctl warns on an ADR without Considered Options) without inventing alternatives.
const SCOPE_OPTIONS = [
  { name: 'In scope (`yes`)', description: "The regime applies to this service, and the checklist items tagged with it are obligations here." },
  { name: 'Out of scope (`no`)', description: "The regime doesn't reach this service, because of the fact the row names; when that fact changes, so does the answer." },
  { name: 'Not yet determined (`undetermined`)', description: 'Someone owns finding out, and the row says who and by when.' },
];

/** A profile's entry: a scope record, its tables in custom sections, one row per regime. */
function profileEntry(profile, number) {
  return compact({
    number,
    title: profile.question,
    status: 'proposed',
    date: profile.updated,
    consulted: profile.roles || [],
    tags: profile.topics || [],
    source_uri: sourceUri('profile', profile.id),
    context: profile.context,
    considered_options: SCOPE_OPTIONS,
    // An HTML comment, as in MADR's own template: guidance on import, empty once exported back.
    decision: '<!-- Summarize the tables below in a sentence or two: what is in scope, and what was ruled out. -->',
    confirmation: profile.confirmation.map((c) => `- ${c}`).join('\n'),
    custom_sections: {
      ...Object.fromEntries(profile.lists.map((list) => [list.heading, scopeTable(list)])),
      'More Information': `From NodeSource's production-readiness checklist, ${PACK_LICENSE}: profile \`${profile.id}\` (${profile.title}), which decides how the checklist's tags apply to this service. Import it as a proposal with \`adrctl import\`, set every row, and record the decision. It is not legal advice.`,
    },
    path: `adr-pack/madr/${profile.id}.md`,
  });
}

/**
 * The decision pack (JSON-ADR v1): the profiles first, since they decide what else applies, then
 * one open question per item tagged `decision-record`.
 */
export function packFor(doc, version) {
  const adrs = (doc.profiles || []).map((profile, i) => profileEntry(profile, i + 1));
  for (const section of doc.sections) {
    for (const item of section.items) {
      if (!(item.facets.topics || []).includes('decision-record')) continue;
      if (!item.decision_record) {
        throw new Error(`${item.id} is tagged decision-record but has no decision_record; run npm run validate:content-consistency`);
      }
      adrs.push(toEntry(section, item, adrs.length + 1));
    }
  }
  return {
    $schema: SCHEMA,
    version: '1.0.0',
    tool: { name: TOOL_NAME, version },
    repository: { name: PACK_NAME, adr_directory: 'adr-pack/madr' },
    adrs,
  };
}

/**
 * The entry with a team's decision filled in: the chosen option (one of the entry's, or a new
 * one, which joins the considered options), why, consequences and decision makers. The title
 * becomes the decision when one is given; `accepted` means the decision makers agreed.
 */
export function withDecision(entry, { option, because, title, positive, negative, deciders, accepted, date }) {
  const why = because.trim().replace(/\.+$/, '');
  const known = entry.considered_options.some((o) => o.name === option);
  return compact({
    ...entry,
    title: title.trim() || entry.title,
    status: accepted ? 'accepted' : 'proposed',
    date,
    deciders,
    considered_options: known ? entry.considered_options : [...entry.considered_options, { name: option }],
    decision: `Chosen option: "${option}"${why ? `, because ${why}` : ''}.`,
    consequences: positive.length || negative.length ? compact({ positive, negative }) : undefined,
  });
}

/**
 * A profile's entry with the team's answers filled in: each row's In scope and why, a summary
 * of the rows as the Decision Outcome (with the review date, if given), and the decision makers.
 */
export function withScope(entry, profile, { rows, deciders, accepted, date, reviewBy }) {
  const names = (status) =>
    profile.lists.flatMap((l) => l.entries).filter((e) => (rows[e.name]?.status || 'undetermined') === status).map((e) => e.name);
  const summary = [
    ['In scope', names('yes')],
    ['Out of scope', names('no')],
    ['Not yet determined', names('undetermined')],
  ]
    .filter(([, n]) => n.length)
    .map(([label, n]) => `${label}: ${n.join(', ')}.`);
  if (reviewBy) summary.push(`Review by ${reviewBy}, or sooner if a deciding fact changes.`);
  return compact({
    ...entry,
    status: accepted ? 'accepted' : 'proposed',
    date,
    deciders,
    decision: summary.join(' '),
    custom_sections: { ...entry.custom_sections, ...Object.fromEntries(profile.lists.map((l) => [l.heading, scopeTable(l, rows)])) },
  });
}

function yamlList(values) {
  return `[${values.map((v) => (/^[\w.-]+$/.test(v) ? v : JSON.stringify(v))).join(', ')}]`;
}

/**
 * MADR 4 for one entry: the open question an import produces, or, once `withDecision` has
 * filled it in, the recorded decision. `banner` goes under the front matter.
 */
export function toMadr(entry, banner) {
  const lines = [
    '---',
    `status: ${entry.status}`,
    `date: ${entry.date}`,
    ...(entry.deciders ? [`decision-makers: ${yamlList(entry.deciders)}`] : []),
    `consulted: ${yamlList(entry.consulted || [])}`,
    `tags: ${yamlList(entry.tags || [])}`,
    `source: ${entry.source_uri}`,
    '---',
    '',
    ...(banner ? [banner, ''] : []),
    `# ${entry.title}`,
    '',
    '## Context and Problem Statement',
    '',
    entry.context,
    '',
    ...(entry.decision_drivers ? ['## Decision Drivers', '', ...entry.decision_drivers.map((d) => `* ${d}`), ''] : []),
    ...(entry.considered_options ? ['## Considered Options', '', ...entry.considered_options.map((o) => `* ${o.name}`), ''] : []),
    '## Decision Outcome',
    '',
    entry.decision || 'Chosen option: "<!-- one of the considered options -->", because <!-- justification -->.',
    '',
  ];
  const consequences = entry.consequences;
  if (consequences) {
    lines.push(
      '### Consequences',
      '',
      ...(consequences.positive || []).map((x) => `* Good, because ${x}`),
      ...(consequences.negative || []).map((x) => `* Bad, because ${x}`),
      ''
    );
  }
  lines.push('### Confirmation', '', entry.confirmation, '');
  if (entry.considered_options) lines.push('## Pros and Cons of the Options', '');
  for (const o of entry.considered_options || []) {
    if (!o.description && !(o.pros || []).length && !(o.cons || []).length) continue;
    lines.push(`### ${o.name}`, '');
    if (o.description) lines.push(o.description, '');
    for (const p of o.pros || []) lines.push(`* Good, because ${p}`);
    for (const c of o.cons || []) lines.push(`* Bad, because ${c}`);
    if ((o.pros || []).length || (o.cons || []).length) lines.push('');
  }
  for (const [heading, text] of Object.entries(entry.custom_sections)) lines.push(`## ${heading}`, '', text, '');
  return lines.join('\n');
}
