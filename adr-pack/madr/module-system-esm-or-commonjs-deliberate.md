---
status: proposed
date: 2026-10-08
consulted: [architect]
tags: [module-tooling]
source: urn:nodesource:checklist-item:architecture-codebase.module-system-esm-or-commonjs-deliberate
---

<!-- GENERATED FILE — do not edit. Source: checklist.yaml (its profiles, and decision_record on items tagged decision-record); regenerate with `npm run build:adr-pack`. -->
<!-- © NodeSource. SPDX-License-Identifier: CC-BY-4.0 (see LICENSE-DECISION-PACK) -->

# Is the codebase written as ES modules or CommonJS, and does anything it publishes ship both formats?

## Context and Problem Statement

The checklist's rule: Every package declares its module system explicitly, and the deployed build loads under it on the production Node version without module-format errors.

Node decides for every file whether it's an ES module or CommonJS: `.mjs` and `.cjs` say so outright, and a `.js` file follows the `"type"` field of the nearest `package.json`, which defaults to CommonJS, with syntax detection (on by default from Node 22.7 and 20.19) guessing from the code when no `"type"` is set. A repository that never decides ends up with both, and the boundary between them is where production breaks. A CommonJS service can `require()` an ES module only on Node 22.12 or 20.19 and later, and never one that uses top-level `await` (`ERR_REQUIRE_ASYNC_MODULE`); on older lines, a dependency that goes ES-module-only in a routine bump fails with `ERR_REQUIRE_ESM`: at startup if it's loaded at the top of a file, but only when a request first reaches the code if it's required lazily inside a function, which tests that never touch that path won't catch. A library published in both formats carries the opposite risk: a consumer that ends up loading both copies gets two separate module instances, so `instanceof` checks fail across them and any state the package keeps is split in two. Which module system the codebase uses, and whether anything it publishes ships both formats, belongs in a specific, citable ADR (or equivalent decision record), so the next dependency bump or Node upgrade is checked against a deliberate choice instead of discovered at first use.

## Decision Drivers

* Priority in the production-readiness checklist: important

## Considered Options

* ES modules
* CommonJS
* Both formats, for a published library

## Decision Outcome

Chosen option: "<!-- one of the considered options -->", because <!-- justification -->.

### Confirmation

- Read every `package.json` in the repository, workspace packages included. Passes if: Each declares `"type"` explicitly, as `"module"` or `"commonjs"`.
- List the `.mjs` and `.cjs` files. Passes if: Each is a deliberate exception to its package's `"type"`, not a leftover.
- On the Node version deployed to production, run a smoke test that loads every module of the build, lazily required ones included. Passes if: No module fails with `ERR_REQUIRE_ESM`, `ERR_REQUIRE_ASYNC_MODULE` or `ERR_MODULE_NOT_FOUND`.
- For each library the repository publishes, run a packaging linter such as `publint` or `arethetypeswrong` against its `exports` map. Passes if: The map resolves for every format the library promises, for `import` and `require` consumers alike where both are promised. Skip this check if the repository publishes nothing.
- Look for the decision record for the module-system choice. Passes if: A specific, named ADR or decision record documents the choice and is findable by id or link.

## Pros and Cons of the Options

### ES modules

Every package declares `"type": "module"`; code uses `import` and `export`, with `import.meta.dirname` in place of `__dirname`.

* Good, because ES-module-only dependencies import directly, with no `require(esm)` version floor
* Good, because top-level `await`, and static imports that tools can analyze for unused exports and dead code
* Bad, because relative imports need explicit file extensions
* Bad, because tools that patch modules as they load, such as tracing instrumentation and some test mocking, need loader hooks for ES modules, and some still mark that support experimental

### CommonJS

Every package declares `"type": "commonjs"`; code uses `require()`, and loads ES-module-only dependencies through `require(esm)` or a dynamic `import()`.

* Good, because every tool supports it without loader configuration, including instrumentation that patches modules as they load
* Good, because `require()` is synchronous, so lazy and conditional loading need no `await`
* Bad, because an ES-module-only dependency loads through `require()` only on Node.js 22.12 and 20.19 or later, and never if it uses top-level `await`; otherwise it needs an asynchronous `import()`
* Bad, because any dependency's major bump can make it ES-module-only, so each one has to be checked against those limits

### Both formats, for a published library

A library the repository publishes ships ES module and CommonJS builds, selected through conditional `exports`.

* Good, because CommonJS consumers on Node.js versions without `require(esm)` can still use it
* Bad, because two builds to produce and test
* Bad, because a consumer that loads both copies gets two module instances: `instanceof` checks fail across them, and any state the library keeps is split in two
* Bad, because on Node.js 22.12 and 20.19 or later, CommonJS consumers can already `require()` an ES-module-only build without top-level `await`, which may make the second build unnecessary

## Keeping it true

**CI Gate** — on every PR, a check fails any `package.json` without an explicit `"type"`, and the module-loading smoke test runs on the production Node version (with the packaging linter, for a published library), so a dependency bump that turns ES-module-only, or a new lazily required module, fails in CI instead of at first use in production. **Scheduled Check** — a periodic query confirms the ADR log still has a findable, named entry recording which module system was chosen and why, not just that ADRs exist as a general practice.

## More Information

From NodeSource's production-readiness checklist, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/): item `architecture-codebase.module-system-esm-or-commonjs-deliberate` in section 1, Architecture & Codebase. Import it as a proposal with `adrctl import`, choose an option, and record the decision.
