---
status: proposed
date: 2026-10-08
consulted: [architect]
tags: [module-tooling]
source: urn:nodesource:checklist-item:architecture-codebase.node-native-typescript-type-stripping-deliberate
---

<!-- GENERATED FILE — do not edit. Source: checklist.yaml (its profiles, and decision_record on items tagged decision-record); regenerate with `npm run build:adr-pack`. -->
<!-- © NodeSource. SPDX-License-Identifier: CC-BY-4.0 (see LICENSE-DECISION-PACK) -->

# How do services run TypeScript: through Node's native type stripping, or a build step?

## Context and Problem Statement

Applies when any service runs `.ts` files directly via Node without a build step.

The checklist's rule: Native TypeScript execution matches what the deployed Node version supports and never substitutes for a `tsc --noEmit` gate.

Node has been adding native support for running `.ts` files directly by stripping type syntax at load time, without a separate compile step — but this support is narrow and still evolving: by default it only handles "erasable" syntax (type annotations, interfaces, type aliases) and does not handle constructs that require actual code generation (enums, namespaces containing runtime code, parameter-property shorthand) without an additional, separately-gated flag — and decorators aren't supported under any flag (Node leaves them untransformed, so they're a parse error). **Critically, type-stripping performs zero type-checking** — it is a syntax transform, not a compiler, so a file with real type errors runs exactly as written under type-stripping with no warning at all. If a service runs directly from `.ts` source via Node’s native support rather than a `tsc`/`esbuild`/`swc` build step, that decision needs to be verified against the exact Node version deployed (this capability's behavior has changed materially release to release: `--experimental-strip-types` first shipped in Node 22.6 (erasable syntax only, flag-gated); `--experimental-transform-types` arrived in Node 22.7 for non-erasable constructs; type stripping became the *default* (no flag needed) for erasable syntax in Node 23.6 and, via backport, Node 22.18; it graduated from experimental to *stable* in Node 24.12 and 25.2; and Node 26 removed `--experimental-transform-types` entirely as a breaking change — on Node 26+ there is no flag at all for enums, namespaces with runtime code, or parameter properties (and decorators never had one), so a codebase using any of them needs a real build step unconditionally, not a flag away), and a separate type-checking pass (`tsc --noEmit`) must still run as its own CI gate regardless — native execution support is not a substitute for it. Like any other deliberate tooling choice this checklist calls out, this decision belongs in a specific, citable ADR — a comment in `package.json` saying "we use native execution" is not the same as a findable record of when this was decided, against what Node version, and why.

## Decision Drivers

* Priority in the production-readiness checklist: important

## Considered Options

* Native type stripping (run `.ts` files directly with Node)
* A build step (`tsc`, `esbuild` or `swc`)

## Decision Outcome

Chosen option: "<!-- one of the considered options -->", because <!-- justification -->.

### Confirmation

- Identify each service that runs `.ts` files directly via Node and the Node version it deploys. Passes if: The deployed Node version is recorded for each such service.
- Compare the version to the thresholds: erasable-only and flag-gated before 22.18/23.6; erasable by default with `--experimental-transform-types` for non-erasable syntax from 22.18/23.6 through Node 25; stable from 24.12/25.2. Passes if: Every syntax construct the codebase uses is supported by the deployed version under its configured flags.
- On Node 26 or later, where no flag enables non-erasable syntax, search the codebase for enums, namespaces-with-code, parameter-properties, and decorators. Passes if: None are used, or a real build step handles them.
- Inspect the CI config for a type-check step. Passes if: `tsc --noEmit` runs as an independent CI gate. The runtime accepting the file without error does not count.
- Look for the decision record. Passes if: A specific, named ADR records the decision to run `.ts` natively.

## Pros and Cons of the Options

### Native type stripping (run `.ts` files directly with Node)

No build step. Handles erasable syntax only (type annotations, interfaces, type aliases), and performs zero type-checking, so `tsc --noEmit` still runs as its own CI gate. What is supported, and under which flags, depends on the exact Node version deployed.

* Good, because there is no build step and no build output to keep in step with the source
* Good, because types are replaced with whitespace, so stack traces point at the right lines without source maps
* Bad, because only erasable syntax runs: enums, namespaces with runtime code and parameter properties need a transform, and decorators are not supported at all
* Bad, because Node ignores `tsconfig.json`, so `paths` aliases fail (subpath imports are the closest substitute) and nothing is compiled down for older runtimes
* Bad, because imports must name the `.ts` file extension, type-only imports must use `import type`, and `.tsx` files do not run
* Bad, because Node will not run TypeScript inside `node_modules`, so internal packages still have to publish JavaScript
* Bad, because what works depends on the exact Node version deployed (unflagged from 22.18 and 23.6, stable from 24.12), so every runtime upgrade needs checking against it

### A build step (`tsc`, `esbuild` or `swc`)

Compiles to JavaScript before the code runs. Required whatever the Node version for decorators, and on Node 26+ for enums, namespaces with runtime code and parameter properties, which no longer have a flag. `tsc --noEmit` still runs as the type-checking gate.

* Good, because all of TypeScript works, including enums, decorators, `paths` aliases and `.tsx`
* Good, because the output runs on any supported Node version, so a runtime upgrade does not change what syntax works
* Bad, because there is a build artifact to produce, ship and keep in step with the source
* Bad, because stack traces need source maps (for example `--enable-source-maps`) to point at the TypeScript lines

## Keeping it true

**CI Gate** — the type-check step (`tsc --noEmit`) is required and independent of whatever runtime execution path is used, so a change that would fail type-checking still fails CI even though Node would happily run the stripped file. **Scheduled Check** — a periodic query confirms the ADR log still has a findable, named entry for this specific decision — not just that ADRs exist as a general practice — since a decision record can go stale or get lost track of long after the original choice was made. The same check also compares the actual live-running Node version against the version the ADR recorded, flagging a major-version upgrade that could have silently changed which syntax is erasable-only versus flag-gated versus unavailable entirely (Node 26 removing `--experimental-transform-types` outright being the sharpest version of this).

## More Information

From NodeSource's production-readiness checklist, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/): item `architecture-codebase.node-native-typescript-type-stripping-deliberate` in section 1, Architecture & Codebase. Import it as a proposal with `adrctl import`, choose an option, and record the decision.
