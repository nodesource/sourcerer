// Builds the @nodesource/checklist package: runs the web build, assembles dist/package/ and
// packs it to dist/nodesource-checklist-<version>.tgz. The package holds the single-file module
// (scripts/build-checklist-module.js), the checklist as JSON, the decision pack, the verdict
// schema, the web console's build, the three licenses and a README; its package.json, written here,
// lists exactly those files. Nothing here publishes.
//
//   npm run build:package                            # version from package.json
//   npm run build:package -- --version 0.1.0-dev.7   # a dev build; package.json is left alone
//
// A prerelease version's description names the sourcerer commit it was built from, as the
// plugin's vendored dev builds always have. The tests call assemble() with a stand-in web build.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { parseArgs } = require('util');
const yaml = require('js-yaml');
const { build: buildModule } = require('./build-checklist-module.js');
const { CONDITIONS } = require('./facets');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const WEB = path.join(ROOT, 'web');
const ON_WINDOWS = process.platform === 'win32';

const NAME = '@nodesource/checklist';
// MIT for the code, CC BY-ND 4.0 for the checklist content, CC BY 4.0 for the decision pack.
const LICENSE = 'MIT AND CC-BY-ND-4.0 AND CC-BY-4.0';
const NODE_ENGINE = '>=22.13';
const DESCRIPTION =
  "NodeSource's production-readiness checklist for Node.js: the checklist as JSON, a CLI module and a local web console.";
// The files allowlist. pack.json and the verdict schema aren't in sourcerer#1's list, but the
// plugin resolves both from the package today, so dropping them would break it.
const FILES = [
  'checklist.mjs',
  'checklist.json',
  'pack.json',
  'schema/verdict-file.schema.json',
  'web/dist',
  'LICENSE',
  'LICENSE-CONTENT',
  'LICENSE-DECISION-PACK',
  'README.md',
];
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/** The package's package.json. The plugin resolves ./checklist.mjs, ./pack.json and the schema. */
function packageJson(version, description) {
  return {
    name: NAME,
    version,
    description,
    license: LICENSE,
    // npm's trusted publishing only accepts a publish from the repository this names.
    repository: { type: 'git', url: 'git+https://github.com/nodesource/sourcerer.git' },
    type: 'module',
    bin: { 'nodesource-checklist': 'checklist.mjs' },
    exports: {
      './checklist.mjs': './checklist.mjs',
      './checklist.json': './checklist.json',
      './pack.json': './pack.json',
      './schema/verdict-file.schema.json': './schema/verdict-file.schema.json',
      './package.json': './package.json',
    },
    engines: { node: NODE_ENGINE },
    files: FILES,
  };
}

function checkVersion(version) {
  if (typeof version !== 'string' || !SEMVER.test(version)) {
    throw new Error(`Not a semver version: ${JSON.stringify(version)}`);
  }
}

/** Run a command, returning its stdout; a failure throws with its stderr. */
function runCommand(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', shell: ON_WINDOWS, ...options });
  if (result.error) throw new Error(`Could not run ${command}: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} exited with ${result.status}${result.stderr ? `:\n${result.stderr}` : ''}`);
  }
  return result.stdout;
}

/** The description: a prerelease names the commit it was built from, and says if the tree was dirty. */
function describe(version) {
  if (!version.includes('-')) return DESCRIPTION;
  try {
    const commit = runCommand('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT }).trim();
    const dirty = runCommand('git', ['status', '--porcelain'], { cwd: ROOT }).trim() !== '';
    return `${DESCRIPTION} Development build from commit ${commit}${dirty ? ' with uncommitted changes' : ''}; not published.`;
  } catch {
    return `${DESCRIPTION} Development build; not published.`;
  }
}

/** Run the web build, passing the version on so the console shows the package's version. */
function buildWeb(version) {
  if (!fs.existsSync(path.join(WEB, 'node_modules'))) {
    throw new Error('web/node_modules is missing. Install the web app first: pnpm --dir web install --frozen-lockfile');
  }
  const result = spawnSync('pnpm', ['--dir', WEB, 'run', 'build'], {
    stdio: 'inherit',
    shell: ON_WINDOWS,
    env: { ...process.env, CHECKLIST_PACKAGE_VERSION: version },
  });
  if (result.error) throw new Error(`Could not run pnpm, which the web app uses: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`The web build failed with exit code ${result.status}.`);
}

/**
 * Write the package into outDir, replacing whatever is there. webDist is the web console's build
 * (web/dist, or a stand-in in the tests). Returns outDir.
 */
async function assemble({ outDir, version, webDist, description }) {
  checkVersion(version);
  if (!fs.existsSync(path.join(webDist, 'index.html'))) {
    throw new Error(`No web build at ${webDist}: index.html is missing`);
  }
  // The console bundles React; its MIT license requires the notice to ship with it (web/vite.config.ts).
  if (!fs.existsSync(path.join(webDist, 'THIRD-PARTY-LICENSES.md'))) {
    throw new Error(`The web build at ${webDist} has no third-party notices: THIRD-PARTY-LICENSES.md is missing`);
  }
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, 'schema'), { recursive: true });

  const modulePath = buildModule(path.join(outDir, 'checklist.mjs'), { version });
  fs.chmodSync(modulePath, 0o755);

  // Resolve each item's condition as the module does: applies_if becomes the condition's
  // sentence and condition keeps its id, so checklist.json and pack.json never show a bare id.
  const { withConditions } = await import('./checklist.mjs');
  const doc = withConditions(yaml.load(fs.readFileSync(path.join(ROOT, 'checklist.yaml'), 'utf8')), CONDITIONS);
  fs.writeFileSync(path.join(outDir, 'checklist.json'), JSON.stringify(doc, null, 2) + '\n');
  // The same pack npm run build:adr-pack writes, with this build's version as the tool version.
  const { packFor } = await import('./adr-pack.mjs');
  fs.writeFileSync(path.join(outDir, 'pack.json'), JSON.stringify(packFor(doc, version), null, 2) + '\n');

  fs.copyFileSync(
    path.join(ROOT, 'schema', 'verdict-file.schema.json'),
    path.join(outDir, 'schema', 'verdict-file.schema.json')
  );
  fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(outDir, 'LICENSE'));
  fs.copyFileSync(path.join(ROOT, 'LICENSE-CONTENT'), path.join(outDir, 'LICENSE-CONTENT'));
  fs.copyFileSync(path.join(ROOT, 'LICENSE-DECISION-PACK'), path.join(outDir, 'LICENSE-DECISION-PACK'));
  fs.copyFileSync(path.join(__dirname, 'package-README.md'), path.join(outDir, 'README.md'));
  fs.cpSync(webDist, path.join(outDir, 'web', 'dist'), { recursive: true });
  fs.writeFileSync(
    path.join(outDir, 'package.json'),
    JSON.stringify(packageJson(version, description === undefined ? describe(version) : description), null, 2) + '\n'
  );
  return outDir;
}

/** Pack packageDir into destination with npm pack, returning npm's summary of the tarball. */
function pack(packageDir, destination) {
  const output = runCommand('npm', ['pack', '--json', '--pack-destination', destination], { cwd: packageDir });
  return JSON.parse(output)[0];
}

async function main() {
  const { values } = parseArgs({ options: { version: { type: 'string' } } });
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const version = values.version === undefined ? pkg.version : values.version;
  checkVersion(version);

  buildWeb(version);
  const packageDir = path.join(DIST, 'package');
  await assemble({ outDir: packageDir, version, webDist: path.join(WEB, 'dist') });
  const packed = pack(packageDir, DIST);
  console.log(`Wrote ${path.relative(ROOT, packageDir)}/ and dist/${packed.filename}`);
  console.log(`${packed.name}@${packed.version}: ${packed.entryCount} files, ${packed.size} bytes packed`);
  console.log(`integrity ${packed.integrity}`);
}

module.exports = { DESCRIPTION, FILES, assemble, pack, packageJson };

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
