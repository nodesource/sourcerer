// The checklist CLI's front end: parse argv, read the facts file, call the library, write JSON.
// Kept separate from the library so the single-file build can concatenate both: this file imports
// only node: builtins and ./checklist.mjs, and the build removes that one relative import. `run`
// returns an exit code instead of calling process.exit, so tests can drive it with fake streams.

import { parseArgs } from 'node:util';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { applicable, applicabilityQuestions, changed, findSymptoms, getItems, score, validateFacts, version, checklistVersion, withConditions, ChecklistUsageError, ChecklistValidationError } from './checklist.mjs';

const EXIT = { ok: 0, input: 1, usage: 2, internal: 3 };
const OUT_OPTION = { out: { type: 'string' } };

/** A CLI failure with the stable code, exit code and optional error list the contract requires. */
class CliError extends Error {
  constructor(code, message, exitCode, errors) {
    super(message);
    this.name = 'CliError';
    this.code = code;
    this.exitCode = exitCode;
    this.errors = errors;
  }
}

/** Split a comma-separated --fields value; the library validates each name. */
function parseFields(value) {
  return value.split(',').map((field) => field.trim());
}

/** Read and parse the facts file, mapping a missing file and invalid JSON to their own codes. */
async function readFacts(file) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      throw new CliError('FILE_NOT_FOUND', `Facts file not found: ${file}`, EXIT.usage);
    }
    // A permission-model denial lands here too. Include Node's code so the caller can tell an
    // access-denied read from a malformed file without parsing prose.
    throw new CliError(
      'INTERNAL',
      `Could not read facts file ${file}: ${error?.code || 'error'}: ${error?.message || error}`,
      EXIT.internal
    );
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new CliError('INVALID_FACTS', `Facts file is not valid JSON: ${error.message}`, EXIT.input, [
      { field: 'facts', message: error.message },
    ]);
  }
}

/**
 * Read, validate and version-check a facts file. Both applicable and score use the same rules,
 * so a facts file that works for one works for the other. `renames` lets a kept answer for a
 * renamed item pass validation, exactly as the changed command resolves old ids.
 */
async function loadFacts(doc, packageVersion, file, renames) {
  const facts = await readFacts(file);
  const check = validateFacts(doc, packageVersion, facts, renames);
  if (check.versionMismatch) {
    throw new CliError(
      'VERSION_MISMATCH',
      `The facts file is for checklist version ${JSON.stringify(facts.checklist_version)}, but this module is ${JSON.stringify(checklistVersion(packageVersion))}.`,
      EXIT.input
    );
  }
  if (check.errors.length) {
    throw new CliError('INVALID_FACTS', 'The facts file is invalid.', EXIT.input, check.errors);
  }
  return facts;
}

/**
 * Expand --results paths into files. A file is itself; a directory contributes its `*.json`
 * files, non-recursively, in name order, so a run over a directory is reproducible.
 */
async function resultsFiles(targets) {
  const files = [];
  for (const target of targets) {
    let info;
    try {
      info = await stat(target);
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        throw new CliError('FILE_NOT_FOUND', `Results path not found: ${target}`, EXIT.usage);
      }
      throw new CliError(
        'INTERNAL',
        `Could not inspect results path ${target}: ${error?.code || 'error'}: ${error?.message || error}`,
        EXIT.internal
      );
    }
    if (!info.isDirectory()) {
      files.push(target);
      continue;
    }
    let entries;
    try {
      entries = await readdir(target, { withFileTypes: true });
    } catch (error) {
      throw new CliError(
        'INTERNAL',
        `Could not read results directory ${target}: ${error?.code || 'error'}: ${error?.message || error}`,
        EXIT.internal
      );
    }
    const names = entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .map((entry) => entry.name)
      .sort();
    for (const name of names) files.push(path.join(target, name));
  }
  return files;
}

/** Read every results file, collecting malformed-file errors so one run reports them together. */
async function readResults(targets) {
  const files = await resultsFiles(targets);
  const results = [];
  const errors = [];
  for (const file of files) {
    let text;
    try {
      text = await readFile(file, 'utf8');
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        throw new CliError('FILE_NOT_FOUND', `Results file not found: ${file}`, EXIT.usage);
      }
      throw new CliError(
        'INTERNAL',
        `Could not read results file ${file}: ${error?.code || 'error'}: ${error?.message || error}`,
        EXIT.internal
      );
    }
    let data;
    try {
      data = JSON.parse(text);
    } catch (error) {
      errors.push({ file, field: 'file', message: `not valid JSON: ${error.message}` });
      continue;
    }
    if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.verdicts)) {
      errors.push({ file, field: 'file', message: 'must be an object with a verdicts array' });
      continue;
    }
    results.push({ file, verdicts: data.verdicts });
  }
  if (errors.length) {
    throw new CliError('INVALID_RESULTS', 'One or more results files are invalid.', EXIT.input, errors);
  }
  return results;
}

/** Read and parse a run.json file; shape errors belong to the library's INVALID_RUN contract. */
async function readRun(file) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      throw new CliError('FILE_NOT_FOUND', `Run file not found: ${file}`, EXIT.usage);
    }
    throw new CliError(
      'INTERNAL',
      `Could not read run file ${file}: ${error?.code || 'error'}: ${error?.message || error}`,
      EXIT.internal
    );
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new CliError('INVALID_RUN', `Run file is not valid JSON: ${file}`, EXIT.input, [
      { field: 'run', message: error.message },
    ]);
  }
}

/**
 * Write atomically: create missing parent directories with mode 0700, write a same-directory temp
 * file with mode 0600 and flag wx, then rename it over the target. On any failure the temp file is
 * removed and the target is left as it was; a half-written JSON file would be worse than none.
 */
async function writeAtomic(file, contents) {
  const directory = path.dirname(file);
  const base = path.basename(file);
  let temp = null;
  try {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    temp = path.join(directory, `.${base}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`);
    await writeFile(temp, contents, { flag: 'wx', mode: 0o600 });
    await rename(temp, file);
  } catch (error) {
    if (temp) {
      try {
        await unlink(temp);
      } catch {
        // The temp file may already be gone, or the directory may be unwritable; the original
        // write error is the one worth reporting.
      }
    }
    throw new CliError(
      'INTERNAL',
      `Could not write ${file}: ${error?.code || 'error'}: ${error?.message || error}`,
      EXIT.internal
    );
  }
}

/** Write the one JSON error object the contract allows on stderr. */
function emitError(stderr, code, message, errors) {
  const payload = { error: { code, message } };
  if (errors) payload.error.errors = errors;
  stderr.write(JSON.stringify(payload, null, 2) + '\n');
}

// browse serves these types; anything else goes out as application/octet-stream.
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

// browse's port when --port isn't given. The web console keeps ADR drafts in localStorage, which
// is per origin, so a fixed port keeps them from one session to the next. When it's taken, browse
// falls back to any free port and says so.
export const DEFAULT_BROWSE_PORT = 4717;
// The listen errors that mean the default port can't be had, so browse takes a free one instead.
// Windows reports a port in a reserved range as EACCES.
const PORT_UNAVAILABLE = new Set(['EADDRINUSE', 'EACCES']);

/** Parse --port: an integer from 0 (any free port) to 65535, or undefined when it isn't given. */
function parsePort(value) {
  if (value === undefined) return undefined;
  if (!/^\d{1,5}$/.test(value) || Number(value) > 65535) {
    throw new CliError('USAGE', `--port must be an integer from 0 to 65535; got ${JSON.stringify(value)}.`, EXIT.usage);
  }
  return Number(value);
}

/**
 * The real path of the web console's directory. browse serves the web/dist folder the package
 * ships next to the module, so a module run from a checkout without one stops here.
 */
async function webRootPath(webRoot) {
  if (!webRoot) {
    throw new CliError('INTERNAL', 'No web console directory was provided to the CLI.', EXIT.internal);
  }
  const directory = typeof webRoot === 'string' ? webRoot : fileURLToPath(webRoot);
  try {
    const root = await realpath(directory);
    if (!(await stat(path.join(root, 'index.html'))).isFile()) {
      throw Object.assign(new Error('index.html is not a file'), { code: 'ENOENT' });
    }
    return root;
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
      throw new CliError(
        'WEB_NOT_FOUND',
        `No web console next to this module: ${path.join(directory, 'index.html')} does not exist. browse serves the web/dist folder of the package that npm run build:package builds.`,
        EXIT.internal
      );
    }
    throw new CliError(
      'INTERNAL',
      `Could not read the web console at ${directory}: ${error?.code || 'error'}: ${error?.message || error}`,
      EXIT.internal
    );
  }
}

/** Whether target is inside root (and is not root itself), after both are resolved. */
function isInside(root, target) {
  const relative = path.relative(root, target);
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/** A short plain-text response for anything that isn't a served file. */
function sendStatus(response, status, message, headers = {}) {
  response.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    'x-content-type-options': 'nosniff',
    ...headers,
  });
  response.end(`${message}\n`);
}

/**
 * Serve one request from root: GET and HEAD only, a path ending in / means its index.html, and a
 * path that resolves outside root, through .. or a symlink, is refused with 403.
 */
async function serveFile(root, request, response) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    sendStatus(response, 405, 'Method not allowed', { allow: 'GET, HEAD' });
    return;
  }
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
  } catch {
    sendStatus(response, 400, 'Bad request');
    return;
  }
  if (pathname.includes('\0')) {
    sendStatus(response, 400, 'Bad request');
    return;
  }
  if (pathname.endsWith('/')) pathname += 'index.html';
  const target = path.join(root, pathname);
  if (!isInside(root, target)) {
    sendStatus(response, 403, 'Forbidden');
    return;
  }
  let file;
  let info;
  try {
    file = await realpath(target);
    info = await stat(file);
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
      sendStatus(response, 404, 'Not found');
      return;
    }
    throw error;
  }
  if (!isInside(root, file)) {
    sendStatus(response, 403, 'Forbidden');
    return;
  }
  if (!info.isFile()) {
    sendStatus(response, 404, 'Not found');
    return;
  }
  response.writeHead(200, {
    'content-type': CONTENT_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'content-length': info.size,
    'cache-control': 'no-cache',
    'x-content-type-options': 'nosniff',
  });
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  // pipeline destroys the file stream if the client goes away mid-response.
  pipeline(createReadStream(file), response, () => {});
}

/** Listen on 127.0.0.1:port, resolving once listening; a listen error rejects. */
function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
}

/**
 * Serve root on 127.0.0.1 until SIGINT, SIGTERM or the caller's AbortSignal. With fallback set,
 * a port that is taken (PORT_UNAVAILABLE) is retried as 0, any free port. Returns the URL,
 * whether it fell back, a stop function and a promise that settles once the server has closed. A
 * signal that is already aborted, or aborts before listen calls back, still gets the URL, and the
 * server stops at once.
 */
async function startServer(root, port, signal, { fallback = false } = {}) {
  const server = createServer((request, response) => {
    serveFile(root, request, response).catch(() => {
      if (response.headersSent) response.destroy();
      else sendStatus(response, 500, 'Internal server error');
    });
  });
  let fellBack = false;
  try {
    try {
      await listen(server, port);
    } catch (error) {
      if (!fallback || port === 0 || !PORT_UNAVAILABLE.has(error?.code)) throw error;
      fellBack = true;
      await listen(server, 0);
    }
  } catch (error) {
    throw new CliError(
      'INTERNAL',
      `Could not listen on 127.0.0.1:${fellBack ? 0 : port}: ${error?.code || 'error'}: ${error?.message || error}`,
      EXIT.internal
    );
  }
  // Read the port before anything can stop the server: close() drops the listening handle at
  // once, and address() returns null after that.
  const url = `http://127.0.0.1:${server.address().port}/`;

  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    server.close();
    server.closeAllConnections();
  };
  const closed = new Promise((resolve) => server.once('close', resolve)).finally(() => {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    signal?.removeEventListener('abort', stop);
  });
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  signal?.addEventListener('abort', stop, { once: true });
  // These handlers go on only once listen has called back, because close() during a pending
  // listen cancels it and the promise above would never settle. An abort that came earlier is
  // caught here instead.
  if (signal?.aborted) stop();
  return { url, fellBack, stop, closed };
}

// The command table: adding a command later means one more entry, not another parser.
// Each entry declares exactly the flags its command accepts, so parseArgs rejects the rest.
const COMMANDS = {
  version: {
    options: OUT_OPTION,
    async execute({ doc, packageVersion }) {
      return version(doc, packageVersion);
    },
  },
  'applicability-questions': {
    options: OUT_OPTION,
    async execute({ doc, packageVersion }) {
      return applicabilityQuestions(doc, packageVersion);
    },
  },
  applicable: {
    options: {
      ...OUT_OPTION,
      facts: { type: 'string' },
      fields: { type: 'string' },
      section: { type: 'string', multiple: true },
      'nsolid-verifiable': { type: 'boolean' },
    },
    async execute({ doc, packageVersion, values, renames }) {
      if (values.facts === undefined) {
        throw new CliError('USAGE', 'The applicable command requires --facts <file>.', EXIT.usage);
      }
      const facts = await loadFacts(doc, packageVersion, values.facts, renames);
      return applicable(
        doc,
        packageVersion,
        facts,
        {
          fields: values.fields === undefined ? undefined : parseFields(values.fields),
          sections: values.section,
          nsolidVerifiable: values['nsolid-verifiable'] === true,
        },
        renames
      );
    },
  },
  score: {
    options: {
      ...OUT_OPTION,
      facts: { type: 'string' },
      results: { type: 'string', multiple: true },
    },
    async execute({ doc, packageVersion, values, renames }) {
      if (values.facts === undefined) {
        throw new CliError('USAGE', 'The score command requires --facts <file>.', EXIT.usage);
      }
      if (!values.results || values.results.length === 0) {
        throw new CliError(
          'USAGE',
          'The score command requires at least one --results <file or directory>.',
          EXIT.usage
        );
      }
      const facts = await loadFacts(doc, packageVersion, values.facts, renames);
      const results = await readResults(values.results);
      return score(doc, packageVersion, facts, results, renames);
    },
  },
  changed: {
    options: {
      ...OUT_OPTION,
      hashes: { type: 'string' },
    },
    async execute({ doc, packageVersion, values, renames }) {
      if (values.hashes === undefined) {
        throw new CliError('USAGE', 'The changed command requires --hashes <run.json>.', EXIT.usage);
      }
      const run = await readRun(values.hashes);
      return changed(doc, packageVersion, run, renames);
    },
  },
  get: {
    options: OUT_OPTION,
    positionals: true,
    async execute({ doc, packageVersion, positionals, renames }) {
      if (positionals.length === 0) {
        throw new CliError('USAGE', 'The get command requires at least one item id.', EXIT.usage);
      }
      return getItems(doc, packageVersion, positionals, renames);
    },
  },
  symptom: {
    options: OUT_OPTION,
    positionals: true,
    async execute({ doc, packageVersion, positionals, renames, troubleshooting }) {
      if (!troubleshooting) {
        throw new CliError('INTERNAL', 'No troubleshooting document was provided to the CLI.', EXIT.internal);
      }
      // An unquoted multi-word query arrives as several positionals; it is one query either way.
      const query = positionals.length === 0 ? undefined : positionals.join(' ');
      return findSymptoms(doc, packageVersion, troubleshooting, query, renames);
    },
  },
  // A serving command: run prints its output once the server listens, then waits for it to stop.
  browse: {
    options: { ...OUT_OPTION, port: { type: 'string' } },
    serves: true,
    async execute({ packageVersion, values, webRoot, signal, defaultPort }) {
      const port = parsePort(values.port);
      const root = await webRootPath(webRoot);
      // --port always wins; only the default port falls back to a free one.
      const server = await startServer(root, port ?? defaultPort, signal, { fallback: port === undefined });
      const output = { checklist_version: checklistVersion(packageVersion), url: server.url, root };
      if (server.fellBack) {
        output.warning =
          `Port ${defaultPort} isn't available, so browse is serving on a free port instead. The web console ` +
          `keeps ADR drafts per address, so drafts saved at http://127.0.0.1:${defaultPort}/ don't show ` +
          `here. Is browse already running? Stop it, or free port ${defaultPort}, and run browse again.`;
      }
      return { output, server };
    },
  },
};

/**
 * Run one CLI invocation. The caller supplies the parsed document, the conditions vocabulary
 * (scripts/facets.js's CONDITIONS), the package version, the parsed id-renames.yaml and
 * troubleshooting.yaml, and the output streams; this function reads only the files named in argv
 * and returns an exit code. Every command sees the document with its conditions resolved. browse
 * also needs webRoot, the web console's directory (a path or a file: URL), and stops on SIGINT,
 * SIGTERM or the optional AbortSignal `signal`. Its port without --port is `defaultPort`,
 * DEFAULT_BROWSE_PORT unless a test passes another.
 */
export async function run(argv, { doc, conditions, packageVersion, renames = {}, troubleshooting, webRoot, signal, defaultPort = DEFAULT_BROWSE_PORT, stdout, stderr }) {
  try {
    const [command, ...args] = argv;
    if (!command) {
      throw new CliError(
        'USAGE',
        `Missing command. Expected one of: ${Object.keys(COMMANDS).join(', ')}.`,
        EXIT.usage
      );
    }
    const spec = COMMANDS[command];
    if (!spec) {
      throw new CliError(
        'USAGE',
        `Unknown command "${command}". Expected one of: ${Object.keys(COMMANDS).join(', ')}.`,
        EXIT.usage
      );
    }

    let values;
    let positionals;
    try {
      ({ values, positionals } = parseArgs({
        args,
        options: spec.options,
        strict: true,
        allowPositionals: spec.positionals === true,
      }));
    } catch (error) {
      // parseArgs covers unknown flags, missing flag values and unexpected positionals; all are
      // usage errors from this CLI's point of view.
      throw new CliError('USAGE', error?.message || String(error), EXIT.usage);
    }

    const result = await spec.execute({
      doc: withConditions(doc, conditions),
      packageVersion,
      values,
      positionals,
      renames,
      troubleshooting,
      webRoot,
      signal,
      defaultPort,
    });
    const { output, server } = spec.serves ? result : { output: result, server: undefined };
    const json = JSON.stringify(output, null, 2) + '\n';
    try {
      if (values.out !== undefined) {
        await writeAtomic(values.out, json);
      } else {
        stdout.write(json);
      }
    } catch (error) {
      server?.stop();
      throw error;
    }
    if (server) await server.closed;
    return EXIT.ok;
  } catch (error) {
    if (error instanceof CliError) {
      emitError(stderr, error.code, error.message, error.errors);
      return error.exitCode;
    }
    if (error instanceof ChecklistValidationError) {
      emitError(stderr, error.code, error.message, error.errors);
      return EXIT.input;
    }
    if (error instanceof ChecklistUsageError) {
      const code = error.code === 'UNKNOWN_FIELD' || error.code === 'UNKNOWN_FILTER_VALUE' ? error.code : 'USAGE';
      emitError(stderr, code, error.message);
      return EXIT.usage;
    }
    emitError(stderr, 'INTERNAL', error?.message || String(error));
    return EXIT.internal;
  }
}
