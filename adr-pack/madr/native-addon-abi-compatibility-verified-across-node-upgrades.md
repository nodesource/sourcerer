---
status: proposed
date: 2026-10-08
consulted: [architect, sre-oncall]
tags: [dependency-supply-chain, module-tooling]
source: urn:nodesource:checklist-item:architecture-codebase.native-addon-abi-compatibility-verified-across-node-upgrades
---

<!-- GENERATED FILE — do not edit. Source: checklist.yaml (its profiles, and decision_record on items tagged decision-record); regenerate with `npm run build:adr-pack`. -->
<!-- © NodeSource. SPDX-License-Identifier: CC-BY-4.0 (see LICENSE-DECISION-PACK) -->

# Which native addons may enter the dependency tree, and must each install from a prebuilt binary?

## Context and Problem Statement

Applies when the deployed dependency tree (production dependencies, or what the bundle or image ships) contains any native addon, direct or transitive.

The checklist's rule: Every native addon in the deployed dependency tree is inventoried and proven to load on the deployed Node.js version.

A native addon — a compiled C/C++ Node module, or a pure-JS package with an optional native binding for performance (password hashing, image processing, compression, native database drivers) — is built against a specific Node ABI version. Node's N-API provides a genuinely stable ABI across versions, but plenty of native addons in the wild still link against Node's own unstable internal/V8 APIs instead, meaning a Node major-version bump can silently invalidate a prebuilt binary. The failure isn't always loud: a `NODE_MODULE_VERSION` mismatch crashes immediately at `require()` time, at least making the problem obvious — but an addon that loads without erroring while linked against assumptions that changed underneath it can behave subtly incorrectly instead, with no crash to point at the cause. Recording which native addons actually exist across the full dependency tree — direct and transitive, application code and library code alike — is what makes both risks catchable: the Node-version-bump risk, and a new native addon arriving silently through someone else's transitive dependency bump, with nobody having reviewed that a compiled binary just entered the tree. A routine Node LTS upgrade — done for exactly the reasons this checklist's own version-pinning item requires — can turn into a same-day outage because a native dependency three levels deep was never rebuilt for the new ABI, and nobody knew it was there to check. Native binaries used only by development tooling (a bundler's, linter's, or build orchestrator's platform-specific binary) never ship, so they're out of scope here; a Node bump that breaks one fails loudly in CI anyway. Which native addons may enter the tree at all, and whether each must install from a prebuilt binary or may compile from source, belongs in a specific, citable ADR (or equivalent decision record): compiling needs a C/C++ toolchain, Python and `node-gyp` in the build image, and a native addon's install script runs arbitrary code on every install, so the inventory above is only as good as the policy for what's allowed into it.

## Decision Drivers

* Priority in the production-readiness checklist: important

## Considered Options

* Any, tracked by the inventory
* A reviewed allow-list, prebuilt binaries only
* A reviewed allow-list, compiled in a build stage

## Decision Outcome

Chosen option: "<!-- one of the considered options -->", because <!-- justification -->.

### Confirmation

- Generate an inventory of every native addon in the deployed dependency tree (production dependencies, or what the bundle or image ships), direct and transitive, application and library code: a package with a `binding.gyp`, a prebuilt `.node` binary, or a known native-binding wrapper. Passes if: The inventory is committed as a git-tracked file in a findable location (e.g. `native-addons.json` or a section in an architecture/dependency doc), not an ephemeral report. An empty inventory means the item does not apply.
- For each inventory entry, determine whether it uses N-API or has a rebuild/reinstall step. Passes if: Every entry either uses N-API or has a confirmed, tested rebuild/reinstall step for the exact Node version actually deployed.
- Inspect the CI run for the most recent (or a trial) Node version bump before merge. Passes if: CI reinstalls the full dependency tree cleanly and every native addon `require()`s successfully against the new version. Passing pure-JS tests alone does not count.
- Compare the inventory with the recorded native-addon policy. Passes if: Every inventoried addon is allowed by the policy, and an unlisted package's install script fails the install or CI, for example through pnpm's build allow-list (`onlyBuiltDependencies` in pnpm 10) or a CI check on new `hasInstallScript` entries in `package-lock.json`.
- Look for the decision record for the native-addon policy. Passes if: A specific, named ADR or decision record documents the choice and is findable by id or link.

## Pros and Cons of the Options

### Any, tracked by the inventory

No allow-list: any dependency may bring a native addon, and the committed inventory records what arrived. An addon without a prebuilt binary for a deployed platform compiles from source.

* Good, because no review step before adopting a dependency
* Good, because the inventory's drift check still shows each new addon as it arrives
* Bad, because every dependency's install script runs on every install, before anyone reviews it
* Bad, because build images need a C/C++ toolchain, Python and `node-gyp` for whatever compiles from source

### A reviewed allow-list, prebuilt binaries only

Each native addon is approved by name before it enters the tree, and must install from a prebuilt binary for every deployed platform, so no image carries a compiler.

* Good, because no unreviewed install script runs, and no compiler, Python or `node-gyp` sits in build or runtime images
* Good, because installs are faster and don't depend on a working toolchain
* Bad, because a package without a prebuilt binary for a deployed platform (often musl-based images or arm64) can't be adopted until one exists
* Bad, because the allow-list needs an owner, and upgrades that change install behavior wait on review

### A reviewed allow-list, compiled in a build stage

Each native addon is approved by name, and may compile from source in a dedicated build stage whose toolchain never reaches the runtime image.

* Good, because any reviewed addon can be adopted on any platform, prebuilt binary or not
* Good, because the runtime image stays free of the compiler toolchain
* Bad, because the build stage has to be kept working for each deployed platform and Node.js version
* Bad, because compiled addons take longer to install and can break when the toolchain changes

## Keeping it true

**CI Gate** — two checks: a script re-generates the native-addon inventory on every dependency change (a `package.json`/lockfile diff) and fails if it drifts from the committed inventory without a matching update, catching a native addon entering the tree silently through a transitive bump; and the CI job that runs against a Node version bump explicitly reinstalls every inventoried native addon and confirms it loads, rather than trusting a cached prebuilt binary that may silently predate the bump. **Scheduled Check** — a periodic query confirms the ADR log still has a findable, named entry recording which native addons are allowed and how they are built, and why, not just that ADRs exist as a general practice.

## More Information

From NodeSource's production-readiness checklist, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/): item `architecture-codebase.native-addon-abi-compatibility-verified-across-node-upgrades` in section 1, Architecture & Codebase. Import it as a proposal with `adrctl import`, choose an option, and record the decision.
