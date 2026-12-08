// The checklist module's library: pure functions over the parsed checklist.yaml document.
// A consumer (the CLI, the single-file build, or another tool) passes the document in, after
// withConditions has resolved each item's condition; nothing here reads files, the network, the
// environment, or the clock, so the same input always gives byte-identical output. The only
// dependency is node:crypto, for item hashes.

import { createHash } from 'node:crypto';

const DEFAULT_FIELDS = ['id', 'priority', 'title', 'rule'];
const ITEM_FIELDS = new Set([
  'id',
  'section',
  'hash',
  'nsolid_live_verifiable',
  'priority',
  'title',
  'rule',
  'applies_if',
  'condition',
  'description',
  'verify_once',
  'checks',
  'observe',
  'verify_hook',
  'compliance',
  'owasp_top_10',
  'regulatory_frameworks',
  'nodesource',
  'facets',
  'decision_record',
]);
const ANSWERS = new Set(['yes', 'no', 'unknown']);
const SOURCES = new Set(['file', 'dependency', 'source', 'iac', 'user', 'previous-run']);

// The scoring model's fixed priority weights. They are part of the published model, not a
// per-project setting: changing one changes what every percentage means, so bump scoring_model.
export const SCORING_WEIGHTS = Object.freeze({ critical: 5, important: 2, hardening: 1 });
// Model 2 added the partial outcome: half an item's weight, never a critical gap.
const SCORING_MODEL = '2';

// The verdict vocabulary, exported so schema/verdict-file.schema.json can be compared with the
// code that enforces it instead of drifting from it. The rejected outcomes are deliberately not
// in OUTCOMES: scope comes from the facts, so a verdict never decides that an item is out of scope.
// A partial outcome means the item's rule holds in part; a partial check holds for some services
// or parts, not all.
export const OUTCOMES = Object.freeze(['pass', 'partial', 'fail', 'needs-execution', 'self-attested']);
export const CONFIDENCES = Object.freeze(['computable', 'proxy', 'judgment']);
export const CHECK_RESULTS = Object.freeze(['pass', 'partial', 'fail', 'needs-execution', 'not-applicable']);
export const ACTION_KINDS = Object.freeze(['scanner', 'tests', 'compiler', 'live-request', 'drill', 'ci']);
export const LIVE_STATUSES = Object.freeze(['confirmed', 'no-signal', 'not-connected', 'not-checked']);
const REJECTED_OUTCOMES = new Set(['not-applicable', 'unchecked-no-automation']);
// Patterns are relevance tags, not scope conditions: only an item's condition decides whether it
// applies. Two patterns describe organization-level choices no file can answer reliably, though,
// so a condition that scopes an item tagged with either one has to be asked rather than inferred.
const ASK_FOR_PATTERNS = new Set(['multi-tenancy', 'bff']);

/**
 * A usage error the CLI can map to its own stable error code. The library throws these for a
 * caller mistake (an unknown field or filter value), not for bad content.
 */
export class ChecklistUsageError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ChecklistUsageError';
    this.code = code;
  }
}

/**
 * A content error the CLI maps to an input error (exit 1) with the collected field errors. The
 * library validates the whole input before throwing, so a caller gets every problem in one pass
 * instead of fixing one field at a time.
 */
export class ChecklistValidationError extends Error {
  constructor(code, message, errors) {
    super(message);
    this.name = 'ChecklistValidationError';
    this.code = code;
    this.errors = errors;
  }
}

/** The content version is the package version; keeping it in one place makes that explicit. */
export function checklistVersion(packageVersion) {
  return packageVersion;
}

/** The version command's payload: content, schema and scoring-model versions. */
export function version(doc, packageVersion) {
  return {
    checklist_version: checklistVersion(packageVersion),
    schema_version: doc.schema_version,
    scoring_model: SCORING_MODEL,
    package_version: packageVersion,
  };
}

/**
 * JSON with object keys sorted at every level, so the order keys were written in the YAML (a
 * check's `pass_if` before its `check`, say) never changes a hash. Arrays keep their order.
 */
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value).filter((key) => value[key] !== undefined).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
}

/**
 * A stable content hash for one item: sha256 over exactly the fields that change what an audit
 * must re-check. `description` and `title` are prose, so editing them doesn't invalidate a
 * previous verdict. A verdict carries one result per check, by position, so rewording or
 * reordering checks is a real change; the order of keys inside an object is not. `applies_if` is
 * the condition's sentence on an item from withConditions, so rewording a condition changes the
 * hash of every item it scopes, as editing an item's own condition text always did.
 */
export function itemHash(item) {
  const payload = {
    rule: item.rule,
    checks: item.checks,
    applies_if: conditionOf(item) === null ? null : item.applies_if,
    priority: item.priority,
    verify_hook: item.verify_hook,
  };
  return `sha256:${createHash('sha256').update(canonicalJson(payload)).digest('hex')}`;
}

/**
 * Every item in document order, each returned as a shallow copy with `section` set to its
 * section id. Copying keeps the document immutable to callers that add fields; nested values
 * stay shared, which is fine because this module never mutates them.
 */
export function allItems(doc) {
  const items = [];
  for (const section of doc.sections || []) {
    for (const item of section.items || []) {
      items.push({ ...item, section: section.id });
    }
  }
  return items;
}

/**
 * The checklist document with each item's condition resolved. In checklist.yaml an item's
 * `applies_if` is null or a condition id from scripts/facets.js's CONDITIONS; here `applies_if`
 * becomes the condition's sentence, which every output shows, and `condition` holds the id.
 * `conditions` maps each id to its sentence. Every other function in this module takes the
 * document this returns. An id with no sentence is a content bug (validate:facets rejects it), so
 * it throws a plain Error.
 */
export function withConditions(doc, conditions) {
  const vocabulary = isRecord(conditions) ? conditions : {};
  return {
    ...doc,
    sections: (doc.sections || []).map((section) => ({
      ...section,
      items: (section.items || []).map((item) => {
        const condition = item.applies_if ?? null;
        if (condition === null) return { ...item, applies_if: null, condition: null };
        const known = typeof condition === 'string' && Object.hasOwn(vocabulary, condition);
        const sentence = known ? vocabulary[condition] : null;
        if (typeof sentence !== 'string') {
          throw new Error(`Item ${item.id} names unknown condition ${JSON.stringify(condition)}.`);
        }
        return { ...item, applies_if: sentence, condition };
      }),
    })),
  };
}

/**
 * An item's condition id, or null when the item applies to every service. An item with an
 * applies_if but no condition comes from a document withConditions never saw, so its applies_if
 * is an id, not a sentence; failing loudly beats scoping it wrong.
 */
function conditionOf(item) {
  if (item.condition === undefined && item.applies_if !== null && item.applies_if !== undefined) {
    throw new Error(`Item ${item.id} has no resolved condition; pass the document through withConditions first.`);
  }
  return item.condition ?? null;
}

const CONDITION_PREFIX = 'condition:';
const LEGACY_PREFIX = 'applies_if:';

/**
 * The questions a consumer must answer to scope a project: one per condition, in document order
 * of the first item it scopes, with id `condition:<condition id>`, the condition's sentence, and
 * every item it scopes. `facets.patterns` is relevance metadata, not a condition, so it produces
 * no question and gates nothing; it only makes a question `ask` when an item it scopes is tagged
 * `multi-tenancy` or `bff`, which no file can answer reliably.
 */
export function applicabilityQuestions(doc, packageVersion) {
  const questions = new Map();
  for (const item of allItems(doc)) {
    const condition = conditionOf(item);
    if (condition === null) continue;
    let question = questions.get(condition);
    if (!question) {
      question = {
        id: `${CONDITION_PREFIX}${condition}`,
        kind: 'condition',
        text: `Does this hold: ${item.applies_if}?`,
        items: [],
        ask: false,
      };
      questions.set(condition, question);
    }
    question.items.push(item.id);
    if ((item.facets?.patterns || []).some((pattern) => ASK_FOR_PATTERNS.has(pattern))) question.ask = true;
  }
  return {
    checklist_version: checklistVersion(packageVersion),
    questions: [...questions.values()],
  };
}

/** The answers map, or an empty one: a missing answer is "unknown", which keeps items in scope. */
function answersOf(facts) {
  if (!facts || typeof facts !== 'object' || Array.isArray(facts)) return {};
  const answers = facts.answers;
  return answers && typeof answers === 'object' && !Array.isArray(answers) ? answers : {};
}

/** The answer string in one facts entry, or undefined when the entry isn't an object. */
function answerOf(entry) {
  return isRecord(entry) ? entry.answer : undefined;
}

/** The answer string for one condition, or undefined when it wasn't answered. */
function answerValue(answers, condition) {
  return answerOf(answers.get(condition));
}

/**
 * What a facts key asks: `{ condition }` for `condition:<id>`, `{ item }` for the legacy
 * `applies_if:<item id>`, or null when the key isn't shaped like a question.
 */
function parseQuestion(key) {
  if (typeof key !== 'string') return null;
  if (key.startsWith(CONDITION_PREFIX) && key.length > CONDITION_PREFIX.length) {
    return { condition: key.slice(CONDITION_PREFIX.length) };
  }
  if (key.startsWith(LEGACY_PREFIX) && key.length > LEGACY_PREFIX.length) {
    return { item: key.slice(LEGACY_PREFIX.length) };
  }
  return null;
}

/**
 * Resolve the facts file's answer keys against this checklist version. Each question is a
 * condition, keyed `condition:<id>`, and its answer decides every item the condition scopes. A
 * legacy answer keyed `applies_if:<item id>`, from before conditions replaced per-item questions,
 * decides only that item, as it did then, even when other items share its condition; a kept
 * answer for a renamed item (`applies_if:<old id>`) resolves through `renames` first, so a plugin
 * can preserve answers across checklist versions. An explicit `condition:` answer wins over a
 * legacy one for the items it scopes, and a legacy answer to the current item id wins over an
 * alias for it, whatever order the facts object happens to use. A legacy answer naming a removed
 * item, or a current item with no condition, is ignored rather than failing the file. A key
 * shaped like neither question, or a `condition:` key naming no condition in this version, stays
 * an unknown question, which catches a typo.
 *
 * `answers` maps each condition id to the entry that answers it; `legacy` maps each current item
 * id to the legacy entry that answers it; `used` holds the entries that still need field
 * validation (with the facts key they came from); `ignored` is the payload for applicable's
 * ignored_answers; and `unknown` is the list of unknown keys.
 */
function resolveFactsAnswers(doc, facts, renames) {
  const items = allItems(doc);
  const byId = new Map(items.map((item) => [item.id, item]));
  const conditions = new Set(items.map(conditionOf).filter((condition) => condition !== null));
  const entries = Object.entries(answersOf(facts));
  const answers = new Map();
  const legacy = new Map();
  const used = [];
  const ignored = [];
  const unknown = [];

  // Condition answers and legacy answers to current ids first, so an alias never overrides them.
  for (const [key, entry] of entries) {
    const question = parseQuestion(key);
    if (question === null || (question.condition !== undefined && !conditions.has(question.condition))) {
      unknown.push(key);
    } else if (question.condition !== undefined) {
      answers.set(question.condition, entry);
      used.push({ key, entry });
    } else {
      const item = byId.get(question.item);
      if (item && conditionOf(item) !== null) {
        legacy.set(item.id, entry);
        used.push({ key, entry });
      }
    }
  }

  for (const [key, entry] of entries) {
    const question = parseQuestion(key);
    if (question === null || question.item === undefined) continue;
    const item = byId.get(question.item);
    if (item) {
      if (conditionOf(item) === null) {
        ignored.push({ question: key, reason: 'no such question in this checklist version' });
      }
      continue;
    }
    const current = resolveItemId(question.item, renames);
    const target = current !== question.item ? byId.get(current) : undefined;
    if (!target || conditionOf(target) === null) {
      ignored.push({ question: key, reason: 'no such question in this checklist version' });
      continue;
    }
    ignored.push({ question: key, reason: `renamed to ${current}` });
    if (!legacy.has(current)) {
      legacy.set(current, entry);
      used.push({ key, entry });
    }
  }

  return { answers, legacy, used, ignored, unknown };
}

/**
 * Validate a facts object against this checklist. Returns `{ errors, versionMismatch }` rather
 * than throwing, so the CLI can choose the error code: a different checklist_version is a
 * VERSION_MISMATCH (checked first), everything else is INVALID_FACTS with the field list.
 * `answers` is optional: a missing answer means "unknown", which keeps the item in scope.
 * Answers are keyed `condition:<id>`, or by a legacy `applies_if:<item id>`. `renames` is the
 * parsed id-renames.yaml, so a kept `applies_if:<old id>` answer resolves to the current item
 * instead of being rejected; legacy answers that no longer name an item with a condition are
 * ignored, while a `condition:` key naming no condition in this version is an error.
 */
export function validateFacts(doc, packageVersion, facts, renames) {
  const errors = [];
  const expected = checklistVersion(packageVersion);
  const record = facts && typeof facts === 'object' && !Array.isArray(facts) ? facts : {};
  const actual = record.checklist_version;
  let versionMismatch = false;

  if (actual === undefined || actual === null) {
    errors.push({ field: 'checklist_version', message: 'checklist_version is required and must be a string' });
  } else if (typeof actual !== 'string') {
    errors.push({ field: 'checklist_version', message: 'checklist_version must be a string' });
  } else if (actual !== expected) {
    versionMismatch = true;
  }

  const answers = record.answers;
  if (answers !== undefined && (answers === null || typeof answers !== 'object' || Array.isArray(answers))) {
    errors.push({ field: 'answers', message: 'answers must be an object keyed by question id' });
  } else if (answers && typeof answers === 'object') {
    const resolved = resolveFactsAnswers(doc, facts, renames);
    for (const id of resolved.unknown) {
      errors.push({ id: shownKey(id), field: 'answers', message: `unknown question id ${shown(id)}` });
    }
    for (const { key: id, entry } of resolved.used) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        errors.push({ id, field: 'answer', message: 'answer must be an object with answer, source and evidence' });
        continue;
      }
      if (!ANSWERS.has(entry.answer)) {
        errors.push({
          id,
          field: 'answer',
          message: `answer must be one of yes, no, unknown; got ${shown(entry.answer)}`,
        });
      }
      if (!SOURCES.has(entry.source)) {
        errors.push({
          id,
          field: 'source',
          message: `source must be one of ${[...SOURCES].join(', ')}; got ${shown(entry.source)}`,
        });
      }
      if (typeof entry.evidence !== 'string') {
        errors.push({ id, field: 'evidence', message: 'evidence must be a string' });
      }
    }
  }

  return { errors, versionMismatch };
}

/** Validate and normalize the requested item fields, always with `id` first. */
function selectedFields(fields) {
  if (fields === undefined || fields === null) return [...DEFAULT_FIELDS];
  if (!Array.isArray(fields)) {
    throw new ChecklistUsageError('UNKNOWN_FIELD', 'fields must be a list of field names');
  }
  for (const field of fields) {
    if (!ITEM_FIELDS.has(field)) {
      throw new ChecklistUsageError(
        'UNKNOWN_FIELD',
        `Unknown field "${field}". Allowed fields: ${[...ITEM_FIELDS].join(', ')}.`
      );
    }
  }
  const selected = ['id'];
  for (const field of fields) {
    if (!selected.includes(field)) selected.push(field);
  }
  return selected;
}

/** Validate the section filter; null means no filter. */
function sectionFilter(doc, sections) {
  if (sections === undefined || sections === null) return null;
  if (!Array.isArray(sections)) {
    throw new ChecklistUsageError('UNKNOWN_FILTER_VALUE', 'sections must be a list of section ids');
  }
  const known = new Set((doc.sections || []).map((section) => section.id));
  const wanted = new Set();
  for (const id of sections) {
    if (!known.has(id)) {
      throw new ChecklistUsageError(
        'UNKNOWN_FILTER_VALUE',
        `Unknown section "${id}". Known sections: ${[...known].join(', ')}.`
      );
    }
    wanted.add(id);
  }
  return wanted;
}

/**
 * The question that excludes an item, if any. Only the item's condition can exclude it: patterns
 * are relevance tags, not conditions, so a `pattern:*` answer never gates scope. An answer to the
 * condition decides; without one, a legacy answer to this item decides it alone.
 */
function exclusionFor(item, answers, legacy) {
  const condition = conditionOf(item);
  if (condition === null) return null;
  if (answers.has(condition)) {
    return answerValue(answers, condition) === 'no' ? `${CONDITION_PREFIX}${condition}` : null;
  }
  return answerOf(legacy.get(item.id)) === 'no' ? `${LEGACY_PREFIX}${item.id}` : null;
}

/** One selected field's value; missing item keys become null so the field is still present. */
function fieldValue(item, sectionId, field) {
  switch (field) {
    case 'section':
      return sectionId;
    case 'hash':
      return itemHash(item);
    case 'nsolid_live_verifiable':
      return item.facets?.nsolid_live_verifiable ?? false;
    case 'condition':
      return conditionOf(item);
    default:
      return item[field] ?? null;
  }
}

/**
 * The items in scope for a project, given the facts a skill collected. An item is excluded only
 * when its condition is answered `no`, which excludes every item that condition scopes; a missing
 * answer or `unknown` keeps it in scope, because hiding a real gap is worse than showing an item
 * that doesn't apply. Patterns are relevance tags, not conditions, so they never exclude anything.
 * Section and N|Solid filters apply to both lists. A legacy `applies_if:<item id>` answer decides
 * only that item, when its condition has no answer, and `renames` lets one for a renamed item
 * still count; `ignored_answers` reports those renamed keys and any answer that no longer names a
 * question, and is omitted when empty.
 */
export function applicable(doc, packageVersion, facts, options = {}, renames) {
  const { fields, sections, nsolidVerifiable = false } = options || {};
  const selected = selectedFields(fields);
  const wantedSections = sectionFilter(doc, sections);
  const { answers, legacy, ignored } = resolveFactsAnswers(doc, facts, renames);
  const items = [];
  const excluded = [];

  for (const section of doc.sections || []) {
    if (wantedSections && !wantedSections.has(section.id)) continue;
    for (const item of section.items || []) {
      if (nsolidVerifiable === true && item.facets?.nsolid_live_verifiable !== true) continue;
      const question = exclusionFor(item, answers, legacy);
      if (question) {
        excluded.push({ id: item.id, question, answer: 'no' });
        continue;
      }
      const out = { id: item.id };
      for (const field of selected) {
        if (field === 'id') continue;
        out[field] = fieldValue(item, section.id, field);
      }
      items.push(out);
    }
  }

  const result = {
    checklist_version: checklistVersion(packageVersion),
    items,
    excluded,
  };
  if (ignored.length) result.ignored_answers = ignored;
  return result;
}

/** A plain object, as opposed to null or an array. */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Add one validation error, omitting `id` when the verdict didn't supply a usable one. */
function addError(errors, id, field, message) {
  errors.push(id === undefined ? { field, message } : { id, field, message });
}

/**
 * Flatten id-renames.yaml into one old-to-new map. The parsed YAML is `{ renames: [{ map }] }`;
 * accepting a bare map, a `renames` wrapper around one, or an array of either keeps direct
 * library callers simple without changing the on-disk format.
 */
function renameMapOf(renames) {
  const map = new Map();
  const add = (entries) => {
    if (!isRecord(entries)) return;
    for (const [from, to] of Object.entries(entries)) {
      if (typeof from === 'string' && typeof to === 'string') map.set(from, to);
    }
  };
  const visit = (value) => {
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry);
      return;
    }
    if (!isRecord(value)) return;
    if (isRecord(value.map)) {
      add(value.map);
      return;
    }
    if (value.renames !== undefined) {
      visit(value.renames);
      return;
    }
    add(value);
  };
  visit(renames);
  return map;
}

/** Follow a rename chain to its current id; a cycle is left where it closes. */
function resolveItemId(id, renames) {
  const map = renameMapOf(renames);
  let current = id;
  const seen = new Set([current]);
  while (map.has(current)) {
    const next = map.get(current);
    if (seen.has(next)) break;
    seen.add(next);
    current = next;
  }
  return current;
}

/**
 * The verdicts in a results argument. Each results file is `{ verdicts: [...] }`; a caller may
 * also pass the verdicts directly, or one such file object, which makes the library convenient
 * in tests without changing the on-disk contract.
 */
function verdictEntries(results) {
  const entries = [];
  const list = Array.isArray(results) ? results : results ? [results] : [];
  for (const result of list) {
    if (isRecord(result) && Array.isArray(result.verdicts) && result.id === undefined) {
      for (const verdict of result.verdicts) entries.push({ file: result.file, verdict });
    } else if (isRecord(result) && isRecord(result.data) && Array.isArray(result.data.verdicts)) {
      for (const verdict of result.data.verdicts) entries.push({ file: result.file, verdict });
    } else {
      entries.push({ file: isRecord(result) ? result.file : undefined, verdict: result });
    }
  }
  return entries;
}

/** The problem with a relative evidence path, or null when it is acceptable. */
function pathProblem(value) {
  if (typeof value !== 'string') return 'must be a string';
  if (value === '') return 'must not be empty';
  if (value.includes('\\')) return 'must not contain a backslash';
  if (/^[A-Za-z]:/.test(value)) return 'must not start with a drive letter';
  if (value.startsWith('/')) return 'must not be absolute';
  if (value.split('/').includes('..')) return "must not contain a '..' segment";
  return null;
}

function checkPath(errors, id, field, value) {
  const problem = pathProblem(value);
  if (problem) addError(errors, id, field, `${field} ${problem}`);
}

// A secret-shaped string is rejected wherever a verdict carries free text. The patterns are
// deliberately narrow to the token families the audit contract names; a false positive would
// block an honest verdict, so each one is the provider's own prefix plus its fixed-length body.
const SECRET_PATTERNS = [
  { kind: 'private key', pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
  { kind: 'AWS access key', pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/ },
  { kind: 'GitHub token', pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{20,})\b/ },
  { kind: 'npm token', pattern: /\bnpm_[A-Za-z0-9]{36}\b/ },
  { kind: 'Slack token', pattern: /\bxox[abprs]-[A-Za-z0-9-]+/ },
  { kind: 'JSON Web Token', pattern: /\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/ },
];

/** The kind of secret in a string, or null. Never return the match itself. */
function secretKind(value) {
  if (typeof value !== 'string') return null;
  for (const { kind, pattern } of SECRET_PATTERNS) {
    if (pattern.test(value)) return kind;
  }
  return null;
}

/** Reject secret-shaped text without ever putting the match in the error message. */
function checkSecret(errors, id, field, value) {
  const kind = secretKind(value);
  if (kind) addError(errors, id, field, `${field} contains a ${kind}`);
}

/** A rejected value for an error message: never a secret-shaped one, and never more than 60 characters. */
function shown(value) {
  // Check the text that would be printed, so a secret inside an array or object is caught too.
  const text = JSON.stringify(value) ?? String(value);
  const kind = secretKind(text);
  if (kind) return `a value containing a ${kind}`;
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
}

/** An id or key no checklist knows, for an error's `id` field: itself when shown() would print it whole, else what shown() prints. */
function shownKey(key) {
  const text = shown(key);
  return text === JSON.stringify(key) ? key : text;
}

/** Validate one verdict's fields against the item it names, collecting every problem. */
function validateVerdictFields(errors, id, verdict, item) {
  const outcome = verdict.outcome;
  if (outcome === undefined) {
    addError(errors, id, 'outcome', 'outcome is required');
  } else if (REJECTED_OUTCOMES.has(outcome)) {
    addError(
      errors,
      id,
      'outcome',
      `outcome "${outcome}" is not accepted: scope comes from facts, and every item is judged`
    );
  } else if (!OUTCOMES.includes(outcome)) {
    addError(
      errors,
      id,
      'outcome',
      `outcome must be one of ${OUTCOMES.join(', ')}; got ${shown(outcome)}`
    );
  }

  if ((outcome === 'pass' || outcome === 'partial' || outcome === 'fail') && verdict.confidence === undefined) {
    addError(errors, id, 'confidence', `confidence is required for a ${outcome} outcome`);
  } else if (verdict.confidence !== undefined && !CONFIDENCES.includes(verdict.confidence)) {
    addError(
      errors,
      id,
      'confidence',
      `confidence must be one of ${CONFIDENCES.join(', ')}; got ${shown(verdict.confidence)}`
    );
  }

  if (typeof verdict.summary !== 'string') {
    addError(errors, id, 'summary', 'summary is required and must be a string');
  } else {
    if (verdict.summary.length < 1 || verdict.summary.length > 200) {
      addError(errors, id, 'summary', 'summary must be 1-200 characters');
    }
    checkSecret(errors, id, 'summary', verdict.summary);
  }

  const evidence = verdict.evidence;
  if (evidence !== undefined) {
    if (!Array.isArray(evidence)) {
      addError(errors, id, 'evidence', 'evidence must be an array');
    } else {
      evidence.forEach((entry, index) => {
        const field = `evidence[${index}]`;
        if (!isRecord(entry)) {
          addError(errors, id, field, 'evidence entry must be an object with path, note and optional lines');
          return;
        }
        checkPath(errors, id, `${field}.path`, entry.path);
        if (typeof entry.note !== 'string') {
          addError(errors, id, `${field}.note`, 'note is required and must be a string');
        } else {
          if (entry.note.length > 200) addError(errors, id, `${field}.note`, 'note must be 200 characters or fewer');
          checkSecret(errors, id, `${field}.note`, entry.note);
        }
        if (entry.lines !== undefined && typeof entry.lines !== 'string') {
          addError(errors, id, `${field}.lines`, 'lines must be a string');
        }
      });
    }
  }

  const searched = verdict.searched;
  let searchedIsNonEmpty = false;
  if (searched !== undefined) {
    if (!Array.isArray(searched)) {
      addError(errors, id, 'searched', 'searched must be an array of relative paths');
    } else {
      searchedIsNonEmpty = searched.length > 0 && searched.every((entry) => typeof entry === 'string');
      searched.forEach((entry, index) => checkPath(errors, id, `searched[${index}]`, entry));
    }
  }

  const noEvidence = evidence === undefined || (Array.isArray(evidence) && evidence.length === 0);
  if (outcome === 'pass' && noEvidence) {
    addError(errors, id, 'evidence', 'a pass needs at least one evidence entry');
  }
  // A partial claims that part of the rule holds, so that part needs evidence, as a pass does.
  if (outcome === 'partial' && noEvidence) {
    addError(errors, id, 'evidence', 'a partial needs at least one evidence entry');
  }
  if (outcome === 'fail' && noEvidence && !searchedIsNonEmpty) {
    addError(errors, id, 'evidence', 'a fail needs at least one evidence entry or a non-empty searched list');
  }

  const checks = verdict.checks;
  const checkResults = [];
  if (checks !== undefined && !Array.isArray(checks)) {
    addError(errors, id, 'checks', 'checks must be an array');
  }
  if (Array.isArray(checks)) {
    const expected = item ? (item.checks || []).length : null;
    if (expected !== null && checks.length !== expected) {
      addError(errors, id, 'checks', `checks must have ${expected} entries to match the item; got ${checks.length}`);
    }
    checks.forEach((entry, index) => {
      const field = `checks[${index}]`;
      if (!isRecord(entry)) {
        addError(errors, id, field, 'check entry must be an object with result and optional note');
        return;
      }
      if (!CHECK_RESULTS.includes(entry.result)) {
        addError(
          errors,
          id,
          `${field}.result`,
          `result must be one of ${CHECK_RESULTS.join(', ')}; got ${shown(entry.result)}`
        );
      } else {
        checkResults.push(entry.result);
      }
      if (entry.note !== undefined) {
        if (typeof entry.note !== 'string') {
          addError(errors, id, `${field}.note`, 'note must be a string');
        } else {
          if (entry.note.length > 200) {
            addError(errors, id, `${field}.note`, 'note must be 200 characters or fewer');
          }
          checkSecret(errors, id, `${field}.note`, entry.note);
        }
      }
    });
  }

  if (
    (outcome === 'pass' || outcome === 'partial' || outcome === 'fail' || outcome === 'needs-execution') &&
    checks === undefined
  ) {
    addError(errors, id, 'checks', `checks is required for a ${outcome} outcome`);
  }
  if (Array.isArray(checks)) {
    // A partial check alone can back a fail: a security control missing in one service fails
    // the item, though its check holds in the others.
    if (outcome === 'fail' && !checkResults.some((result) => result === 'fail' || result === 'partial')) {
      addError(errors, id, 'checks', 'a fail outcome needs at least one fail or partial check');
    }
    // A partial is a mix: something falls short and something holds. A partial check is both.
    if (outcome === 'partial') {
      if (!checkResults.some((result) => result === 'fail' || result === 'partial')) {
        addError(errors, id, 'checks', 'a partial outcome needs at least one fail or partial check');
      }
      if (!checkResults.some((result) => result === 'pass' || result === 'partial')) {
        addError(errors, id, 'checks', 'a partial outcome needs at least one pass or partial check');
      }
    }
    if (outcome === 'needs-execution') {
      // With a known shortfall the item can't pass whatever the pending check shows, so it is
      // reported as fail or partial instead.
      if (checkResults.includes('fail')) {
        addError(errors, id, 'checks', 'a needs-execution outcome cannot have a fail check');
      }
      if (checkResults.includes('partial')) {
        addError(errors, id, 'checks', 'a needs-execution outcome cannot have a partial check');
      }
      if (!checkResults.includes('needs-execution')) {
        addError(errors, id, 'checks', 'a needs-execution outcome needs at least one needs-execution check');
      }
    }
    if (outcome === 'pass' && checkResults.some((result) => result !== 'pass' && result !== 'not-applicable')) {
      addError(errors, id, 'checks', 'a pass outcome may only have pass or not-applicable checks');
    }
    if (outcome === 'pass' && !checkResults.includes('pass')) {
      addError(errors, id, 'checks', 'a pass needs at least one pass check');
    }
  }

  const action = verdict.action;
  if (outcome === 'needs-execution' && !isRecord(action)) {
    addError(errors, id, 'action', 'action is required for a needs-execution outcome');
  } else if (action !== undefined) {
    // The schema requires both fields whenever action is present, whatever the outcome; the
    // scorer follows it so an action on a pass or fail can't be half-specified either.
    if (!isRecord(action)) {
      addError(errors, id, 'action', 'action must be an object');
    } else {
      if (!ACTION_KINDS.includes(action.kind)) {
        addError(
          errors,
          id,
          'action.kind',
          `action.kind must be one of ${ACTION_KINDS.join(', ')}; got ${shown(action.kind)}`
        );
      }
      if (typeof action.command !== 'string' || action.command.length === 0) {
        addError(errors, id, 'action.command', 'action.command must be a non-empty string');
      } else {
        checkSecret(errors, id, 'action.command', action.command);
      }
    }
  }

  if (outcome === 'self-attested') {
    if (typeof verdict.question !== 'string' || verdict.question.length === 0) {
      addError(errors, id, 'question', 'question is required for a self-attested outcome and must be a non-empty string');
    } else {
      checkSecret(errors, id, 'question', verdict.question);
    }
  } else if (verdict.question !== undefined) {
    // The schema's minLength applies whatever the outcome, so an empty question is rejected too.
    if (typeof verdict.question !== 'string' || verdict.question.length === 0) {
      addError(errors, id, 'question', 'question must be a non-empty string');
    } else {
      checkSecret(errors, id, 'question', verdict.question);
    }
  }

  const equivalent = verdict.equivalent;
  if (equivalent !== undefined) {
    if (!isRecord(equivalent)) {
      addError(errors, id, 'equivalent', 'equivalent must be an object with named, used and misses');
    } else {
      for (const key of ['named', 'used', 'misses']) {
        const value = equivalent[key];
        if (value === undefined) continue;
        const field = `equivalent.${key}`;
        if (typeof value !== 'string') {
          addError(errors, id, field, `${field} must be a string`);
        } else {
          if (value.length > 200) addError(errors, id, field, `${field} must be 200 characters or fewer`);
          checkSecret(errors, id, field, value);
        }
      }
    }
  }

  const live = verdict.live;
  if (live !== undefined) {
    if (!isRecord(live)) {
      addError(errors, id, 'live', 'live must be an object with a status');
    } else {
      if (live.status === undefined) {
        addError(errors, id, 'live.status', 'live.status is required');
      } else if (!LIVE_STATUSES.includes(live.status)) {
        addError(
          errors,
          id,
          'live.status',
          `live.status must be one of ${LIVE_STATUSES.join(', ')}; got ${shown(live.status)}`
        );
      }
      if (live.tools !== undefined) {
        if (!Array.isArray(live.tools)) {
          addError(errors, id, 'live.tools', 'live.tools must be an array of strings');
        } else {
          live.tools.forEach((tool, index) => {
            if (typeof tool !== 'string') addError(errors, id, `live.tools[${index}]`, 'live.tools entries must be strings');
          });
        }
      }
      if (live.observed_at !== undefined && typeof live.observed_at !== 'string') {
        addError(errors, id, 'live.observed_at', 'live.observed_at must be a string');
      }
      if (live.note !== undefined) {
        if (typeof live.note !== 'string') {
          addError(errors, id, 'live.note', 'live.note must be a string');
        } else {
          if (live.note.length > 200) addError(errors, id, 'live.note', 'live.note must be 200 characters or fewer');
          checkSecret(errors, id, 'live.note', live.note);
        }
      }
    }
  }
}

/**
 * Validate a whole results run against this checklist: ids (including renames), scope, duplicates,
 * missing in-scope items, and every verdict field. A verdict for an item the facts exclude is
 * checked only for its id and duplication: its fields are ignored along with the verdict, so a
 * stale or malformed verdict for an out-of-scope item doesn't fail the run. Returns `{ errors }`
 * rather than throwing so a caller can collect them; `score` turns a non-empty list into one
 * INVALID_RESULTS error.
 */
export function validateVerdicts(doc, packageVersion, facts, results, renames) {
  const errors = [];
  const items = allItems(doc);
  const byId = new Map(items.map((item) => [item.id, item]));
  const scope = applicable(doc, packageVersion, facts, { fields: [] }, renames);
  const inScope = new Set(scope.items.map((entry) => entry.id));
  const excludedIds = new Set(scope.excluded.map((entry) => entry.id));
  const entries = verdictEntries(results);
  const occurrences = new Map();
  const verdictById = new Map();

  for (const { verdict } of entries) {
    if (!isRecord(verdict)) {
      addError(errors, undefined, 'verdict', 'verdict must be an object');
      continue;
    }

    const rawId = verdict.id;
    // A known or renamed id is safe to repeat; any other one goes into errors only as shown() prints it.
    let id = rawId;
    let currentId;
    if (typeof rawId !== 'string' || rawId === '') {
      addError(errors, undefined, 'id', 'id is required and must be a non-empty string');
      if (rawId !== undefined) id = shownKey(rawId);
    } else {
      const resolved = resolveItemId(rawId, renames);
      const known = byId.has(rawId) || (resolved !== rawId && byId.has(resolved));
      if (!known) id = shownKey(rawId);

      const count = (occurrences.get(rawId) || 0) + 1;
      occurrences.set(rawId, count);
      if (count === 2) addError(errors, id, 'id', 'duplicate verdict');

      if (byId.has(rawId)) {
        currentId = rawId;
      } else if (known) {
        addError(errors, id, 'id', `id "${rawId}" was renamed to "${resolved}"`);
      } else {
        addError(errors, id, 'id', `unknown checklist item id ${shown(rawId)}`);
      }
    }

    if (currentId !== undefined) {
      // The item is out of scope, so this verdict is ignored and never scored; validating fields
      // that have no effect would fail a run for an answer the facts already made irrelevant.
      if (excludedIds.has(currentId)) continue;
      if (!verdictById.has(currentId)) verdictById.set(currentId, verdict);
      validateVerdictFields(errors, id, verdict, byId.get(currentId));
    } else {
      // An unknown id has no item to compare checks against, but the verdict's other fields are
      // still validated so one run reports every problem rather than stopping at the id.
      validateVerdictFields(errors, id, verdict, null);
    }
  }

  for (const id of inScope) {
    if (!verdictById.has(id)) addError(errors, id, 'id', `missing verdict for "${id}"`);
  }

  return { errors };
}

/** One tier's percentage, and the cap when a failing critical item forces it down. */
function tierScore(tier) {
  // Floor, not round: 100% must mean every scored item passed, so 258 of 259 (99.6%) is 99.
  let percent =
    tier.weightedScored === 0 ? null : Math.floor((100 * tier.weightedPassed) / tier.weightedScored);
  let cap = null;
  if (tier.criticalFail && percent !== null && percent > 49) {
    percent = 49;
    cap = 49;
  }
  return { percent, cap };
}

/**
 * The score for one run. Validation runs first, so a caller either gets a complete score or one
 * ChecklistValidationError carrying every problem. The output has no timestamps and follows the
 * document's order, so the same inputs always produce byte-identical JSON. `critical_needs_execution`
 * lists, in document order, every critical in-scope item whose outcome is needs-execution and that
 * has no live result deciding it (a confirmed or no-signal live status would move it to the live
 * tier). A partial item scores in the static tier for half its weight; each tier's `passed` counts
 * only full passes and its `partial` counts the partials, so passed + partial <= scored. Only a
 * fail makes a critical gap or caps a tier: a critical partial goes in `critical_partial`, in
 * document order, unless a live result decides it. `status` is critical-gaps-present, not-scored
 * (no tier scored anything and there were no fails), fully-verified (no fail, partial,
 * needs-execution or self-attested result), or passing-gaps-remain.
 */
export function score(doc, packageVersion, facts, results, renames) {
  const validation = validateVerdicts(doc, packageVersion, facts, results, renames);
  if (validation.errors.length) {
    throw new ChecklistValidationError('INVALID_RESULTS', 'The results are invalid.', validation.errors);
  }

  const items = allItems(doc);
  const byId = new Map(items.map((item) => [item.id, item]));
  const scope = applicable(doc, packageVersion, facts, { fields: [] }, renames);
  const verdictById = new Map();
  for (const { verdict } of verdictEntries(results)) {
    if (isRecord(verdict) && typeof verdict.id === 'string' && byId.has(verdict.id) && !verdictById.has(verdict.id)) {
      verdictById.set(verdict.id, verdict);
    }
  }

  const tiers = {
    live: { scored: 0, passed: 0, partial: 0, weightedScored: 0, weightedPassed: 0, criticalFail: false },
    static: { scored: 0, passed: 0, partial: 0, weightedScored: 0, weightedPassed: 0, criticalFail: false },
  };
  const counts = {
    pass: 0,
    partial: 0,
    fail: 0,
    'needs-execution': 0,
    'self-attested': 0,
    'not-applicable': scope.excluded.length,
  };
  const criticalGaps = [];
  const criticalPartial = [];
  const criticalNeedsExecution = [];
  let needsExecution = 0;
  let needsExecutionCritical = 0;
  let selfAttested = 0;
  let resolvedFails = 0;
  let resolvedPartials = 0;

  for (const entry of scope.items) {
    const item = byId.get(entry.id);
    const verdict = verdictById.get(entry.id);
    const weight = SCORING_WEIGHTS[item.priority] ?? 1;
    counts[verdict.outcome] += 1;

    const liveStatus = isRecord(verdict.live) ? verdict.live.status : undefined;
    let tier;
    let result;
    let liveFailure = false;

    if (liveStatus === 'confirmed' || liveStatus === 'no-signal') {
      tier = tiers.live;
      result = liveStatus === 'confirmed' ? 'pass' : 'fail';
      liveFailure = liveStatus === 'no-signal';
    } else if (verdict.outcome === 'pass' || verdict.outcome === 'partial' || verdict.outcome === 'fail') {
      tier = tiers.static;
      result = verdict.outcome;
    } else if (verdict.outcome === 'self-attested') {
      selfAttested += 1;
    } else {
      needsExecution += 1;
      if (item.priority === 'critical') {
        needsExecutionCritical += 1;
        criticalNeedsExecution.push({ id: item.id });
      }
    }

    if (tier) {
      tier.scored += 1;
      tier.weightedScored += weight;
      if (result === 'pass') {
        tier.passed += 1;
        tier.weightedPassed += weight;
      } else if (result === 'partial') {
        // Half credit, and not a critical gap: the rule holds in part.
        tier.partial += 1;
        tier.weightedPassed += weight / 2;
        resolvedPartials += 1;
        if (item.priority === 'critical') criticalPartial.push({ id: item.id });
      } else {
        resolvedFails += 1;
        if (item.priority === 'critical') {
          tier.criticalFail = true;
          criticalGaps.push(
            liveFailure ? { id: item.id, outcome: 'fail', live: 'no-signal' } : { id: item.id, outcome: 'fail' }
          );
        }
      }
    }
  }

  const liveScore = tierScore(tiers.live);
  const staticScore = tierScore(tiers.static);
  const scores = [
    {
      name: 'live',
      label: 'Live',
      percent: liveScore.percent,
      passed: tiers.live.passed,
      partial: tiers.live.partial,
      scored: tiers.live.scored,
      cap: liveScore.cap,
      notes: tiers.live.scored === 0 ? ['not scored this run: no live results'] : [],
    },
    {
      name: 'static',
      label: 'Static',
      percent: staticScore.percent,
      passed: tiers.static.passed,
      partial: tiers.static.partial,
      scored: tiers.static.scored,
      cap: staticScore.cap,
      notes:
        needsExecution > 0 ? [`${needsExecution} need execution, ${needsExecutionCritical} of them critical`] : [],
    },
    {
      name: 'self-attested',
      label: 'Self-attested',
      percent: null,
      passed: 0,
      partial: 0,
      scored: 0,
      cap: null,
      notes: selfAttested > 0 ? [`${selfAttested} need the team's confirmation`] : [],
    },
  ];

  const ignored = [];
  for (const entry of scope.excluded) {
    if (verdictById.has(entry.id)) {
      ignored.push({ id: entry.id, reason: `excluded by ${entry.question} = no` });
    }
  }

  const scoredAny = tiers.live.scored > 0 || tiers.static.scored > 0;
  const gapsRemain = resolvedFails > 0 || resolvedPartials > 0 || needsExecution > 0 || selfAttested > 0;
  let status;
  if (criticalGaps.length) status = 'critical-gaps-present';
  else if (!scoredAny && resolvedFails === 0) status = 'not-scored';
  else if (!gapsRemain) status = 'fully-verified';
  else status = 'passing-gaps-remain';

  return {
    checklist_version: checklistVersion(packageVersion),
    scoring_model: SCORING_MODEL,
    status,
    scores,
    critical_gaps: criticalGaps,
    critical_partial: criticalPartial,
    critical_needs_execution: criticalNeedsExecution,
    counts,
    ignored,
  };
}

/** The malformed-run errors, collected in one pass like the verdict errors. */
function validateRun(run) {
  const errors = [];
  if (!isRecord(run)) {
    addError(errors, undefined, 'run', 'run must be an object');
    return errors;
  }
  if (!Array.isArray(run.items)) {
    addError(errors, undefined, 'items', 'items must be an array');
    return errors;
  }
  run.items.forEach((entry, index) => {
    if (!isRecord(entry)) {
      addError(errors, undefined, `items[${index}]`, 'item must be an object with string id and hash');
      return;
    }
    if (typeof entry.id !== 'string') addError(errors, undefined, `items[${index}].id`, 'id must be a string');
    if (typeof entry.hash !== 'string') addError(errors, undefined, `items[${index}].hash`, 'hash must be a string');
  });
  return errors;
}

/**
 * What changed between a previous run's item hashes and today's checklist: added items (document
 * order), removed run ids, changed current ids (document order), and the rename map for every run
 * id that had to be resolved. The skill intersects `added` with its new scope.
 */
export function changed(doc, packageVersion, run, renames) {
  const errors = validateRun(run);
  if (errors.length) {
    throw new ChecklistValidationError('INVALID_RUN', 'The run file is invalid.', errors);
  }

  const items = allItems(doc);
  const byId = new Map(items.map((item) => [item.id, item]));
  const renameMap = renameMapOf(renames);
  const renamed = {};
  const resolved = [];

  for (const entry of run.items) {
    let current = entry.id;
    const seen = new Set([current]);
    while (renameMap.has(current)) {
      const next = renameMap.get(current);
      if (seen.has(next)) break;
      seen.add(next);
      current = next;
    }
    if (current !== entry.id) renamed[entry.id] = current;
    resolved.push({ id: entry.id, current, hash: entry.hash });
  }

  const runByCurrent = new Map();
  for (const entry of resolved) {
    if (byId.has(entry.current) && !runByCurrent.has(entry.current)) runByCurrent.set(entry.current, entry);
  }

  const changedIds = [];
  for (const item of items) {
    const entry = runByCurrent.get(item.id);
    if (entry && entry.hash !== itemHash(item)) changedIds.push(item.id);
  }

  const removed = [];
  const seenRemoved = new Set();
  for (const entry of resolved) {
    if (byId.has(entry.current) || seenRemoved.has(entry.id)) continue;
    seenRemoved.add(entry.id);
    removed.push(entry.id);
  }

  const added = items.filter((item) => !runByCurrent.has(item.id)).map((item) => item.id);

  return {
    checklist_version: checklistVersion(packageVersion),
    added,
    removed,
    changed: changedIds,
    renamed,
  };
}

/**
 * Items in full, by id, in the order asked for. An old id resolves through `renames` to its
 * current item, and `renamed` maps each old id asked for to the id it resolved to, as `changed`
 * does. Asking for one item twice, by the same id or by an old and a current one, returns it once.
 * Every unknown id is collected first, so one usage error names them all.
 */
export function getItems(doc, packageVersion, ids, renames) {
  if (!Array.isArray(ids) || ids.length === 0) {
    throw new ChecklistUsageError('USAGE', 'At least one item id is required.');
  }
  const byId = new Map();
  for (const section of doc.sections || []) {
    for (const item of section.items || []) byId.set(item.id, { item, sectionId: section.id });
  }
  const unknown = [];
  const renamed = {};
  const wanted = [];
  for (const id of ids) {
    const current = typeof id === 'string' ? resolveItemId(id, renames) : id;
    if (typeof current !== 'string' || !byId.has(current)) {
      if (!unknown.includes(id)) unknown.push(id);
      continue;
    }
    if (current !== id) renamed[id] = current;
    if (!wanted.includes(current)) wanted.push(current);
  }
  if (unknown.length) {
    throw new ChecklistUsageError(
      'USAGE',
      `Unknown item ${unknown.length === 1 ? 'id' : 'ids'}: ${unknown.map(shown).join(', ')}.`
    );
  }
  const items = wanted.map((id) => {
    const { item, sectionId } = byId.get(id);
    const out = {};
    for (const field of ITEM_FIELDS) out[field] = fieldValue(item, sectionId, field);
    return out;
  });
  return { checklist_version: checklistVersion(packageVersion), items, renamed };
}

/**
 * The symptoms in troubleshooting.yaml. With no query, every symptom's id and title. With a query,
 * the symptoms whose id, title or an alias contains it, ignoring case, each with its diagnosis and
 * its checklist items as id, title and priority. A query that is exactly a symptom's id, ignoring
 * case, returns only that symptom, so a caller looking one up by id never gets the others whose
 * text happens to contain it. A symptom that cites an id no checklist item has,
 * even after renames, is a content bug, so it throws a plain Error rather than a usage error.
 */
export function findSymptoms(doc, packageVersion, troubleshooting, query, renames) {
  const symptoms = troubleshooting?.symptoms;
  if (!Array.isArray(symptoms)) throw new Error('The troubleshooting document has no symptoms list.');
  if (query === undefined || query === null) {
    return {
      checklist_version: checklistVersion(packageVersion),
      symptoms: symptoms.map((symptom) => ({ id: symptom.id, title: symptom.title })),
    };
  }
  if (typeof query !== 'string' || query.trim() === '') {
    throw new ChecklistUsageError('USAGE', 'The symptom query is empty; leave it out to list every symptom.');
  }

  const needle = query.trim().toLowerCase();
  const byId = new Map(allItems(doc).map((item) => [item.id, item]));
  const exact = symptoms.filter((symptom) => typeof symptom.id === 'string' && symptom.id.toLowerCase() === needle);
  const matches =
    exact.length > 0
      ? exact
      : symptoms.filter((symptom) =>
          [symptom.id, symptom.title, ...(symptom.aliases || [])].some(
            (text) => typeof text === 'string' && text.toLowerCase().includes(needle)
          )
        );
  return {
    checklist_version: checklistVersion(packageVersion),
    query,
    symptoms: matches.map((symptom) => ({
      id: symptom.id,
      title: symptom.title,
      aliases: symptom.aliases ?? [],
      how_to_know: symptom.how_to_know ?? [],
      likely_causes: symptom.likely_causes ?? [],
      next_steps: symptom.next_steps ?? [],
      nodesource: symptom.nodesource ?? null,
      checklist_items: (symptom.checklist_items || []).map((id) => {
        const item = byId.get(resolveItemId(id, renames));
        if (!item) throw new Error(`Symptom ${symptom.id} cites unknown checklist item ${JSON.stringify(id)}.`);
        return { id: item.id, title: item.title, priority: item.priority };
      }),
    })),
  };
}
