---
status: proposed
date: 2026-10-08
consulted: [architect]
tags: [dependency-supply-chain, ci-cd]
source: urn:nodesource:checklist-item:architecture-codebase.single-package-manager-enforced
---

<!-- GENERATED FILE — do not edit. Source: checklist.yaml (its profiles, and decision_record on items tagged decision-record); regenerate with `npm run build:adr-pack`. -->
<!-- © NodeSource. SPDX-License-Identifier: CC-BY-4.0 (see LICENSE-DECISION-PACK) -->

# Which single package manager does the repository use, and what stops a second one being used?

## Context and Problem Statement

The checklist's rule: The repository enforces exactly one package manager through tooling that runs in CI.

`architecture-codebase.dependency-lockfile-committed` only guarantees that whichever lockfile exists gets installed deterministically — it doesn't prevent two developers from independently running `npm install` and `yarn install` against the same `package.json` on different days, each generating and committing their own lockfile, or a new hire following an outdated internal wiki page that names the wrong tool. Once more than one lockfile is present, whichever one CI happens to read becomes load-bearing by accident rather than decision, and the others silently drift out of date — worse, npm/yarn/pnpm can resolve the identical semver ranges in `package.json` to different transitive dependency versions, so "which lockfile got installed this time" can change what code actually ships. This is a tooling-consistency problem distinct from lockfile determinism, and needs its own enforcement: a `packageManager` field in `package.json` (enforced via Corepack — bundled with Node only through the 24.x line and no longer distributed from Node 25, so install it explicitly wherever it's relied on — or via npm's own `devEngines.packageManager` check), or an `only-allow`-style preinstall guard that fails immediately if the wrong CLI is used, plus a CI check that fails if more than one lockfile file is present in the repo. This choice belongs in a specific, citable ADR (or equivalent decision record) alongside the tooling enforcement above — a team that enforces one package manager via `packageManager`/Corepack but never actually recorded which one was chosen or why leaves the next engineer, or an AI agent auditing the repo, unable to tell a deliberate choice from an arbitrary default, or to find the tradeoffs that were weighed if the choice is ever revisited.

## Decision Drivers

* Priority in the production-readiness checklist: important
* OWASP Top 10: A08:2025-Software or Data Integrity Failures

## Considered Options

* npm
* pnpm
* Yarn

## Decision Outcome

Chosen option: "<!-- one of the considered options -->", because <!-- justification -->.

### Confirmation

- Inspect `package.json` for package-manager enforcement. Passes if: `package.json` declares a `packageManager` field, or equivalent enforcement exists via `devEngines.packageManager` or `only-allow`.
- Inspect the CI config for the enforcement mechanism. Passes if: The enforcement actually runs in CI. If it relies on Corepack, CI installs Corepack explicitly, since it is not bundled from Node 25 onward.
- List the lockfiles committed to the repository. Passes if: No more than one lockfile type is committed.
- Look for the decision record for the package-manager choice. Passes if: A specific, named ADR or decision record documents the choice and is findable by id or link.

## Pros and Cons of the Options

### npm

Enforced with npm's own `devEngines.packageManager` check or an `only-allow`-style preinstall guard, plus a CI check that `package-lock.json` is the only lockfile.

* Good, because it ships with Node.js, so there is nothing extra to install or pin, and every Node.js CI image and tool supports it
* Good, because enforcement needs no extra tool: npm's own `devEngines.packageManager` check runs before `install`, `ci` and `run`
* Bad, because its flat, hoisted `node_modules` lets code import packages it never declared, which then break when a hoisted version changes
* Bad, because it runs dependencies' install scripts by default, so a compromised package runs code on every install unless `ignore-scripts` is set
* Bad, because `devEngines` is read only by npm, so it cannot stop someone running another package manager; the CI check that `package-lock.json` is the only lockfile has to do that

### pnpm

Pinned with the `packageManager` field (enforced via Corepack, which has to be installed explicitly from Node 25 onward) or an `only-allow`-style preinstall guard, plus a CI check that `pnpm-lock.yaml` is the only lockfile.

* Good, because each package sees only the dependencies it declares, so an undeclared import fails at once instead of after a hoisting change
* Good, because from pnpm 10, dependencies' install scripts run only for packages listed in `onlyBuiltDependencies`, closing a common supply-chain attack path (10.26 and later also cover git-hosted dependencies)
* Good, because one content-addressable store shares each package version across projects, so installs are faster and use less disk
* Bad, because it has to be installed and pinned separately, through Corepack (which Node.js stops distributing from v25) or an install step in every CI image and developer setup
* Bad, because tools that assume a flat `node_modules` can fail until hoisting is configured for them (a public-hoist pattern, or the hoisted node linker)

### Yarn

Pinned with the `packageManager` field (enforced via Corepack, which has to be installed explicitly from Node 25 onward) or an `only-allow`-style preinstall guard, plus a CI check that `yarn.lock` is the only lockfile.

* Good, because its default Plug'n'Play install has no `node_modules`: packages resolve through one generated map, so an undeclared import fails at once
* Good, because it can install into `node_modules` instead when a tool needs that, without changing package manager
* Bad, because it has to be installed and pinned separately, through Corepack (which Node.js stops distributing from v25) or an install step in every CI image and developer setup
* Bad, because Plug'n'Play needs editor SDKs, and some packages need `packageExtensions` entries, before everything works
* Bad, because Yarn 1 (Classic) is frozen and takes only security fixes, so this means Yarn 2 or later, and a repository still on Yarn 1 has a migration first

## Keeping it true

**CI Gate** — a check on every PR fails the build if a lockfile belonging to a non-standard package manager is ever committed, or if the `packageManager` field is missing/altered. **Scheduled Check** — a periodic query confirms the ADR log still has a findable, named entry recording which package manager was chosen and why, not just that ADRs exist as a general practice.

## More Information

From NodeSource's production-readiness checklist, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/): item `architecture-codebase.single-package-manager-enforced` in section 1, Architecture & Codebase. Import it as a proposal with `adrctl import`, choose an option, and record the decision.
