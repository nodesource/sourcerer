// Renders CHECKLIST.md from checklist.yaml. checklist.yaml is canonical —
// edit it, then run `npm run build:checklist` (this script) to regenerate.
'use strict';
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const { CONDITIONS } = require('./facets');

const ROOT = path.resolve(__dirname, '..');
const doc = yaml.load(fs.readFileSync(path.join(ROOT, 'checklist.yaml'), 'utf8'));

const EMOJI = { critical: '🔴', important: '🟡', hardening: '🟢' };

function anchor(text) {
  return (
    text
      .toLowerCase()
      .replace(/[|.,()`'"?!:]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      // GitHub-style anchors: & -> nothing (double dash), keep digits/letters/-
      .replace(/&/g, '')
      .replace(/-{2,}/g, '--')
  );
}

// applies_if holds a condition id; the document shows the condition's sentence.
function conditionSentence(item) {
  if (!Object.hasOwn(CONDITIONS, item.applies_if)) {
    throw new Error(`${item.id}: applies_if names unknown condition ${JSON.stringify(item.applies_if)} (run npm run validate:facets)`);
  }
  return CONDITIONS[item.applies_if];
}

function renderItem(item) {
  const lines = [];
  lines.push(`- [ ] ${EMOJI[item.priority]} **${item.title}**${item.description ? item.description : ''}`);
  if (item.rule) lines.push(`  - **Rule:** ${item.rule}`);
  if (item.applies_if) lines.push(`  - *Applies if:* ${conditionSentence(item)}`);
  if (item.decision_record) {
    lines.push(`  - *Decision to record:* ${item.decision_record.question}`);
    for (const o of item.decision_record.options) lines.push(`    - **${o.name}:** ${o.description}`);
  }
  if (item.checks && item.checks.length) {
    lines.push('  - *Verify once:*');
    item.checks.forEach((c, i) => lines.push(`    ${i + 1}. ${c.check} **Pass if:** ${c.pass_if}`));
    lines.push(`    <details><summary>Full verification notes</summary>\n\n    ${item.verify_once}\n\n    </details>`);
  } else {
    lines.push(`  - *Verify once:* ${item.verify_once}`);
  }
  lines.push(`  - *Observe continuously:* ${item.observe.text}`);
  lines.push(`  - *Verify the hook (API/MCP):* ${item.verify_hook}`);
  if (item.compliance && item.compliance.length) {
    lines.push(`  - **Compliance:** ${item.compliance.join(', ')}`);
  }
  if (item.owasp_top_10 && item.owasp_top_10.length) {
    lines.push(`  - **OWASP Top 10:** ${item.owasp_top_10.join(', ')}`);
  }
  if (item.regulatory_frameworks && item.regulatory_frameworks.length) {
    lines.push(`  - **Regulatory:** ${item.regulatory_frameworks.join(', ')}`);
  }
  if (item.nodesource) {
    lines.push(`  - ✅ **NodeSource: ${item.nodesource.product} (${item.nodesource.coverage}):** ${item.nodesource.pitch}`);
  }
  return lines.join('\n');
}

function renderSection(section) {
  const parts = [`## ${section.number}. ${section.title}`, ''];
  if (section.intro) {
    parts.push(section.intro, '');
  }
  parts.push(section.items.map(renderItem).join('\n\n'));
  return parts.join('\n');
}

// How many items carry one row's tag: regulatory rows match regulatory_frameworks exactly,
// voluntary rows match the start of a free-text compliance tag ("SOC 2" matches "SOC 2 CC7.1").
function taggedCount(list, entry) {
  const prefix = entry.tag_prefix || entry.name;
  return doc.sections
    .flatMap((s) => s.items)
    .filter((i) =>
      list.tag_field === 'regulatory_frameworks'
        ? (i.regulatory_frameworks || []).includes(entry.name)
        : (i.compliance || []).some((c) => c.startsWith(prefix))
    ).length;
}

function renderProfiles(profiles) {
  const parts = [
    '## 🧭 Scope profiles',
    '',
    'Record these first. Each is a decision about the service itself, such as which laws reach it, that decides how the items below and their tags apply. `adr-pack/` carries each one as an open question with a table to fill in.',
    '',
  ];
  for (const p of profiles) {
    parts.push(`### ${p.title}`, '', `*Decision to record:* ${p.question}`, '', p.context, '');
    for (const list of p.lists) {
      const cols = ['Name', 'Applies when', 'Items tagged'];
      parts.push(`**${list.heading}.** ${list.intro}`, '', renderTableRow(cols), renderSeparatorRow(cols));
      for (const e of list.entries) parts.push(renderTableRow([e.name, e.applies_when, taggedCount(list, e)]));
      parts.push('');
    }
    parts.push('*Confirmation:*', '', ...p.confirmation.map((c) => `- ${c}`), '');
  }
  return parts.join('\n').trimEnd();
}

function renderTableRow(cells) {
  return '| ' + cells.map((c) => String(c).replace(/\|/g, '\\|')).join(' | ') + ' |';
}

function renderSeparatorRow(columns) {
  return '|' + columns.map(() => '---').join('|') + '|';
}

function renderAppendixA(a) {
  const parts = [`## ✅ Appendix A: ${a.title}`, '', a.intro, ''];
  parts.push(renderTableRow(a.table_columns));
  parts.push(renderSeparatorRow(a.table_columns));
  for (const row of a.table) {
    parts.push(renderTableRow([row.area, row.coverage, row.mcp_tools.map((t) => `\`${t}\``).join(', ')]));
  }
  parts.push('', a.closing);
  // Generated from the items themselves so the coverage claim can't drift from the data.
  parts.push('', '**NodeSource callouts by section** (computed from each item\'s `nodesource` field at build time):', '');
  const cols = ['Section', 'Items', 'Callouts', 'full', 'partial', 'assist'];
  parts.push(renderTableRow(cols), renderSeparatorRow(cols));
  const totals = { items: 0, callouts: 0, full: 0, partial: 0, assist: 0 };
  for (const s of doc.sections) {
    const withNs = s.items.filter((i) => i.nodesource);
    const by = (c) => withNs.filter((i) => i.nodesource.coverage === c).length;
    const row = { items: s.items.length, callouts: withNs.length, full: by('full'), partial: by('partial'), assist: by('assist') };
    for (const k of Object.keys(totals)) totals[k] += row[k];
    parts.push(renderTableRow([`§${s.number} ${s.title}`, row.items, row.callouts, row.full, row.partial, row.assist]));
  }
  parts.push(renderTableRow(['**Total**', totals.items, totals.callouts, totals.full, totals.partial, totals.assist]));
  return parts.join('\n');
}

function renderAppendixB(b) {
  const parts = [`## ✅ Appendix B: ${b.title}`, '', b.intro, ''];
  parts.push(renderTableRow(b.table_columns));
  parts.push(renderSeparatorRow(b.table_columns));
  for (const row of b.tools) {
    const name = row.name.includes('/') ? row.name.replace(/([^/ ]+)/g, (m) => (m === '/' ? m : '`' + m + '`')) : `\`${row.name}\``;
    parts.push(renderTableRow([name, row.verifies]));
  }
  parts.push('', b.closing);
  return parts.join('\n');
}

function renderAppendixD(d) {
  const parts = [`## ⚙️ Appendix D: ${d.title}`, '', d.intro, ''];
  parts.push(renderTableRow(d.table_columns));
  parts.push(renderSeparatorRow(d.table_columns));
  for (const row of d.table) {
    parts.push(renderTableRow([row.flag, row.controls, row.gotcha]));
  }
  parts.push('', d.closing);
  return parts.join('\n');
}

function renderAppendixC(c) {
  const parts = [`## 🛠️ Appendix C: ${c.title}`, '', c.intro, ''];
  parts.push(renderTableRow(c.table_columns));
  parts.push(renderSeparatorRow(c.table_columns));
  for (const row of c.table) {
    parts.push(renderTableRow([row.technique, row.capture_with, row.analyze_with, row.gotcha]));
  }
  parts.push('', c.closing);
  return parts.join('\n');
}

function renderAppendixE(e) {
  const parts = [`## 🧩 Appendix E: ${e.title}`, '', e.intro, ''];
  parts.push(renderTableRow(e.table_columns));
  parts.push(renderSeparatorRow(e.table_columns));
  for (const row of e.table) {
    const related = row.related.length ? row.related.map((id) => `\`${id}\``).join(', ') : '—';
    parts.push(renderTableRow([row.pitfall, row.what_goes_wrong, row.safer_practice, related]));
  }
  parts.push('', e.closing);
  return parts.join('\n');
}

const tocLines = [];
let n = 1;
for (const s of doc.sections) {
  tocLines.push(`${n}. [${s.title}](#${s.number}-${anchor(s.title)})`);
  n++;
}
tocLines.push(`${n}. [Appendix A: ${doc.appendix_a.title}](#-appendix-a-${anchor(doc.appendix_a.title)})`);
n++;
tocLines.push(`${n}. [Appendix B: ${doc.appendix_b.title}](#-appendix-b-${anchor(doc.appendix_b.title)})`);
n++;
tocLines.push(`${n}. [Appendix C: ${doc.appendix_c.title}](#-appendix-c-${anchor(doc.appendix_c.title)})`);
n++;
tocLines.push(`${n}. [Appendix D: ${doc.appendix_d.title}](#-appendix-d-${anchor(doc.appendix_d.title)})`);
n++;
tocLines.push(`${n}. [Appendix E: ${doc.appendix_e.title}](#-appendix-e-${anchor(doc.appendix_e.title)})`);

const GENERATED_NOTICE =
  '<!-- GENERATED FILE — do not edit directly. Edit checklist.yaml and run `npm run build:checklist`. -->';

const out = [
  GENERATED_NOTICE,
  '',
  doc.preamble_md,
  '',
  '## Table of Contents',
  '',
  ...(doc.profiles ? ['Start with the [scope profiles](#-scope-profiles): they decide which items and tags apply.', ''] : []),
  tocLines.join('\n'),
  '',
  '---',
  '',
  ...(doc.profiles ? [renderProfiles(doc.profiles), '', '---', ''] : []),
  doc.sections.map(renderSection).join('\n\n---\n\n'),
  '',
  '---',
  '',
  renderAppendixA(doc.appendix_a),
  '',
  '---',
  '',
  renderAppendixB(doc.appendix_b),
  '',
  '---',
  '',
  renderAppendixC(doc.appendix_c),
  '',
  '---',
  '',
  renderAppendixD(doc.appendix_d),
  '',
  '---',
  '',
  renderAppendixE(doc.appendix_e),
  '',
].join('\n');

fs.writeFileSync(path.join(ROOT, 'CHECKLIST.md'), out, 'utf8');
console.log('Wrote CHECKLIST.md from checklist.yaml');
