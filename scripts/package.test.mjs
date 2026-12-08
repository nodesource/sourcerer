// Tests for the @nodesource/checklist package (scripts/build-package.js) and the CLI's browse
// command. The package is assembled with a small stand-in for the web build, so the tests need
// neither pnpm nor the web app's dependencies, and they write only to a temp directory.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { load } from 'js-yaml';
import buildPackage from './build-package.js';
import facets from './facets.js';
import { DEFAULT_BROWSE_PORT, run } from './checklist-cli.mjs';
import { withConditions } from './checklist.mjs';
import { parseSourceUri } from './adr-pack.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const doc = load(fs.readFileSync(path.join(ROOT, 'checklist.yaml'), 'utf8'));
const { CONDITIONS } = facets;
const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'checklist-package-test-'));
const VERSION = '0.1.0-test.1';
const ON_WINDOWS = process.platform === 'win32';
// How long a test waits for browse to print its URL, and how long a browse test may run, so a
// broken browse fails the test instead of hanging it.
const OUTPUT_TIMEOUT = 5_000;
const BROWSE_TEST = { timeout: 30_000 };

/** Wait for ready() to return true, polling, or fail after OUTPUT_TIMEOUT. */
async function waitFor(ready, what) {
  const deadline = Date.now() + OUTPUT_TIMEOUT;
  while (!ready()) {
    if (Date.now() > deadline) throw new Error(`Timed out after ${OUTPUT_TIMEOUT} ms waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

after(() => {
  fs.rmSync(TMP_ROOT, { recursive: true, force: true });
});

// A stand-in for web/dist with one file of each kind the console's build has.
const WEB_FILES = {
  'index.html': '<!doctype html><title>Checklist</title><script type="module" src="./assets/app.js"></script>\n',
  'assets/app.js': 'console.log("checklist");\n',
  'assets/app.css': 'body { margin: 0; }\n',
  'favicon.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>\n',
  'THIRD-PARTY-LICENSES.md': '# Licenses\n',
};

function fakeWebDist(dir) {
  for (const [name, contents] of Object.entries(WEB_FILES)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), contents);
  }
  return dir;
}

// One package for every test that needs it: the build embeds the whole checklist, so build once.
let packageDir;
async function assembledPackage() {
  if (!packageDir) {
    packageDir = await buildPackage.assemble({
      outDir: path.join(TMP_ROOT, 'package'),
      version: VERSION,
      webDist: fakeWebDist(path.join(TMP_ROOT, 'web-dist')),
    });
  }
  return packageDir;
}

test('the package refuses a web build without its third-party licenses', async () => {
  const webDist = fakeWebDist(path.join(TMP_ROOT, 'web-dist-no-licenses'));
  fs.rmSync(path.join(webDist, 'THIRD-PARTY-LICENSES.md'));
  await assert.rejects(
    buildPackage.assemble({ outDir: path.join(TMP_ROOT, 'package-no-licenses'), version: VERSION, webDist }),
    /THIRD-PARTY-LICENSES\.md is missing/
  );
});

test("the package ships the web build's third-party licenses", async () => {
  const file = path.join(await assembledPackage(), 'web', 'dist', 'THIRD-PARTY-LICENSES.md');
  assert.equal(fs.readFileSync(file, 'utf8'), WEB_FILES['THIRD-PARTY-LICENSES.md']);
});

/**
 * A fake writable stream that collects what is written and can wait for a complete JSON object.
 * json() fails after OUTPUT_TIMEOUT, or as soon as `running` (run()'s promise) settles first.
 */
function capture() {
  let text = '';
  const waiters = [];
  return {
    stream: {
      write(chunk) {
        text += String(chunk);
        for (const waiter of waiters.splice(0)) waiter();
        return true;
      },
    },
    text: () => text,
    async json(running) {
      let timer;
      const timedOut = new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`No JSON output after ${OUTPUT_TIMEOUT} ms; got ${JSON.stringify(text)}`)),
          OUTPUT_TIMEOUT
        );
      });
      const ended = running?.then((code) => {
        throw new Error(`run() returned ${code} before printing JSON; got ${JSON.stringify(text)}`);
      });
      try {
        while (!text.endsWith('}\n')) {
          await Promise.race([new Promise((resolve) => waiters.push(resolve)), timedOut, ...(ended ? [ended] : [])]);
        }
      } finally {
        clearTimeout(timer);
      }
      return JSON.parse(text);
    },
  };
}

/** One request with the path sent exactly as given, so ../ and %2f reach the server unchanged. */
function request(url, rawPath, method = 'GET') {
  const { hostname, port } = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: hostname, port, path: rawPath, method, agent: false }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

/**
 * Hold 127.0.0.1:port with another server, so browse can't have it. A port that something else
 * already holds is just as taken, so EADDRINUSE leaves it as it is. Returns a close function.
 */
async function holdPort(port) {
  const blocker = net.createServer();
  try {
    await new Promise((resolve, reject) => {
      blocker.once('error', reject);
      blocker.listen(port, '127.0.0.1', resolve);
    });
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    return async () => {};
  }
  return () => new Promise((resolve) => blocker.close(resolve));
}

/** A port that was free a moment ago. */
async function freePort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/** Start the built module's browse in a child process and wait for the URL it prints. */
async function startBrowse(modulePath, args = []) {
  const child = spawn(process.execPath, [modulePath, 'browse', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => (stderr += chunk));
  const exited = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal, stderr })));
  let timer;
  const output = new Promise((resolve, reject) => {
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      if (stdout.endsWith('}\n')) resolve(JSON.parse(stdout));
    });
    child.once('exit', (code) => reject(new Error(`browse exited with ${code} before printing a URL: ${stderr}`)));
    timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`browse printed no URL after ${OUTPUT_TIMEOUT} ms: ${JSON.stringify(stdout)} ${stderr}`));
    }, OUTPUT_TIMEOUT);
  }).finally(() => clearTimeout(timer));
  return { child, output: await output, exited };
}

test('the packed package holds exactly the files allowlist', async () => {
  const dir = await assembledPackage();
  const packRun = spawnSync('npm', ['pack', '--dry-run', '--json'], { cwd: dir, encoding: 'utf8', shell: ON_WINDOWS });
  assert.equal(packRun.status, 0, packRun.stderr);
  const [packed] = JSON.parse(packRun.stdout);
  assert.equal(packed.name, '@nodesource/checklist');
  assert.equal(packed.version, VERSION);
  assert.equal(packed.filename, `nodesource-checklist-${VERSION}.tgz`);
  const expected = [
    'LICENSE',
    'LICENSE-CONTENT',
    'LICENSE-DECISION-PACK',
    'README.md',
    'checklist.json',
    'checklist.mjs',
    'pack.json',
    'package.json',
    'schema/verdict-file.schema.json',
    ...Object.keys(WEB_FILES).map((name) => `web/dist/${name}`),
  ].sort();
  assert.deepEqual(packed.files.map((file) => file.path).sort(), expected);
  // npm keeps a file's executable bit, so the bin runs once installed.
  const module = packed.files.find((file) => file.path === 'checklist.mjs');
  if (!ON_WINDOWS) assert.equal(module.mode & 0o111, 0o111);
});

test("the package's package.json names the package, its licenses, exports, engines and files", async () => {
  const dir = await assembledPackage();
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  assert.deepEqual(Object.keys(manifest), [
    'name',
    'version',
    'description',
    'license',
    'repository',
    'type',
    'bin',
    'exports',
    'engines',
    'files',
  ]);
  assert.equal(manifest.name, '@nodesource/checklist');
  // npm's trusted publishing only accepts a publish from the repository this names.
  assert.deepEqual(manifest.repository, { type: 'git', url: 'git+https://github.com/nodesource/sourcerer.git' });
  assert.equal(manifest.version, VERSION);
  assert.ok(manifest.description.startsWith(buildPackage.DESCRIPTION));
  assert.doesNotMatch(manifest.description, /\n/);
  assert.equal(manifest.license, 'MIT AND CC-BY-ND-4.0 AND CC-BY-4.0');
  assert.equal(manifest.type, 'module');
  assert.deepEqual(manifest.bin, { 'nodesource-checklist': 'checklist.mjs' });
  assert.deepEqual(manifest.exports, {
    './checklist.mjs': './checklist.mjs',
    './checklist.json': './checklist.json',
    './pack.json': './pack.json',
    './schema/verdict-file.schema.json': './schema/verdict-file.schema.json',
    './package.json': './package.json',
  });
  assert.deepEqual(manifest.engines, { node: '>=22.13' });
  assert.deepEqual(manifest.files, buildPackage.FILES);
  assert.deepEqual(manifest.files, [
    'checklist.mjs',
    'checklist.json',
    'pack.json',
    'schema/verdict-file.schema.json',
    'web/dist',
    'LICENSE',
    'LICENSE-CONTENT',
    'LICENSE-DECISION-PACK',
    'README.md',
  ]);

  // The root package.json declares the same three licenses.
  const rootManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(rootManifest.license, manifest.license);
});

test("the package's files carry the checklist, the version override and the three licenses", async () => {
  const dir = await assembledPackage();
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'checklist.json'), 'utf8')), withConditions(doc, CONDITIONS));
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'pack.json'), 'utf8')).tool.version, VERSION);
  for (const name of ['LICENSE', 'LICENSE-CONTENT', 'LICENSE-DECISION-PACK']) {
    assert.equal(fs.readFileSync(path.join(dir, name), 'utf8'), fs.readFileSync(path.join(ROOT, name), 'utf8'));
  }
  assert.match(fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8'), /^MIT License\n\nCopyright \(c\) NodeSource\n/);
  assert.match(fs.readFileSync(path.join(ROOT, 'LICENSE-CONTENT'), 'utf8'), /^Attribution-NoDerivatives 4\.0 International\n/);
  assert.match(fs.readFileSync(path.join(ROOT, 'LICENSE-DECISION-PACK'), 'utf8'), /^Attribution 4\.0 International\n/);

  const modulePath = path.join(dir, 'checklist.mjs');
  assert.match(fs.readFileSync(modulePath, 'utf8'), /^#!\/usr\/bin\/env node\n\/\/ Copyright © NodeSource\.\n(?:\/\/ .*\n)*?\/\/ SPDX-License-Identifier: MIT AND CC-BY-ND-4\.0\n\/\/ GENERATED FILE/);
  const versionRun = spawnSync(process.execPath, [modulePath, 'version'], { encoding: 'utf8' });
  assert.equal(versionRun.status, 0, versionRun.stderr);
  assert.equal(JSON.parse(versionRun.stdout).package_version, VERSION);
  if (!ON_WINDOWS) {
    // The shebang lets the bin run directly, as npm's bin link does.
    const direct = spawnSync(modulePath, ['version'], { encoding: 'utf8' });
    assert.equal(direct.status, 0, direct.stderr);
    assert.equal(JSON.parse(direct.stdout).package_version, VERSION);
  }
});

test("the pack's URNs and names are public (sourcerer#15)", async () => {
  const dir = await assembledPackage();
  const pack = JSON.parse(fs.readFileSync(path.join(dir, 'pack.json'), 'utf8'));
  assert.deepEqual(pack.tool, { name: '@nodesource/checklist', version: VERSION });
  assert.equal(pack.repository.name, '@nodesource/checklist');
  for (const adr of pack.adrs) assert.match(adr.source_uri, /^urn:nodesource:(?:checklist-item|profile):[^:]+$/, adr.title);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'schema', 'verdict-file.schema.json'), 'utf8')).$id, 'urn:nodesource:schema:verdict-file');
});

test("the package's checklist.json and pack.json show each condition's sentence, not its id", async () => {
  const dir = await assembledPackage();
  const packaged = JSON.parse(fs.readFileSync(path.join(dir, 'checklist.json'), 'utf8'));
  const raw = new Map(doc.sections.flatMap((section) => section.items.map((item) => [item.id, item.applies_if ?? null])));
  let scoped = 0;
  for (const section of packaged.sections) {
    for (const item of section.items) {
      assert.equal(item.condition, raw.get(item.id), item.id);
      if (item.condition === null) {
        assert.equal(item.applies_if, null, item.id);
        continue;
      }
      scoped++;
      assert.equal(item.applies_if, CONDITIONS[item.condition], item.id);
      assert.ok(!Object.hasOwn(CONDITIONS, item.applies_if), `${item.id}: applies_if is a condition id`);
    }
  }
  assert.ok(scoped > 0);

  // Each scoped item's ADR context in pack.json says "Applies when <sentence>.", as adr-pack/ does.
  const pack = JSON.parse(fs.readFileSync(path.join(dir, 'pack.json'), 'utf8'));
  let contexts = 0;
  for (const adr of pack.adrs) {
    const { id } = parseSourceUri(adr.source_uri);
    const condition = raw.get(id);
    if (!condition) continue;
    contexts++;
    assert.ok(adr.context.includes(`Applies when ${CONDITIONS[condition]}.`), id);
    assert.ok(!adr.context.includes(`Applies when ${condition}.`), `${id}: pack.json says "Applies when ${condition}."`);
  }
  assert.ok(contexts > 0);
});

test('browse serves the packaged web console, 404s a missing file and refuses traversal', BROWSE_TEST, async () => {
  const dir = await assembledPackage();
  const webRoot = fs.realpathSync(path.join(dir, 'web', 'dist'));
  if (!ON_WINDOWS) fs.symlinkSync(path.join(dir, 'checklist.json'), path.join(webRoot, 'escape.json'));
  // --port 0, so the test doesn't depend on whether the default port is free on this machine.
  const { child, output, exited } = await startBrowse(path.join(dir, 'checklist.mjs'), ['--port', '0']);
  try {
    assert.deepEqual(Object.keys(output), ['checklist_version', 'url', 'root']);
    assert.equal(output.checklist_version, VERSION);
    assert.match(output.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    assert.equal(output.root, webRoot);

    const index = await request(output.url, '/');
    assert.equal(index.status, 200);
    assert.equal(index.headers['content-type'], 'text/html; charset=utf-8');
    assert.equal(index.body, WEB_FILES['index.html']);
    assert.equal((await request(output.url, '/index.html')).body, WEB_FILES['index.html']);

    const types = {
      '/assets/app.js': 'text/javascript; charset=utf-8',
      '/assets/app.css': 'text/css; charset=utf-8',
      '/favicon.svg': 'image/svg+xml',
    };
    for (const [file, type] of Object.entries(types)) {
      const response = await request(output.url, file);
      assert.equal(response.status, 200, file);
      assert.equal(response.headers['content-type'], type, file);
      assert.equal(response.body, WEB_FILES[file.slice(1)], file);
    }

    const head = await request(output.url, '/', 'HEAD');
    assert.equal(head.status, 200);
    assert.equal(head.headers['content-length'], String(Buffer.byteLength(WEB_FILES['index.html'])));
    assert.equal(head.body, '');

    assert.equal((await request(output.url, '/missing.js')).status, 404);
    assert.equal((await request(output.url, '/assets')).status, 404);
    assert.equal((await request(output.url, '/', 'POST')).status, 405);
    assert.equal((await request(output.url, '/%E0%A4%A')).status, 400);

    // Encoded slashes survive URL parsing, so these reach the containment check.
    for (const rawPath of ['/..%2f..%2fchecklist.mjs', '/..%2f..%2fpackage.json', '/assets/..%2f..%2f..%2fpackage.json']) {
      const response = await request(output.url, rawPath);
      assert.equal(response.status, 403, rawPath);
      assert.doesNotMatch(response.body, /GENERATED FILE|@nodesource/);
    }
    // Plain and dot-encoded ../ are resolved by URL parsing before the server sees a path, so
    // they stay inside web/dist and find nothing.
    for (const rawPath of ['/../checklist.mjs', '/%2e%2e/%2e%2e/package.json', '/assets/../../checklist.json']) {
      assert.equal((await request(output.url, rawPath)).status, 404, rawPath);
    }
    if (!ON_WINDOWS) assert.equal((await request(output.url, '/escape.json')).status, 403);
  } finally {
    child.kill('SIGTERM');
  }
  const { code, signal, stderr } = await exited;
  if (!ON_WINDOWS) {
    // SIGTERM closes the server and the module exits cleanly.
    assert.equal(signal, null);
    assert.equal(code, 0, stderr);
    assert.equal(stderr, '');
  }
});

test('browse stops on its AbortSignal and honors --port and --out', BROWSE_TEST, async () => {
  const webRoot = fakeWebDist(path.join(TMP_ROOT, 'web-abort'));
  const stdout = capture();
  const stderr = capture();
  const controller = new AbortController();
  const running = run(['browse', '--port', '0'], {
    doc,
    conditions: CONDITIONS,
    packageVersion: VERSION,
    webRoot,
    signal: controller.signal,
    stdout: stdout.stream,
    stderr: stderr.stream,
  });
  let output;
  try {
    output = await stdout.json(running);
    assert.equal((await request(output.url, '/')).status, 200);
  } finally {
    controller.abort();
  }
  assert.equal(await running, 0);
  assert.equal(stderr.text(), '');
  await assert.rejects(request(output.url, '/'), { code: 'ECONNREFUSED' });

  // --port takes the port asked for; --out writes the same JSON to a file instead of stdout.
  const port = Number(new URL(output.url).port);
  const outPath = path.join(TMP_ROOT, 'browse-out', 'browse.json');
  const outStdout = capture();
  const outController = new AbortController();
  const outRunning = run(['browse', '--port', String(port), '--out', outPath], {
    doc,
    conditions: CONDITIONS,
    packageVersion: VERSION,
    webRoot: pathToFileURL(`${webRoot}/`),
    signal: outController.signal,
    stdout: outStdout.stream,
    stderr: stderr.stream,
  });
  try {
    await waitFor(() => fs.existsSync(outPath), `browse to write ${outPath}`);
    const written = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    assert.equal(written.url, `http://127.0.0.1:${port}/`);
    assert.equal((await request(written.url, '/favicon.svg')).status, 200);
  } finally {
    outController.abort();
  }
  assert.equal(await outRunning, 0);
  assert.equal(outStdout.text(), '');
});

test('browse takes a fixed default port, falls back to a free one when it is taken, and --port wins', BROWSE_TEST, async () => {
  const webRoot = fakeWebDist(path.join(TMP_ROOT, 'web-default-port'));
  const browse = async (args, defaultPort) => {
    const stdout = capture();
    const stderr = capture();
    const controller = new AbortController();
    const running = run(['browse', ...args], {
      doc,
      conditions: CONDITIONS,
      packageVersion: VERSION,
      webRoot,
      signal: controller.signal,
      defaultPort,
      stdout: stdout.stream,
      stderr: stderr.stream,
    });
    try {
      const output = await stdout.json(running);
      assert.equal((await request(output.url, '/')).status, 200);
      return output;
    } finally {
      controller.abort();
      assert.equal(await running, 0, stderr.text());
    }
  };

  // The console's drafts are per origin, so the default port is fixed.
  assert.equal(DEFAULT_BROWSE_PORT, 4717);
  const port = await freePort();
  const free = await browse([], port);
  assert.deepEqual(Object.keys(free), ['checklist_version', 'url', 'root']);
  assert.equal(free.url, `http://127.0.0.1:${port}/`);

  const release = await holdPort(port);
  try {
    // The default port is taken: browse takes a free port and says so.
    const taken = await browse([], port);
    assert.deepEqual(Object.keys(taken), ['checklist_version', 'url', 'root', 'warning']);
    assert.match(taken.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    assert.notEqual(taken.url, `http://127.0.0.1:${port}/`);
    assert.ok(taken.warning.includes(`Port ${port} isn't available`), taken.warning);
    assert.ok(taken.warning.includes(`http://127.0.0.1:${port}/`), taken.warning);

    // --port never falls back, even to the port that is the default.
    const stdout = capture();
    const stderr = capture();
    const code = await run(['browse', '--port', String(port)], {
      doc,
      conditions: CONDITIONS,
      packageVersion: VERSION,
      webRoot,
      defaultPort: port,
      stdout: stdout.stream,
      stderr: stderr.stream,
    });
    assert.equal(code, 3);
    assert.equal(stdout.text(), '');
    const { error } = JSON.parse(stderr.text());
    assert.equal(error.code, 'INTERNAL');
    assert.ok(error.message.includes(`127.0.0.1:${port}: EADDRINUSE`), error.message);
  } finally {
    await release();
  }

  // The built module uses DEFAULT_BROWSE_PORT: with that port taken, it falls back.
  const releaseDefault = await holdPort(DEFAULT_BROWSE_PORT);
  try {
    const { child, output, exited } = await startBrowse(path.join(await assembledPackage(), 'checklist.mjs'));
    child.kill('SIGTERM');
    await exited;
    assert.notEqual(output.url, `http://127.0.0.1:${DEFAULT_BROWSE_PORT}/`);
    assert.ok(output.warning.includes(`Port ${DEFAULT_BROWSE_PORT} isn't available`), output.warning);
  } finally {
    await releaseDefault();
  }
});

test('browse stops cleanly on an AbortSignal that aborts before it is listening', BROWSE_TEST, async () => {
  const webRoot = fakeWebDist(path.join(TMP_ROOT, 'web-early-abort'));
  const signalHandlers = () => process.listenerCount('SIGINT') + process.listenerCount('SIGTERM');
  const handlersBefore = signalHandlers();
  const { listen } = net.Server.prototype;
  const cases = {
    'already aborted': (controller) => controller.abort(),
    // listen calls back asynchronously, so aborting right after the call lands before it does.
    'aborted while listen is pending': (controller) => {
      net.Server.prototype.listen = function (...args) {
        const result = listen.apply(this, args);
        assert.equal(this.listening, false);
        controller.abort();
        return result;
      };
    },
  };
  for (const [name, abortEarly] of Object.entries(cases)) {
    const stdout = capture();
    const stderr = capture();
    const controller = new AbortController();
    abortEarly(controller);
    let code;
    try {
      code = await run(['browse', '--port', '0'], {
        doc,
        conditions: CONDITIONS,
        packageVersion: VERSION,
        webRoot,
        signal: controller.signal,
        stdout: stdout.stream,
        stderr: stderr.stream,
      });
    } finally {
      net.Server.prototype.listen = listen;
    }
    assert.equal(stderr.text(), '', name);
    assert.equal(code, 0, name);
    assert.ok(controller.signal.aborted, name);
    // The same output as any other run of browse, for a server that has already closed.
    const output = JSON.parse(stdout.text());
    assert.deepEqual(Object.keys(output), ['checklist_version', 'url', 'root'], name);
    assert.match(output.url, /^http:\/\/127\.0\.0\.1:\d+\/$/, name);
    await assert.rejects(request(output.url, '/'), { code: 'ECONNREFUSED' }, name);
    assert.equal(signalHandlers(), handlersBefore, name);
    assert.equal(getEventListeners(controller.signal, 'abort').length, 0, name);
  }
});

test('browse without a web build next to the module fails with WEB_NOT_FOUND', BROWSE_TEST, async () => {
  const cases = [
    { webRoot: path.join(TMP_ROOT, 'no-such-dir'), code: 3, error: 'WEB_NOT_FOUND' },
    { webRoot: fs.mkdtempSync(path.join(TMP_ROOT, 'empty-')), code: 3, error: 'WEB_NOT_FOUND' },
    { webRoot: undefined, code: 3, error: 'INTERNAL' },
    { args: ['--port', 'eighty'], code: 2, error: 'USAGE' },
    { args: ['--port', '65536'], code: 2, error: 'USAGE' },
    { args: ['--bogus'], code: 2, error: 'USAGE' },
    { args: ['extra'], code: 2, error: 'USAGE' },
  ];
  for (const testCase of cases) {
    const stdout = capture();
    const stderr = capture();
    const code = await run(['browse', ...(testCase.args || [])], {
      doc,
      conditions: CONDITIONS,
      packageVersion: VERSION,
      webRoot: 'webRoot' in testCase ? testCase.webRoot : path.join(TMP_ROOT, 'web-dist'),
      stdout: stdout.stream,
      stderr: stderr.stream,
    });
    assert.equal(code, testCase.code, testCase.error);
    assert.equal(stdout.text(), '');
    assert.equal(JSON.parse(stderr.text()).error.code, testCase.error);
  }

  // The single-file build looks for web/dist next to itself.
  const dir = fs.mkdtempSync(path.join(TMP_ROOT, 'module-only-'));
  const modulePath = path.join(dir, 'checklist.mjs');
  fs.copyFileSync(path.join(await assembledPackage(), 'checklist.mjs'), modulePath);
  const result = spawnSync(process.execPath, [modulePath, 'browse'], { encoding: 'utf8' });
  assert.equal(result.status, 3);
  assert.equal(result.stdout, '');
  const error = JSON.parse(result.stderr).error;
  assert.equal(error.code, 'WEB_NOT_FOUND');
  assert.ok(error.message.includes(path.join(dir, 'web', 'dist', 'index.html')), error.message);
});
