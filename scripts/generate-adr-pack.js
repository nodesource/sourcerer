// Renders adr-pack/ from checklist.yaml: a decision pack of the items tagged `decision-record`
// (each a choice the checklist says belongs in a specific, citable ADR), from their
// `decision_record` fields. checklist.yaml is canonical — edit it, then run
// `npm run build:adr-pack` (this script) to regenerate.
//
// adr-pack/pack.json is JSON-ADR v1, the interchange format of the adrs tool
// (https://github.com/joshrotenberg/adrs, schema/json-adr/v1.json), so the same file imports
// with adrctl (`adrctl import`), adrs (`adrs import json`), or anything else that reads it. Each
// entry is an open question: context, options and checkable confirmation rules, no decision.
// adr-pack/madr/ holds MADR previews of the same entries, for reading and reviewing diffs.
// The entries and MADR come from scripts/adr-pack.mjs, which the web app's decision form shares.
// Output is deterministic (no timestamps), so an unchanged checklist regenerates identically.
'use strict';
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const { CONDITIONS } = require('./facets');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'adr-pack');
const doc = yaml.load(fs.readFileSync(path.join(ROOT, 'checklist.yaml'), 'utf8'));

// applies_if holds a condition id; adr-pack.mjs writes the condition's sentence into the context,
// as the web app's decision form does with the sentences web/scripts/build-data.mjs resolves.
for (const section of doc.sections) {
  for (const item of section.items) {
    if (item.applies_if === null) continue;
    if (!Object.hasOwn(CONDITIONS, item.applies_if)) {
      throw new Error(`${item.id}: applies_if names unknown condition ${JSON.stringify(item.applies_if)} (run npm run validate:facets)`);
    }
    item.applies_if = CONDITIONS[item.applies_if];
  }
}
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

const BANNER = '<!-- GENERATED FILE — do not edit. Source: checklist.yaml (its profiles, and decision_record on items tagged decision-record); regenerate with `npm run build:adr-pack`. -->';
// The decision pack is CC BY 4.0, unlike the checklist's other content (CC BY-ND 4.0).
const LICENSE_NOTICE = '<!-- © NodeSource. SPDX-License-Identifier: CC-BY-4.0 (see LICENSE-DECISION-PACK) -->';

function toReadme(adrs, parseSourceUri) {
  const isProfile = (a) => parseSourceUri(a.source_uri)?.kind === 'profile';
  const profiles = adrs.filter(isProfile);
  const options = (a) =>
    !isProfile(a)
      ? a.considered_options.map((o) => o.name.replace(/\|/g, '\\|')).join(' · ')
      : `A scope table: ${Object.keys(a.custom_sections).filter((h) => h !== 'More Information').join(', ').toLowerCase()}, each row yes, no or undetermined`;
  return [
    '# Production-readiness decision pack',
    '',
    BANNER,
    '',
    `Decisions every production Node.js team should record: ${profiles.length} scope record${profiles.length === 1 ? '' : 's'} to settle first`,
    `(what applies to the service), then the ${adrs.length - profiles.length} checklist items tagged \`decision-record\`, each as an open`,
    'question with its options. Every entry has checkable confirmation rules.',
    '[`pack.json`](pack.json) is the pack, in JSON-ADR v1; [`madr/`](madr/) previews each entry.',
    '',
    '| # | Decision to record | Options |',
    '|---|---|---|',
    ...adrs.map((a) => `| ${a.number} | [${a.title.replace(/\|/g, '\\|')}](madr/${path.posix.basename(a.path)}) | ${options(a)} |`),
    '',
    '## Importing',
    '',
    '- **adrctl** (the `adr` agent plugin): `adrctl import <path to this repository or pack.json> --list`,',
    '  then `--select <entries>`. Entries arrive as proposed ADRs with provenance, and',
    '  `adrctl import ... --check` later reports entries this pack has changed.',
    '- **adrs**: `adrs import json pack.json --renumber`. adrs 0.12 keeps only the context, so prefer',
    '  `adrctl import`, which writes files adrs can read.',
    '- **By hand**: copy a preview from `madr/`, number it, and fill in the decision.',
    '',
    '## License',
    '',
    'The decision pack (`pack.json` and `madr/`) is © NodeSource, licensed under',
    '[CC BY 4.0](../LICENSE-DECISION-PACK) (`CC-BY-4.0`): anyone may share and adapt it, commercially too,',
    'with credit to NodeSource. The rest of the checklist content stays under CC BY-ND 4.0.',
    '',
  ].join('\n');
}

// adr-pack.mjs is ESM so the browser can load it too; import() rather than require(), which
// loads ESM only from Node 20.19 and engines allows any Node 20.
import('./adr-pack.mjs').then(({ packFor, parseSourceUri, toMadr }) => {
  const pack = packFor(doc, pkg.version);
  fs.rmSync(path.join(OUT, 'madr'), { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT, 'madr'), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'pack.json'), JSON.stringify(pack, null, 2) + '\n');
  for (const a of pack.adrs) fs.writeFileSync(path.join(ROOT, a.path), toMadr(a, `${BANNER}\n${LICENSE_NOTICE}`));
  fs.writeFileSync(path.join(OUT, 'README.md'), toReadme(pack.adrs, parseSourceUri));
  console.log(`Wrote adr-pack/ (${pack.adrs.length} decision-pack entries)`);
});
