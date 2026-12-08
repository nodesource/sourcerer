// Builds dist/checklist.mjs: one dependency-free ESM file a consumer can vendor and run under
// Node's permission model. The checklist document, the conditions vocabulary from
// scripts/facets.js, id-renames.yaml and troubleshooting.yaml are embedded as JSON, then the
// library and CLI sources are concatenated; the CLI's one relative import (./checklist.mjs) is
// removed because the library is already in the file. The build
// refuses to produce a file with any other non-node: import, so a future dependency can't
// silently make the vendored file need node_modules. The file starts with a shebang, so the
// package can name it as a bin; `node <file>` ignores that line. A license header follows it,
// since consumers vendor the file without LICENSE and LICENSE-CONTENT. The optional argv[2] is
// an output path, which the tests use to avoid dist/; build:package passes a version override.
'use strict';
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const { CONDITIONS } = require('./facets');

const ROOT = path.resolve(__dirname, '..');
// The built file's license header, right after the shebang.
const LICENSE_HEADER = [
  '// Copyright © NodeSource.',
  '// The code in this file is licensed under the MIT License',
  '// (https://opensource.org/license/mit). The checklist content embedded in it is licensed',
  '// under CC BY-ND 4.0 (https://creativecommons.org/licenses/by-nd/4.0/).',
  '// SPDX-License-Identifier: MIT AND CC-BY-ND-4.0',
].join('\n');
const DEFAULT_OUTPUT = path.join(ROOT, 'dist', 'checklist.mjs');
const LIBRARY = path.join(__dirname, 'checklist.mjs');
const CLI = path.join(__dirname, 'checklist-cli.mjs');
const FROM_SPECIFIER = /\bfrom\s+['"]([^'"]+)['"]/g;
const SIDE_EFFECT_IMPORT = /\bimport\s+['"]([^'"]+)['"]/g;
const CLI_IMPORT_LINE = /^[ \t]*import\s+\{[^}\n]*\}\s+from\s+['"]\.\/checklist\.mjs['"];?[ \t]*$/;

/**
 * The import specifiers in a source file, after rejecting forms the build can't concatenate.
 * Scanning `from` and side-effect `import` separately catches a multi-line import too; the CLI's
 * own relative import is removed by line, so it still has to be one line.
 */
function importSpecifiers(source, file) {
  const specifiers = new Set();
  for (const match of source.matchAll(FROM_SPECIFIER)) specifiers.add(match[1]);
  for (const match of source.matchAll(SIDE_EFFECT_IMPORT)) specifiers.add(match[1]);
  if (/\bexport\s+[^;\n]*\bfrom\s+['"]/.test(source)) {
    throw new Error(`${file}: export ... from is not allowed in the vendored module`);
  }
  if (/\bimport\s*\(/.test(source)) {
    throw new Error(`${file}: dynamic import() is not allowed in the vendored module`);
  }
  return [...specifiers];
}

/**
 * Build the single file, writing it to outputPath and returning the path written. `version`
 * overrides package.json's version (a dev build such as 0.1.0-dev.7), which `version` prints.
 */
function build(outputPath = DEFAULT_OUTPUT, { version } = {}) {
  const doc = yaml.load(fs.readFileSync(path.join(ROOT, 'checklist.yaml'), 'utf8'));
  const renames = yaml.load(fs.readFileSync(path.join(ROOT, 'id-renames.yaml'), 'utf8'));
  const troubleshooting = yaml.load(fs.readFileSync(path.join(ROOT, 'troubleshooting.yaml'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const librarySource = fs.readFileSync(LIBRARY, 'utf8');
  const cliSource = fs.readFileSync(CLI, 'utf8');

  for (const specifier of importSpecifiers(librarySource, 'scripts/checklist.mjs')) {
    if (!specifier.startsWith('node:')) {
      throw new Error(
        `scripts/checklist.mjs imports "${specifier}"; only node: builtins are allowed in the vendored module`
      );
    }
  }

  const cliImports = importSpecifiers(cliSource, 'scripts/checklist-cli.mjs');
  const checklistImports = cliImports.filter((specifier) => specifier === './checklist.mjs');
  if (checklistImports.length !== 1) {
    throw new Error(
      `scripts/checklist-cli.mjs must import ./checklist.mjs exactly once; found ${checklistImports.length}`
    );
  }
  for (const specifier of cliImports) {
    if (specifier !== './checklist.mjs' && !specifier.startsWith('node:')) {
      throw new Error(
        `scripts/checklist-cli.mjs imports "${specifier}"; only node: builtins and ./checklist.mjs are allowed`
      );
    }
  }

  const cliLines = cliSource.split('\n');
  const importLines = cliLines
    .map((line, index) => (CLI_IMPORT_LINE.test(line) ? index : -1))
    .filter((index) => index >= 0);
  if (importLines.length !== 1) {
    throw new Error(
      `scripts/checklist-cli.mjs must have exactly one ./checklist.mjs import line; found ${importLines.length}`
    );
  }
  cliLines.splice(importLines[0], 1);
  const cliWithoutImport = cliLines.join('\n');

  const packageVersion = version === undefined ? pkg.version : version;
  const banner = [
    '#!/usr/bin/env node',
    LICENSE_HEADER,
    '// GENERATED FILE — do not edit.',
    '// Source: scripts/checklist.mjs, scripts/checklist-cli.mjs, checklist.yaml, scripts/facets.js (CONDITIONS), id-renames.yaml and troubleshooting.yaml; regenerate with `npm run build:module`.',
    '',
  ].join('\n');
  const output = [
    banner,
    `const DOC = ${JSON.stringify(doc)};`,
    `const CONDITIONS = ${JSON.stringify(CONDITIONS)};`,
    `const RENAMES = ${JSON.stringify(renames)};`,
    `const TROUBLESHOOTING = ${JSON.stringify(troubleshooting)};`,
    `const PACKAGE_VERSION = '${String(packageVersion).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}';`,
    '',
    librarySource.trim(),
    '',
    cliWithoutImport.trim(),
    '',
    // browse serves the web/dist folder next to this file, where the package puts it.
    "process.exitCode = await run(process.argv.slice(2), { doc: DOC, conditions: CONDITIONS, packageVersion: PACKAGE_VERSION, renames: RENAMES, troubleshooting: TROUBLESHOOTING, webRoot: new URL('web/dist/', import.meta.url), stdout: process.stdout, stderr: process.stderr });",
    '',
  ].join('\n');

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, output);
  return outputPath;
}

module.exports = { build };

if (require.main === module) {
  const outputPath = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_OUTPUT;
  const written = build(outputPath);
  console.log(`Wrote ${written} (${fs.statSync(written).size} bytes)`);
}
