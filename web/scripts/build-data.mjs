// Converts the canonical ../../checklist.yaml into a JSON module the app can
// import directly. checklist.yaml stays the single source of truth — this
// output is regenerated (predev/prebuild), never hand-edited or committed.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import path from 'node:path';
import { load } from 'js-yaml';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const outDir = path.join(__dirname, '..', 'src', 'data');
mkdirSync(outDir, { recursive: true });
const require = createRequire(import.meta.url);

const checklistDoc = load(readFileSync(path.join(ROOT, 'checklist.yaml'), 'utf8'));
// An item's applies_if names a condition in scripts/facets.js's CONDITIONS. The app shows the
// condition's sentence, so keep the id as `condition` and resolve `applies_if` to the sentence,
// the same two fields the checklist module outputs.
const { CONDITIONS } = require(path.join(ROOT, 'scripts', 'facets.js'));
for (const section of checklistDoc.sections) {
  for (const item of section.items) {
    const condition = item.applies_if ?? null;
    if (condition !== null && !Object.hasOwn(CONDITIONS, condition)) {
      throw new Error(`${item.id}: applies_if names unknown condition ${JSON.stringify(condition)}`);
    }
    item.condition = condition;
    item.applies_if = condition === null ? null : CONDITIONS[condition];
  }
}
const checklistOut = path.join(outDir, 'checklist.generated.json');
writeFileSync(checklistOut, JSON.stringify(checklistDoc), 'utf8');
const total = checklistDoc.sections.reduce((n, s) => n + s.items.length, 0);
console.log(`Wrote ${checklistOut} — ${checklistDoc.sections.length} sections, ${total} items.`);

const troubleshootingDoc = load(readFileSync(path.join(ROOT, 'troubleshooting.yaml'), 'utf8'));
const troubleshootingOut = path.join(outDir, 'troubleshooting.generated.json');
writeFileSync(troubleshootingOut, JSON.stringify(troubleshootingDoc), 'utf8');
console.log(`Wrote ${troubleshootingOut} — ${troubleshootingDoc.symptoms.length} symptoms.`);

const glossaryDoc = load(readFileSync(path.join(ROOT, 'glossary.yaml'), 'utf8'));
const glossaryOut = path.join(outDir, 'glossary.generated.json');
writeFileSync(glossaryOut, JSON.stringify(glossaryDoc), 'utf8');
console.log(`Wrote ${glossaryOut} — ${glossaryDoc.terms.length} terms.`);

// npm run build:package -- --version <v> passes a dev build's version on, so the console shows
// the version of the package it ships in rather than package.json's.
const version =
  process.env.CHECKLIST_PACKAGE_VERSION ||
  JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const metaOut = path.join(outDir, 'meta.generated.json');
writeFileSync(metaOut, JSON.stringify({ version }), 'utf8');
console.log(`Wrote ${metaOut} — checklist version ${version}.`);

// scripts/facets.js is the single source of truth for these controlled
// vocabularies (see its own header comment) — mirror it into generated JSON
// rather than hand-duplicating the lists here, so a new facet value (added
// there before use) shows up in the faceted-search UI
// automatically on the next build.
const { TOPICS, ROLES, PATTERNS, OWASP_TOP_10, REGULATORY_FRAMEWORKS } = require(
  path.join(ROOT, 'scripts', 'facets.js')
);
// observe.mechanisms isn't a controlled vocabulary in scripts/facets.js (it's
// not validated the same way) and its values sometimes compound into one
// string ("CI Gate + Runtime Enforcement") rather than two array entries —
// so instead of hand-listing it, derive the atomic shapes directly from the
// checklist data. One of the four canonical shapes ("Runtime Metric +
// Alert") has its own literal "+" in its name, so a raw string can't just be
// split on "+" — check the canonical list first and only split when the raw
// value isn't already one of those names (see the matching helper in
// web/src/hooks/useAuditState.ts, which must stay in sync with this logic).
const CANONICAL_MECHANISM_ORDER = [
  'CI Gate',
  'Runtime Metric + Alert',
  'Scheduled Check',
  'Runtime Enforcement',
];
function atomicMechanisms(raw) {
  if (CANONICAL_MECHANISM_ORDER.includes(raw)) return [raw];
  return raw.split('+').map((s) => s.trim());
}
const mechanismSet = new Set();
for (const section of checklistDoc.sections) {
  for (const item of section.items) {
    for (const m of item.observe.mechanisms) {
      for (const atomic of atomicMechanisms(m)) mechanismSet.add(atomic);
    }
  }
}
const MECHANISMS = [
  ...CANONICAL_MECHANISM_ORDER.filter((m) => mechanismSet.has(m)),
  ...[...mechanismSet].filter((m) => !CANONICAL_MECHANISM_ORDER.includes(m)).sort(),
];

const facetsOut = path.join(outDir, 'facets.generated.json');
writeFileSync(
  facetsOut,
  JSON.stringify({
    topics: TOPICS,
    roles: ROLES,
    patterns: PATTERNS,
    owasp: OWASP_TOP_10,
    regulatory: REGULATORY_FRAMEWORKS,
    mechanisms: MECHANISMS,
  }),
  'utf8'
);
console.log(
  `Wrote ${facetsOut} — ${TOPICS.length} topics, ${ROLES.length} roles, ${PATTERNS.length} patterns, ${OWASP_TOP_10.length} OWASP categories, ${REGULATORY_FRAMEWORKS.length} regulatory frameworks, ${MECHANISMS.length} observe mechanisms.`
);
