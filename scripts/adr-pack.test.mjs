// `npm test`: the decided MADR the web app's decision form downloads (withDecision + toMadr),
// a profile's scope-table entry, and the entries' public names and source URNs (sourcerer#15).
// The open-question previews are covered by regenerating adr-pack/ and reviewing the diff.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { packFor, parseSourceUri, sourceUri, withDecision, withScope, toMadr } from './adr-pack.mjs';

const doc = {
  sections: [
    {
      id: 'arch',
      number: 1,
      title: 'Architecture',
      items: [
        {
          id: 'arch.one-package-manager',
          priority: 'important',
          applies_if: null,
          rule: 'The repository uses one package manager.',
          description: ' Two lockfiles drift apart.',
          checks: [{ check: 'Count the lockfiles.', pass_if: 'there is one.' }],
          observe: { text: 'A CI gate fails on a second lockfile.' },
          facets: { topics: ['decision-record'], roles: ['architect'] },
          decision_record: {
            question: 'Which package manager does the repository use?',
            updated: '2026-10-07',
            options: [
              { name: 'npm', description: 'The default.' },
              { name: 'pnpm', description: 'Strict about undeclared dependencies.' },
            ],
          },
        },
      ],
    },
  ],
};
const [entry] = packFor(doc, '0.0.0').adrs;
const blank = { option: 'pnpm', because: '', title: '', positive: [], negative: [], deciders: [], accepted: false, date: '2026-10-08' };
const decided = (answers) => toMadr(withDecision(entry, { ...blank, ...answers }));

test('records the chosen option, why, consequences and decision makers', () => {
  const madr = decided({
    because: 'it rejects undeclared dependencies.',
    title: 'Use pnpm as the only package manager',
    positive: ['one lockfile'],
    negative: ['Corepack must be installed from Node 25'],
    deciders: ['Ana', 'Bo Li'],
    accepted: true,
  });
  assert.match(madr, /^status: accepted\ndate: 2026-10-08\ndecision-makers: \[Ana, "Bo Li"\]$/m);
  assert.match(madr, /^# Use pnpm as the only package manager$/m);
  assert.match(madr, /^Chosen option: "pnpm", because it rejects undeclared dependencies\.$/m);
  assert.match(madr, /### Consequences\n\n\* Good, because one lockfile\n\* Bad, because Corepack must be installed from Node 25\n/);
});

test('a profile comes first, as a scope table to fill in, its options the answers a row can take', () => {
  const profile = {
    id: 'market-scope',
    title: 'Market scope',
    question: 'Which markets does the service sell in?',
    updated: '2026-10-08',
    context: 'Markets decide which laws apply.',
    lists: [{ heading: 'Markets', intro: 'Where it sells.', tag_field: 'regulatory_frameworks', entries: [{ name: 'EU', applies_when: 'it sells in the EU | EEA' }] }],
    confirmation: ['Every row is set.'],
  };
  const { adrs } = packFor({ ...doc, profiles: [profile] }, '0.0.0');
  assert.equal(adrs[0].source_uri, 'urn:nodesource:profile:market-scope');
  assert.deepEqual(adrs.map((a) => a.number), [1, 2]);
  const madr = toMadr(adrs[0]);
  assert.match(madr, /^## Markets\n\nWhere it sells\. Set \*\*In scope\*\*/m);
  assert.match(madr, /^\| EU \| it sells in the EU \\\| EEA \| undetermined \|  \|$/m);
  assert.match(madr, /## Considered Options\n\n\* In scope \(`yes`\)\n\* Out of scope \(`no`\)\n\* Not yet determined \(`undetermined`\)\n/);
  assert.doesNotMatch(madr, /undefined|Decision Drivers/);

  const decided = toMadr(
    withScope(adrs[0], profile, {
      rows: { EU: { status: 'no', why: 'We sell only in the US |\nand Canada.' } },
      deciders: ['Ana'],
      accepted: true,
      date: '2026-10-08',
      reviewBy: '2027-04-01',
    })
  );
  assert.match(decided, /^status: accepted\ndate: 2026-10-08\ndecision-makers: \[Ana\]$/m);
  assert.match(decided, /^\| EU \| it sells in the EU \\\| EEA \| no \| We sell only in the US \\\| and Canada\. \|$/m);
  assert.match(decided, /^Out of scope: EU\. Review by 2027-04-01, or sooner if a deciding fact changes\.$/m);
});

test('a new option joins the considered options; empty answers leave nothing behind', () => {
  const madr = decided({ option: 'Bun' });
  assert.match(madr, /^status: proposed$/m);
  assert.match(madr, /^# Which package manager does the repository use\?$/m);
  assert.match(madr, /## Considered Options\n\n\* npm\n\* pnpm\n\* Bun\n/);
  assert.match(madr, /^Chosen option: "Bun"\.$/m);
  assert.doesNotMatch(madr, /undefined|decision-makers|### Consequences|### Bun/);
});

test('the pack names the package, never this repository, in what an imported ADR keeps', () => {
  const profile = {
    id: 'market-scope',
    title: 'Market scope',
    question: 'Which markets does the service sell in?',
    updated: '2026-10-08',
    context: 'Markets decide which laws apply.',
    lists: [{ heading: 'Markets', intro: 'Where it sells.', tag_field: 'regulatory_frameworks', entries: [{ name: 'EU', applies_when: 'it sells in the EU' }] }],
    confirmation: ['Every row is set.'],
  };
  const pack = packFor({ ...doc, profiles: [profile] }, '1.2.3');
  assert.deepEqual(pack.tool, { name: '@nodesource/checklist', version: '1.2.3' });
  // adrctl records repository.name as each imported ADR's source-pack.
  assert.equal(pack.repository.name, '@nodesource/checklist');
  assert.deepEqual(pack.adrs.map((a) => a.source_uri), [
    'urn:nodesource:profile:market-scope',
    'urn:nodesource:checklist-item:arch.one-package-manager',
  ]);
  for (const adr of pack.adrs) {
    assert.match(adr.custom_sections['More Information'], /^From NodeSource's production-readiness checklist, licensed under CC BY 4\.0 \(https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/\): /);
    assert.doesNotMatch(toMadr(adr), /sourcerer/i);
  }
  assert.doesNotMatch(JSON.stringify(pack), /sourcerer/i);
});

test('sourceUri builds the current URNs, and parseSourceUri reads them and the old ones', () => {
  assert.equal(sourceUri('checklist-item', 'arch.one-package-manager'), 'urn:nodesource:checklist-item:arch.one-package-manager');
  assert.equal(sourceUri('profile', 'regulatory-scope'), 'urn:nodesource:profile:regulatory-scope');
  assert.throws(() => sourceUri('schema', 'x'), /Unknown source kind/);

  const item = { kind: 'checklist-item', id: 'arch.one-package-manager', uri: 'urn:nodesource:checklist-item:arch.one-package-manager' };
  const scope = { kind: 'profile', id: 'regulatory-scope', uri: 'urn:nodesource:profile:regulatory-scope' };
  // The current form.
  assert.deepEqual(parseSourceUri('urn:nodesource:checklist-item:arch.one-package-manager'), item);
  assert.deepEqual(parseSourceUri('urn:nodesource:profile:regulatory-scope'), scope);
  // The form ADRs seeded before sourcerer#15 keep, mapped to the current one.
  assert.deepEqual(parseSourceUri('urn:sourcerer:checklist-item:arch.one-package-manager'), item);
  assert.deepEqual(parseSourceUri('urn:sourcerer:profile:regulatory-scope'), scope);

  for (const other of [
    undefined,
    '',
    'urn:nodesource:checklist-item:',
    'urn:sourcerer:profile:',
    'urn:nodesource:schema:verdict-file',
    'urn:example:checklist-item:arch.one-package-manager',
    'https://example.com/adr/0001.md',
  ]) {
    assert.equal(parseSourceUri(other), null, String(other));
  }
});
