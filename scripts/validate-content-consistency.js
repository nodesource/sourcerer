// Content-consistency checks that don't fit validate-facets.js's controlled-vocabulary
// shape, but protect against exactly the kinds of drift this repo has already hit once by hand
// (a leaked personal MCP server name, a punctuation glitch from a batch edit, a stale §N
// cross-reference after a section reorganization). Run as part of `npm run build` so manual
// content edits get the same safety net as facet edits already do.
'use strict';
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const { REGULATORY_FRAMEWORKS, CONDITIONS } = require('./facets');

const ROOT = path.resolve(__dirname, '..');
const doc = yaml.load(fs.readFileSync(path.join(ROOT, 'checklist.yaml'), 'utf8'));

const errors = [];
const allItems = [];
for (const section of doc.sections) {
  for (const item of section.items) allItems.push(item);
}

// 1. verify_hook may only name nsolid-plugin's own actual, shipped MCP servers by name
// (mcp__nsolid__*, mcp__ncm__*, mcp__ns-benchmark__*; the 6.x Console's nsolid-console server is gone on
// this branch, which targets N|Solid Console 7) — every other backend must be
// described by capability, never a specific server name. Caught once already: mcp__grafana-saas__query_loki_logs, one author's own personal
// Grafana MCP connection, baked into 9 items' verify_hook text.
const ALLOWED_MCP_SERVERS = new Set(['nsolid', 'ncm', 'ns-benchmark']);
for (const item of allItems) {
  for (const m of item.verify_hook.matchAll(/mcp__([\w-]+)__/g)) {
    if (!ALLOWED_MCP_SERVERS.has(m[1])) {
      errors.push(`${item.id}: verify_hook names "mcp__${m[1]}__*", not one of nsolid-plugin's own shipped MCP servers (${[...ALLOWED_MCP_SERVERS].join(', ')}) — describe this backend by capability instead`);
    }
  }
}

// 2. observe.mechanisms is derived from observe.text's bolded labels — editing one without the
// other desyncs them.
for (const item of allItems) {
  const textLabels = [...item.observe.text.matchAll(/\*\*([^*]+)\*\*/g)].map(m => m[1]);
  const mechs = item.observe.mechanisms;
  const textNotInMechs = textLabels.filter(l => !mechs.some(m => m.includes(l) || l.includes(m)));
  const mechsNotInText = mechs.filter(m => !textLabels.some(l => l.includes(m) || m.includes(l)));
  if (textNotInMechs.length) {
    errors.push(`${item.id}: observe.text bolds ${textNotInMechs.map(l => `"${l}"`).join(', ')} with no matching value in observe.mechanisms`);
  }
  if (mechsNotInText.length) {
    errors.push(`${item.id}: observe.mechanisms lists ${mechsNotInText.map(m => `"${m}"`).join(', ')} with no matching bolded label in observe.text`);
  }
}

// 3. facets.nsolid_live_verifiable must stay in sync with whether verify_hook actually names a
// real N|Solid MCP tool — recomputed with the exact rule used to populate it originally, so a
// hand-edit to either side that drifts from the other fails the build instead of silently lying.
for (const item of allItems) {
  const expected = /mcp__nsolid__|mcp__ncm__/.test(item.verify_hook);
  if (item.facets.nsolid_live_verifiable !== expected) {
    errors.push(`${item.id}: facets.nsolid_live_verifiable is ${item.facets.nsolid_live_verifiable}, but verify_hook ${expected ? 'does' : "doesn't"} reference an nsolid/ncm MCP tool — keep this facet in sync with verify_hook`);
  }
}

// 4. §N cross-references must resolve to a current section number. Deliberately excludes legal
// citations (HIPAA §164, CCPA §1798.105, PCI-DSS §3.5) via a preceding-keyword check and a
// decimal-subsection exclusion. Renumbering a section lets these go stale silently, and nothing
// else in the build checks them.
const VALID_SECTION_NUMBERS = new Set(doc.sections.map(s => s.number));
const LEGAL_CITATION_BEFORE = /(HIPAA|GDPR|CCPA|CPRA|PCI[- ]?DSS|CFR|U\.S\.C\.?|Art\.?)\s*$/i;

function walkStrings(value, at, visit) {
  if (typeof value === 'string') { visit(value, at); return; }
  if (Array.isArray(value)) { value.forEach((v, i) => walkStrings(v, `${at}[${i}]`, visit)); return; }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) walkStrings(v, at ? `${at}.${k}` : k, visit);
  }
}

walkStrings(doc, '', (text, at) => {
  for (const m of text.matchAll(/§(\d+)(?!\.\d)/g)) {
    const before = text.slice(Math.max(0, m.index - 20), m.index);
    if (LEGAL_CITATION_BEFORE.test(before)) continue;
    const num = Number(m[1]);
    if (!VALID_SECTION_NUMBERS.has(num)) {
      errors.push(`${at}: references "§${num}", which isn't a current section number (1-${doc.sections.length}) — a stale cross-reference from a section renumbering, or a legal citation this check's keyword list doesn't yet recognize`);
    }
  }
});

// 5. A regulatory-framework keyword mentioned in an item's own prose should be reflected in its
// regulatory_frameworks[] field — the same gap class that caught two real missing GDPR entries
// earlier (data-flow-lineage-mapping, data-residency-compliance). Keyword -> the exact
// REGULATORY_FRAMEWORKS entry it implies; matched loosely (the framework's leading word) since the
// field's values carry a parenthetical the prose mention won't.
const REGULATORY_KEYWORDS = {
  GDPR: 'GDPR',
  HIPAA: 'HIPAA',
  'PCI-DSS': 'PCI-DSS',
  'PCI DSS': 'PCI-DSS',
  CCPA: 'CCPA/CPRA',
  CPRA: 'CCPA/CPRA',
  'ADA Title III': 'ADA Title III',
  'European Accessibility Act': 'European Accessibility Act',
  'Executive Order 14028': 'Executive Order 14028',
  'Cyber Resilience Act': 'Cyber Resilience Act',
};

for (const item of allItems) {
  const haystack = [item.description, item.verify_once, item.observe.text, item.verify_hook].join(' ');
  for (const [keyword, frameworkPrefix] of Object.entries(REGULATORY_KEYWORDS)) {
    if (!haystack.includes(keyword)) continue;
    const covered = (item.regulatory_frameworks || []).some(f => f.startsWith(frameworkPrefix));
    if (!covered) {
      errors.push(`${item.id}: mentions "${keyword}" in its own text but regulatory_frameworks is ${JSON.stringify(item.regulatory_frameworks)} — add the matching entry, or if the mention isn't actually a regulatory driver for this item, leave a note explaining why`);
    }
  }
}

// 6–10 use nodesource-capabilities.yaml (the grounded registry of what NodeSource tools actually
// do) and extend coverage beyond checklist items to the preamble, appendices, troubleshooting.yaml,
// and glossary.yaml — the troubleshooting guide's "anomaly detection if connected via N|Solid"
// shipped precisely because nothing checked that file.
const registry = yaml.load(fs.readFileSync(path.join(ROOT, 'nodesource-capabilities.yaml'), 'utf8'));
const troubleshooting = yaml.load(fs.readFileSync(path.join(ROOT, 'troubleshooting.yaml'), 'utf8'));
const glossary = yaml.load(fs.readFileSync(path.join(ROOT, 'glossary.yaml'), 'utf8'));
// The condition sentences an item's applies_if names live in scripts/facets.js, not checklist.yaml,
// but they print as checklist text, so they get the same checks.
const contentRoots = { 'checklist.yaml': doc, 'troubleshooting.yaml': troubleshooting, 'glossary.yaml': glossary, CONDITIONS };
const forEachContentString = (visit) => {
  for (const [file, root] of Object.entries(contentRoots)) walkStrings(root, file, visit);
};

// 6. Every MCP tool named anywhere must be a real tool on one of nsolid-plugin's servers, and
// Appendix A/B must name only registry tools (Appendix B must list every registry tool, too).
const registryTools = new Set();
for (const [server, tools] of Object.entries(registry.mcp_tools)) {
  for (const tool of Object.keys(tools)) registryTools.add(`${server}:${tool}`);
}
forEachContentString((text, at) => {
  for (const m of text.matchAll(/mcp__([\w-]+)__([\w-]+)/g)) {
    if (!registryTools.has(`${m[1]}:${m[2]}`)) {
      errors.push(`${at}: names "mcp__${m[1]}__${m[2]}", which isn't in nodesource-capabilities.yaml's mcp_tools — check the tool exists and add it there (with what it actually returns) first`);
    }
  }
});
const appendixBTools = new Set();
for (const row of doc.appendix_b.tools) {
  const server = row.name.startsWith('mcp__ncm__') ? 'ncm' : 'nsolid';
  for (const part of row.name.replace(/^mcp__[\w-]+__/, '').split(' / ')) appendixBTools.add(`${server}:${part.trim()}`);
}
for (const t of appendixBTools) {
  if (!registryTools.has(t)) errors.push(`appendix_b: lists "${t}", which isn't in nodesource-capabilities.yaml`);
}
for (const t of registryTools) {
  if (!t.startsWith('ns-benchmark:') && !appendixBTools.has(t)) errors.push(`appendix_b: doesn't list registry tool "${t}" — keep the reference table complete`);
}
for (const row of doc.appendix_a.table) {
  for (const tool of row.mcp_tools) {
    if (!registryTools.has(`nsolid:${tool}`)) errors.push(`appendix_a (${row.area}): names "${tool}", which isn't an nsolid tool in nodesource-capabilities.yaml`);
  }
}

// 7. A backticked N|Solid event name must be one the console, MCP, or webhooks actually emit.
const knownEvents = new Set(Object.values(registry.events).flat());
forEachContentString((text, at) => {
  for (const m of text.matchAll(/`((?:nsolid-)?(?:agent|process|module)-[a-z-]+|[a-z-]*vulnerabilit[a-z]*-[a-z-]+)`/g)) {
    if (!knownEvents.has(m[1])) errors.push(`${at}: names the event "${m[1]}", which isn't in nodesource-capabilities.yaml's events — use the real event name for the surface being described`);
  }
});
// 7b. An event type a hook or pitch filters on (`type == "exit"`, `types: ["exit"]`, `type: "exit"`) must be
// a process event Console 7 records, or a span type (search_spans filters on `type` too). The 6.x
// kebab-case names fail check 8's retractions; this catches a misspelled snake_case one.
const typeValues = new Set([...registry.events.agent_events, ...registry.span_types]);
const typeFilters = /\btypes?\s*(?:==|:)\s*(?:\[([^\]]*)\]|"([^"]+)")/g;
for (const item of allItems) {
  for (const text of [item.verify_hook, item.nodesource && item.nodesource.pitch]) {
    for (const m of (text || '').matchAll(typeFilters)) {
      const values = m[2] ? [m[2]] : [...m[1].matchAll(/"([^"]+)"/g)].map((v) => v[1]);
      for (const v of values) {
        if (!typeValues.has(v)) errors.push(`${item.id}: filters on type "${v}", which isn't a Console 7 process event (${registry.events.agent_events.join(', ')}) or span type — check nodesource-capabilities.yaml`);
      }
    }
  }
}

// 8. Retracted or never-true claims fail wherever they appear.
const retracted = registry.retracted_claims.map((c) => ({ re: new RegExp(c.pattern, 'i'), why: c.why }));
forEachContentString((text, at) => {
  for (const { re, why } of retracted) {
    const m = text.match(re);
    if (m) errors.push(`${at}: contains "${m[0].slice(0, 80)}" — ${why}`);
  }
});

// 9. Vendor-neutral fields don't name competing commercial products: name the
// capability. NodeSource pitches and appendices are exempt; neutral open-source tools are fine.
const COMPETITOR_NAMES = /\b(Datadog|New Relic|Dynatrace|Sentry|Snyk|Chainguard|HeroDevs|TuxCare|FOSSA|Codecov|Coveralls|BuildPulse|Opsgenie|Splunk|AppDynamics|Honeycomb|Instana|Aikido|Endor Labs|Sonatype|JFrog)\b|(?<!Web)\bSocket\b(?!\.IO)/;
const neutralFields = (item) => ({ description: item.description, verify_once: item.verify_once, 'observe.text': item.observe.text, verify_hook: item.verify_hook });
for (const item of allItems) {
  for (const [field, text] of Object.entries(neutralFields(item))) {
    const m = text.match(COMPETITOR_NAMES);
    if (m) errors.push(`${item.id}.${field}: names "${m[0]}" in a vendor-neutral field — describe the capability instead`);
  }
}
for (const s of troubleshooting.symptoms) {
  walkStrings({ how_to_know: s.how_to_know, likely_causes: s.likely_causes, next_steps: s.next_steps }, `troubleshooting.yaml:${s.id}`, (text, at) => {
    const m = text.match(COMPETITOR_NAMES);
    if (m) errors.push(`${at}: names "${m[0]}" — describe the capability instead`);
  });
}

// 11. A troubleshooting symptom's optional NodeSource callout uses the same vocabularies as items.
const { NODESOURCE_PRODUCTS, NODESOURCE_COVERAGE } = require('./facets');
for (const s of troubleshooting.symptoms) {
  if (s.nodesource === undefined || s.nodesource === null) continue;
  const ns = s.nodesource;
  if (!NODESOURCE_PRODUCTS.includes(ns.product)) errors.push(`troubleshooting.yaml:${s.id}: nodesource.product ${JSON.stringify(ns.product)} isn't one of ${NODESOURCE_PRODUCTS.join(', ')}`);
  if (!NODESOURCE_COVERAGE.includes(ns.coverage)) errors.push(`troubleshooting.yaml:${s.id}: nodesource.coverage ${JSON.stringify(ns.coverage)} isn't one of ${NODESOURCE_COVERAGE.join(', ')}`);
  if (typeof ns.pitch !== 'string' || !ns.pitch.trim()) errors.push(`troubleshooting.yaml:${s.id}: nodesource.pitch must be a non-empty string`);
}

// 13. checks[] must stay a faithful decomposition of verify_once: every backticked span in
// verify_once (a command, flag, config key, tool, or file name) has to appear in some check or
// pass_if. Editing verify_once without updating checks (or vice versa) fails here.
for (const item of allItems) {
  if (!Array.isArray(item.checks)) continue;
  const checksText = item.checks.map((c) => `${c.check} ${c.pass_if}`).join(' ');
  for (const m of item.verify_once.matchAll(/`[^`]+`/g)) {
    if (!checksText.includes(m[0])) errors.push(`${item.id}: verify_once mentions ${m[0]} but no check or pass_if does — keep checks[] in sync with verify_once`);
  }
}

// 12. id-renames.yaml: every rename target must exist, and no renamed-away id may be reused.
const renames = yaml.load(fs.readFileSync(path.join(ROOT, 'id-renames.yaml'), 'utf8')).renames;
for (const batch of renames) {
  for (const [from, to] of Object.entries(batch.map)) {
    if (!allItems.some((i) => i.id === to)) errors.push(`id-renames.yaml (${batch.date}): target "${to}" isn't a current item id`);
    if (allItems.some((i) => i.id === from)) errors.push(`id-renames.yaml (${batch.date}): renamed-away id "${from}" is in use again — pick a different id`);
  }
}

// 10. A backticked `section-id.item-slug` reference must resolve to a current item, so cross-
// references survive renames the same way troubleshooting.yaml's checklist_items already do.
const itemIds = new Set(allItems.map((i) => i.id));
const sectionIds = new Set(doc.sections.map((s) => s.id));
forEachContentString((text, at) => {
  for (const m of text.matchAll(/`([a-z0-9]+(?:-[a-z0-9]+)*)\.([a-z0-9]+(?:-[a-z0-9]+)*)`/g)) {
    if (sectionIds.has(m[1]) && !itemIds.has(`${m[1]}.${m[2]}`)) {
      errors.push(`${at}: references \`${m[1]}.${m[2]}\`, which isn't a current checklist item id`);
    }
  }
});

// Appendix E's `related` lists hold bare item ids (rendered with backticks), so check 10's
// backtick scan doesn't see them; resolve them here instead.
for (const row of doc.appendix_e.table) {
  for (const id of row.related) {
    if (!itemIds.has(id)) errors.push(`appendix_e (${row.pitfall}): related "${id}" isn't a current checklist item id`);
  }
}

// 14. decision_record: present exactly on the items tagged `decision-record` (adr-pack/ is
// generated from it), with a question, a quoted 'YYYY-MM-DD' updated date (unquoted, js-yaml
// loads it as a Date), and at least two named, described options. Its text is a vendor-neutral
// field like any other.
for (const item of allItems) {
  const tagged = (item.facets.topics || []).includes('decision-record');
  const dr = item.decision_record;
  if (!tagged) {
    if (dr !== undefined) errors.push(`${item.id}: has a decision_record but isn't tagged decision-record — tag it (it becomes an ADR pack entry) or remove the field`);
    continue;
  }
  if (!dr || typeof dr !== 'object') {
    errors.push(`${item.id}: is tagged decision-record but has no decision_record (question, updated, options) — adr-pack/ is generated from it`);
    continue;
  }
  if (typeof dr.question !== 'string' || !dr.question.trim().endsWith('?')) errors.push(`${item.id}: decision_record.question must be a question, ending in "?"`);
  if (typeof dr.updated !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dr.updated)) errors.push(`${item.id}: decision_record.updated must be a quoted 'YYYY-MM-DD' date`);
  if (!Array.isArray(dr.options) || dr.options.length < 2) {
    errors.push(`${item.id}: decision_record.options needs at least two options`);
  } else {
    dr.options.forEach((o, i) => {
      if (!o || typeof o.name !== 'string' || !o.name.trim() || typeof o.description !== 'string' || !o.description.trim()) {
        errors.push(`${item.id}: decision_record.options[${i}] needs a name and a description`);
      }
      if (o && o.adr_title !== undefined && !(typeof o.adr_title === 'string' && o.adr_title.trim())) {
        errors.push(`${item.id}: decision_record.options[${i}].adr_title must be a non-empty string (the ADR's title if this option is chosen)`);
      }
      for (const key of ['pros', 'cons']) {
        if (o && o[key] !== undefined && !(Array.isArray(o[key]) && o[key].every((s) => typeof s === 'string' && s.trim()))) {
          errors.push(`${item.id}: decision_record.options[${i}].${key} must be a list of strings`);
        }
      }
    });
  }
  walkStrings(dr, `${item.id}.decision_record`, (text, at) => {
    const m = text.match(COMPETITOR_NAMES);
    if (m) errors.push(`${at}: names "${m[0]}" in a vendor-neutral field — describe the capability instead`);
  });
}

// 15. profiles: scope records (adr-pack/ entries ahead of the decision-record items). Each list
// is the set of rows a team marks yes, no or undetermined. The regulatory list must name exactly
// REGULATORY_FRAMEWORKS, so a new regime can't ship without the fact that decides it; every
// voluntary row must match some item's compliance tag, so the list stays about this checklist.
const { ROLES, TOPICS } = require('./facets');
const PROFILE_TAG_FIELDS = ['regulatory_frameworks', 'compliance'];
const decisionSlugs = new Set(allItems.filter((i) => i.decision_record).map((i) => i.id.slice(i.id.indexOf('.') + 1)));
const profileIds = new Set();
for (const [pi, p] of (doc.profiles || []).entries()) {
  const at = `profiles[${pi}]${p && p.id ? ` (${p.id})` : ''}`;
  const str = (v) => typeof v === 'string' && v.trim() !== '';
  if (!p || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.id || '')) { errors.push(`${at}: needs a kebab-case id`); continue; }
  if (profileIds.has(p.id)) errors.push(`${at}: duplicate profile id`);
  profileIds.add(p.id);
  if (decisionSlugs.has(p.id)) errors.push(`${at}: id matches a decision-record item's slug, so their adr-pack/madr/ files would collide`);
  for (const key of ['title', 'context']) if (!str(p[key])) errors.push(`${at}: ${key} must be a non-empty string`);
  if (!str(p.question) || !p.question.trim().endsWith('?')) errors.push(`${at}: question must be a question, ending in "?"`);
  if (typeof p.updated !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(p.updated)) errors.push(`${at}: updated must be a quoted 'YYYY-MM-DD' date`);
  for (const r of p.roles || []) if (!ROLES.includes(r)) errors.push(`${at}: role "${r}" isn't in scripts/facets.js ROLES`);
  for (const t of p.topics || []) if (!TOPICS.includes(t)) errors.push(`${at}: topic "${t}" isn't in scripts/facets.js TOPICS`);
  if (!Array.isArray(p.confirmation) || !p.confirmation.length || !p.confirmation.every(str)) errors.push(`${at}: confirmation must be a non-empty list of strings`);
  if (!Array.isArray(p.lists) || !p.lists.length) { errors.push(`${at}: lists must be a non-empty list`); continue; }
  for (const [li, list] of p.lists.entries()) {
    const lat = `${at}.lists[${li}]`;
    if (!str(list.heading) || list.heading === 'Scope' || list.heading === 'More Information') errors.push(`${lat}: heading must be a string other than "Scope" (adrctl reserves it) or "More Information"`);
    if (!str(list.intro)) errors.push(`${lat}: intro must be a non-empty string`);
    if (!PROFILE_TAG_FIELDS.includes(list.tag_field)) errors.push(`${lat}: tag_field must be one of ${PROFILE_TAG_FIELDS.join(', ')}`);
    const entries = Array.isArray(list.entries) ? list.entries : [];
    if (!entries.length) errors.push(`${lat}: entries must be a non-empty list`);
    for (const e of entries) {
      if (!str(e.name) || !str(e.applies_when)) errors.push(`${lat}: every entry needs a name and an applies_when`);
      if (list.tag_field === 'compliance') {
        const prefix = e.tag_prefix || e.name;
        if (!allItems.some((i) => (i.compliance || []).some((c) => c.startsWith(prefix)))) errors.push(`${lat}: "${e.name}" matches no item's compliance tag (prefix "${prefix}")`);
      }
    }
    if (list.tag_field === 'regulatory_frameworks') {
      const names = entries.map((e) => e.name);
      for (const r of REGULATORY_FRAMEWORKS) if (!names.includes(r)) errors.push(`${lat}: has no row for "${r}" — every REGULATORY_FRAMEWORKS value needs the fact that decides it`);
      for (const n of names) if (!REGULATORY_FRAMEWORKS.includes(n)) errors.push(`${lat}: "${n}" isn't a REGULATORY_FRAMEWORKS value`);
    }
  }
  walkStrings(p, at, (text, sat) => {
    const m = text.match(COMPETITOR_NAMES);
    if (m) errors.push(`${sat}: names "${m[0]}" in a vendor-neutral field — describe the capability instead`);
  });
}

if (errors.length) {
  console.error(`content-consistency validation failed with ${errors.length} error(s):\n`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

const total = allItems.length;
console.log(`Validated content consistency (MCP naming, observe sync, nsolid facet, §N refs, regulatory keywords, registry tools/events, retracted claims, neutral-field vendor names, item-id refs, decision records, profiles) on all ${total} items plus appendices, troubleshooting, and glossary — OK`);
