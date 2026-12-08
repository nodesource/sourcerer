// One-time (and re-runnable) extraction: parses CHECKLIST.md into checklist.yaml.
// After this, checklist.yaml is canonical — edit it, then run `npm run build:checklist`.
'use strict';
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT = path.resolve(__dirname, '..');
const md = fs.readFileSync(path.join(ROOT, 'CHECKLIST.md'), 'utf8');

const PRIORITY = { '🔴': 'critical', '🟡': 'important', '🟢': 'hardening' };

function slugify(s) {
  return s
    .toLowerCase()
    .replace(/`/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

// --- split the document into zones ---
const tocIdx = md.indexOf('\n## Table of Contents');
const preamble_md = md.slice(0, tocIdx).trimEnd();

const firstSectionIdx = md.indexOf('\n## 1. ');
const appendixAIdx = md.indexOf('\n## ✅ Appendix A:');
const appendixBIdx = md.indexOf('\n## ✅ Appendix B:');

const sectionsZone = md.slice(firstSectionIdx + 1, appendixAIdx).trimEnd();
const appendixAZone = md.slice(appendixAIdx + 1, appendixBIdx).trimEnd();
const appendixBZone = md.slice(appendixBIdx + 1).trimEnd();

// --- parse sections ---
const sectionHeaderRe = /^## (\d+)\. (.+)$/gm;
const headerMatches = [...sectionsZone.matchAll(sectionHeaderRe)];

const itemHeaderRe = /^- \[ \] (🔴|🟡|🟢) \*\*(.+?)\*\*(.*)$/;

function parseItemBlock(block, sectionId, order) {
  const lines = block.split('\n');
  const headerLine = lines[0];
  const m = headerLine.match(itemHeaderRe);
  if (!m) throw new Error('Could not parse item header: ' + headerLine);
  const [, emoji, title, descriptionRest] = m;
  const description = descriptionRest.replace(/\s+$/, '');

  const item = {
    id: `${sectionId}.${slugify(title)}`,
    priority: PRIORITY[emoji],
    title: title.trim(),
    description,
    verify_once: null,
    observe: null,
    verify_hook: null,
    compliance: [],
    nodesource: null,
  };

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    let mm;
    if ((mm = line.match(/^\s{2}- \*Verify once:\* (.*)$/))) {
      item.verify_once = mm[1].trim();
    } else if ((mm = line.match(/^\s{2}- \*Observe continuously:\* (.*)$/))) {
      const text = mm[1].trim();
      const mechanisms = [...text.matchAll(/\*\*(.+?)\*\*/g)].map((x) => x[1]);
      item.observe = { mechanisms, text };
    } else if ((mm = line.match(/^\s{2}- \*Verify the hook \(API\/MCP\):\* (.*)$/))) {
      item.verify_hook = mm[1].trim();
    } else if ((mm = line.match(/^\s{2}- \*\*Compliance:\*\* (.*)$/))) {
      item.compliance = mm[1].trim().split(/,\s+/);
    } else if ((mm = line.match(/^\s{2}- ✅ \*\*NodeSource: ([^:]+):\*\* (.*)$/))) {
      item.nodesource = { product: mm[1].trim(), pitch: mm[2].trim() };
    } else if (line.trim() === '') {
      // ignore
    } else {
      throw new Error(`Unrecognized item sub-line in ${item.id}: ${JSON.stringify(line)}`);
    }
  }
  return item;
}

const sections = [];
for (let i = 0; i < headerMatches.length; i++) {
  const hm = headerMatches[i];
  const number = parseInt(hm[1], 10);
  const title = hm[2].trim();
  const id = slugify(title);
  const start = hm.index + hm[0].length;
  const end = i + 1 < headerMatches.length ? headerMatches[i + 1].index : sectionsZone.length;
  const body = sectionsZone.slice(start, end).trim();

  const firstItemIdx = body.search(/^- \[ \] /m);
  const introRaw = firstItemIdx === -1 ? body : body.slice(0, firstItemIdx).trim();
  const intro = introRaw.length ? introRaw : null;
  const itemsTextRaw = firstItemIdx === -1 ? '' : body.slice(firstItemIdx).trim();
  const itemsText = itemsTextRaw.replace(/\n+---\s*$/, '').trim();

  const itemBlocks = itemsText.length
    ? itemsText.split(/\n(?=- \[ \] )/).map((b) => b.trim())
    : [];

  const items = itemBlocks.map((b, idx) => parseItemBlock(b, id, idx));

  sections.push({ id, number, title, intro, items });
}

// --- parse Appendix A ---
function splitTableRow(line) {
  // split on unescaped "|" only, then unescape "\|" back to a literal pipe
  const cells = line.split(/(?<!\\)\|/).slice(1, -1);
  return cells.map((c) => c.trim().replace(/\\\|/g, '|'));
}

function parseTable(md) {
  const lines = md.split('\n').filter((l) => l.trim().startsWith('|'));
  const rows = lines
    .filter((l) => !/^\|\s*-+\s*\|/.test(l))
    .map(splitTableRow);
  return rows;
}

const appendixATitleMatch = appendixAZone.match(/^## ✅ Appendix A: (.+)$/m);
const appendixATitle = appendixATitleMatch[1].trim();
const aTableStart = appendixAZone.indexOf('\n|');
const aTableLines = appendixAZone.slice(aTableStart).trim();
const aTableEndOfTable = aTableLines.search(/\n\n/);
const aTableBlock = aTableEndOfTable === -1 ? aTableLines : aTableLines.slice(0, aTableEndOfTable);
const aAfterTable =
  aTableEndOfTable === -1
    ? ''
    : aTableLines.slice(aTableEndOfTable).replace(/\n+---\s*$/, '').trim();
const aBeforeTable = appendixAZone
  .slice(appendixATitleMatch.index + appendixATitleMatch[0].length, aTableStart)
  .trim();

const aRows = parseTable(aTableBlock);
const aHeader = aRows.shift();
const appendix_a = {
  title: appendixATitle,
  intro: aBeforeTable,
  table_columns: aHeader,
  table: aRows.map((r) => ({
    area: r[0],
    coverage: r[1],
    mcp_tools: r[2]
      .split(',')
      .map((s) => s.trim().replace(/`/g, ''))
      .filter(Boolean),
  })),
  closing: aAfterTable,
};

// --- parse Appendix B ---
const appendixBTitleMatch = appendixBZone.match(/^## ✅ Appendix B: (.+)$/m);
const appendixBTitle = appendixBTitleMatch[1].trim();
const bTableStart = appendixBZone.indexOf('\n|');
const bTableLines = appendixBZone.slice(bTableStart).trim();
const bTableEndOfTable = bTableLines.search(/\n\n/);
const bTableBlock = bTableEndOfTable === -1 ? bTableLines : bTableLines.slice(0, bTableEndOfTable);
const bAfterTable = bTableEndOfTable === -1 ? '' : bTableLines.slice(bTableEndOfTable).trim();
const bBeforeTable = appendixBZone
  .slice(appendixBTitleMatch.index + appendixBTitleMatch[0].length, bTableStart)
  .trim();

const bRows = parseTable(bTableBlock);
const bHeader = bRows.shift();
const appendix_b = {
  title: appendixBTitle,
  intro: bBeforeTable,
  table_columns: bHeader,
  tools: bRows.map((r) => ({ name: r[0].replace(/`/g, ''), verifies: r[1] })),
  closing: bAfterTable,
};

const doc = {
  schema_version: 1,
  preamble_md,
  sections,
  appendix_a,
  appendix_b,
};

const totalItems = sections.reduce((n, s) => n + s.items.length, 0);
console.log(`Parsed ${sections.length} sections, ${totalItems} items.`);

const outPath = path.join(ROOT, 'checklist.yaml');
fs.writeFileSync(
  outPath,
  yaml.dump(doc, { lineWidth: -1, noRefs: true, quotingType: '"' }),
  'utf8'
);
console.log(`Wrote ${outPath}`);
