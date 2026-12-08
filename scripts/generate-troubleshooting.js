// Renders TROUBLESHOOTING.md from troubleshooting.yaml, cross-referencing
// checklist.yaml so every cited item resolves to a real, current title and
// priority — a stale or typo'd item id fails the build instead of silently
// linking to nothing. troubleshooting.yaml is canonical for symptom content;
// edit it, then run `npm run build:troubleshooting` (this script).
'use strict';
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT = path.resolve(__dirname, '..');
const doc = yaml.load(fs.readFileSync(path.join(ROOT, 'troubleshooting.yaml'), 'utf8'));
const checklist = yaml.load(fs.readFileSync(path.join(ROOT, 'checklist.yaml'), 'utf8'));

const EMOJI = { critical: '🔴', important: '🟡', hardening: '🟢' };

const itemIndex = new Map();
for (const section of checklist.sections) {
  for (const item of section.items) {
    itemIndex.set(item.id, { ...item, sectionTitle: section.title, sectionNumber: section.number });
  }
}

function resolveItem(id) {
  const found = itemIndex.get(id);
  if (!found) {
    throw new Error(
      `troubleshooting.yaml cites unknown checklist item id: "${id}" — it may have been renamed or removed; update troubleshooting.yaml to match.`
    );
  }
  return found;
}

function renderSymptom(sym) {
  const parts = [`## ${sym.title}`, ''];
  if (sym.aliases && sym.aliases.length) {
    parts.push(`*Also described as: ${sym.aliases.join(', ')}*`, '');
  }
  parts.push('### How do I know if this is happening?', '');
  parts.push(sym.how_to_know.map((s) => `- ${s}`).join('\n'), '');
  parts.push('### What likely explains it (roughly ranked)', '');
  parts.push(sym.likely_causes.map((s, i) => `${i + 1}. ${s}`).join('\n'), '');
  parts.push('### What to do next', '');
  parts.push(sym.next_steps.map((s, i) => `${i + 1}. ${s}`).join('\n'), '');
  if (sym.nodesource) {
    parts.push('### How NodeSource helps', '');
    parts.push(`✅ **NodeSource: ${sym.nodesource.product} (${sym.nodesource.coverage}):** ${sym.nodesource.pitch}`, '');
  }
  parts.push('### Checklist items this draws on', '');
  parts.push(
    sym.checklist_items
      .map((id) => {
        const it = resolveItem(id);
        return `- ${EMOJI[it.priority]} **${it.title}** — §${it.sectionNumber} ${it.sectionTitle} (\`${it.id}\`)`;
      })
      .join('\n')
  );
  return parts.join('\n');
}

const tocLines = doc.symptoms.map((s, i) => `${i + 1}. [${s.title}](#${anchor(s.title)})`);

function anchor(text) {
  return text
    .toLowerCase()
    .replace(/[|.,()`'"?!:]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/&/g, '')
    .replace(/-{2,}/g, '--');
}

const out = [
  doc.preamble_md.trim(),
  '',
  '## Symptoms Covered',
  '',
  tocLines.join('\n'),
  '',
  '---',
  '',
  doc.symptoms.map(renderSymptom).join('\n\n---\n\n'),
  '',
].join('\n');

fs.writeFileSync(path.join(ROOT, 'TROUBLESHOOTING.md'), out, 'utf8');
console.log(`Wrote TROUBLESHOOTING.md from troubleshooting.yaml (${doc.symptoms.length} symptoms, all checklist references validated)`);
