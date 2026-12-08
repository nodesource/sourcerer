// Renders GLOSSARY.md from glossary.yaml. glossary.yaml is canonical — edit
// it, then run `npm run build:glossary` (this script) to regenerate.
'use strict';
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT = path.resolve(__dirname, '..');
const doc = yaml.load(fs.readFileSync(path.join(ROOT, 'glossary.yaml'), 'utf8'));

function anchor(text) {
  return text
    .toLowerCase()
    .replace(/[|.,()`'"?!:]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/&/g, '')
    .replace(/-{2,}/g, '--');
}

const CATEGORY_LABELS = {
  memory: 'Memory',
  'event-loop-concurrency': 'Event Loop & Concurrency',
  'cpu-performance': 'CPU & Performance',
  networking: 'Networking',
  'tls-crypto': 'TLS & Cryptography',
  'auth-authorization': 'Authentication & Authorization',
  'secrets-management': 'Secrets Management',
  'dependency-supply-chain': 'Dependency & Supply Chain',
  'data-privacy': 'Data & Privacy',
  'containers-infra': 'Containers & Infrastructure',
  'ci-cd': 'CI/CD',
  'observability-logging': 'Observability: Logging',
  'observability-metrics-tracing': 'Observability: Metrics & Tracing',
  'incident-response': 'Incident Response',
  'disaster-recovery': 'Disaster Recovery',
  'testing-qa': 'Testing & QA',
  'api-contracts': 'API Contracts',
  documentation: 'Documentation',
  'ai-agents-automation': 'AI Agents & Automation',
  database: 'Database',
  caching: 'Caching',
  'messaging-queues': 'Messaging & Queues',
  'deployment-release': 'Deployment & Release',
  'compliance-governance': 'Compliance & Governance',
  'vendor-management': 'Vendor Management',
  'rate-limiting-abuse': 'Rate Limiting & Abuse',
  'error-handling': 'Error Handling',
  'input-validation': 'Input Validation',
  'business-metrics': 'Business Metrics',
  'module-tooling': 'Module Tooling',
  'decision-record': 'Decision Records',
};

const byCategory = new Map();
for (const t of doc.terms) {
  if (!byCategory.has(t.category)) byCategory.set(t.category, []);
  byCategory.get(t.category).push(t);
}
for (const list of byCategory.values()) list.sort((a, b) => a.term.localeCompare(b.term));

const categoryOrder = [...byCategory.keys()].sort((a, b) =>
  (CATEGORY_LABELS[a] || a).localeCompare(CATEGORY_LABELS[b] || b)
);

const tocLines = categoryOrder.map((c) => `- [${CATEGORY_LABELS[c] || c}](#${anchor(CATEGORY_LABELS[c] || c)})`);

function renderTerm(t) {
  const lines = [`### ${t.term}`, '', t.definition];
  if (t.learn_more && t.learn_more.length) {
    lines.push('', t.learn_more.map((l) => `- [${l.label}](${l.url})`).join('\n'));
  }
  return lines.join('\n');
}

function renderCategory(categoryId) {
  const label = CATEGORY_LABELS[categoryId] || categoryId;
  const terms = byCategory.get(categoryId);
  return [`## ${label}`, '', terms.map(renderTerm).join('\n\n')].join('\n');
}

const GENERATED_NOTICE =
  '<!-- GENERATED FILE — do not edit directly. Edit glossary.yaml and run `npm run build:glossary`. -->';

const out = [
  GENERATED_NOTICE,
  '',
  doc.preamble_md,
  '',
  '## Categories',
  '',
  tocLines.join('\n'),
  '',
  '---',
  '',
  categoryOrder.map(renderCategory).join('\n\n---\n\n'),
  '',
].join('\n');

fs.writeFileSync(path.join(ROOT, 'GLOSSARY.md'), out, 'utf8');
console.log(`Wrote GLOSSARY.md from glossary.yaml (${doc.terms.length} terms across ${categoryOrder.length} categories)`);
