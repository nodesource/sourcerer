// Validates glossary.yaml: every term's `category` must be a value from
// scripts/facets.js's TOPICS vocabulary (reused rather than inventing a
// parallel taxonomy just for the glossary), and no two terms may share an
// id or an alias/term string — a collision there would make the web app's
// term-matching logic ambiguous about which glossary entry to link to. Run
// as part of `npm run build`.
'use strict';
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const { TOPICS } = require('./facets');

const ROOT = path.resolve(__dirname, '..');
const doc = yaml.load(fs.readFileSync(path.join(ROOT, 'glossary.yaml'), 'utf8'));

const TOPIC_SET = new Set(TOPICS);
const errors = [];
const seenIds = new Set();
const seenMatchStrings = new Map(); // lowercased alias/term -> term id that claimed it

for (const t of doc.terms) {
  if (seenIds.has(t.id)) {
    errors.push(`duplicate term id: "${t.id}"`);
  }
  seenIds.add(t.id);

  if (!TOPIC_SET.has(t.category)) {
    errors.push(`${t.id}: category "${t.category}" is not in scripts/facets.js's TOPICS list`);
  }

  if (t.case_sensitive !== undefined && typeof t.case_sensitive !== 'boolean') {
    errors.push(`${t.id}: "case_sensitive" must be a boolean when present`);
  }

  const matchStrings = [t.term, ...(t.aliases || [])];
  for (const s of matchStrings) {
    const key = s.toLowerCase();
    const claimedBy = seenMatchStrings.get(key);
    if (claimedBy && claimedBy !== t.id) {
      errors.push(`"${s}" is claimed by both "${claimedBy}" and "${t.id}" — ambiguous for term-matching`);
    }
    seenMatchStrings.set(key, t.id);
  }
}

if (errors.length) {
  console.error(`glossary validation failed with ${errors.length} error(s):\n`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(`Validated glossary: ${doc.terms.length} terms, all categories and match-strings OK`);
