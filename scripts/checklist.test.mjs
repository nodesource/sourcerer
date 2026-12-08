// Tests for the checklist module's library, CLI and single-file build.
// The real checklist.yaml is the fixture: these tests are about the contract over the actual
// content, not a toy document.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dump, load } from 'js-yaml';
import {
  ACTION_KINDS,
  CHECK_RESULTS,
  CONFIDENCES,
  LIVE_STATUSES,
  OUTCOMES,
  allItems,
  applicable,
  applicabilityQuestions,
  changed,
  checklistVersion,
  findSymptoms,
  getItems,
  itemHash,
  score,
  validateFacts,
  validateVerdicts,
  version,
  withConditions,
  ChecklistUsageError,
  ChecklistValidationError,
} from './checklist.mjs';
import { run } from './checklist-cli.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { CONDITIONS } = createRequire(import.meta.url)('./facets.js');
// checklist.yaml as parsed, which the CLI resolves itself; the library takes the resolved doc.
const sourceDoc = load(fs.readFileSync(path.join(ROOT, 'checklist.yaml'), 'utf8'));
const doc = withConditions(sourceDoc, CONDITIONS);
const renames = load(fs.readFileSync(path.join(ROOT, 'id-renames.yaml'), 'utf8'));
const troubleshooting = load(fs.readFileSync(path.join(ROOT, 'troubleshooting.yaml'), 'utf8'));
const schema = JSON.parse(fs.readFileSync(path.join(ROOT, 'schema', 'verdict-file.schema.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = pkg.version;
const ALL = allItems(doc);
const BY_ID = new Map(ALL.map((item) => [item.id, item]));
const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'checklist-test-'));

after(() => {
  fs.rmSync(TMP_ROOT, { recursive: true, force: true });
});

let tmpCounter = 0;

/** A fresh temp directory under the test root, so cleanup is one rm at the end. */
function tmpDir(name) {
  const dir = path.join(TMP_ROOT, `${name}-${tmpCounter++}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** A valid answer entry; tests override the one field they're testing. */
function answer(value = 'yes', extra = {}) {
  return { answer: value, source: 'file', evidence: 'test evidence', ...extra };
}

/** A facts object with the current version and the given answers. */
function makeFacts(entries = {}, checklistVersionValue = VERSION) {
  return { checklist_version: checklistVersionValue, answers: entries };
}

/** A fake writable stream that collects everything written to it. */
function capture() {
  let text = '';
  return {
    stream: {
      write(chunk) {
        text += String(chunk);
        return true;
      },
    },
    text: () => text,
  };
}

/** Drive the CLI in-process with fake streams. */
async function runCli(argv) {
  const stdout = capture();
  const stderr = capture();
  const code = await run(argv, {
    doc: sourceDoc,
    conditions: CONDITIONS,
    packageVersion: VERSION,
    renames,
    troubleshooting,
    stdout: stdout.stream,
    stderr: stderr.stream,
  });
  return { code, stdout: stdout.text(), stderr: stderr.text() };
}

/** Parse the one error envelope the CLI writes, and assert it has that shape. */
function errorEnvelope(stderr) {
  assert.ok(stderr.endsWith('\n'), 'stderr should end with a newline');
  const parsed = JSON.parse(stderr);
  assert.deepEqual(Object.keys(parsed), ['error']);
  return parsed.error;
}

/** Whether the running Node is at least major.minor (the permission-model test's gate). */
function nodeAtLeast(major, minor) {
  const [currentMajor, currentMinor] = process.versions.node.split('.').map(Number);
  return currentMajor > major || (currentMajor === major && currentMinor >= minor);
}

/** The ids in scope for a facts object, in document order. */
function inScopeIds(facts = makeFacts()) {
  return applicable(doc, VERSION, facts, { fields: [] }, renames).items.map((entry) => entry.id);
}

/** A valid verdict for an item and outcome, with the one field each outcome needs. */
function validVerdict(itemOrId, outcome = 'pass', extra = {}) {
  const item = typeof itemOrId === 'string' ? BY_ID.get(itemOrId) : itemOrId;
  assert.ok(item, `no checklist item for ${itemOrId}`);
  const checks = item.checks.map((check, index) => {
    if (outcome === 'pass') return { result: 'pass' };
    if (outcome === 'fail') return { result: index === 0 ? 'fail' : 'pass' };
    if (outcome === 'partial') {
      if (item.checks.length === 1) return { result: 'partial' };
      return { result: index === 0 ? 'fail' : 'pass' };
    }
    if (outcome === 'needs-execution') return { result: index === 0 ? 'needs-execution' : 'pass' };
    return { result: 'not-applicable' };
  });
  const verdict = {
    id: item.id,
    outcome,
    summary: `Checked ${item.id}.`,
    evidence: [{ path: 'package.json', note: 'Read the package manifest.' }],
    checks,
  };
  if (outcome === 'pass' || outcome === 'partial' || outcome === 'fail') verdict.confidence = 'computable';
  if (outcome === 'needs-execution') verdict.action = { kind: 'tests', command: 'npm test' };
  if (outcome === 'self-attested') verdict.question = 'Does the team do this?';
  return { ...verdict, ...extra };
}

/** A complete valid run for every in-scope item at one outcome. */
function validResults(facts = makeFacts(), outcome = 'pass') {
  return inScopeIds(facts).map((id) => validVerdict(BY_ID.get(id), outcome));
}

/** Replace one verdict's fields without mutating the shared fixture. */
function replaceVerdict(results, id, change) {
  return results.map((verdict) => (verdict.id === id ? { ...verdict, ...change } : verdict));
}

/** A copy of a verdict with fields removed, for the "required field is absent" cases. */
function omitFields(verdict, ...fields) {
  const copy = { ...verdict };
  for (const field of fields) delete copy[field];
  return copy;
}

/** Validate a whole run through the library with the real renames. */
function validateRunResults(results, facts = makeFacts()) {
  return validateVerdicts(doc, VERSION, facts, results, renames);
}

/** Score a whole run through the library with the real renames. */
function scoreRun(results, facts = makeFacts()) {
  return score(doc, VERSION, facts, results, renames);
}

/** Whether the collected errors include a field, optionally for one verdict id. */
function hasFieldError(result, field, id) {
  return result.errors.some((error) => error.field === field && (id === undefined || error.id === id));
}

/**
 * A tiny checklist document for hand-computing weights. Each item gets one check; the scorer only
 * reads id, priority, checks and the item's condition, so this is enough to exercise every tier
 * rule. A spec's `applies_if` is its condition's sentence, and the condition id is that sentence
 * in kebab case, so specs with the same sentence share a condition.
 */
function syntheticDoc(specs) {
  const conditionId = (sentence) => sentence.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const conditions = {};
  for (const spec of specs) if (spec.applies_if) conditions[conditionId(spec.applies_if)] = spec.applies_if;
  return withConditions(
    {
      schema_version: 'test',
      sections: [
        {
          id: 'tiny',
          number: 1,
          title: 'Tiny',
          items: specs.map((spec, index) => ({
            id: spec.id,
            priority: spec.priority,
            title: `Item ${index}`,
            rule: `Rule ${index}`,
            applies_if: spec.applies_if ? conditionId(spec.applies_if) : null,
            checks: [{ check: `Check ${index}`, pass_if: 'It passes.' }],
          })),
        },
      ],
    },
    conditions
  );
}

/** The question id for an item's condition. */
function conditionQuestion(item) {
  assert.ok(item.condition, `${item.id} should have a condition`);
  return `condition:${item.condition}`;
}

/** The items a condition scopes, in document order. */
function itemsWithCondition(condition) {
  return ALL.filter((item) => item.condition === condition);
}

/** The first condition that scopes more than one item, with those items. */
function sharedCondition() {
  const item = ALL.find((candidate) => candidate.condition && itemsWithCondition(candidate.condition).length > 1);
  assert.ok(item, 'the checklist should have a condition that scopes more than one item');
  return { condition: item.condition, items: itemsWithCondition(item.condition) };
}

/** A complete run for a synthetic document, one outcome per id. */
function syntheticResults(synthetic, outcomes, extras = {}) {
  return allItems(synthetic).map((item) => validVerdict(item, outcomes[item.id], extras[item.id] || {}));
}

/** The first rename entry whose current target has a condition. */
function renameWithCondition() {
  return renames.renames
    .flatMap((entry) => Object.entries(entry.map))
    .find(([, to]) => {
      const item = BY_ID.get(to);
      return item && item.condition !== null;
    });
}

/** The first rename entry whose current target has no condition. */
function renameWithoutCondition() {
  return renames.renames
    .flatMap((entry) => Object.entries(entry.map))
    .find(([, to]) => {
      const item = BY_ID.get(to);
      return item && item.condition === null;
    });
}

test('version reports the package, schema and scoring-model versions', () => {
  const result = version(doc, VERSION);
  assert.deepEqual(result, {
    checklist_version: VERSION,
    schema_version: doc.schema_version,
    scoring_model: '2',
    package_version: VERSION,
  });
  assert.equal(result.checklist_version, pkg.version);
  assert.equal(checklistVersion(VERSION), VERSION);
});

test('allItems pairs each item with its section id in document order', () => {
  assert.equal(
    ALL.length,
    doc.sections.reduce((count, section) => count + section.items.length, 0)
  );
  let index = 0;
  for (const section of doc.sections) {
    for (const item of section.items) {
      assert.equal(ALL[index].id, item.id);
      assert.equal(ALL[index].section, section.id);
      index++;
    }
  }
});

test('itemHash is stable, ignores prose, and changes with every semantic field', () => {
  const item = BY_ID.get('architecture-codebase.asynchronous-exclusivity-in-the-request-path');
  const base = itemHash(item);
  assert.match(base, /^sha256:[0-9a-f]{64}$/);

  const clone = () => structuredClone(item);
  assert.equal(itemHash({ ...clone(), description: 'A different description.' }), base);
  assert.equal(itemHash({ ...clone(), title: 'A different title.' }), base);

  assert.notEqual(itemHash({ ...clone(), rule: 'A different rule.' }), base);
  assert.notEqual(
    itemHash({ ...clone(), checks: [...clone().checks, { check: 'An extra check.', pass_if: 'It passes.' }] }),
    base
  );
  assert.notEqual(
    itemHash({ ...clone(), applies_if: 'a different condition', condition: 'a-different-condition' }),
    base
  );
  assert.notEqual(itemHash({ ...clone(), priority: 'hardening' }), base);
  assert.notEqual(itemHash({ ...clone(), verify_hook: 'A different hook.' }), base);

  // Key order inside a check doesn't matter; the order of the checks does.
  const swappedKeys = clone();
  swappedKeys.checks = swappedKeys.checks.map(({ check, pass_if: passIf }) => ({ pass_if: passIf, check }));
  assert.equal(itemHash(swappedKeys), base);
  const reorderedChecks = clone();
  reorderedChecks.checks = [...reorderedChecks.checks].reverse();
  assert.notEqual(itemHash(reorderedChecks), base);

  // The canonical payload has a fixed key order, so top-level key order in the item doesn't matter.
  const reordered = Object.fromEntries(Object.entries(item).reverse());
  assert.equal(itemHash(reordered), base);
});

test('itemHash covers the condition sentence, not its id', () => {
  const item = ALL.find((candidate) => candidate.condition);
  const base = itemHash(item);
  assert.equal(itemHash({ ...item, condition: 'another-condition-id' }), base);
  assert.notEqual(itemHash({ ...item, applies_if: `${item.applies_if}, reworded` }), base);
  assert.notEqual(itemHash({ ...item, applies_if: null, condition: null }), base);
});

test('withConditions resolves each applies_if id to its sentence and keeps the id as condition', () => {
  const raw = ALL.find((item) => item.condition);
  assert.equal(raw.applies_if, CONDITIONS[raw.condition]);
  for (const section of sourceDoc.sections) {
    for (const item of section.items) {
      const resolved = BY_ID.get(item.id);
      assert.equal(resolved.condition, item.applies_if);
      assert.equal(resolved.applies_if, item.applies_if === null ? null : CONDITIONS[item.applies_if]);
    }
  }
  // The parsed document is left as it was.
  assert.ok(sourceDoc.sections.some((section) => section.items.some((item) => item.applies_if === raw.condition)));

  assert.throws(
    () => withConditions(sourceDoc, { ...CONDITIONS, [raw.condition]: undefined }),
    new RegExp(`names unknown condition "${raw.condition}"`)
  );
  assert.throws(() => withConditions(sourceDoc, undefined), /names unknown condition/);
  // A document that never went through withConditions fails loudly instead of printing ids or
  // scoping wrong.
  assert.throws(() => getItems(sourceDoc, VERSION, [raw.id], renames), /no resolved condition/);
  assert.throws(() => applicabilityQuestions(sourceDoc, VERSION), /no resolved condition/);
  assert.throws(() => applicable(sourceDoc, VERSION, makeFacts(), {}, renames), /no resolved condition/);
});

test('applicabilityQuestions asks one question per condition, not per item or pattern', () => {
  const { checklist_version, questions } = applicabilityQuestions(doc, VERSION);
  assert.equal(checklist_version, VERSION);

  // One question per condition, in document order of the first item each one scopes.
  const conditions = [...new Set(ALL.filter((item) => item.condition).map((item) => item.condition))];
  assert.deepEqual(
    questions.map((question) => question.id),
    conditions.map((condition) => `condition:${condition}`)
  );
  assert.equal(new Set(Object.keys(CONDITIONS)).size, questions.length);
  assert.equal(questions.some((question) => question.kind === 'pattern'), false);

  // Every item with a condition is in exactly one question.
  const scoped = questions.flatMap((question) => question.items);
  assert.deepEqual(
    scoped.slice().sort(),
    ALL.filter((item) => item.condition).map((item) => item.id).sort()
  );
  assert.equal(new Set(scoped).size, scoped.length);

  const asksFor = (item) =>
    (item.facets?.patterns || []).some((pattern) => pattern === 'multi-tenancy' || pattern === 'bff');
  for (const [index, question] of questions.entries()) {
    const condition = conditions[index];
    const items = itemsWithCondition(condition);
    assert.equal(question.kind, 'condition');
    assert.equal(question.text, `Does this hold: ${CONDITIONS[condition]}?`);
    assert.deepEqual(question.items, items.map((item) => item.id));
    assert.equal(question.ask, items.some(asksFor));
    assert.deepEqual(Object.keys(question), ['id', 'kind', 'text', 'items', 'ask']);
  }

  // Items that share a condition share one question.
  const shared = sharedCondition();
  const sharedQuestion = questions.find((question) => question.id === `condition:${shared.condition}`);
  assert.deepEqual(sharedQuestion.items, shared.items.map((item) => item.id));
  assert.ok(questions.length < scoped.length);

  // The real checklist has conditions on multi-tenancy/bff items, so the ask rule is exercised.
  assert.ok(questions.some((question) => question.ask));
});

test('applicable keeps every item in scope when no facts are answered', () => {
  const result = applicable(doc, VERSION, makeFacts(), {}, renames);
  assert.equal(result.checklist_version, VERSION);
  assert.equal(result.items.length, ALL.length);
  assert.deepEqual(result.excluded, []);
  assert.deepEqual(Object.keys(result.items[0]), ['id', 'priority', 'title', 'rule']);
});

test('patterns are relevance tags, not scope gates', () => {
  const item = ALL.find(
    (candidate) => (candidate.facets?.patterns || []).includes('graphql') && candidate.condition !== null
  );
  assert.ok(item);

  const noAnswer = applicable(doc, VERSION, makeFacts({}), {}, renames);
  assert.ok(noAnswer.items.some((entry) => entry.id === item.id));
  assert.ok(!noAnswer.excluded.some((entry) => entry.id === item.id));

  // A pattern answer is no longer a question, and never gates scope.
  const patternNo = applicable(doc, VERSION, makeFacts({ 'pattern:graphql': answer('no') }), {}, renames);
  assert.ok(patternNo.items.some((entry) => entry.id === item.id));
  assert.ok(!patternNo.excluded.some((entry) => entry.id === item.id));

  const unknown = applicable(doc, VERSION, makeFacts({ [conditionQuestion(item)]: answer('unknown') }), {}, renames);
  assert.ok(unknown.items.some((entry) => entry.id === item.id));
  assert.equal(unknown.excluded.length, 0);

  const conditionNo = applicable(doc, VERSION, makeFacts({ [conditionQuestion(item)]: answer('no') }), {}, renames);
  assert.deepEqual(conditionNo.excluded.find((entry) => entry.id === item.id), {
    id: item.id,
    question: conditionQuestion(item),
    answer: 'no',
  });
});

test('a condition answered no excludes every item it scopes, and only those', () => {
  const { condition, items } = sharedCondition();
  const question = `condition:${condition}`;
  const result = applicable(doc, VERSION, makeFacts({ [question]: answer('no') }), {}, renames);
  assert.deepEqual(
    result.excluded,
    items.map((item) => ({ id: item.id, question, answer: 'no' }))
  );
  assert.equal(result.items.length, ALL.length - items.length);
  for (const item of items) assert.ok(!result.items.some((entry) => entry.id === item.id));
  assert.equal(result.ignored_answers, undefined);

  // yes and unknown keep every item in scope.
  for (const value of ['yes', 'unknown']) {
    const kept = applicable(doc, VERSION, makeFacts({ [question]: answer(value) }), {}, renames);
    assert.deepEqual(kept.excluded, []);
    assert.equal(kept.items.length, ALL.length);
  }
});

test('a legacy applies_if answer decides only its own item', () => {
  const nPlusOne = BY_ID.get('performance-scalability.n-plus-one-query-patterns-prevented');
  const injection = BY_ID.get('security-posture.sql-nosql-injection-prevention');
  assert.equal(nPlusOne.condition, 'uses-database');
  assert.equal(injection.condition, 'uses-database');
  const database = itemsWithCondition('uses-database');
  assert.ok(database.length > 2);

  // A lone legacy no excludes its item, as it did before conditions, and leaves the critical
  // injection item that shares the condition in scope.
  const lone = makeFacts({ [`applies_if:${nPlusOne.id}`]: answer('no') });
  assert.deepEqual(validateFacts(doc, VERSION, lone, renames), { errors: [], versionMismatch: false });
  const result = applicable(doc, VERSION, lone, {}, renames);
  assert.deepEqual(result.excluded, [{ id: nPlusOne.id, question: `applies_if:${nPlusOne.id}`, answer: 'no' }]);
  assert.ok(result.items.some((entry) => entry.id === injection.id));
  assert.equal(result.items.length, ALL.length - 1);
  assert.equal(result.ignored_answers, undefined);

  // The condition answer decides every item it scopes.
  const conditionNo = applicable(doc, VERSION, makeFacts({ 'condition:uses-database': answer('no') }), {}, renames);
  assert.deepEqual(
    conditionNo.excluded,
    database.map((item) => ({ id: item.id, question: 'condition:uses-database', answer: 'no' }))
  );

  // Plan checks need a query planner, which a Redis-only service lacks, so that item has its own
  // condition and a database "no" alone doesn't decide it.
  const planned = BY_ID.get('performance-scalability.hot-path-queries-index-backed-and-plan-checked');
  assert.equal(planned.condition, 'queries-database-with-query-planner');
  assert.ok(conditionNo.items.some((entry) => entry.id === planned.id));

  // Legacy answers for items that share a condition no longer conflict: each decides its own item.
  const mixed = makeFacts({ [`applies_if:${injection.id}`]: answer('yes'), [`applies_if:${nPlusOne.id}`]: answer('no') });
  const mixedResult = applicable(doc, VERSION, mixed, {}, renames);
  assert.deepEqual(mixedResult.excluded.map((entry) => entry.id), [nPlusOne.id]);
  assert.equal(mixedResult.ignored_answers, undefined);

  // The score treats the other items as in scope, so each one needs a verdict.
  const scored = scoreRun(validResults(lone), lone);
  assert.equal(scored.counts.pass, ALL.length - 1);
});

test('a condition answer wins over legacy answers for the items it scopes', () => {
  const { condition, items } = sharedCondition();
  const [first, second] = items;
  const question = `condition:${condition}`;

  // A condition yes keeps a legacy no's item in scope, whatever order the facts use.
  const conditionYes = makeFacts({ [`applies_if:${first.id}`]: answer('no'), [question]: answer('yes') });
  assert.deepEqual(validateFacts(doc, VERSION, conditionYes, renames).errors, []);
  assert.deepEqual(applicable(doc, VERSION, conditionYes, {}, renames).excluded, []);
  const conditionUnknown = makeFacts({ [question]: answer('unknown'), [`applies_if:${first.id}`]: answer('no') });
  assert.deepEqual(applicable(doc, VERSION, conditionUnknown, {}, renames).excluded, []);

  // A condition no excludes every item it scopes, including those with a legacy yes.
  const conditionNo = makeFacts({
    [question]: answer('no'),
    [`applies_if:${first.id}`]: answer('yes'),
    [`applies_if:${second.id}`]: answer('unknown'),
  });
  const result = applicable(doc, VERSION, conditionNo, {}, renames);
  assert.deepEqual(
    result.excluded,
    items.map((item) => ({ id: item.id, question, answer: 'no' }))
  );
  assert.equal(result.ignored_answers, undefined);
});

test('a condition key must name a condition in this checklist version', () => {
  const typo = validateFacts(doc, VERSION, makeFacts({ 'condition:not-a-condition': answer('no') }), renames);
  assert.ok(
    typo.errors.some(
      (error) =>
        error.id === 'condition:not-a-condition' &&
        error.field === 'answers' &&
        error.message === 'unknown question id "condition:not-a-condition"'
    )
  );
  const empty = validateFacts(doc, VERSION, makeFacts({ 'condition:': answer('no') }), renames);
  assert.ok(empty.errors.some((error) => error.id === 'condition:' && error.field === 'answers'));
  // applicable itself never excludes on an unknown key.
  assert.deepEqual(
    applicable(doc, VERSION, makeFacts({ 'condition:not-a-condition': answer('no') }), {}, renames).excluded,
    []
  );
});

test('section filtering applies to items and excluded entries', () => {
  const section = doc.sections.find((candidate) => candidate.items.some((item) => item.condition));
  const item = section.items.find((candidate) => candidate.condition);

  const filtered = applicable(
    doc,
    VERSION,
    makeFacts(),
    { sections: [section.id], fields: ['section'] },
    renames
  );
  assert.equal(filtered.items.length, section.items.length);
  for (const entry of filtered.items) assert.equal(entry.section, section.id);
  assert.deepEqual(filtered.excluded, []);

  const excluded = applicable(
    doc,
    VERSION,
    makeFacts({ [conditionQuestion(item)]: answer('no') }),
    { sections: [section.id] },
    renames
  );
  assert.ok(excluded.excluded.some((entry) => entry.id === item.id));

  const other = doc.sections.find((candidate) => !candidate.items.some((entry) => entry.condition === item.condition));
  const elsewhere = applicable(
    doc,
    VERSION,
    makeFacts({ [conditionQuestion(item)]: answer('no') }),
    { sections: [other.id] },
    renames
  );
  assert.deepEqual(elsewhere.excluded, []);
});

test('nsolidVerifiable filters both items and excluded entries', () => {
  const trueItem = ALL.find((item) => item.condition !== null && item.facets.nsolid_live_verifiable === true);
  const falseItem = ALL.find((item) => item.condition !== null && item.facets.nsolid_live_verifiable === false);
  assert.ok(trueItem && falseItem);

  const facts = makeFacts({
    [conditionQuestion(trueItem)]: answer('no'),
    [conditionQuestion(falseItem)]: answer('no'),
  });
  const result = applicable(
    doc,
    VERSION,
    facts,
    { nsolidVerifiable: true, fields: ['nsolid_live_verifiable'] },
    renames
  );
  assert.ok(result.excluded.some((entry) => entry.id === trueItem.id));
  assert.ok(!result.excluded.some((entry) => entry.id === falseItem.id));
  for (const entry of result.items) assert.equal(entry.nsolid_live_verifiable, true);
  for (const entry of result.excluded) assert.equal(BY_ID.get(entry.id).facets.nsolid_live_verifiable, true);
});

test('fields keeps id first and computes section, hash and nsolid_live_verifiable', () => {
  const result = applicable(
    doc,
    VERSION,
    makeFacts(),
    {
      fields: ['title', 'hash', 'section', 'nsolid_live_verifiable', 'priority'],
    },
    renames
  );
  const entry = result.items[0];
  assert.deepEqual(Object.keys(entry), ['id', 'title', 'hash', 'section', 'nsolid_live_verifiable', 'priority']);
  const source = BY_ID.get(entry.id);
  assert.equal(entry.hash, itemHash(source));
  assert.equal(entry.section, source.section);
  assert.equal(entry.nsolid_live_verifiable, source.facets.nsolid_live_verifiable);

  assert.deepEqual(
    Object.keys(applicable(doc, VERSION, makeFacts(), { fields: ['title'] }, renames).items[0]),
    ['id', 'title']
  );
  assert.deepEqual(
    Object.keys(applicable(doc, VERSION, makeFacts(), { fields: ['title', 'id'] }, renames).items[0]),
    ['id', 'title']
  );
  assert.ok(
    applicable(doc, VERSION, makeFacts(), { fields: ['decision_record'] }, renames).items.some(
      (candidate) => candidate.decision_record === null
    )
  );
});

test('unknown fields and sections throw usage errors', () => {
  assert.throws(
    () => applicable(doc, VERSION, makeFacts(), { fields: ['not_a_field'] }, renames),
    (error) => error instanceof ChecklistUsageError && error.code === 'UNKNOWN_FIELD'
  );
  assert.throws(
    () => applicable(doc, VERSION, makeFacts(), { sections: ['not-a-section'] }, renames),
    (error) => error instanceof ChecklistUsageError && error.code === 'UNKNOWN_FILTER_VALUE'
  );
});

test('applicable output is deterministic', () => {
  const item = ALL.find((candidate) => candidate.condition !== null);
  const facts = makeFacts({ [conditionQuestion(item)]: answer('no') });
  const first = applicable(doc, VERSION, facts, { fields: ['title', 'hash', 'section'] }, renames);
  const second = applicable(doc, VERSION, facts, { fields: ['title', 'hash', 'section'] }, renames);
  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(first), JSON.stringify(second));
});

test('validateFacts reports bad answers, sources, question ids and versions', () => {
  const [question] = applicabilityQuestions(doc, VERSION).questions;

  const badAnswer = validateFacts(
    doc,
    VERSION,
    makeFacts({ [question.id]: { answer: 'maybe', source: 'file', evidence: 'x' } }),
    renames
  );
  assert.ok(badAnswer.errors.some((error) => error.id === question.id && error.field === 'answer'));
  assert.equal(badAnswer.versionMismatch, false);

  const badSource = validateFacts(
    doc,
    VERSION,
    makeFacts({ [question.id]: { answer: 'yes', source: 'guess', evidence: 'x' } }),
    renames
  );
  assert.ok(badSource.errors.some((error) => error.id === question.id && error.field === 'source'));

  const unknown = validateFacts(doc, VERSION, makeFacts({ 'pattern:graphql': answer('yes') }), renames);
  assert.ok(unknown.errors.some((error) => error.id === 'pattern:graphql' && error.field === 'answers'));

  const missing = validateFacts(doc, VERSION, { answers: {} }, renames);
  assert.ok(missing.errors.some((error) => error.field === 'checklist_version'));
  assert.equal(missing.versionMismatch, false);

  const mismatch = validateFacts(doc, VERSION, makeFacts({}, '0.0.0'), renames);
  assert.equal(mismatch.versionMismatch, true);
  assert.deepEqual(mismatch.errors, []);

  const valid = validateFacts(doc, VERSION, makeFacts({ [question.id]: answer('yes') }), renames);
  assert.deepEqual(valid, { errors: [], versionMismatch: false });
});

test('a kept answer for a renamed item resolves to the current item\'s condition', () => {
  const rename = renameWithCondition();
  assert.ok(rename, 'id-renames.yaml should have a target with a condition');
  const [from, to] = rename;
  const oldQuestion = `applies_if:${from}`;
  const currentQuestion = `applies_if:${to}`;

  const oldOnly = makeFacts({ [oldQuestion]: answer('no') });
  assert.deepEqual(validateFacts(doc, VERSION, oldOnly, renames), { errors: [], versionMismatch: false });
  const scoped = applicable(doc, VERSION, oldOnly, {}, renames);
  assert.deepEqual(scoped.excluded.find((entry) => entry.id === to), {
    id: to,
    question: currentQuestion,
    answer: 'no',
  });
  assert.deepEqual(scoped.ignored_answers, [{ question: oldQuestion, reason: `renamed to ${to}` }]);

  // The direct answer wins over the kept old one, in either direction.
  const directYes = makeFacts({ [oldQuestion]: answer('no'), [currentQuestion]: answer('yes') });
  assert.deepEqual(validateFacts(doc, VERSION, directYes, renames).errors, []);
  assert.ok(!applicable(doc, VERSION, directYes, {}, renames).excluded.some((entry) => entry.id === to));

  const directNo = makeFacts({ [oldQuestion]: answer('yes'), [currentQuestion]: answer('no') });
  assert.ok(applicable(doc, VERSION, directNo, {}, renames).excluded.some((entry) => entry.id === to));

  // A removed id is ignored, not an error.
  const removed = makeFacts({ 'applies_if:not.a.current-item': answer('no') });
  assert.deepEqual(validateFacts(doc, VERSION, removed, renames), { errors: [], versionMismatch: false });
  assert.deepEqual(applicable(doc, VERSION, removed, {}, renames).ignored_answers, [
    { question: 'applies_if:not.a.current-item', reason: 'no such question in this checklist version' },
  ]);

  // A current item that has no condition no longer has a question to answer.
  const noCondition = ALL.find((item) => item.condition === null);
  const noQuestion = makeFacts({ [`applies_if:${noCondition.id}`]: answer('no') });
  assert.deepEqual(validateFacts(doc, VERSION, noQuestion, renames), { errors: [], versionMismatch: false });
  assert.deepEqual(applicable(doc, VERSION, noQuestion, {}, renames).ignored_answers, [
    { question: `applies_if:${noCondition.id}`, reason: 'no such question in this checklist version' },
  ]);

  // A renamed target without a condition is ignored for the same reason.
  const staleRename = renameWithoutCondition();
  assert.ok(staleRename);
  const [staleFrom] = staleRename;
  const stale = makeFacts({ [`applies_if:${staleFrom}`]: answer('no') });
  assert.deepEqual(validateFacts(doc, VERSION, stale, renames), { errors: [], versionMismatch: false });
  assert.deepEqual(applicable(doc, VERSION, stale, {}, renames).ignored_answers, [
    { question: `applies_if:${staleFrom}`, reason: 'no such question in this checklist version' },
  ]);

  // A typo in the key format is still an unknown question.
  const typo = validateFacts(doc, VERSION, makeFacts({ applies_if: answer('yes') }), renames);
  assert.ok(typo.errors.some((error) => error.id === 'applies_if' && error.field === 'answers'));
});

test('a kept answer follows a rename chain to the current question', () => {
  const synthetic = syntheticDoc([
    { id: 'tiny.current', priority: 'important', applies_if: 'the current condition' },
  ]);
  const chain = { renames: [{ map: { 'tiny.oldest': 'tiny.older', 'tiny.older': 'tiny.current' } }] };
  const facts = makeFacts({ 'applies_if:tiny.oldest': answer('no') });

  assert.deepEqual(validateFacts(synthetic, VERSION, facts, chain), { errors: [], versionMismatch: false });
  const result = applicable(synthetic, VERSION, facts, {}, chain);
  assert.deepEqual(result.excluded, [
    { id: 'tiny.current', question: 'applies_if:tiny.current', answer: 'no' },
  ]);
  assert.deepEqual(result.ignored_answers, [
    { question: 'applies_if:tiny.oldest', reason: 'renamed to tiny.current' },
  ]);
});

test('a kept answer for a renamed item decides only that item, even when its condition is shared', () => {
  const synthetic = syntheticDoc([
    { id: 'tiny.a', priority: 'important', applies_if: 'the shared condition' },
    { id: 'tiny.b', priority: 'important', applies_if: 'the shared condition' },
    { id: 'tiny.c', priority: 'important' },
  ]);
  const chain = { renames: [{ map: { 'tiny.old-a': 'tiny.a' } }] };
  const question = 'condition:the-shared-condition';
  assert.deepEqual(applicabilityQuestions(synthetic, VERSION).questions, [
    {
      id: question,
      kind: 'condition',
      text: 'Does this hold: the shared condition?',
      items: ['tiny.a', 'tiny.b'],
      ask: false,
    },
  ]);

  const renamedNo = makeFacts({ 'applies_if:tiny.old-a': answer('no') });
  assert.deepEqual(validateFacts(synthetic, VERSION, renamedNo, chain), { errors: [], versionMismatch: false });
  const excluded = applicable(synthetic, VERSION, renamedNo, {}, chain);
  assert.deepEqual(excluded.excluded, [{ id: 'tiny.a', question: 'applies_if:tiny.a', answer: 'no' }]);
  assert.deepEqual(excluded.items.map((item) => item.id), ['tiny.b', 'tiny.c']);
  assert.deepEqual(excluded.ignored_answers, [{ question: 'applies_if:tiny.old-a', reason: 'renamed to tiny.a' }]);

  // A different legacy answer for the other item decides that item, with nothing to conflict.
  const mixed = makeFacts({ 'applies_if:tiny.b': answer('yes'), 'applies_if:tiny.old-a': answer('no') });
  const kept = applicable(synthetic, VERSION, mixed, {}, chain);
  assert.deepEqual(kept.excluded.map((entry) => entry.id), ['tiny.a']);
  assert.deepEqual(kept.ignored_answers, [{ question: 'applies_if:tiny.old-a', reason: 'renamed to tiny.a' }]);

  // The legacy answer to the current id wins over the alias.
  const direct = makeFacts({ 'applies_if:tiny.old-a': answer('yes'), 'applies_if:tiny.a': answer('no') });
  assert.deepEqual(applicable(synthetic, VERSION, direct, {}, chain).excluded.map((entry) => entry.id), ['tiny.a']);
  const aliasNo = makeFacts({ 'applies_if:tiny.old-a': answer('no'), 'applies_if:tiny.a': answer('yes') });
  assert.deepEqual(applicable(synthetic, VERSION, aliasNo, {}, chain).excluded, []);

  // A condition answer wins over the renamed one.
  const conditionYes = makeFacts({ 'applies_if:tiny.old-a': answer('no'), [question]: answer('yes') });
  assert.deepEqual(applicable(synthetic, VERSION, conditionYes, {}, chain).excluded, []);
});

test('item outputs show the condition sentence as applies_if and its id as condition', () => {
  const conditional = ALL.find((item) => item.condition !== null);
  const unconditional = ALL.find((item) => item.condition === null);
  const { items } = getItems(doc, VERSION, [conditional.id, unconditional.id], renames);
  assert.equal(items[0].applies_if, CONDITIONS[conditional.condition]);
  assert.equal(items[0].condition, conditional.condition);
  assert.equal(items[1].applies_if, null);
  assert.equal(items[1].condition, null);
  const keys = Object.keys(items[0]);
  assert.equal(keys[keys.indexOf('applies_if') + 1], 'condition');

  const selected = applicable(doc, VERSION, makeFacts(), { fields: ['applies_if', 'condition'] }, renames).items;
  assert.deepEqual(selected.find((entry) => entry.id === conditional.id), {
    id: conditional.id,
    applies_if: CONDITIONS[conditional.condition],
    condition: conditional.condition,
  });
});

/** Run validate-facets.js on a copy of checklist.yaml changed by `edit`, and return the result. */
function validateEditedChecklist(edit) {
  const copy = structuredClone(sourceDoc);
  edit(copy);
  const file = path.join(tmpDir('validate-facets'), 'checklist.yaml');
  fs.writeFileSync(file, dump(copy, { lineWidth: -1 }));
  return spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'validate-facets.js'), file], { encoding: 'utf8' });
}

test('validate-facets rejects an unknown condition id and an unused condition', () => {
  const sourceItems = sourceDoc.sections.flatMap((section) => section.items);
  const [condition] = Object.keys(CONDITIONS);
  const users = sourceItems.filter((item) => item.applies_if === condition).map((item) => item.id);
  assert.ok(users.length > 0);

  const unknown = validateEditedChecklist((copy) => {
    copy.sections[0].items.find((item) => item.applies_if === condition).applies_if = 'not-a-condition';
    // Keep the original condition used, so this run reports only the unknown id.
    copy.sections[0].items.find((item) => item.applies_if === null).applies_if = condition;
  });
  assert.equal(unknown.status, 1, unknown.stdout);
  assert.match(unknown.stderr, /"applies_if" is "not-a-condition", not null or a condition id/);
  assert.doesNotMatch(unknown.stderr, /is not used by any item/);

  // Free text, as applies_if used to hold, is an unknown condition too.
  const freeText = validateEditedChecklist((copy) => {
    copy.sections[0].items.find((item) => item.applies_if === null).applies_if = CONDITIONS[condition];
  });
  assert.equal(freeText.status, 1);
  assert.match(freeText.stderr, /not null or a condition id/);

  const unused = validateEditedChecklist((copy) => {
    for (const section of copy.sections) {
      for (const item of section.items) if (item.applies_if === condition) item.applies_if = null;
    }
  });
  assert.equal(unused.status, 1, unused.stdout);
  assert.match(unused.stderr, new RegExp(`CONDITIONS: "${condition}" is not used by any item's applies_if`));
  assert.doesNotMatch(unused.stderr, /not null or a condition id/);

  const unchanged = validateEditedChecklist(() => {});
  assert.equal(unchanged.status, 0, unchanged.stderr);
});

test('CLI applicable and score resolve kept answers through id-renames.yaml', async () => {
  const rename = renameWithCondition();
  assert.ok(rename);
  const [from, to] = rename;
  const dir = tmpDir('renamed-answers');
  const facts = makeFacts({ [`applies_if:${from}`]: answer('no') });
  const factsPath = path.join(dir, 'facts.json');
  fs.writeFileSync(factsPath, JSON.stringify(facts));

  const applicableRun = await runCli(['applicable', '--facts', factsPath]);
  assert.equal(applicableRun.code, 0, applicableRun.stderr);
  const scope = JSON.parse(applicableRun.stdout);
  assert.ok(scope.excluded.some((entry) => entry.id === to));
  assert.deepEqual(scope.ignored_answers, [{ question: `applies_if:${from}`, reason: `renamed to ${to}` }]);

  // The excluded item's verdict is ignored, not field-validated, so a valid one is enough here.
  const results = validResults(facts).concat([validVerdict(BY_ID.get(to), 'pass')]);
  const resultsPath = path.join(dir, 'results.json');
  fs.writeFileSync(resultsPath, JSON.stringify({ verdicts: results }));
  const scoreRunCli = await runCli(['score', '--facts', factsPath, '--results', resultsPath]);
  assert.equal(scoreRunCli.code, 0, scoreRunCli.stderr);
  const scored = JSON.parse(scoreRunCli.stdout);
  assert.equal(scored.status, 'fully-verified');
  assert.deepEqual(scored.ignored, [{ id: to, reason: `excluded by applies_if:${to} = no` }]);
});

test('CLI prints pretty JSON with a trailing newline', async () => {
  const versionRun = await runCli(['version']);
  assert.equal(versionRun.code, 0);
  assert.equal(versionRun.stderr, '');
  assert.match(versionRun.stdout, /^\{\n  "checklist_version"/);
  assert.ok(versionRun.stdout.endsWith('\n'));
  assert.deepEqual(JSON.parse(versionRun.stdout), version(doc, VERSION));

  const questionsRun = await runCli(['applicability-questions']);
  assert.equal(questionsRun.code, 0);
  assert.equal(questionsRun.stderr, '');
  assert.equal(
    JSON.parse(questionsRun.stdout).questions.length,
    applicabilityQuestions(doc, VERSION).questions.length
  );
});

test('CLI --out writes atomically into a new directory without stdout', async () => {
  const dir = tmpDir('out-success');
  const factsPath = path.join(dir, 'facts.json');
  fs.writeFileSync(factsPath, JSON.stringify(makeFacts()));
  const outPath = path.join(dir, 'new', 'nested', 'scope.json');

  const result = await runCli(['applicable', '--facts', factsPath, '--out', outPath]);
  assert.equal(result.code, 0);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, '');

  const parsed = JSON.parse(fs.readFileSync(outPath, 'utf8'));
  assert.equal(parsed.checklist_version, VERSION);
  assert.equal(parsed.items.length, ALL.length);
  assert.deepEqual(fs.readdirSync(path.dirname(outPath)), ['scope.json']);

  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(path.dirname(outPath)).mode & 0o777, 0o700);
    assert.equal(fs.statSync(outPath).mode & 0o777, 0o600);
  }
});

test('CLI leaves a pre-existing --out target byte-identical when the command fails', async () => {
  const dir = tmpDir('out-failure');
  const factsPath = path.join(dir, 'facts.json');
  fs.writeFileSync(factsPath, JSON.stringify(makeFacts({ 'pattern:not-a-pattern': answer('yes') })));
  const outPath = path.join(dir, 'target.json');
  fs.writeFileSync(outPath, 'ORIGINAL');

  const result = await runCli(['applicable', '--facts', factsPath, '--out', outPath]);
  assert.equal(result.code, 1);
  assert.equal(result.stdout, '');
  assert.equal(errorEnvelope(result.stderr).code, 'INVALID_FACTS');
  assert.equal(fs.readFileSync(outPath, 'utf8'), 'ORIGINAL');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['facts.json', 'target.json']);
});

test('CLI does not create the --out parent when the command fails', async () => {
  const dir = tmpDir('no-out-on-error');
  const factsPath = path.join(dir, 'invalid.json');
  fs.writeFileSync(factsPath, JSON.stringify(makeFacts({ 'pattern:not-a-pattern': answer('yes') })));
  const outPath = path.join(dir, 'missing-parent', 'scope.json');

  const result = await runCli(['applicable', '--facts', factsPath, '--out', outPath]);
  assert.equal(result.code, 1);
  assert.equal(fs.existsSync(path.dirname(outPath)), false);
});

test('CLI maps each error to its code and exit status', async () => {
  const dir = tmpDir('errors');
  const validFacts = path.join(dir, 'valid.json');
  fs.writeFileSync(validFacts, JSON.stringify(makeFacts()));
  const badJson = path.join(dir, 'bad.json');
  fs.writeFileSync(badJson, '{');
  const invalidFacts = path.join(dir, 'invalid.json');
  fs.writeFileSync(invalidFacts, JSON.stringify(makeFacts({ 'pattern:not-a-pattern': answer('yes') })));
  const wrongVersion = path.join(dir, 'version.json');
  fs.writeFileSync(wrongVersion, JSON.stringify(makeFacts({}, '0.0.0')));
  const missing = path.join(dir, 'missing.json');
  const blockedParent = path.join(dir, 'blocked-parent');
  fs.writeFileSync(blockedParent, 'not a directory');

  const cases = [
    { args: ['nope'], code: 2, error: 'USAGE' },
    { args: ['version', '--bogus'], code: 2, error: 'USAGE' },
    { args: ['version', '--out'], code: 2, error: 'USAGE' },
    { args: ['applicable'], code: 2, error: 'USAGE' },
    { args: ['applicable', '--facts', missing], code: 2, error: 'FILE_NOT_FOUND' },
    { args: ['applicable', '--facts', badJson], code: 1, error: 'INVALID_FACTS' },
    { args: ['applicable', '--facts', invalidFacts], code: 1, error: 'INVALID_FACTS' },
    { args: ['applicable', '--facts', wrongVersion], code: 1, error: 'VERSION_MISMATCH' },
    { args: ['applicable', '--facts', validFacts, '--fields', 'not_a_field'], code: 2, error: 'UNKNOWN_FIELD' },
    {
      args: ['applicable', '--facts', validFacts, '--section', 'not-a-section'],
      code: 2,
      error: 'UNKNOWN_FILTER_VALUE',
    },
    {
      args: ['applicable', '--facts', validFacts, '--out', path.join(blockedParent, 'scope.json')],
      code: 3,
      error: 'INTERNAL',
    },
  ];

  for (const testCase of cases) {
    const result = await runCli(testCase.args);
    assert.equal(result.code, testCase.code, `${testCase.error}: exit code`);
    assert.equal(result.stdout, '', `${testCase.error}: stdout`);
    const error = errorEnvelope(result.stderr);
    assert.equal(error.code, testCase.error);
    assert.equal(typeof error.message, 'string');
    if (testCase.error === 'INVALID_FACTS') {
      assert.ok(Array.isArray(error.errors) && error.errors.length > 0);
      for (const entry of error.errors) assert.equal(typeof entry.field, 'string');
    } else {
      assert.equal(error.errors, undefined);
    }
  }
});

test('CLI passes fields, repeated sections and nsolid-verifiable through', async () => {
  const dir = tmpDir('filters');
  const factsPath = path.join(dir, 'facts.json');
  fs.writeFileSync(factsPath, JSON.stringify(makeFacts()));
  const section = doc.sections.find((candidate) =>
    candidate.items.some((item) => item.facets.nsolid_live_verifiable)
  );

  const result = await runCli([
    'applicable',
    '--facts',
    factsPath,
    '--fields',
    'title,section,nsolid_live_verifiable',
    '--section',
    section.id,
    '--section',
    section.id,
    '--nsolid-verifiable',
  ]);
  assert.equal(result.code, 0);
  const parsed = JSON.parse(result.stdout);
  assert.ok(parsed.items.length > 0);
  for (const item of parsed.items) {
    assert.deepEqual(Object.keys(item), ['id', 'title', 'section', 'nsolid_live_verifiable']);
    assert.equal(item.section, section.id);
    assert.equal(item.nsolid_live_verifiable, true);
  }
});

test('the single-file build runs standalone and under the permission model', () => {
  const dir = tmpDir('build');
  const builtPath = path.join(dir, 'checklist.mjs');
  const build = spawnSync(
    process.execPath,
    [path.join(ROOT, 'scripts', 'build-checklist-module.js'), builtPath],
    { cwd: ROOT, encoding: 'utf8' }
  );
  assert.equal(build.status, 0, build.stderr);
  assert.ok(fs.existsSync(builtPath));

  const source = fs.readFileSync(builtPath, 'utf8');
  // The shebang, then the license header, since consumers vendor this one file on its own.
  assert.match(source, /^#!\/usr\/bin\/env node\n\/\/ Copyright © NodeSource\.\n(?:\/\/ .*\n)*?\/\/ SPDX-License-Identifier: MIT AND CC-BY-ND-4\.0\n\/\/ GENERATED FILE/);
  assert.match(source, /^\/\/ The code in this file is licensed under the MIT License\n/m);
  assert.match(source, /The checklist content embedded in it is licensed\n\/\/ under CC BY-ND 4\.0 /);
  assert.ok(source.includes(`const PACKAGE_VERSION = '${VERSION}';`));
  assert.ok(source.includes('const DOC = '));
  assert.ok(source.includes('const CONDITIONS = '));
  assert.ok(source.includes('const RENAMES = '));
  assert.ok(source.includes('const TROUBLESHOOTING = '));
  const imports = [...source.matchAll(/^[ \t]*import\s+(?:[^'"\n]*?\s+from\s+)?['"]([^'"\n]+)['"];?[ \t]*$/gm)].map(
    (match) => match[1]
  );
  assert.ok(imports.length > 0);
  for (const specifier of imports) assert.ok(specifier.startsWith('node:'), `unexpected import ${specifier}`);
  assert.ok(!imports.includes('./checklist.mjs'));

  const versionRun = spawnSync(process.execPath, [builtPath, 'version'], { encoding: 'utf8' });
  assert.equal(versionRun.status, 0, versionRun.stderr);
  assert.deepEqual(JSON.parse(versionRun.stdout), version(doc, VERSION));

  // The built file carries the conditions vocabulary, so its questions are the library's.
  const questionsRun = spawnSync(process.execPath, [builtPath, 'applicability-questions'], { encoding: 'utf8' });
  assert.equal(questionsRun.status, 0, questionsRun.stderr);
  assert.deepEqual(JSON.parse(questionsRun.stdout), applicabilityQuestions(doc, VERSION));

  // get and symptom read no file at all: the built file carries the checklist, the renames and
  // troubleshooting.yaml, so the permission model needs to grant only the built file itself.
  const [oldId, currentId] = firstRename();
  const lookupArgs = nodeAtLeast(22, 13) ? ['--permission', `--allow-fs-read=${builtPath}`] : [];
  const getRun = spawnSync(process.execPath, [...lookupArgs, builtPath, 'get', oldId, ALL[0].id], {
    encoding: 'utf8',
  });
  assert.equal(getRun.status, 0, getRun.stderr);
  assert.deepEqual(JSON.parse(getRun.stdout), getItems(doc, VERSION, [oldId, ALL[0].id], renames));
  assert.deepEqual(JSON.parse(getRun.stdout).renamed, { [oldId]: currentId });
  const symptomRun = spawnSync(process.execPath, [...lookupArgs, builtPath, 'symptom', 'memory'], {
    encoding: 'utf8',
  });
  assert.equal(symptomRun.status, 0, symptomRun.stderr);
  assert.deepEqual(
    JSON.parse(symptomRun.stdout),
    findSymptoms(doc, VERSION, troubleshooting, 'memory', renames)
  );
  assert.ok(JSON.parse(symptomRun.stdout).symptoms.length > 0);

  const factsPath = path.join(dir, 'facts.json');
  fs.writeFileSync(factsPath, JSON.stringify(makeFacts()));
  const outPath = path.join(dir, 'out', 'scope.json');
  const applicableRun = spawnSync(
    process.execPath,
    [builtPath, 'applicable', '--facts', factsPath, '--out', outPath],
    { encoding: 'utf8' }
  );
  assert.equal(applicableRun.status, 0, applicableRun.stderr);
  assert.equal(JSON.parse(fs.readFileSync(outPath, 'utf8')).items.length, ALL.length);

  if (nodeAtLeast(22, 13)) {
    const permissionRun = spawnSync(
      process.execPath,
      [
        '--permission',
        `--allow-fs-read=${builtPath}`,
        `--allow-fs-read=${dir}`,
        `--allow-fs-write=${dir}`,
        builtPath,
        'applicable',
        '--facts',
        factsPath,
        '--out',
        path.join(dir, 'perm', 'scope.json'),
      ],
      { encoding: 'utf8' }
    );
    assert.equal(permissionRun.status, 0, permissionRun.stderr);
    assert.ok(fs.existsSync(path.join(dir, 'perm', 'scope.json')));

    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'checklist-outside-'));
    try {
      const outsideFacts = path.join(outside, 'facts.json');
      fs.writeFileSync(outsideFacts, JSON.stringify(makeFacts()));
      const denied = spawnSync(
        process.execPath,
        [
          '--permission',
          `--allow-fs-read=${builtPath}`,
          `--allow-fs-read=${dir}`,
          `--allow-fs-write=${dir}`,
          builtPath,
          'applicable',
          '--facts',
          outsideFacts,
          '--out',
          path.join(dir, 'denied', 'scope.json'),
        ],
        { encoding: 'utf8' }
      );
      assert.notEqual(denied.status, 0);
      assert.match(denied.stderr, /ERR_ACCESS_DENIED|INTERNAL/);
      assert.equal(fs.existsSync(path.join(dir, 'denied', 'scope.json')), false);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }

    // The build embeds id-renames.yaml too, so score and changed need nothing outside the files
    // they are given. Grant only the built file and the temp directory.
    const resultsPath = path.join(dir, 'results.json');
    fs.writeFileSync(resultsPath, JSON.stringify({ verdicts: validResults() }));
    const scoreOut = path.join(dir, 'perm', 'score.json');
    const scoreRun = spawnSync(
      process.execPath,
      [
        '--permission',
        `--allow-fs-read=${builtPath}`,
        `--allow-fs-read=${dir}`,
        `--allow-fs-write=${dir}`,
        builtPath,
        'score',
        '--facts',
        factsPath,
        '--results',
        resultsPath,
        '--out',
        scoreOut,
      ],
      { encoding: 'utf8' }
    );
    assert.equal(scoreRun.status, 0, scoreRun.stderr);
    assert.equal(JSON.parse(fs.readFileSync(scoreOut, 'utf8')).status, 'fully-verified');

    const hashesPath = path.join(dir, 'run.json');
    fs.writeFileSync(
      hashesPath,
      JSON.stringify({ checklist_version: VERSION, items: ALL.map((item) => ({ id: item.id, hash: itemHash(item) })) })
    );
    const changedOut = path.join(dir, 'perm', 'changed.json');
    const changedRun = spawnSync(
      process.execPath,
      [
        '--permission',
        `--allow-fs-read=${builtPath}`,
        `--allow-fs-read=${dir}`,
        `--allow-fs-write=${dir}`,
        builtPath,
        'changed',
        '--hashes',
        hashesPath,
        '--out',
        changedOut,
      ],
      { encoding: 'utf8' }
    );
    assert.equal(changedRun.status, 0, changedRun.stderr);
    const changedPayload = JSON.parse(fs.readFileSync(changedOut, 'utf8'));
    assert.deepEqual(changedPayload.added, []);
    assert.deepEqual(changedPayload.removed, []);
    assert.deepEqual(changedPayload.changed, []);
    assert.deepEqual(changedPayload.renamed, {});
  }
});

test('the verdict JSON Schema parses and its enums match the library constants', () => {
  assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.equal(schema.type, 'object');
  assert.deepEqual(schema.required, ['verdicts']);
  assert.match(schema.description, /cannot express the cross-item rules/i);
  assert.deepEqual(schema.$defs.verdict.properties.outcome.enum, OUTCOMES);
  assert.deepEqual(schema.$defs.verdict.properties.confidence.enum, CONFIDENCES);
  assert.deepEqual(schema.$defs.check.properties.result.enum, CHECK_RESULTS);
  assert.equal(schema.$defs.check.properties.note.maxLength, 200);
  assert.deepEqual(schema.$defs.action.properties.kind.enum, ACTION_KINDS);
  assert.deepEqual(schema.$defs.action.required, ['kind', 'command']);
  assert.deepEqual(schema.$defs.live.properties.status.enum, LIVE_STATUSES);
  assert.equal(schema.$defs.live.properties.note.maxLength, 200);
  assert.deepEqual(schema.$defs.verdict.required, ['id', 'outcome', 'summary']);

  const pathPattern = new RegExp(schema.$defs.path.pattern);
  for (const good of ['package.json', 'src/server.js', '.github/workflows/ci.yml']) {
    assert.equal(pathPattern.test(good), true, good);
  }
  for (const bad of ['', '/etc/passwd', 'C:/temp/a', 'src\\a.js', 'src/../a.js', '../a.js']) {
    assert.equal(pathPattern.test(bad), false, bad);
  }
});

test('a full valid run scores deterministically', () => {
  const facts = makeFacts();
  const results = validResults(facts);
  const first = scoreRun(results, facts);
  const second = scoreRun(results, facts);

  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(first), JSON.stringify(second));
  assert.equal(first.checklist_version, VERSION);
  assert.equal(first.scoring_model, '2');
  assert.equal(first.status, 'fully-verified');
  assert.deepEqual(first.scores.map((tier) => tier.name), ['live', 'static', 'self-attested']);
  assert.deepEqual(first.scores.map((tier) => tier.label), ['Live', 'Static', 'Self-attested']);

  const [live, staticTier, selfAttested] = first.scores;
  assert.deepEqual(live, {
    name: 'live',
    label: 'Live',
    percent: null,
    passed: 0,
    partial: 0,
    scored: 0,
    cap: null,
    notes: ['not scored this run: no live results'],
  });
  assert.deepEqual(staticTier, {
    name: 'static',
    label: 'Static',
    percent: 100,
    passed: ALL.length,
    partial: 0,
    scored: ALL.length,
    cap: null,
    notes: [],
  });
  assert.deepEqual(selfAttested, {
    name: 'self-attested',
    label: 'Self-attested',
    percent: null,
    passed: 0,
    partial: 0,
    scored: 0,
    cap: null,
    notes: [],
  });

  assert.deepEqual(first.critical_gaps, []);
  assert.deepEqual(first.critical_partial, []);
  assert.deepEqual(first.critical_needs_execution, []);
  assert.deepEqual(first.ignored, []);
  assert.deepEqual(first.counts, {
    pass: ALL.length,
    partial: 0,
    fail: 0,
    'needs-execution': 0,
    'self-attested': 0,
    'not-applicable': 0,
  });
});

test('a results directory contributes its *.json files in name order, non-recursively', async () => {
  const dir = tmpDir('results-dir');
  const resultsDir = path.join(dir, 'results');
  fs.mkdirSync(resultsDir);
  const factsPath = path.join(dir, 'facts.json');
  fs.writeFileSync(factsPath, JSON.stringify(makeFacts()));

  const results = validResults();
  const middle = Math.ceil(results.length / 2);
  fs.writeFileSync(path.join(resultsDir, 'b.json'), JSON.stringify({ verdicts: results.slice(middle) }));
  fs.writeFileSync(path.join(resultsDir, 'a.json'), JSON.stringify({ verdicts: results.slice(0, middle) }));
  fs.mkdirSync(path.join(resultsDir, 'nested'));
  fs.writeFileSync(path.join(resultsDir, 'nested', 'bad.json'), '{');

  const cliRun = await runCli(['score', '--facts', factsPath, '--results', resultsDir]);
  assert.equal(cliRun.code, 0, cliRun.stderr);
  assert.equal(cliRun.stderr, '');
  assert.deepEqual(JSON.parse(cliRun.stdout), scoreRun(results));
});

test('a verdict for an item the facts exclude goes to ignored, not to an error', () => {
  const item = ALL.find((candidate) => candidate.condition !== null);
  const question = conditionQuestion(item);
  const facts = makeFacts({ [question]: answer('no') });
  const results = validResults(facts).concat([validVerdict(item)]);

  const result = scoreRun(results, facts);
  assert.equal(result.status, 'fully-verified');
  assert.deepEqual(result.ignored, [{ id: item.id, reason: `excluded by ${question} = no` }]);
  assert.equal(result.counts['not-applicable'], 1);
  assert.equal(result.counts.pass, inScopeIds(facts).length);
});

test('a malformed verdict for an excluded item is ignored without field validation', () => {
  const item = ALL.find((candidate) => candidate.condition !== null);
  const facts = makeFacts({ [conditionQuestion(item)]: answer('no') });
  const malformed = { id: item.id };
  const results = validResults(facts).concat([malformed]);

  assert.deepEqual(validateRunResults(results, facts).errors, []);
  const scored = scoreRun(results, facts);
  assert.deepEqual(scored.ignored, [{ id: item.id, reason: `excluded by ${conditionQuestion(item)} = no` }]);

  // The id checks still apply: a second verdict for the same excluded item is a duplicate.
  const duplicate = validateRunResults(results.concat([malformed]), facts);
  assert.ok(
    duplicate.errors.some(
      (error) => error.id === item.id && error.field === 'id' && error.message.includes('duplicate verdict')
    )
  );
});

test('duplicate and missing verdicts are collected as INVALID_RESULTS errors', () => {
  const facts = makeFacts();
  const results = validResults(facts);

  const duplicate = validateRunResults(results.concat([results[0]]));
  assert.ok(
    duplicate.errors.some(
      (error) => error.id === results[0].id && error.field === 'id' && error.message.includes('duplicate verdict')
    )
  );
  assert.throws(
    () => scoreRun(results.concat([results[0]])),
    (error) =>
      error instanceof ChecklistValidationError &&
      error.code === 'INVALID_RESULTS' &&
      error.errors.some((entry) => entry.message.includes('duplicate verdict'))
  );

  const missingId = results[1].id;
  const missing = validateRunResults(results.filter((verdict) => verdict.id !== missingId));
  assert.ok(
    missing.errors.some(
      (error) => error.id === missingId && error.field === 'id' && error.message.includes('missing verdict')
    )
  );
});

test('unknown ids and renamed ids are rejected, and a rename names the current id', () => {
  const facts = makeFacts();
  const results = validResults(facts);
  const [from, to] = Object.entries(renames.renames[0].map)[0];

  const renamed = validateRunResults(results.concat([validVerdict(BY_ID.get(to), 'pass', { id: from })]));
  const renamedError = renamed.errors.find((error) => error.id === from && error.field === 'id');
  assert.ok(renamedError);
  assert.ok(renamedError.message.includes(to));
  assert.ok(renamedError.message.includes('renamed'));

  const unknown = validateRunResults(results.concat([validVerdict(ALL[0], 'pass', { id: 'not.a.checklist-item' })]));
  assert.ok(
    unknown.errors.some(
      (error) => error.id === 'not.a.checklist-item' && error.field === 'id' && error.message.includes('unknown')
    )
  );
});

test('outcome, confidence and summary follow the verdict contract', () => {
  const facts = makeFacts();
  const results = validResults(facts);
  const subject = results[0];

  for (const outcome of ['not-applicable', 'unchecked-no-automation']) {
    const result = validateRunResults(replaceVerdict(results, subject.id, { outcome }));
    const error = result.errors.find((entry) => entry.field === 'outcome' && entry.id === subject.id);
    assert.ok(error, outcome);
    assert.match(error.message, /scope comes from facts/);
    assert.match(error.message, /every item is judged/);
  }

  const bogus = validateRunResults(replaceVerdict(results, subject.id, { outcome: 'maybe' }));
  assert.ok(hasFieldError(bogus, 'outcome', subject.id));

  const missingOutcome = validateRunResults(
    results.map((verdict) => (verdict.id === subject.id ? omitFields(verdict, 'outcome') : verdict))
  );
  assert.ok(hasFieldError(missingOutcome, 'outcome', subject.id));

  const noConfidence = validateRunResults(replaceVerdict(results, subject.id, { confidence: undefined }));
  assert.ok(hasFieldError(noConfidence, 'confidence', subject.id));

  const failWithoutConfidence = validateRunResults(
    results.map((verdict) =>
      verdict.id === subject.id
        ? omitFields(validVerdict(BY_ID.get(subject.id), 'fail'), 'confidence')
        : verdict
    )
  );
  assert.ok(hasFieldError(failWithoutConfidence, 'confidence', subject.id));

  const badConfidence = validateRunResults(replaceVerdict(results, subject.id, { confidence: 'guess' }));
  assert.ok(hasFieldError(badConfidence, 'confidence', subject.id));

  const missingSummary = validateRunResults(
    results.map((verdict) => (verdict.id === subject.id ? omitFields(verdict, 'summary') : verdict))
  );
  assert.ok(hasFieldError(missingSummary, 'summary', subject.id));

  for (const summary of ['', 'x'.repeat(201)]) {
    const result = validateRunResults(replaceVerdict(results, subject.id, { summary }));
    assert.ok(hasFieldError(result, 'summary', subject.id), `summary length ${summary.length}`);
  }
});

test('evidence, searched and relative-path rules are enforced with field paths', () => {
  const facts = makeFacts();
  const results = validResults(facts);
  const subject = results[0];

  const passWithoutEvidence = validateRunResults(replaceVerdict(results, subject.id, { evidence: [] }));
  assert.ok(hasFieldError(passWithoutEvidence, 'evidence', subject.id));

  const failWithoutEvidence = validateRunResults(
    results.map((verdict) =>
      verdict.id === subject.id ? validVerdict(BY_ID.get(subject.id), 'fail', { evidence: [] }) : verdict
    )
  );
  assert.ok(hasFieldError(failWithoutEvidence, 'evidence', subject.id));

  const failWithSearched = validateRunResults(
    results.map((verdict) =>
      verdict.id === subject.id
        ? validVerdict(BY_ID.get(subject.id), 'fail', { evidence: [], searched: ['src'] })
        : verdict
    )
  );
  assert.equal(hasFieldError(failWithSearched, 'evidence', subject.id), false);

  for (const pathValue of ['', '/etc/passwd', 'C:/temp/a', 'src\\a.js', 'src/../a.js', '../a.js']) {
    const result = validateRunResults(
      replaceVerdict(results, subject.id, {
        evidence: [{ path: pathValue, note: 'Read it.' }],
      })
    );
    assert.ok(hasFieldError(result, 'evidence[0].path', subject.id), JSON.stringify(pathValue));
  }

  const longNote = validateRunResults(
    replaceVerdict(results, subject.id, {
      evidence: [{ path: 'package.json', note: 'x'.repeat(201) }],
    })
  );
  assert.ok(hasFieldError(longNote, 'evidence[0].note', subject.id));

  const missingNote = validateRunResults(
    replaceVerdict(results, subject.id, {
      evidence: [{ path: 'package.json' }],
    })
  );
  assert.ok(hasFieldError(missingNote, 'evidence[0].note', subject.id));

  const badLines = validateRunResults(
    replaceVerdict(results, subject.id, {
      evidence: [{ path: 'package.json', note: 'Read it.', lines: 12 }],
    })
  );
  assert.ok(hasFieldError(badLines, 'evidence[0].lines', subject.id));

  const badSearched = validateRunResults(replaceVerdict(results, subject.id, { searched: ['../secrets'] }));
  assert.ok(hasFieldError(badSearched, 'searched[0]', subject.id));
});

test('checks must match the item and agree with the outcome', () => {
  const facts = makeFacts();
  const results = validResults(facts);
  const subject = results[0];

  const missingChecks = validateRunResults(
    results.map((verdict) => (verdict.id === subject.id ? omitFields(verdict, 'checks') : verdict))
  );
  assert.ok(hasFieldError(missingChecks, 'checks', subject.id));

  const wrongLength = validateRunResults(
    replaceVerdict(results, subject.id, { checks: subject.checks.slice(0, -1) })
  );
  assert.ok(hasFieldError(wrongLength, 'checks', subject.id));

  const badResult = validateRunResults(
    replaceVerdict(results, subject.id, {
      checks: subject.checks.map((check, index) => (index === 0 ? { result: 'maybe' } : check)),
    })
  );
  assert.ok(hasFieldError(badResult, 'checks[0].result', subject.id));

  const failWithoutFailCheck = validateRunResults(
    results.map((verdict) =>
      verdict.id === subject.id
        ? validVerdict(BY_ID.get(subject.id), 'fail', {
            checks: BY_ID.get(subject.id).checks.map(() => ({ result: 'pass' })),
          })
        : verdict
    )
  );
  assert.ok(hasFieldError(failWithoutFailCheck, 'checks', subject.id));

  const needsWithFailCheck = validateRunResults(
    results.map((verdict) =>
      verdict.id === subject.id
        ? validVerdict(BY_ID.get(subject.id), 'needs-execution', {
            checks: BY_ID.get(subject.id).checks.map((check, index) => ({
              result: index === 0 ? 'fail' : 'pass',
            })),
          })
        : verdict
    )
  );
  assert.ok(hasFieldError(needsWithFailCheck, 'checks', subject.id));

  const needsWithoutNeedsCheck = validateRunResults(
    results.map((verdict) =>
      verdict.id === subject.id
        ? validVerdict(BY_ID.get(subject.id), 'needs-execution', {
            checks: BY_ID.get(subject.id).checks.map(() => ({ result: 'pass' })),
          })
        : verdict
    )
  );
  assert.ok(hasFieldError(needsWithoutNeedsCheck, 'checks', subject.id));

  const passWithFailCheck = validateRunResults(
    results.map((verdict) =>
      verdict.id === subject.id
        ? validVerdict(BY_ID.get(subject.id), 'pass', {
            checks: BY_ID.get(subject.id).checks.map((check, index) => ({
              result: index === 0 ? 'fail' : 'pass',
            })),
          })
        : verdict
    )
  );
  assert.ok(hasFieldError(passWithFailCheck, 'checks', subject.id));
});

test('a pass needs at least one passing check', () => {
  const facts = makeFacts();
  const results = validResults(facts);
  const item = ALL.find((candidate) => candidate.checks.length > 1);
  assert.ok(item);

  const allNotApplicable = validVerdict(item, 'pass', {
    checks: item.checks.map(() => ({ result: 'not-applicable' })),
  });
  const invalid = validateRunResults(
    results.map((verdict) => (verdict.id === item.id ? allNotApplicable : verdict))
  );
  assert.ok(
    invalid.errors.some(
      (error) =>
        error.id === item.id && error.field === 'checks' && error.message === 'a pass needs at least one pass check'
    )
  );

  // not-applicable checks are still fine alongside at least one passing check.
  const mixed = validVerdict(item, 'pass', {
    checks: item.checks.map((check, index) => ({ result: index === 0 ? 'pass' : 'not-applicable' })),
  });
  assert.deepEqual(
    validateRunResults(results.map((verdict) => (verdict.id === item.id ? mixed : verdict))).errors,
    []
  );
});

test('a partial needs mixed check results, confidence and evidence', () => {
  const results = validResults();
  const item = ALL.find((candidate) => candidate.checks.length > 1);
  assert.ok(item);
  const errorsFor = (verdict) =>
    validateRunResults(results.map((entry) => (entry.id === item.id ? verdict : entry))).errors;
  const messagesFor = (verdict) => errorsFor(verdict).map((error) => `${error.field}: ${error.message}`);
  const withChecks = (...first) =>
    validVerdict(item, 'partial', {
      checks: item.checks.map((check, index) => ({ result: first[index] ?? 'not-applicable' })),
    });

  // Accepted: a pass beside a fail, one partial check alone, or a partial beside anything.
  assert.deepEqual(errorsFor(validVerdict(item, 'partial')), []);
  assert.deepEqual(errorsFor(withChecks('pass', 'fail')), []);
  assert.deepEqual(errorsFor(withChecks('partial')), []);
  assert.deepEqual(errorsFor(withChecks('partial', 'needs-execution')), []);

  // Rejected: nothing falls short, or nothing holds.
  assert.deepEqual(messagesFor(withChecks('pass', 'pass')), [
    'checks: a partial outcome needs at least one fail or partial check',
  ]);
  assert.deepEqual(messagesFor(withChecks('fail', 'needs-execution')), [
    'checks: a partial outcome needs at least one pass or partial check',
  ]);
  assert.deepEqual(messagesFor(withChecks('not-applicable', 'not-applicable')), [
    'checks: a partial outcome needs at least one fail or partial check',
    'checks: a partial outcome needs at least one pass or partial check',
  ]);

  // Like a pass, a partial needs checks, a confidence and evidence for the part that holds.
  assert.deepEqual(messagesFor(omitFields(validVerdict(item, 'partial'), 'checks')), [
    'checks: checks is required for a partial outcome',
  ]);
  assert.deepEqual(messagesFor(omitFields(validVerdict(item, 'partial'), 'confidence')), [
    'confidence: confidence is required for a partial outcome',
  ]);
  assert.deepEqual(messagesFor(validVerdict(item, 'partial', { evidence: [] })), [
    'evidence: a partial needs at least one evidence entry',
  ]);

  // A partial check can't stand in a pass, and a known shortfall can't wait as needs-execution.
  const allPartial = item.checks.map(() => ({ result: 'partial' }));
  assert.deepEqual(messagesFor(validVerdict(item, 'pass', { checks: allPartial })), [
    'checks: a pass outcome may only have pass or not-applicable checks',
    'checks: a pass needs at least one pass check',
  ]);
  assert.deepEqual(
    messagesFor(
      validVerdict(item, 'needs-execution', {
        checks: item.checks.map((check, index) => ({ result: index === 0 ? 'needs-execution' : 'partial' })),
      })
    ),
    ['checks: a needs-execution outcome cannot have a partial check']
  );
  // A fail may have partial checks beside its fail check.
  assert.deepEqual(
    errorsFor(
      validVerdict(item, 'fail', {
        checks: item.checks.map((check, index) => ({ result: index === 0 ? 'fail' : 'partial' })),
      })
    ),
    []
  );
});

test("the schema's partial branch states the same mixed-checks rule", () => {
  const branch = schema.$defs.verdict.allOf.find((entry) => entry.if.properties.outcome.const === 'partial');
  assert.ok(branch, 'the schema needs an allOf branch for partial');
  assert.deepEqual(branch.then.required, ['confidence', 'checks', 'evidence']);
  assert.equal(branch.then.properties.evidence.minItems, 1);
  assert.deepEqual(
    branch.then.properties.checks.allOf.map((entry) => entry.contains.properties.result.enum),
    [
      ['fail', 'partial'],
      ['pass', 'partial'],
    ]
  );
  for (const entry of branch.then.properties.checks.allOf) {
    assert.deepEqual(entry.contains.required, ['result']);
    for (const result of entry.contains.properties.result.enum) assert.ok(CHECK_RESULTS.includes(result));
  }
});

test('a fail may rest on a partial check, but not on pass checks alone', () => {
  const results = validResults();
  const item = ALL.find((candidate) => candidate.checks.length > 1);
  const single = inScopeIds()
    .map((id) => BY_ID.get(id))
    .find((candidate) => candidate.checks.length === 1);
  assert.ok(item);
  assert.ok(single);
  const errorsFor = (verdict) =>
    validateRunResults(results.map((entry) => (entry.id === verdict.id ? verdict : entry))).errors;
  const messagesFor = (verdict) => errorsFor(verdict).map((error) => `${error.field}: ${error.message}`);
  const failWith = (target, ...first) =>
    validVerdict(target, 'fail', {
      checks: target.checks.map((check, index) => ({ result: first[index] ?? 'pass' })),
    });

  // A security control missing in 2 of 13 services: its check is partial, and the item fails.
  assert.deepEqual(errorsFor(failWith(item, 'partial')), []);
  assert.deepEqual(errorsFor(failWith(item, 'pass', 'partial')), []);
  // An item with one check can fail too, when that check holds in some services only.
  assert.deepEqual(errorsFor(failWith(single, 'partial')), []);

  // Rejected: nothing falls short.
  assert.deepEqual(messagesFor(failWith(item, 'pass', 'pass')), [
    'checks: a fail outcome needs at least one fail or partial check',
  ]);
  assert.deepEqual(messagesFor(failWith(single, 'not-applicable')), [
    'checks: a fail outcome needs at least one fail or partial check',
  ]);
});

test("the schema's fail branch needs a fail or partial check", () => {
  const branch = schema.$defs.verdict.allOf.find((entry) => entry.if.properties.outcome.const === 'fail');
  assert.ok(branch, 'the schema needs an allOf branch for fail');
  assert.deepEqual(branch.then.required, ['confidence', 'checks']);
  assert.deepEqual(branch.then.properties.checks.contains, {
    properties: { result: { enum: ['fail', 'partial'] } },
    required: ['result'],
  });
});

test('action, question and live requirements are validated', () => {
  const facts = makeFacts();
  const results = validResults(facts);
  const subject = results[0];

  const needs = validVerdict(BY_ID.get(subject.id), 'needs-execution');
  const missingAction = validateRunResults(
    results.map((verdict) => (verdict.id === subject.id ? omitFields(needs, 'action') : verdict))
  );
  assert.ok(hasFieldError(missingAction, 'action', subject.id));

  const badKind = validateRunResults(
    results.map((verdict) =>
      verdict.id === subject.id ? { ...needs, action: { kind: 'unknown', command: 'npm test' } } : verdict
    )
  );
  assert.ok(hasFieldError(badKind, 'action.kind', subject.id));

  const emptyCommand = validateRunResults(
    results.map((verdict) =>
      verdict.id === subject.id ? { ...needs, action: { kind: 'tests', command: '' } } : verdict
    )
  );
  assert.ok(hasFieldError(emptyCommand, 'action.command', subject.id));

  const selfAttested = validVerdict(BY_ID.get(subject.id), 'self-attested');
  const missingQuestion = validateRunResults(
    results.map((verdict) => (verdict.id === subject.id ? omitFields(selfAttested, 'question') : verdict))
  );
  assert.ok(hasFieldError(missingQuestion, 'question', subject.id));

  const emptyQuestion = validateRunResults(
    results.map((verdict) => (verdict.id === subject.id ? { ...selfAttested, question: '' } : verdict))
  );
  assert.ok(hasFieldError(emptyQuestion, 'question', subject.id));

  const missingStatus = validateRunResults(
    replaceVerdict(results, subject.id, { live: { note: 'No status.' } })
  );
  assert.ok(hasFieldError(missingStatus, 'live.status', subject.id));

  const badStatus = validateRunResults(replaceVerdict(results, subject.id, { live: { status: 'maybe' } }));
  assert.ok(hasFieldError(badStatus, 'live.status', subject.id));

  const badTools = validateRunResults(
    replaceVerdict(results, subject.id, { live: { status: 'confirmed', tools: 'mcp' } })
  );
  assert.ok(hasFieldError(badTools, 'live.tools', subject.id));

  const badObservedAt = validateRunResults(
    replaceVerdict(results, subject.id, { live: { status: 'confirmed', observed_at: 5 } })
  );
  assert.ok(hasFieldError(badObservedAt, 'live.observed_at', subject.id));
});

test('checks and live notes have the same 200-character limit', () => {
  const facts = makeFacts();
  const results = validResults(facts);
  const subject = results[0];
  const item = BY_ID.get(subject.id);

  const longCheckNote = validateRunResults(
    results.map((verdict) =>
      verdict.id === subject.id
        ? validVerdict(item, 'pass', {
            checks: item.checks.map((check, index) =>
              index === 0 ? { result: 'pass', note: 'x'.repeat(201) } : { result: 'pass' }
            ),
          })
        : verdict
    )
  );
  assert.ok(hasFieldError(longCheckNote, 'checks[0].note', subject.id));

  const longLiveNote = validateRunResults(
    results.map((verdict) =>
      verdict.id === subject.id
        ? validVerdict(item, 'pass', { live: { status: 'not-checked', note: 'x'.repeat(201) } })
        : verdict
    )
  );
  assert.ok(hasFieldError(longLiveNote, 'live.note', subject.id));

  const atLimit = validateRunResults(
    results.map((verdict) =>
      verdict.id === subject.id
        ? validVerdict(item, 'pass', {
            checks: item.checks.map((check, index) =>
              index === 0 ? { result: 'pass', note: 'x'.repeat(200) } : { result: 'pass' }
            ),
            live: { status: 'not-checked', note: 'x'.repeat(200) },
          })
        : verdict
    )
  );
  assert.deepEqual(atLimit.errors, []);
});

test('an empty question is rejected whatever the outcome, as the schema says', () => {
  const facts = makeFacts();
  const results = validResults(facts);
  const subject = results[0];
  const item = BY_ID.get(subject.id);

  for (const outcome of ['pass', 'fail', 'needs-execution', 'self-attested']) {
    const base = validVerdict(item, outcome);
    const run = validateRunResults(
      results.map((verdict) => (verdict.id === subject.id ? { ...base, question: '' } : verdict))
    );
    assert.ok(hasFieldError(run, 'question', subject.id), `${outcome}: empty question`);
  }
});

test('action requires both kind and command whenever it is present', () => {
  const facts = makeFacts();
  const results = validResults(facts);
  const subject = results[0];
  const item = BY_ID.get(subject.id);

  for (const outcome of ['pass', 'fail', 'self-attested', 'needs-execution']) {
    const base = validVerdict(item, outcome);
    const missingKind = validateRunResults(
      results.map((verdict) =>
        verdict.id === subject.id ? { ...base, action: { command: 'npm test' } } : verdict
      )
    );
    assert.ok(hasFieldError(missingKind, 'action.kind', subject.id), `${outcome}: kind`);

    const missingCommand = validateRunResults(
      results.map((verdict) => (verdict.id === subject.id ? { ...base, action: { kind: 'tests' } } : verdict))
    );
    assert.ok(hasFieldError(missingCommand, 'action.command', subject.id), `${outcome}: command`);

    const validAction = validateRunResults(
      results.map((verdict) =>
        verdict.id === subject.id ? { ...base, action: { kind: 'tests', command: 'npm test' } } : verdict
      )
    );
    assert.equal(
      validAction.errors.some((error) => error.id === subject.id && error.field.startsWith('action')),
      false,
      `${outcome}: valid action`
    );
  }
});

test('unknown extra verdict fields pass through without an error', () => {
  const facts = makeFacts();
  const results = validResults(facts);
  const subject = results[0];
  const withExtra = replaceVerdict(results, subject.id, {
    extra: { note: 'not part of the schema' },
    another_extra: 42,
  });
  assert.deepEqual(validateRunResults(withExtra).errors, []);
  assert.equal(scoreRun(withExtra, facts).status, 'fully-verified');
});

test('secret-shaped text is named by kind and never echoed in the error', () => {
  const facts = makeFacts();
  const results = validResults(facts);
  const subject = results[0];
  const item = BY_ID.get(subject.id);
  const secrets = [
    ['-----BEGIN RSA PRIVATE KEY-----', 'private key'],
    [`AKIA${'A'.repeat(16)}`, 'AWS access key'],
    [`ghp_${'a'.repeat(36)}`, 'GitHub token'],
    [`npm_${'a'.repeat(36)}`, 'npm token'],
    [`xoxb-${'1'.repeat(20)}`, 'Slack token'],
    [`eyJ${'a'.repeat(10)}.${'b'.repeat(10)}.${'c'.repeat(10)}`, 'JSON Web Token'],
  ];

  for (const [secret, kind] of secrets) {
    const result = validateRunResults(
      replaceVerdict(results, subject.id, { summary: `A ${secret} appears here.` })
    );
    const error = result.errors.find((entry) => entry.field === 'summary' && entry.id === subject.id);
    assert.ok(error, kind);
    assert.ok(error.message.includes(kind), error.message);
    assert.equal(error.message.includes(secret), false);
  }

  const github = `ghp_${'b'.repeat(36)}`;
  const fields = [
    {
      field: 'evidence[0].note',
      verdict: validVerdict(item, 'pass', {
        evidence: [{ path: 'package.json', note: `Evidence ${github}` }],
      }),
    },
    {
      field: 'checks[0].note',
      verdict: validVerdict(item, 'pass', {
        checks: item.checks.map((check, index) =>
          index === 0 ? { result: 'pass', note: `Check ${github}` } : { result: 'pass' }
        ),
      }),
    },
    {
      field: 'question',
      verdict: validVerdict(item, 'self-attested', { question: `Does ${github} count?` }),
    },
    {
      field: 'action.command',
      verdict: validVerdict(item, 'needs-execution', {
        action: { kind: 'tests', command: `echo ${github}` },
      }),
    },
    {
      field: 'live.note',
      verdict: validVerdict(item, 'pass', {
        live: { status: 'confirmed', note: `Observed ${github}` },
      }),
    },
    {
      field: 'equivalent.used',
      verdict: validVerdict(item, 'pass', {
        equivalent: { named: 'no-sync', used: `Biome ${github}`, misses: 'nothing' },
      }),
    },
    {
      field: 'outcome',
      verdict: { ...validVerdict(item, 'pass'), outcome: github },
    },
    {
      field: 'live.status',
      verdict: validVerdict(item, 'pass', { live: { status: github } }),
    },
    {
      field: 'confidence',
      verdict: { ...validVerdict(item, 'pass'), confidence: [github] },
    },
    {
      field: 'checks[0].result',
      verdict: validVerdict(item, 'pass', {
        checks: item.checks.map((check, index) =>
          index === 0 ? { result: { value: github } } : { result: 'pass' }
        ),
      }),
    },
  ];

  for (const { field, verdict } of fields) {
    const result = validateRunResults(
      results.map((entry) => (entry.id === subject.id ? verdict : entry))
    );
    const error = result.errors.find((entry) => entry.field === field && entry.id === subject.id);
    assert.ok(error, field);
    assert.ok(error.message.includes('GitHub token'), error.message);
    assert.equal(error.message.includes(github), false);
  }

  // Ids and keys no checklist knows: neither the message nor the error's id repeats them.
  const echoes = (errors) => errors.some((entry) => JSON.stringify(entry).includes(github));
  for (const id of [`item.${github}`, { value: github }]) {
    const unknown = validateRunResults(results.concat([validVerdict(item, 'pass', { id, summary: 7 })]));
    const idMessage = typeof id === 'string' ? 'GitHub token' : 'non-empty string';
    assert.ok(unknown.errors.some((entry) => entry.field === 'id' && entry.message.includes(idMessage)));
    assert.ok(unknown.errors.some((entry) => entry.field === 'summary' && entry.id.includes('GitHub token')));
    assert.equal(echoes(unknown.errors), false);
  }

  const unknownKey = validateFacts(doc, VERSION, makeFacts({ [github]: answer('yes') }), renames);
  const keyError = unknownKey.errors.find((entry) => entry.field === 'answers');
  assert.ok(keyError);
  assert.ok(keyError.message.includes('GitHub token'), keyError.message);
  assert.ok(keyError.id.includes('GitHub token'), keyError.id);
  assert.equal(echoes(unknownKey.errors), false);
});

test('equivalent is an object of short strings', () => {
  const facts = makeFacts();
  const results = validResults(facts);
  const subject = results[0];
  const item = BY_ID.get(subject.id);
  const check = (equivalent) =>
    validateRunResults(replaceVerdict(results, subject.id, validVerdict(item, 'pass', { equivalent })))
      .errors.filter((entry) => entry.id === subject.id)
      .map((entry) => entry.field);

  assert.deepEqual(check({ named: 'no-sync', used: 'a Biome rule', misses: 'nothing' }), []);
  assert.deepEqual(check('a Biome rule'), ['equivalent']);
  assert.deepEqual(check({ named: 7 }), ['equivalent.named']);
  assert.deepEqual(check({ misses: 'x'.repeat(201) }), ['equivalent.misses']);
});

test('a rejected value is cut to 60 characters in the error', () => {
  const facts = makeFacts();
  const results = validResults(facts);
  const subject = results[0];
  const item = BY_ID.get(subject.id);
  const long = 'x'.repeat(500);
  const result = validateRunResults(
    replaceVerdict(results, subject.id, { ...validVerdict(item, 'pass'), confidence: long })
  );
  const error = result.errors.find((entry) => entry.field === 'confidence' && entry.id === subject.id);
  assert.ok(error);
  assert.equal(error.message.includes(long), false);
  assert.match(error.message, /got "x+\.\.\.$/);
});

test('a tier percentage floors, so one failing hardening item is 99 not 100', () => {
  const specs = Array.from({ length: 259 }, (_, index) => ({
    id: `tiny.hardening-${index}`,
    priority: 'hardening',
  }));
  const synthetic = syntheticDoc(specs);
  const outcomes = Object.fromEntries(specs.map((spec, index) => [spec.id, index === 0 ? 'fail' : 'pass']));
  const result = score(
    synthetic,
    VERSION,
    { checklist_version: VERSION },
    syntheticResults(synthetic, outcomes),
    renames
  );
  const staticTier = result.scores.find((tier) => tier.name === 'static');
  // 258 of 259 hardening points is 99.6%, which Math.round would show as 100.
  assert.equal(staticTier.scored, 259);
  assert.equal(staticTier.passed, 258);
  assert.equal(staticTier.percent, 99);
  assert.equal(result.status, 'passing-gaps-remain');
});

test('the 49% cap uses hand-computed priority weights', () => {
  const synthetic = syntheticDoc([
    { id: 'tiny.critical-pass', priority: 'critical' },
    { id: 'tiny.important-pass', priority: 'important' },
    { id: 'tiny.hardening-pass', priority: 'hardening' },
    { id: 'tiny.critical-fail', priority: 'critical' },
  ]);
  const facts = { checklist_version: VERSION };
  const capped = score(
    synthetic,
    VERSION,
    facts,
    syntheticResults(synthetic, {
      'tiny.critical-pass': 'pass',
      'tiny.important-pass': 'pass',
      'tiny.hardening-pass': 'pass',
      'tiny.critical-fail': 'fail',
    }),
    renames
  );
  const cappedStatic = capped.scores.find((tier) => tier.name === 'static');
  // 5 + 2 + 1 = 8 of 5 + 2 + 1 + 5 = 13 weighted points, or 61.5%, capped at 49%.
  assert.equal(cappedStatic.scored, 4);
  assert.equal(cappedStatic.passed, 3);
  assert.equal(cappedStatic.percent, 49);
  assert.equal(cappedStatic.cap, 49);
  assert.deepEqual(capped.critical_gaps, [{ id: 'tiny.critical-fail', outcome: 'fail' }]);
  assert.equal(capped.status, 'critical-gaps-present');

  // Replace the critical fail with an important one: 8 of 10 weighted points, no critical fail.
  const uncappedDoc = syntheticDoc([
    { id: 'tiny.critical-pass', priority: 'critical' },
    { id: 'tiny.important-pass', priority: 'important' },
    { id: 'tiny.hardening-pass', priority: 'hardening' },
    { id: 'tiny.important-fail', priority: 'important' },
  ]);
  const uncappedStatic = score(
    uncappedDoc,
    VERSION,
    facts,
    syntheticResults(uncappedDoc, {
      'tiny.critical-pass': 'pass',
      'tiny.important-pass': 'pass',
      'tiny.hardening-pass': 'pass',
      'tiny.important-fail': 'fail',
    }),
    renames
  ).scores.find((tier) => tier.name === 'static');
  assert.equal(uncappedStatic.percent, 80);
  assert.equal(uncappedStatic.cap, null);

  // A critical fail whose weighted rate is already below 49 is not reported as capped.
  const lowDoc = syntheticDoc([
    { id: 'tiny.critical-fail', priority: 'critical' },
    { id: 'tiny.hardening-pass', priority: 'hardening' },
  ]);
  const lowStatic = score(
    lowDoc,
    VERSION,
    facts,
    syntheticResults(lowDoc, { 'tiny.critical-fail': 'fail', 'tiny.hardening-pass': 'pass' }),
    renames
  ).scores.find((tier) => tier.name === 'static');
  // 1 of 6 weighted points is 16.6%, floored to 16.
  assert.equal(lowStatic.percent, 16);
  assert.equal(lowStatic.cap, null);
});

test('a partial earns half its weight and is counted apart from the passes', () => {
  const synthetic = syntheticDoc([
    { id: 'tiny.critical-pass', priority: 'critical' },
    { id: 'tiny.important-partial', priority: 'important' },
    { id: 'tiny.hardening-partial', priority: 'hardening' },
    { id: 'tiny.important-fail', priority: 'important' },
  ]);
  const result = score(
    synthetic,
    VERSION,
    { checklist_version: VERSION },
    syntheticResults(synthetic, {
      'tiny.critical-pass': 'pass',
      'tiny.important-partial': 'partial',
      'tiny.hardening-partial': 'partial',
      'tiny.important-fail': 'fail',
    }),
    renames
  );
  const staticTier = result.scores.find((tier) => tier.name === 'static');
  // 5 + 2/2 + 1/2 = 6.5 of 5 + 2 + 1 + 2 = 10 weighted points is 65%.
  assert.equal(staticTier.percent, 65);
  assert.equal(staticTier.scored, 4);
  assert.equal(staticTier.passed, 1);
  assert.equal(staticTier.partial, 2);
  assert.equal(staticTier.cap, null);
  assert.equal(result.counts.pass, 1);
  assert.equal(result.counts.partial, 2);
  assert.equal(result.counts.fail, 1);
  assert.equal(result.status, 'passing-gaps-remain');

  // A single partial is never 100%, and it keeps a run from being fully verified.
  const onePartialDoc = syntheticDoc([
    { id: 'tiny.critical-pass', priority: 'critical' },
    { id: 'tiny.hardening-partial', priority: 'hardening' },
  ]);
  const onePartial = score(
    onePartialDoc,
    VERSION,
    { checklist_version: VERSION },
    syntheticResults(onePartialDoc, { 'tiny.critical-pass': 'pass', 'tiny.hardening-partial': 'partial' }),
    renames
  );
  // 5.5 of 6 weighted points is 91.6%, floored to 91.
  assert.equal(onePartial.scores[1].percent, 91);
  assert.equal(onePartial.status, 'passing-gaps-remain');
});

test('a critical partial is listed in critical_partial, not as a critical gap, and does not cap its tier', () => {
  const synthetic = syntheticDoc([
    { id: 'tiny.critical-partial-one', priority: 'critical' },
    { id: 'tiny.important-pass', priority: 'important' },
    { id: 'tiny.critical-partial-two', priority: 'critical' },
    { id: 'tiny.important-partial', priority: 'important' },
    { id: 'tiny.critical-partial-live-confirmed', priority: 'critical' },
    { id: 'tiny.critical-partial-live-no-signal', priority: 'critical' },
  ]);
  const facts = { checklist_version: VERSION };
  const outcomes = {
    'tiny.critical-partial-one': 'partial',
    'tiny.important-pass': 'pass',
    'tiny.critical-partial-two': 'partial',
    'tiny.important-partial': 'partial',
    'tiny.critical-partial-live-confirmed': 'partial',
    'tiny.critical-partial-live-no-signal': 'partial',
  };
  const result = score(
    synthetic,
    VERSION,
    facts,
    syntheticResults(synthetic, outcomes, {
      'tiny.critical-partial-live-confirmed': { live: { status: 'confirmed' } },
      'tiny.critical-partial-live-no-signal': { live: { status: 'no-signal' } },
    }),
    renames
  );

  // The live status still decides an item when it is confirmed or no-signal, as before.
  assert.deepEqual(result.critical_partial, [{ id: 'tiny.critical-partial-one' }, { id: 'tiny.critical-partial-two' }]);
  assert.deepEqual(result.critical_gaps, [
    { id: 'tiny.critical-partial-live-no-signal', outcome: 'fail', live: 'no-signal' },
  ]);
  const [live, staticTier] = result.scores;
  assert.equal(live.scored, 2);
  assert.equal(live.passed, 1);
  assert.equal(live.partial, 0);
  // 2.5 + 2 + 2.5 + 1 = 8 of 5 + 2 + 5 + 2 = 14 weighted points is 57.1%: no fail, so no 49% cap.
  assert.equal(staticTier.percent, 57);
  assert.equal(staticTier.cap, null);
  assert.equal(staticTier.passed, 1);
  assert.equal(staticTier.partial, 3);
  assert.equal(result.counts.partial, 5);
  assert.equal(result.status, 'critical-gaps-present');

  // Without the no-signal item, critical partials alone leave gaps but no critical gap.
  const withoutGapDoc = syntheticDoc([
    { id: 'tiny.critical-partial-one', priority: 'critical' },
    { id: 'tiny.important-pass', priority: 'important' },
  ]);
  const withoutGap = score(
    withoutGapDoc,
    VERSION,
    facts,
    syntheticResults(withoutGapDoc, { 'tiny.critical-partial-one': 'partial', 'tiny.important-pass': 'pass' }),
    renames
  );
  assert.deepEqual(withoutGap.critical_gaps, []);
  assert.deepEqual(withoutGap.critical_partial, [{ id: 'tiny.critical-partial-one' }]);
  assert.equal(withoutGap.status, 'passing-gaps-remain');

  // The same item as a fail is a critical gap and caps the tier, as in model 1.
  const asFail = score(
    withoutGapDoc,
    VERSION,
    facts,
    syntheticResults(withoutGapDoc, { 'tiny.critical-partial-one': 'fail', 'tiny.important-pass': 'pass' }),
    renames
  );
  assert.deepEqual(asFail.critical_gaps, [{ id: 'tiny.critical-partial-one', outcome: 'fail' }]);
  assert.deepEqual(asFail.critical_partial, []);
  assert.equal(asFail.status, 'critical-gaps-present');
});

test('a fail backed only by partial and pass checks scores 0 and caps its tier when critical', () => {
  const facts = { checklist_version: VERSION };
  // Two checks each, so the fail can have a partial check beside a pass and no fail check.
  const twoChecks = (synthetic) => {
    for (const item of synthetic.sections[0].items) item.checks.push({ check: 'Second check', pass_if: 'It passes.' });
    return synthetic;
  };
  const partialChecks = { checks: [{ result: 'partial' }, { result: 'pass' }] };

  const criticalDoc = twoChecks(
    syntheticDoc([
      { id: 'tiny.critical-pass', priority: 'critical' },
      { id: 'tiny.important-pass', priority: 'important' },
      { id: 'tiny.hardening-pass', priority: 'hardening' },
      { id: 'tiny.critical-fail', priority: 'critical' },
    ])
  );
  const critical = score(
    criticalDoc,
    VERSION,
    facts,
    syntheticResults(
      criticalDoc,
      {
        'tiny.critical-pass': 'pass',
        'tiny.important-pass': 'pass',
        'tiny.hardening-pass': 'pass',
        'tiny.critical-fail': 'fail',
      },
      { 'tiny.critical-fail': partialChecks }
    ),
    renames
  );
  const criticalStatic = critical.scores.find((tier) => tier.name === 'static');
  // 8 of 13 weighted points is 61.5%, capped at 49%: the partial check doesn't soften the fail.
  assert.equal(criticalStatic.passed, 3);
  assert.equal(criticalStatic.partial, 0);
  assert.equal(criticalStatic.percent, 49);
  assert.equal(criticalStatic.cap, 49);
  assert.deepEqual(critical.critical_gaps, [{ id: 'tiny.critical-fail', outcome: 'fail' }]);
  assert.deepEqual(critical.critical_partial, []);
  assert.equal(critical.counts.fail, 1);
  assert.equal(critical.status, 'critical-gaps-present');

  // As an important item the same fail earns nothing: 8 of 10 is 80%, where half credit would be 90%.
  const importantDoc = twoChecks(
    syntheticDoc([
      { id: 'tiny.critical-pass', priority: 'critical' },
      { id: 'tiny.important-pass', priority: 'important' },
      { id: 'tiny.hardening-pass', priority: 'hardening' },
      { id: 'tiny.important-fail', priority: 'important' },
    ])
  );
  const importantStatic = score(
    importantDoc,
    VERSION,
    facts,
    syntheticResults(
      importantDoc,
      {
        'tiny.critical-pass': 'pass',
        'tiny.important-pass': 'pass',
        'tiny.hardening-pass': 'pass',
        'tiny.important-fail': 'fail',
      },
      { 'tiny.important-fail': partialChecks }
    ),
    renames
  ).scores.find((tier) => tier.name === 'static');
  assert.equal(importantStatic.percent, 80);
  assert.equal(importantStatic.partial, 0);
  assert.equal(importantStatic.cap, null);
});

test('a run without a partial scores exactly as scoring model 1 did', () => {
  // The output of scoring model 1 (sourcerer before #11) for this run, verbatim.
  const MODEL_1 = {
    checklist_version: VERSION,
    scoring_model: '1',
    status: 'critical-gaps-present',
    scores: [
      { name: 'live', label: 'Live', percent: 28, passed: 1, scored: 2, cap: null, notes: [] },
      {
        name: 'static',
        label: 'Static',
        percent: 49,
        passed: 2,
        scored: 3,
        cap: 49,
        notes: ['2 need execution, 1 of them critical'],
      },
      {
        name: 'self-attested',
        label: 'Self-attested',
        percent: null,
        passed: 0,
        scored: 0,
        cap: null,
        notes: ["1 need the team's confirmation"],
      },
    ],
    critical_gaps: [
      { id: 'tiny.critical-fail', outcome: 'fail' },
      { id: 'tiny.critical-live-no-signal', outcome: 'fail', live: 'no-signal' },
    ],
    critical_needs_execution: [{ id: 'tiny.critical-needs' }],
    counts: { pass: 4, fail: 1, 'needs-execution': 2, 'self-attested': 1, 'not-applicable': 1 },
    ignored: [{ id: 'tiny.hardening-excluded', reason: 'excluded by applies_if:tiny.hardening-excluded = no' }],
  };
  const synthetic = syntheticDoc([
    { id: 'tiny.critical-pass', priority: 'critical' },
    { id: 'tiny.critical-fail', priority: 'critical' },
    { id: 'tiny.important-pass', priority: 'important' },
    { id: 'tiny.important-needs', priority: 'important' },
    { id: 'tiny.critical-needs', priority: 'critical' },
    { id: 'tiny.hardening-self', priority: 'hardening' },
    { id: 'tiny.important-live', priority: 'important' },
    { id: 'tiny.critical-live-no-signal', priority: 'critical' },
    { id: 'tiny.hardening-excluded', priority: 'hardening', applies_if: 'condition' },
  ]);
  const facts = makeFacts({ 'applies_if:tiny.hardening-excluded': answer('no') });
  const result = score(
    synthetic,
    VERSION,
    facts,
    syntheticResults(
      synthetic,
      {
        'tiny.critical-pass': 'pass',
        'tiny.critical-fail': 'fail',
        'tiny.important-pass': 'pass',
        'tiny.important-needs': 'needs-execution',
        'tiny.critical-needs': 'needs-execution',
        'tiny.hardening-self': 'self-attested',
        'tiny.important-live': 'pass',
        'tiny.critical-live-no-signal': 'pass',
        'tiny.hardening-excluded': 'pass',
      },
      {
        'tiny.important-live': { live: { status: 'confirmed' } },
        'tiny.critical-live-no-signal': { live: { status: 'no-signal' } },
      }
    ),
    renames
  );

  // Model 2 adds only a zero partial count per tier and in counts, and an empty critical_partial.
  assert.equal(result.scoring_model, '2');
  assert.deepEqual(result.critical_partial, []);
  assert.equal(result.counts.partial, 0);
  assert.deepEqual(result.scores.map((tier) => tier.partial), [0, 0, 0]);
  const asModel1 = {
    ...omitFields(result, 'critical_partial'),
    scoring_model: '1',
    scores: result.scores.map((tier) => omitFields(tier, 'partial')),
    counts: omitFields(result.counts, 'partial'),
  };
  assert.deepEqual(asModel1, MODEL_1);
});

test('critical needs-execution items are listed in document order unless a live result decides them', () => {
  const synthetic = syntheticDoc([
    { id: 'tiny.critical-one', priority: 'critical' },
    { id: 'tiny.important', priority: 'important' },
    { id: 'tiny.critical-two', priority: 'critical' },
    { id: 'tiny.critical-live-confirmed', priority: 'critical' },
    { id: 'tiny.critical-live-not-connected', priority: 'critical' },
  ]);
  const facts = { checklist_version: VERSION };
  const outcomes = Object.fromEntries(allItems(synthetic).map((item) => [item.id, 'needs-execution']));
  const result = score(
    synthetic,
    VERSION,
    facts,
    syntheticResults(synthetic, outcomes, {
      'tiny.critical-live-confirmed': { live: { status: 'confirmed' } },
      'tiny.critical-live-not-connected': { live: { status: 'not-connected' } },
    }),
    renames
  );

  assert.deepEqual(result.critical_needs_execution, [
    { id: 'tiny.critical-one' },
    { id: 'tiny.critical-two' },
    { id: 'tiny.critical-live-not-connected' },
  ]);
  assert.deepEqual(result.critical_gaps, []);
  assert.equal(result.status, 'passing-gaps-remain');
});

test('empty tiers report a null percentage and the notes that explain them', () => {
  const synthetic = syntheticDoc([
    { id: 'tiny.critical-one', priority: 'critical' },
    { id: 'tiny.critical-two', priority: 'critical' },
  ]);
  const facts = { checklist_version: VERSION };
  const needs = score(
    synthetic,
    VERSION,
    facts,
    syntheticResults(synthetic, {
      'tiny.critical-one': 'needs-execution',
      'tiny.critical-two': 'needs-execution',
    }),
    renames
  );
  const [live, staticTier, selfAttested] = needs.scores;
  assert.equal(live.percent, null);
  assert.equal(live.scored, 0);
  assert.deepEqual(live.notes, ['not scored this run: no live results']);
  assert.equal(staticTier.percent, null);
  assert.equal(staticTier.scored, 0);
  assert.deepEqual(staticTier.notes, ['2 need execution, 2 of them critical']);
  assert.equal(selfAttested.percent, null);
  assert.equal(selfAttested.scored, 0);
  assert.equal(needs.status, 'not-scored');
  assert.deepEqual(needs.critical_gaps, []);
  assert.deepEqual(needs.critical_needs_execution, [
    { id: 'tiny.critical-one' },
    { id: 'tiny.critical-two' },
  ]);

  const self = score(
    synthetic,
    VERSION,
    facts,
    syntheticResults(synthetic, {
      'tiny.critical-one': 'self-attested',
      'tiny.critical-two': 'pass',
    }),
    renames
  );
  assert.equal(self.scores[2].percent, null);
  assert.equal(self.scores[2].scored, 0);
  assert.deepEqual(self.scores[2].notes, ["1 need the team's confirmation"]);
  assert.equal(self.status, 'passing-gaps-remain');
});

test('live confirmed and no-signal results move items into the live tier', () => {
  const synthetic = syntheticDoc([
    { id: 'tiny.critical-live-pass', priority: 'critical' },
    { id: 'tiny.critical-live-fail', priority: 'critical' },
    { id: 'tiny.static-pass', priority: 'important' },
  ]);
  const facts = { checklist_version: VERSION };
  const result = score(
    synthetic,
    VERSION,
    facts,
    syntheticResults(
      synthetic,
      {
        'tiny.critical-live-pass': 'pass',
        'tiny.critical-live-fail': 'pass',
        'tiny.static-pass': 'pass',
      },
      {
        'tiny.critical-live-pass': { live: { status: 'confirmed' } },
        'tiny.critical-live-fail': { live: { status: 'no-signal' } },
      }
    ),
    renames
  );

  const [live, staticTier] = result.scores;
  assert.equal(live.scored, 2);
  assert.equal(live.passed, 1);
  // 5 of 10 weighted live points is 50%, so the critical no-signal caps it at 49%.
  assert.equal(live.percent, 49);
  assert.equal(live.cap, 49);
  assert.equal(staticTier.scored, 1);
  assert.equal(staticTier.passed, 1);
  assert.equal(staticTier.percent, 100);
  assert.deepEqual(result.critical_gaps, [
    { id: 'tiny.critical-live-fail', outcome: 'fail', live: 'no-signal' },
  ]);
  assert.deepEqual(result.counts, {
    pass: 3,
    partial: 0,
    fail: 0,
    'needs-execution': 0,
    'self-attested': 0,
    'not-applicable': 0,
  });
  assert.equal(result.status, 'critical-gaps-present');

  // A backend that is merely not connected is not a live result; the static outcome still scores.
  const notConnected = score(
    synthetic,
    VERSION,
    facts,
    syntheticResults(
      synthetic,
      {
        'tiny.critical-live-pass': 'pass',
        'tiny.critical-live-fail': 'pass',
        'tiny.static-pass': 'pass',
      },
      {
        'tiny.critical-live-pass': { live: { status: 'not-connected' } },
        'tiny.critical-live-fail': { live: { status: 'not-checked' } },
      }
    ),
    renames
  );
  assert.equal(notConnected.scores[0].scored, 0);
  assert.equal(notConnected.scores[1].scored, 3);
  assert.equal(notConnected.status, 'fully-verified');
});

test('status is derived from critical gaps and the remaining outcome kinds', () => {
  const synthetic = syntheticDoc([
    { id: 'tiny.critical', priority: 'critical' },
    { id: 'tiny.important', priority: 'important' },
  ]);
  const facts = { checklist_version: VERSION };
  const cases = [
    {
      name: 'all pass',
      outcomes: { 'tiny.critical': 'pass', 'tiny.important': 'pass' },
      status: 'fully-verified',
    },
    {
      name: 'non-critical fail',
      outcomes: { 'tiny.critical': 'pass', 'tiny.important': 'fail' },
      status: 'passing-gaps-remain',
    },
    {
      name: 'critical fail',
      outcomes: { 'tiny.critical': 'fail', 'tiny.important': 'pass' },
      status: 'critical-gaps-present',
    },
    {
      name: 'needs execution',
      outcomes: { 'tiny.critical': 'pass', 'tiny.important': 'needs-execution' },
      status: 'passing-gaps-remain',
    },
    {
      name: 'self attested',
      outcomes: { 'tiny.critical': 'pass', 'tiny.important': 'self-attested' },
      status: 'passing-gaps-remain',
    },
  ];

  for (const testCase of cases) {
    const result = score(synthetic, VERSION, facts, syntheticResults(synthetic, testCase.outcomes), renames);
    assert.equal(result.status, testCase.status, testCase.name);
  }

  const liveNoSignal = score(
    synthetic,
    VERSION,
    facts,
    syntheticResults(
      synthetic,
      { 'tiny.critical': 'pass', 'tiny.important': 'pass' },
      { 'tiny.important': { live: { status: 'no-signal' } } }
    ),
    renames
  );
  assert.equal(liveNoSignal.status, 'passing-gaps-remain');

  // A confirmed live result resolves the item to the live tier, so its submitted
  // needs-execution outcome no longer makes the run "gaps remain".
  const liveOverrides = score(
    synthetic,
    VERSION,
    facts,
    syntheticResults(
      synthetic,
      { 'tiny.critical': 'pass', 'tiny.important': 'needs-execution' },
      { 'tiny.important': { live: { status: 'confirmed' } } }
    ),
    renames
  );
  assert.equal(liveOverrides.status, 'fully-verified');
  assert.equal(liveOverrides.scores[0].scored, 1);
  assert.equal(liveOverrides.counts['needs-execution'], 1);
});

test('a run that scores nothing is not-scored', () => {
  const excludedDoc = syntheticDoc([
    { id: 'tiny.critical-a', priority: 'critical', applies_if: 'condition a' },
    { id: 'tiny.important-b', priority: 'important', applies_if: 'condition b' },
  ]);
  const excludedFacts = {
    checklist_version: VERSION,
    answers: {
      'applies_if:tiny.critical-a': answer('no'),
      'applies_if:tiny.important-b': answer('no'),
    },
  };
  const excluded = score(
    excludedDoc,
    VERSION,
    excludedFacts,
    syntheticResults(excludedDoc, { 'tiny.critical-a': 'pass', 'tiny.important-b': 'pass' }),
    renames
  );
  assert.equal(excluded.status, 'not-scored');
  assert.equal(excluded.scores.every((tier) => tier.scored === 0), true);
  assert.deepEqual(excluded.critical_needs_execution, []);

  const needsDoc = syntheticDoc([
    { id: 'tiny.critical-one', priority: 'critical' },
    { id: 'tiny.important-two', priority: 'important' },
  ]);
  const needs = score(
    needsDoc,
    VERSION,
    { checklist_version: VERSION },
    syntheticResults(needsDoc, {
      'tiny.critical-one': 'needs-execution',
      'tiny.important-two': 'needs-execution',
    }),
    renames
  );
  assert.equal(needs.status, 'not-scored');
  assert.equal(needs.scores.every((tier) => tier.scored === 0), true);

  const selfDoc = syntheticDoc([
    { id: 'tiny.critical-one', priority: 'critical' },
    { id: 'tiny.important-two', priority: 'important' },
  ]);
  const self = score(
    selfDoc,
    VERSION,
    { checklist_version: VERSION },
    syntheticResults(selfDoc, {
      'tiny.critical-one': 'self-attested',
      'tiny.important-two': 'self-attested',
    }),
    renames
  );
  assert.equal(self.status, 'not-scored');
});

test('changed resolves renames and reports added, removed and changed ids', () => {
  const [from, to] = Object.entries(renames.renames[0].map)[0];
  const target = BY_ID.get(to);
  assert.ok(target, `rename target ${to} should exist`);
  const changedItem = ALL.find((item) => item.id !== to && item.id !== from);
  const omittedItem = ALL.find((item) => item.id !== to && item.id !== from && item.id !== changedItem.id);
  assert.ok(changedItem && omittedItem);

  const runItems = ALL.filter((item) => item.id !== omittedItem.id).map((item) => ({
    id: item.id,
    hash: itemHash(item),
  }));
  const renamedIndex = runItems.findIndex((entry) => entry.id === to);
  runItems[renamedIndex] = { id: from, hash: itemHash(target) };
  const changedIndex = runItems.findIndex((entry) => entry.id === changedItem.id);
  runItems[changedIndex] = { ...runItems[changedIndex], hash: 'sha256:stale' };
  runItems.push({ id: 'not.a.current-item', hash: 'sha256:gone' });

  const result = changed(
    doc,
    VERSION,
    { checklist_version: VERSION, items: runItems, ignored_extra: true },
    renames
  );
  assert.deepEqual(result, {
    checklist_version: VERSION,
    added: [omittedItem.id],
    removed: ['not.a.current-item'],
    changed: [changedItem.id],
    renamed: { [from]: to },
  });

  const unchanged = changed(
    doc,
    VERSION,
    { checklist_version: VERSION, items: ALL.map((item) => ({ id: item.id, hash: itemHash(item) })) },
    renames
  );
  assert.deepEqual(unchanged, {
    checklist_version: VERSION,
    added: [],
    removed: [],
    changed: [],
    renamed: {},
  });
});

test('changed rejects a malformed run with INVALID_RUN errors', () => {
  const cases = [
    { run: null, field: 'run' },
    { run: { checklist_version: VERSION }, field: 'items' },
    { run: { items: 'not a list' }, field: 'items' },
    { run: { items: [{ id: 1, hash: 'sha256:x' }] }, field: 'items[0].id' },
    { run: { items: [{ id: 'a.b', hash: 1 }] }, field: 'items[0].hash' },
    { run: { items: [null] }, field: 'items[0]' },
  ];
  for (const testCase of cases) {
    assert.throws(
      () => changed(doc, VERSION, testCase.run, renames),
      (error) =>
        error instanceof ChecklistValidationError &&
        error.code === 'INVALID_RUN' &&
        error.errors.some((entry) => entry.field === testCase.field)
    );
  }
});

test('CLI maps score and changed errors to their codes and exit statuses', async () => {
  const dir = tmpDir('score-changed-errors');
  const factsPath = path.join(dir, 'facts.json');
  fs.writeFileSync(factsPath, JSON.stringify(makeFacts()));
  const results = validResults();
  const resultsPath = path.join(dir, 'results.json');
  fs.writeFileSync(resultsPath, JSON.stringify({ verdicts: results }));
  const badJson = path.join(dir, 'bad.json');
  fs.writeFileSync(badJson, '{');
  const noVerdicts = path.join(dir, 'no-verdicts.json');
  fs.writeFileSync(noVerdicts, JSON.stringify({ group: 'missing verdicts' }));
  const duplicate = path.join(dir, 'duplicate.json');
  fs.writeFileSync(duplicate, JSON.stringify({ verdicts: results.concat([results[0]]) }));
  const badRun = path.join(dir, 'bad-run.json');
  fs.writeFileSync(badRun, '{');
  const noItems = path.join(dir, 'no-items.json');
  fs.writeFileSync(noItems, JSON.stringify({ checklist_version: VERSION }));
  const badEntry = path.join(dir, 'bad-entry.json');
  fs.writeFileSync(badEntry, JSON.stringify({ items: [{ id: 1, hash: 2 }] }));
  const missing = path.join(dir, 'missing.json');

  const cases = [
    { args: ['score'], code: 2, error: 'USAGE' },
    { args: ['score', '--facts', factsPath], code: 2, error: 'USAGE' },
    { args: ['score', '--facts', missing, '--results', resultsPath], code: 2, error: 'FILE_NOT_FOUND' },
    { args: ['score', '--facts', factsPath, '--results', missing], code: 2, error: 'FILE_NOT_FOUND' },
    { args: ['score', '--facts', factsPath, '--results', badJson], code: 1, error: 'INVALID_RESULTS' },
    { args: ['score', '--facts', factsPath, '--results', noVerdicts], code: 1, error: 'INVALID_RESULTS' },
    { args: ['score', '--facts', factsPath, '--results', duplicate], code: 1, error: 'INVALID_RESULTS' },
    { args: ['changed'], code: 2, error: 'USAGE' },
    { args: ['changed', '--hashes', missing], code: 2, error: 'FILE_NOT_FOUND' },
    { args: ['changed', '--hashes', badRun], code: 1, error: 'INVALID_RUN' },
    { args: ['changed', '--hashes', noItems], code: 1, error: 'INVALID_RUN' },
    { args: ['changed', '--hashes', badEntry], code: 1, error: 'INVALID_RUN' },
  ];

  for (const testCase of cases) {
    const result = await runCli(testCase.args);
    assert.equal(result.code, testCase.code, `${testCase.error}: exit code`);
    assert.equal(result.stdout, '', `${testCase.error}: stdout`);
    const error = errorEnvelope(result.stderr);
    assert.equal(error.code, testCase.error);
    if (testCase.code === 1) {
      assert.ok(Array.isArray(error.errors) && error.errors.length > 0, `${testCase.error}: errors`);
      for (const entry of error.errors) assert.equal(typeof entry.field, 'string');
    } else {
      assert.equal(error.errors, undefined);
    }
  }

  const malformed = await runCli(['score', '--facts', factsPath, '--results', badJson]);
  assert.equal(errorEnvelope(malformed.stderr).errors[0].file, badJson);
  const duplicateRun = await runCli(['score', '--facts', factsPath, '--results', duplicate]);
  assert.ok(errorEnvelope(duplicateRun.stderr).errors.some((entry) => entry.message.includes('duplicate verdict')));
});

/** The first entry in id-renames.yaml, as [old id, current id]. */
function firstRename() {
  const [from, to] = Object.entries(renames.renames[0].map)[0];
  assert.ok(BY_ID.has(to), `rename target ${to} should be a current item`);
  return [from, to];
}

test('get prints several items in full, in the order asked for', async () => {
  const ids = [ALL[5].id, ALL[0].id, ALL[ALL.length - 1].id];
  const result = await runCli(['get', ...ids]);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stderr, '');
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.checklist_version, VERSION);
  assert.deepEqual(parsed.renamed, {});
  assert.deepEqual(
    parsed.items.map((item) => item.id),
    ids
  );
  // In full means every field applicable --fields can select, with the same values.
  const fields = Object.keys(parsed.items[0]);
  assert.ok(fields.includes('decision_record') && fields.includes('nsolid_live_verifiable'));
  const full = applicable(doc, VERSION, makeFacts(), { fields: fields.slice(1) }, renames).items;
  for (const item of parsed.items) {
    assert.deepEqual(item, full.find((entry) => entry.id === item.id));
    const source = BY_ID.get(item.id);
    assert.equal(item.section, source.section);
    assert.equal(item.rule, source.rule);
    assert.equal(item.description, source.description);
    assert.deepEqual(item.checks, source.checks);
    assert.deepEqual(item.nodesource, source.nodesource ?? null);
    assert.deepEqual(item.observe, source.observe ?? null);
    assert.equal(item.hash, itemHash(source));
  }
});

test('get resolves an old id through id-renames.yaml and names the current id', async () => {
  const [oldId, currentId] = firstRename();
  const result = await runCli(['get', oldId]);
  assert.equal(result.code, 0, result.stderr);
  const parsed = JSON.parse(result.stdout);
  assert.deepEqual(parsed.renamed, { [oldId]: currentId });
  assert.deepEqual(
    parsed.items.map((item) => item.id),
    [currentId]
  );

  // The old and the current id together name one item, so it is printed once.
  const both = getItems(doc, VERSION, [oldId, currentId, oldId], renames);
  assert.deepEqual(
    both.items.map((item) => item.id),
    [currentId]
  );
  assert.deepEqual(both.renamed, { [oldId]: currentId });
});

test('get with unknown ids is a usage error that names every one of them', async () => {
  const known = ALL[0].id;
  const result = await runCli(['get', known, 'not-a-section.not-an-item', 'also-missing']);
  assert.equal(result.code, 2);
  assert.equal(result.stdout, '');
  const error = errorEnvelope(result.stderr);
  assert.equal(error.code, 'USAGE');
  assert.match(error.message, /not-a-section\.not-an-item/);
  assert.match(error.message, /also-missing/);
  assert.ok(!error.message.includes(known));
  assert.equal(error.errors, undefined);

  // An unknown id goes through shown(), like every other rejected value.
  const secret = `ghp_${'a'.repeat(36)}`;
  const secretRun = await runCli(['get', secret]);
  assert.equal(secretRun.code, 2);
  assert.ok(!secretRun.stderr.includes(secret));

  const none = await runCli(['get']);
  assert.equal(none.code, 2);
  assert.equal(errorEnvelope(none.stderr).code, 'USAGE');

  assert.throws(() => getItems(doc, VERSION, [], renames), (error) => error instanceof ChecklistUsageError);
});

test('symptom with no query lists every symptom by id and title', async () => {
  const result = await runCli(['symptom']);
  assert.equal(result.code, 0, result.stderr);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.checklist_version, VERSION);
  assert.deepEqual(
    parsed.symptoms,
    troubleshooting.symptoms.map((symptom) => ({ id: symptom.id, title: symptom.title }))
  );
  assert.equal(parsed.query, undefined);
});

test('symptom matches a query against the aliases, ignoring case', async () => {
  const symptom = troubleshooting.symptoms.find((candidate) => (candidate.aliases || []).length > 0);
  const alias = symptom.aliases[0];
  assert.ok(!symptom.id.includes(alias.toLowerCase()) && !symptom.title.toLowerCase().includes(alias.toLowerCase()));
  const result = await runCli(['symptom', alias.toUpperCase()]);
  assert.equal(result.code, 0, result.stderr);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.query, alias.toUpperCase());
  const match = parsed.symptoms.find((entry) => entry.id === symptom.id);
  assert.ok(match, `${alias} should match ${symptom.id}`);
  assert.deepEqual(Object.keys(match), [
    'id',
    'title',
    'aliases',
    'how_to_know',
    'likely_causes',
    'next_steps',
    'nodesource',
    'checklist_items',
  ]);
  assert.deepEqual(match.how_to_know, symptom.how_to_know);
  assert.deepEqual(match.likely_causes, symptom.likely_causes);
  assert.deepEqual(match.next_steps, symptom.next_steps);
  assert.deepEqual(match.nodesource, symptom.nodesource ?? null);
  assert.deepEqual(
    match.checklist_items,
    symptom.checklist_items.map((id) => ({ id, title: BY_ID.get(id).title, priority: BY_ID.get(id).priority }))
  );

  // An unquoted multi-word query is the same query as the quoted one.
  const words = alias.split(' ');
  if (words.length > 1) {
    const split = await runCli(['symptom', ...words]);
    const quoted = findSymptoms(doc, VERSION, troubleshooting, alias, renames);
    assert.deepEqual(JSON.parse(split.stdout).symptoms, quoted.symptoms);
  }
});

test('symptom matches id and title, and an unmatched query is an empty list, not an error', async () => {
  const [first] = troubleshooting.symptoms;
  assert.ok(findSymptoms(doc, VERSION, troubleshooting, first.id, renames).symptoms.some((s) => s.id === first.id));
  assert.ok(
    findSymptoms(doc, VERSION, troubleshooting, first.title.toLowerCase(), renames).symptoms.some(
      (s) => s.id === first.id
    )
  );

  const none = await runCli(['symptom', 'no symptom is called this']);
  assert.equal(none.code, 0, none.stderr);
  assert.deepEqual(JSON.parse(none.stdout).symptoms, []);

  const blank = await runCli(['symptom', '   ']);
  assert.equal(blank.code, 2);
  assert.equal(errorEnvelope(blank.stderr).code, 'USAGE');
});

test("every symptom's checklist_items resolve to current checklist items", () => {
  assert.equal(troubleshooting.symptoms.length > 0, true);
  for (const symptom of troubleshooting.symptoms) {
    assert.ok(symptom.checklist_items.length > 0, `${symptom.id} cites no checklist items`);
    for (const id of symptom.checklist_items) {
      assert.ok(BY_ID.has(id), `${symptom.id} cites ${id}, which is not a current item id`);
    }
    const [match] = findSymptoms(doc, VERSION, troubleshooting, symptom.id, renames).symptoms.filter(
      (entry) => entry.id === symptom.id
    );
    for (const item of match.checklist_items) {
      assert.equal(typeof item.title, 'string');
      assert.ok(['critical', 'important', 'hardening'].includes(item.priority), `${item.id}: ${item.priority}`);
    }
  }
});

test('symptom resolves a renamed checklist item and rejects one no item has', () => {
  const [oldId, currentId] = firstRename();
  const symptom = (id, checklistItems) => ({
    id,
    title: id,
    aliases: [],
    how_to_know: [],
    likely_causes: [],
    next_steps: [],
    checklist_items: checklistItems,
  });
  const fixture = { symptoms: [symptom('renamed', [oldId]), symptom('stale', ['gone.gone'])] };
  const renamedResult = findSymptoms(doc, VERSION, fixture, 'renamed', renames);
  assert.deepEqual(
    renamedResult.symptoms[0].checklist_items.map((item) => item.id),
    [currentId]
  );
  assert.equal(renamedResult.symptoms[0].nodesource, null);
  assert.throws(
    () => findSymptoms(doc, VERSION, fixture, 'stale', renames),
    (error) => !(error instanceof ChecklistUsageError) && /gone\.gone/.test(error.message)
  );
});

test("a query that is exactly a symptom's id returns only that symptom", async () => {
  const [, currentId] = firstRename();
  const symptom = (id, title, aliases) => ({
    id,
    title,
    aliases,
    how_to_know: [],
    likely_causes: [],
    next_steps: [],
    checklist_items: [currentId],
  });
  // 'memory-leak' is a substring of the second symptom's id, title and alias.
  const fixture = {
    symptoms: [
      symptom('memory-leak', 'Memory grows until the process dies', []),
      symptom('memory-leak-in-workers', 'A memory-leak only in worker threads', ['worker memory-leak']),
    ],
  };
  assert.deepEqual(
    findSymptoms(doc, VERSION, fixture, 'Memory-Leak', renames).symptoms.map((s) => s.id),
    ['memory-leak']
  );
  assert.deepEqual(
    findSymptoms(doc, VERSION, fixture, 'memory-le', renames).symptoms.map((s) => s.id),
    ['memory-leak', 'memory-leak-in-workers']
  );

  const [first] = troubleshooting.symptoms;
  const result = await runCli(['symptom', first.id]);
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(
    JSON.parse(result.stdout).symptoms.map((s) => s.id),
    [first.id]
  );
});

test("the JWT item's rule and tolerance check state the same exception and default rule", () => {
  // sourcerer#12: the rule set an unconditional 60-second limit while the check allowed an
  // alternative, and the check passed any unset tolerance. Both now say the same two things.
  const id = 'authentication-authorization.jwt-claims-validated-not-just-signature';
  const item = allItems(doc).find((entry) => entry.id === id);
  const tolerance = item.checks.find((c) => c.check.includes('clockTolerance'));
  assert.match(item.rule, /within 60 seconds unless documented and reviewed/);
  assert.match(item.rule, /set or a known default/);
  assert.match(tolerance.pass_if, /60 seconds or less \(or a documented, reviewed alternative\)/);
  // One rule for a set tolerance and an unset one: 60 seconds or less, or a documented, reviewed alternative.
  assert.match(tolerance.pass_if, /unset tolerance is judged by the library's effective default under the same rule: it passes when that default is known and is 60 seconds or less \(or a documented, reviewed alternative\)/);
  assert.match(item.verify_once, /judged by its library's effective default under the same rule: it passes when that default is known and is 60 seconds or less \(or a documented, reviewed alternative\)/);
  assert.match(tolerance.pass_if, /default isn't known .*`needs-execution`, not a pass/);
  assert.ok(CHECK_RESULTS.includes('needs-execution'));
});
