// Validates every item's facet fields (facets.topics, facets.roles,
// facets.patterns, owasp_top_10, regulatory_frameworks) against the
// controlled vocabularies in facets.js, and checks facets.node_specific and
// facets.nsolid_live_verifiable are booleans. Run as part of `npm run build`
// — a typo'd or invented facet value fails the build instead of silently
// becoming an orphan value nothing can ever filter for. Each applies_if must
// be null or a CONDITIONS id, and each CONDITIONS entry must scope some item.
// The optional argv[2] is another checklist file to validate, which the
// tests use to check that a bad condition fails.
'use strict';
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const { TOPICS, ROLES, PATTERNS, OWASP_TOP_10, REGULATORY_FRAMEWORKS, NODESOURCE_PRODUCTS, NODESOURCE_COVERAGE, CONDITIONS } = require('./facets');

const ROOT = path.resolve(__dirname, '..');
const CHECKLIST = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'checklist.yaml');
const doc = yaml.load(fs.readFileSync(CHECKLIST, 'utf8'));

const TOPIC_SET = new Set(TOPICS);
const ROLE_SET = new Set(ROLES);
const PATTERN_SET = new Set(PATTERNS);
const OWASP_SET = new Set(OWASP_TOP_10);
const REGULATORY_SET = new Set(REGULATORY_FRAMEWORKS);

const errors = [];
const usedConditions = new Set();

function checkList(itemId, fieldName, values, allowedSet) {
  if (!Array.isArray(values)) {
    errors.push(`${itemId}: "${fieldName}" must be an array`);
    return;
  }
  for (const v of values) {
    if (!allowedSet.has(v)) {
      errors.push(`${itemId}: "${fieldName}" has unknown value "${v}" — add it to scripts/facets.js first, or fix the typo`);
    }
  }
}

for (const section of doc.sections) {
  for (const item of section.items) {
    if (!item.facets) {
      errors.push(`${item.id}: missing "facets" object`);
      continue;
    }
    checkList(item.id, 'facets.topics', item.facets.topics, TOPIC_SET);
    checkList(item.id, 'facets.roles', item.facets.roles, ROLE_SET);
    checkList(item.id, 'facets.patterns', item.facets.patterns, PATTERN_SET);
    if (typeof item.facets.node_specific !== 'boolean') {
      errors.push(`${item.id}: "facets.node_specific" must be a boolean`);
    }
    if (typeof item.facets.nsolid_live_verifiable !== 'boolean') {
      errors.push(`${item.id}: "facets.nsolid_live_verifiable" must be a boolean`);
    }
    checkList(item.id, 'owasp_top_10', item.owasp_top_10, OWASP_SET);
    checkList(item.id, 'regulatory_frameworks', item.regulatory_frameworks, REGULATORY_SET);
    // Clarity fields (added 2026-09-23): a <=25-word rule, an optional applicability condition, and
    // verify_once decomposed into evaluable checks.
    if (typeof item.rule !== 'string' || !item.rule.trim()) {
      errors.push(`${item.id}: "rule" must be a non-empty string`);
    } else if (item.rule.trim().split(/\s+/).length > 25) {
      errors.push(`${item.id}: "rule" is ${item.rule.trim().split(/\s+/).length} words — keep it to 25 or fewer`);
    }
    if (item.applies_if !== null && !Object.hasOwn(CONDITIONS, item.applies_if)) {
      errors.push(`${item.id}: "applies_if" is ${JSON.stringify(item.applies_if)}, not null or a condition id in scripts/facets.js's CONDITIONS; add the condition there first, or fix the typo`);
    } else if (item.applies_if !== null) {
      usedConditions.add(item.applies_if);
    }
    if (!Array.isArray(item.checks) || !item.checks.length) {
      errors.push(`${item.id}: "checks" must be a non-empty array`);
    } else {
      item.checks.forEach((c, n) => {
        if (!c || typeof c.check !== 'string' || !c.check.trim() || typeof c.pass_if !== 'string' || !c.pass_if.trim()) {
          errors.push(`${item.id}: checks[${n}] needs non-empty "check" and "pass_if" strings`);
        }
      });
    }
    if (item.nodesource !== null) {
      const ns = item.nodesource || {};
      if (!NODESOURCE_PRODUCTS.includes(ns.product)) {
        errors.push(`${item.id}: "nodesource.product" is ${JSON.stringify(ns.product)} — must be one of ${NODESOURCE_PRODUCTS.join(', ')} (scripts/facets.js)`);
      }
      if (!NODESOURCE_COVERAGE.includes(ns.coverage)) {
        errors.push(`${item.id}: "nodesource.coverage" is ${JSON.stringify(ns.coverage)} — must be one of ${NODESOURCE_COVERAGE.join(', ')} (scripts/facets.js)`);
      }
      if (typeof ns.pitch !== 'string' || !ns.pitch.trim()) {
        errors.push(`${item.id}: "nodesource.pitch" must be a non-empty string`);
      }
    }
  }
}

// The conditions vocabulary itself: kebab-case ids, a sentence each, and no entry that scopes
// nothing. No question asks an unused condition, so it would go stale unnoticed.
for (const [id, sentence] of Object.entries(CONDITIONS)) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) {
    errors.push(`CONDITIONS: "${id}" must be a kebab-case id`);
  }
  if (typeof sentence !== 'string' || !sentence.trim()) {
    errors.push(`CONDITIONS: "${id}" must have a non-empty sentence`);
  }
  if (!usedConditions.has(id)) {
    errors.push(`CONDITIONS: "${id}" is not used by any item's applies_if; remove it from scripts/facets.js, or use it`);
  }
}

if (errors.length) {
  console.error(`facet validation failed with ${errors.length} error(s):\n`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

const total = doc.sections.reduce((n, s) => n + s.items.length, 0);
console.log(`Validated facets on all ${total} items across ${doc.sections.length} sections — OK (${usedConditions.size} conditions)`);
